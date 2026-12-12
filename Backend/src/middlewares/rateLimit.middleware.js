const { rateLimit } = require("express-rate-limit");

function createRateLimiter({ windowMs, limit, message }) {
  return rateLimit({
    windowMs,
    limit,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    // Skip only when explicitly opted out for non-rate-limit integration tests; active by default in dev/prod
    skip: () => process.env.DISABLE_RATE_LIMIT === "true",
    message: {
      success: false,
      message,
    },
  });
}

// Protect login/register from credential stuffing and account enumeration bursts
const authLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  limit: Number(process.env.RATE_LIMIT_AUTH_MAX) || 20,
  message: "Too many authentication attempts. Please try again later.",
});

// Protect Gemini interview report quota from abuse and runaway client retries
const reportGenerationLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  limit: Number(process.env.RATE_LIMIT_REPORT_MAX) || 10,
  message: "Too many report generation requests. Please try again later.",
});

// Protect CPU/RAM-heavy Puppeteer + Gemini PDF generation from concurrent exhaustion
const pdfGenerationLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  limit: Number(process.env.RATE_LIMIT_PDF_MAX) || 10,
  message: "Too many PDF generation requests. Please try again later.",
});

module.exports = {
  createRateLimiter,
  authLimiter,
  reportGenerationLimiter,
  pdfGenerationLimiter,
};
