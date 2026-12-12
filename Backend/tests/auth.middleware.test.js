const test = require("node:test");
const assert = require("node:assert/strict");
const jwt = require("jsonwebtoken");
const bcrypt = require("bcrypt");
const app = require("../src/app");
const userModel = require("../src/models/user.model");
const blacklistTokenModel = require("../src/models/blacklist.model");

test("authMiddleware returns 401 for missing/invalid tokens and rejects blacklisted token after logout", async (t) => {
  const prevSecret = process.env.JWT_SECRET;
  const prevDisableLimit = process.env.DISABLE_RATE_LIMIT;
  process.env.JWT_SECRET = "test-jwt-secret-step9";
  process.env.DISABLE_RATE_LIMIT = "true";

  const passwordHash = await bcrypt.hash("secret123", 10);
  const fakeUser = {
    _id: "507f1f77bcf86cd799439011",
    username: "alice",
    email: "alice@example.com",
    password: passwordHash,
  };
  const revokedTokens = new Set();

  t.mock.method(userModel, "findOne", async () => fakeUser);
  t.mock.method(userModel, "findById", async (id) => (id === fakeUser._id ? fakeUser : null));
  t.mock.method(blacklistTokenModel, "findOne", async ({ token }) =>
    revokedTokens.has(token) ? { token } : null
  );
  t.mock.method(blacklistTokenModel, "create", async ({ token }) => {
    revokedTokens.add(token);
    return { token };
  });

  const server = app.listen(0);
  try {
    const port = server.address().port;
    const base = `http://127.0.0.1:${port}/api/auth`;

    // 1. Missing token -> 401
    const noTokenRes = await fetch(`${base}/get-me`);
    assert.equal(noTokenRes.status, 401);

    // 2. Invalid token -> 401
    const badTokenRes = await fetch(`${base}/get-me`, {
      headers: { Cookie: "token=not-a-valid-jwt" },
    });
    assert.equal(badTokenRes.status, 401);

    // 3. Login -> receives cookie with 1d Max-Age matching JWT expiry
    const loginRes = await fetch(`${base}/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: "alice@example.com", password: "secret123" }),
    });
    assert.equal(loginRes.status, 200);
    const setCookie = loginRes.headers.get("set-cookie");
    assert.ok(setCookie, "Expected Set-Cookie header on login");
    assert.match(setCookie, /Max-Age=86400/i);

    const tokenMatch = setCookie.match(/token=([^;]+)/);
    assert.ok(tokenMatch, "Expected token cookie value");
    const cookieHeader = `token=${tokenMatch[1]}`;

    // Verify JWT inside cookie has ~1d expiry
    const decoded = jwt.verify(tokenMatch[1], process.env.JWT_SECRET);
    assert.equal(decoded.exp - decoded.iat, 86400);

    // 4. Authenticated request works before logout
    const meBefore = await fetch(`${base}/get-me`, {
      headers: { Cookie: cookieHeader },
    });
    assert.equal(meBefore.status, 200);

    // 5. Logout blacklists token
    const logoutRes = await fetch(`${base}/logout`, {
      method: "POST",
      headers: { Cookie: cookieHeader },
    });
    assert.equal(logoutRes.status, 200);

    // 6. Reusing the logged-out (blacklisted) token returns 401
    const meAfter = await fetch(`${base}/get-me`, {
      headers: { Cookie: cookieHeader },
    });
    assert.equal(meAfter.status, 401);
  } finally {
    server.close();
    if (prevSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = prevSecret;
    if (prevDisableLimit === undefined) delete process.env.DISABLE_RATE_LIMIT;
    else process.env.DISABLE_RATE_LIMIT = prevDisableLimit;
  }
});
