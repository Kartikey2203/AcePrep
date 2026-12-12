const test = require("node:test");
const assert = require("node:assert/strict");
const {
  generateInterviewReport,
  generateResumePDF,
  callWithRetry,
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
  delete process.env.GEMINI_MODEL;
  delete process.env.GEMINI_TIMEOUT_MS;
  delete process.env.AI_REQUEST_DEADLINE_MS;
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

test("generateInterviewReport uses GEMINI_MODEL env var and passes timeout + abortSignal", async () => {
  process.env.GEMINI_MODEL = "gemini-2.5-flash";
  process.env.GEMINI_TIMEOUT_MS = "1500";

  let capturedParams = null;
  setAiClient({
    models: {
      generateContent: async (params) => {
        capturedParams = params;
        return { text: JSON.stringify(validReportPayload) };
      },
    },
  });

  await generateInterviewReport({
    resume: "Resume",
    selfDescription: "Backend",
    jobDescription: "Engineer",
  });

  assert.equal(capturedParams.model, "gemini-2.5-flash");
  assert.equal(capturedParams.config.httpOptions.timeout, 1500);
  assert.ok(capturedParams.config.abortSignal instanceof AbortSignal);
});

test("generateInterviewReport aborts and throws 504 when Gemini exceeds GEMINI_TIMEOUT_MS", async () => {
  process.env.GEMINI_TIMEOUT_MS = "30";
  let signalAborted = false;

  setAiClient({
    models: {
      generateContent: ({ config }) =>
        new Promise((resolve) => {
          config.abortSignal.addEventListener("abort", () => {
            signalAborted = true;
          });
          setTimeout(() => resolve({ text: JSON.stringify(validReportPayload) }), 200);
        }),
    },
  });

  await assert.rejects(
    () =>
      generateInterviewReport({
        resume: "Resume",
        selfDescription: "Backend",
        jobDescription: "Engineer",
      }),
    (err) => {
      assert.equal(err.status, 504);
      assert.match(err.message, /timed out/i);
      return true;
    }
  );
  assert.equal(signalAborted, true);
});

test("callWithRetry fails fast instead of sleeping 20s when retry-after exceeds wait budget", async () => {
  let attempts = 0;
  const startedAt = Date.now();

  await assert.rejects(
    () =>
      callWithRetry(
        async () => {
          attempts += 1;
          const err = new Error("429 RESOURCE_EXHAUSTED. Please retry in 20s");
          err.status = 429;
          throw err;
        },
        { retries: 3, maxTotalWaitMs: 200, baseDelayMs: 50 }
      ),
    /429/
  );

  const elapsedMs = Date.now() - startedAt;
  assert.equal(attempts, 1);
  assert.ok(elapsedMs < 200, `Expected fast failure under 200ms, got ${elapsedMs}ms`);
});

test("AI_REQUEST_DEADLINE_MS cancels remaining validation retries once the overall request deadline expires", async () => {
  process.env.AI_REQUEST_DEADLINE_MS = "60";
  process.env.GEMINI_TIMEOUT_MS = "500";
  let calls = 0;

  setAiClient({
    models: {
      generateContent: () =>
        new Promise((resolve) => {
          calls += 1;
          setTimeout(() => resolve({ text: "{invalid json" }), 40);
        }),
    },
  });

  await assert.rejects(
    () =>
      generateInterviewReport({
        resume: "Resume",
        selfDescription: "Backend",
        jobDescription: "Engineer",
      }),
    (err) => {
      assert.equal(err.status, 504);
      assert.match(err.message, /deadline|timed out/i);
      return true;
    }
  );

  assert.ok(calls < 3, `Expected overall deadline to cancel remaining retries, got ${calls} calls`);
});

test("AI_REQUEST_DEADLINE_MS cancels remaining retries for PDF generation before launching Puppeteer", async () => {
  process.env.AI_REQUEST_DEADLINE_MS = "50";
  process.env.GEMINI_TIMEOUT_MS = "500";
  let calls = 0;

  setAiClient({
    models: {
      generateContent: () =>
        new Promise((resolve) => {
          calls += 1;
          setTimeout(() => resolve({ text: JSON.stringify({ html: "" }) }), 35);
        }),
    },
  });

  await assert.rejects(
    () =>
      generateResumePDF("Resume", "Self", "Job", {
        username: "jane",
        email: "jane@example.com",
      }),
    (err) => {
      assert.equal(err.status, 504);
      assert.match(err.message, /deadline|timed out/i);
      return true;
    }
  );

  assert.ok(calls < 3, `Expected overall deadline to cancel remaining PDF retries, got ${calls} calls`);
});
