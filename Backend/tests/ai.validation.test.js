const test = require("node:test");
const assert = require("node:assert/strict");
const {
  generateInterviewReport,
  generateResumePDF,
  setAiClient,
  resetAiClient,
} = require("../services/ai.service");
const {
  registerSchema,
  loginSchema,
  generateReportBodySchema,
} = require("../src/validators/schemas");

const validReportPayload = {
  title: "Senior Backend Engineer",
  matchScore: 84,
  atsScore: 78,
  technicalQuestions: [
    {
      question: "How does the Node.js event loop handle microtasks vs macrotasks?",
      intention: "Assess async runtime understanding.",
      answer: "Explain nextTick, Promise microtask queue, and libuv phases.",
    },
  ],
  behavioralQuestions: [
    {
      question: "Describe a production outage you resolved.",
      intention: "Evaluate incident ownership and STAR structure.",
      answer: "Cover situation, root cause analysis, mitigation, and prevention.",
    },
  ],
  skillGaps: [{ skill: "Kubernetes", severity: "medium" }],
  preparationPlan: [
    {
      day: 1,
      focus: "Node.js & Express internals",
      tasks: ["Review event loop", "Practice REST error handling"],
    },
  ],
};

test.afterEach(() => {
  resetAiClient();
});

test("generateInterviewReport retries when mocked Gemini returns invalid JSON once then valid JSON", async () => {
  let calls = 0;
  setAiClient({
    models: {
      generateContent: async () => {
        calls += 1;
        if (calls === 1) {
          return { text: "{ this is not valid json" };
        }
        return { text: JSON.stringify(validReportPayload) };
      },
    },
  });

  const report = await generateInterviewReport({
    resume: "4 years Node.js and MongoDB",
    selfDescription: "Backend engineer",
    jobDescription: "Senior Backend Engineer",
  });

  assert.equal(calls, 2);
  assert.equal(report.title, "Senior Backend Engineer");
  assert.equal(report.matchScore, 84);
});

test("generateInterviewReport fails with 502 after 2 retries on schema-invalid AI output", async () => {
  let calls = 0;
  setAiClient({
    models: {
      generateContent: async () => {
        calls += 1;
        return { text: JSON.stringify({ title: "Incomplete" }) };
      },
    },
  });

  await assert.rejects(
    () =>
      generateInterviewReport({
        resume: "Resume text",
        selfDescription: "Backend engineer",
        jobDescription: "Senior Backend Engineer",
      }),
    (err) => {
      assert.equal(err.status, 502);
      assert.match(err.message, /Invalid AI response for interviewReport after 3 attempts/);
      return true;
    }
  );

  assert.equal(calls, 3);
});

test("generateResumePDF retries on invalid JSON/empty html and rejects after 3 invalid attempts", async () => {
  let calls = 0;
  setAiClient({
    models: {
      generateContent: async () => {
        calls += 1;
        return { text: JSON.stringify({ html: "" }) };
      },
    },
  });

  await assert.rejects(
    () =>
      generateResumePDF("Resume", "Self", "Job", {
        username: "jane",
        email: "jane@example.com",
      }),
    (err) => {
      assert.equal(err.status, 502);
      assert.match(err.message, /Invalid AI response for resumePdf after 3 attempts/);
      return true;
    }
  );

  assert.equal(calls, 3);
});

test("request body Zod schemas validate auth and report payloads", () => {
  assert.equal(
    registerSchema.safeParse({
      username: "alice",
      email: "alice@example.com",
      password: "password123",
    }).success,
    true
  );

  assert.equal(
    registerSchema.safeParse({
      username: "al",
      email: "not-an-email",
      password: "123",
    }).success,
    false
  );

  assert.equal(
    loginSchema.safeParse({ email: "alice@example.com", password: "pw" }).success,
    true
  );
  assert.equal(loginSchema.safeParse({ password: "pw" }).success, false);

  assert.equal(
    generateReportBodySchema.safeParse({
      selfDescription: "Backend developer",
      jobDescription: "Node.js Engineer",
    }).success,
    true
  );
  assert.equal(
    generateReportBodySchema.safeParse({
      selfDescription: "",
      jobDescription: "Node.js Engineer",
    }).success,
    false
  );
});
