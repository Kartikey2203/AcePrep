const test = require("node:test");
const assert = require("node:assert/strict");
const request = require("supertest");
const bcrypt = require("bcrypt");
const jwt = require("jsonwebtoken");

const app = require("../src/app");
const userModel = require("../src/models/user.model");
const blacklistTokenModel = require("../src/models/blacklist.model");
const InterviewReportModel = require("../src/models/interviewReport.model");
const { setAiClient, resetAiClient } = require("../services/ai.service");

const validReportOutput = {
  title: "Backend Engineer",
  matchScore: 88,
  atsScore: 82,
  technicalQuestions: [
    {
      question: "Explain Node.js streams and backpressure.",
      intention: "Check memory-safe I/O handling.",
      answer: "Describe readable/writable streams, pipe, and highWaterMark.",
    },
  ],
  behavioralQuestions: [
    {
      question: "Tell me about a time you improved API reliability.",
      intention: "Assess ownership and engineering rigor.",
      answer: "Use STAR: situation, action, measurable latency/error improvement.",
    },
  ],
  skillGaps: [{ skill: "Redis", severity: "low" }],
  preparationPlan: [
    {
      day: 1,
      focus: "API hardening",
      tasks: ["Review auth flows", "Practice error handling"],
    },
  ],
};

function makeQuery(result) {
  return {
    populate: async () => result,
    then: (resolve, reject) => Promise.resolve(result).then(resolve, reject),
  };
}

function setupInMemoryDb(t) {
  const users = [];
  const reports = [];
  const blacklist = new Set();

  t.mock.method(userModel, "findOne", async (query) => {
    if (query.$or) {
      return (
        users.find((u) =>
          query.$or.some(
            (cond) =>
              (cond.username && u.username === cond.username) ||
              (cond.email && u.email === cond.email)
          )
        ) || null
      );
    }
    return null;
  });

  t.mock.method(userModel, "create", async (data) => {
    const id = `507f1f77bcf86cd79943901${users.length + 1}`;
    const doc = { _id: id, ...data };
    users.push(doc);
    return doc;
  });

  t.mock.method(userModel, "findById", async (id) => {
    return users.find((u) => u._id === id) || null;
  });

  t.mock.method(blacklistTokenModel, "findOne", async ({ token }) => {
    return blacklist.has(token) ? { token } : null;
  });

  t.mock.method(blacklistTokenModel, "create", async ({ token }) => {
    blacklist.add(token);
    return { token };
  });

  t.mock.method(InterviewReportModel, "create", async (data) => {
    const id = `507f1f77bcf86cd79943902${reports.length + 1}`;
    const doc = { _id: id, createdAt: new Date(), ...data };
    reports.push(doc);
    return doc;
  });

  t.mock.method(InterviewReportModel, "findOne", (query) => {
    const match =
      reports.find((r) => r._id === query._id && r.user === query.user) || null;
    if (!match) return makeQuery(null);
    const owner = users.find((u) => u._id === match.user);
    return makeQuery({
      ...match,
      user: owner ? { _id: owner._id, username: owner.username, email: owner.email } : match.user,
    });
  });

  return { users, reports, blacklist };
}

test.beforeEach(() => {
  process.env.JWT_SECRET = "supertest-jwt-secret";
  process.env.DISABLE_RATE_LIMIT = "true";
  process.env.CORS_ORIGINS = "https://app.aceprep.dev";
});

test.afterEach(() => {
  resetAiClient();
  delete process.env.GEMINI_TIMEOUT_MS;
});

