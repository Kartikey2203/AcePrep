const test = require("node:test");
const assert = require("node:assert/strict");
const express = require("express");
const { createRateLimiter } = require("../src/middlewares/rateLimit.middleware");

test("createRateLimiter enforces limit and returns 429 JSON response", async () => {
  const prevDisable = process.env.DISABLE_RATE_LIMIT;
  delete process.env.DISABLE_RATE_LIMIT;

  const app = express();
  app.use(
    "/limited",
    createRateLimiter({
      windowMs: 60 * 1000,
      limit: 2,
      message: "Rate limit exceeded",
    })
  );
  app.get("/limited", (_req, res) => res.status(200).json({ ok: true }));

  const server = app.listen(0);
  try {
    const port = server.address().port;
    const url = `http://127.0.0.1:${port}/limited`;

    const r1 = await fetch(url);
    const r2 = await fetch(url);
    const r3 = await fetch(url);

    assert.equal(r1.status, 200);
    assert.equal(r2.status, 200);
    assert.equal(r3.status, 429);
    const body = await r3.json();
    assert.equal(body.success, false);
    assert.equal(body.message, "Rate limit exceeded");
  } finally {
    server.close();
    if (prevDisable !== undefined) {
      process.env.DISABLE_RATE_LIMIT = prevDisable;
    }
  }
});
