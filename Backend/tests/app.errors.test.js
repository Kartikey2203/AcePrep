const test = require("node:test");
const assert = require("node:assert/strict");
const mongoose = require("mongoose");
const app = require("../src/app");
const { validateRequiredEnv } = require("../src/config/env");

test("app global error handler returns 403 on disallowed CORS origin and 400 on malformed JSON", async () => {
  const prevCors = process.env.CORS_ORIGINS;
  process.env.CORS_ORIGINS = "https://app.aceprep.dev";

  const server = app.listen(0);
  try {
    const port = server.address().port;
    const url = `http://127.0.0.1:${port}/api/auth/login`;

    // 1. Disallowed CORS origin -> 403
    const corsRes = await fetch(url, {
      method: "POST",
      headers: {
        Origin: "https://localhost.attacker.com",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ email: "a@b.com", password: "123" }),
    });
    assert.equal(corsRes.status, 403);
    const corsJson = await corsRes.json();
    assert.equal(corsJson.success, false);
    assert.equal(corsJson.message, "CORS not allowed");

    // 2. Malformed JSON -> 400
    const jsonRes = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{bad json",
    });
    assert.equal(jsonRes.status, 400);
    const badJson = await jsonRes.json();
    assert.equal(badJson.success, false);
    assert.equal(badJson.message, "Invalid JSON payload");
  } finally {
    server.close();
    if (prevCors === undefined) delete process.env.CORS_ORIGINS;
    else process.env.CORS_ORIGINS = prevCors;
  }
});

test("trust proxy defaults to false and parseTrustProxy parses env values", () => {
  assert.equal(app.get("trust proxy"), false);
  assert.equal(app.parseTrustProxy(undefined), false);
  assert.equal(app.parseTrustProxy("false"), false);
  assert.equal(app.parseTrustProxy("0"), false);
  assert.equal(app.parseTrustProxy("true"), true);
  assert.equal(app.parseTrustProxy("1"), 1);
  assert.equal(app.parseTrustProxy("loopback"), "loopback");
});

test("validateRequiredEnv throws when required variables are missing and passes when set", () => {
  assert.throws(
    () => validateRequiredEnv({ MONGO_URI: "mongodb://localhost/test" }),
    /Missing required environment variable\(s\): JWT_SECRET, GOOGLE_GENAI_API_KEY/
  );

  assert.doesNotThrow(() =>
    validateRequiredEnv({
      MONGO_URI: "mongodb://localhost/test",
      JWT_SECRET: "secret",
      GOOGLE_GENAI_API_KEY: "key",
    })
  );
});

test("GET /health reports 503 degraded when DB is disconnected and 200 ok when connected", async () => {
  const originalDescriptor = Object.getOwnPropertyDescriptor(
    mongoose.connection,
    "readyState"
  );

  const server = app.listen(0);
  try {
    const port = server.address().port;
    const url = `http://127.0.0.1:${port}/health`;

    // Disconnected (readyState 0) -> 503 degraded
    Object.defineProperty(mongoose.connection, "readyState", {
      configurable: true,
      get: () => 0,
    });
    const downRes = await fetch(url);
    assert.equal(downRes.status, 503);
    const downBody = await downRes.json();
    assert.equal(downBody.status, "degraded");
    assert.equal(downBody.database.ready, false);
    assert.equal(downBody.database.state, "disconnected");

    // Connected (readyState 1) -> 200 ok
    Object.defineProperty(mongoose.connection, "readyState", {
      configurable: true,
      get: () => 1,
    });
    const upRes = await fetch(url);
    assert.equal(upRes.status, 200);
    const upBody = await upRes.json();
    assert.equal(upBody.status, "ok");
    assert.equal(upBody.database.ready, true);
    assert.equal(upBody.database.state, "connected");
  } finally {
    server.close();
    if (originalDescriptor) {
      Object.defineProperty(mongoose.connection, "readyState", originalDescriptor);
    }
  }
});