test("supertest: full auth flow (register -> validation -> login -> get-me -> logout -> 401 on blacklisted token)", async (t) => {
  setupInMemoryDb(t);

  // Invalid registration payload -> 400
  const badReg = await request(app)
    .post("/api/auth/register")
    .send({ username: "a", email: "bad-email", password: "123" });
  assert.equal(badReg.status, 400);

  // Valid registration -> 201 + cookie
  const regRes = await request(app)
    .post("/api/auth/register")
    .send({ username: "alice", email: "alice@example.com", password: "password123" });
  assert.equal(regRes.status, 201);
  assert.equal(regRes.body.user.username, "alice");

  // Login -> 200 + cookie with 1d maxAge
  const loginRes = await request(app)
    .post("/api/auth/login")
    .send({ email: "alice@example.com", password: "password123" });
  assert.equal(loginRes.status, 200);
  const cookies = loginRes.headers["set-cookie"];
  assert.ok(cookies && cookies[0].includes("Max-Age=86400"));

  // Authenticated get-me -> 200
  const meRes = await request(app)
    .get("/api/auth/get-me")
    .set("Cookie", cookies);
  assert.equal(meRes.status, 200);
  assert.equal(meRes.body.user.email, "alice@example.com");

  // Logout -> 200 and blacklists token
  const logoutRes = await request(app)
    .post("/api/auth/logout")
    .set("Cookie", cookies);
  assert.equal(logoutRes.status, 200);

  // Reusing blacklisted token -> 401
  const afterLogout = await request(app)
    .get("/api/auth/get-me")
    .set("Cookie", cookies);
  assert.equal(afterLogout.status, 401);
});

test("supertest: report creation validates input, retries invalid Gemini JSON once, and saves report", async (t) => {
  const { users } = setupInMemoryDb(t);
  const user = {
    _id: "507f1f77bcf86cd799439011",
    username: "alice",
    email: "alice@example.com",
    password: await bcrypt.hash("password123", 10),
  };
  users.push(user);
  const token = jwt.sign({ id: user._id, username: user.username }, process.env.JWT_SECRET, {
    expiresIn: "1h",
  });

  // Unauthenticated -> 401
  const unauthRes = await request(app).post("/api/interview/");
  assert.equal(unauthRes.status, 401);

  // Non-PDF upload -> 400
  const docxRes = await request(app)
    .post("/api/interview/")
    .set("Cookie", [`token=${token}`])
    .field("selfDescription", "Backend developer")
    .field("jobDescription", "Node.js engineer")
    .attach("resume", Buffer.from("not a pdf"), {
      filename: "resume.docx",
      contentType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    });
  assert.equal(docxRes.status, 400);
  assert.equal(docxRes.body.message, "Only PDF resume files are allowed");

  // Missing text field -> 400
  const missingBodyRes = await request(app)
    .post("/api/interview/")
    .set("Cookie", [`token=${token}`])
    .field("selfDescription", "")
    .field("jobDescription", "Node.js engineer")
    .attach("resume", Buffer.from("%PDF-1.4\n"), {
      filename: "resume.pdf",
      contentType: "application/pdf",
    });
  assert.equal(missingBodyRes.status, 400);

  // Mocked Gemini returns invalid JSON once, then valid JSON
  let aiCalls = 0;
  setAiClient({
    models: {
      generateContent: async () => {
        aiCalls += 1;
        if (aiCalls === 1) return { text: "{malformed" };
        return { text: JSON.stringify(validReportOutput) };
      },
    },
  });

  const createRes = await request(app)
    .post("/api/interview/")
    .set("Cookie", [`token=${token}`])
    .field("selfDescription", "4 years Node.js backend experience")
    .field("jobDescription", "Looking for a Backend Engineer")
    .attach("resume", Buffer.from("%PDF-1.4\n"), {
      filename: "resume.pdf",
      contentType: "application/pdf",
    });

  assert.equal(createRes.status, 201);
  assert.equal(aiCalls, 2);
  assert.equal(createRes.body.success, true);
  assert.equal(createRes.body.data.title, "Backend Engineer");
  assert.equal(createRes.body.data.skillGap[0].skill, "Redis");
});

