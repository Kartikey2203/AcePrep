const REQUIRED_ENV_VARS = ["MONGO_URI", "JWT_SECRET", "GOOGLE_GENAI_API_KEY"];

/**
 * Validates required configuration at process boot so missing secrets fail fast
 * instead of surfacing as confusing 500 errors on the first user request.
 */
function validateRequiredEnv(env = process.env) {
  const missing = REQUIRED_ENV_VARS.filter(
    (key) => typeof env[key] !== "string" || env[key].trim() === ""
  );

  if (missing.length > 0) {
    throw new Error(`Missing required environment variable(s): ${missing.join(", ")}`);
  }
}

module.exports = {
  REQUIRED_ENV_VARS,
  validateRequiredEnv,
};