test("supertest: authorisation prevents User A from reading or generating a PDF from User B's report", async (t) => {
  const { users, reports } = setupInMemoryDb(t);
  const userA = { _id: "507f1f77bcf86cd799439011", username: "userA", email: "a@example.com" };
  const userB = { _id: "507f1f77bcf86cd799439012", username: "userB", email: "b@example.com" };
  users.push(userA, userB);

  const reportB = {
    _id: "507f1f77bcf86cd799439099",
    user: userB._id,
    title: "User B Confidential Report",
    resume: "User B Resume",
    selfDescription: "User B Self",
    jobDescription: "User B JD",
    matchScore: 90,
    atsScore: 85,
    technicalQuestions: validReportOutput.technicalQuestions,
    behavioralQuestions: validReportOutput.behavioralQuestions,
    skillGap: validReportOutput.skillGaps,
    preparationPlan: validReportOutput.preparationPlan,
  };
  reports.push(reportB);

  let aiCalled = false;
  setAiClient({
    models: {
      generateContent: async () => {
        aiCalled = true;
        return { text: JSON.stringify({ html: "<html><body>Resume</body></html>" }) };
      },
    },
  });

  const tokenA = jwt.sign({ id: userA._id, username: userA.username }, process.env.JWT_SECRET, {
    expiresIn: "1h",
  });
  const tokenB = jwt.sign({ id: userB._id, username: userB.username }, process.env.JWT_SECRET, {
    expiresIn: "1h",
  });

  // User A cannot read User B's report -> 404
  const readAsA = await request(app)
    .get(`/api/interview/${reportB._id}`)
    .set("Cookie", [`token=${tokenA}`]);
  assert.equal(readAsA.status, 404);

  // User A cannot generate a PDF from User B's report -> 404 and Gemini is not called
  const pdfAsA = await request(app)
    .post(`/api/interview/resume/pdf/${reportB._id}`)
    .set("Cookie", [`token=${tokenA}`]);
  assert.equal(pdfAsA.status, 404);
  assert.equal(aiCalled, false);

  // User B can read their own report -> 200
  const readAsB = await request(app)
    .get(`/api/interview/${reportB._id}`)
    .set("Cookie", [`token=${tokenB}`]);
  assert.equal(readAsB.status, 200);
  assert.equal(readAsB.body.data.title, "User B Confidential Report");
});

test("supertest: PDF endpoint error paths (invalid ObjectId 400, missing 404, invalid AI output 502, 503, 504)", async (t) => {
  const { users, reports } = setupInMemoryDb(t);
  const user = { _id: "507f1f77bcf86cd799439011", username: "alice", email: "alice@example.com" };
  users.push(user);

  const report = {
    _id: "507f1f77bcf86cd799439055",
    user: user._id,
    title: "Backend Role",
    resume: "Resume",
    selfDescription: "Self",
    jobDescription: "JD",
  };
  reports.push(report);

  const token = jwt.sign({ id: user._id, username: user.username }, process.env.JWT_SECRET, {
    expiresIn: "1h",
  });

  // 1. Invalid ObjectId -> 400
  const badIdRes = await request(app)
    .post("/api/interview/resume/pdf/not-a-valid-id")
    .set("Cookie", [`token=${token}`]);
  assert.equal(badIdRes.status, 400);

  // 2. Non-existent ObjectId -> 404
  const missingRes = await request(app)
    .post("/api/interview/resume/pdf/507f1f77bcf86cd799439000")
    .set("Cookie", [`token=${token}`]);
  assert.equal(missingRes.status, 404);

  // 3. Invalid AI HTML after 3 attempts -> 502
  setAiClient({
    models: {
      generateContent: async () => ({ text: JSON.stringify({ html: "" }) }),
    },
  });
  const invalidAiRes = await request(app)
    .post(`/api/interview/resume/pdf/${report._id}`)
    .set("Cookie", [`token=${token}`]);
  assert.equal(invalidAiRes.status, 502);

  // 4. Gemini 503 unavailable (retry-after exceeds budget -> fast fail 503) -> 503
  setAiClient({
    models: {
      generateContent: async () => {
        const err = new Error("503 Service Unavailable. Please retry in 20s");
        err.status = 503;
        throw err;
      },
    },
  });
  const unavailRes = await request(app)
    .post(`/api/interview/resume/pdf/${report._id}`)
    .set("Cookie", [`token=${token}`]);
  assert.equal(unavailRes.status, 503);

  // 5. Gemini timeout -> 504
  process.env.GEMINI_TIMEOUT_MS = "25";
  setAiClient({
    models: {
      generateContent: () =>
        new Promise((resolve) =>
          setTimeout(() => resolve({ text: JSON.stringify({ html: "<p>late</p>" }) }), 150)
        ),
    },
  });
  const timeoutRes = await request(app)
    .post(`/api/interview/resume/pdf/${report._id}`)
    .set("Cookie", [`token=${token}`]);
  assert.equal(timeoutRes.status, 504);
});
