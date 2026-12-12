const jwt = require("jsonwebtoken");
const blacklistTokenModel = require("../models/blacklist.model");

async function authMiddleware(req, res, next) {
  const token = req.cookies?.token;

  // Return 401 Unauthorized (not 400) so clients/browsers treat missing credentials as unauthenticated
  if (!token) {
    return res.status(401).json({ message: "Unauthorized: no token provided" });
  }

  try {
    // Keep blacklist lookup inside try/catch so a DB error is caught cleanly instead of causing an unhandled rejection
    const isTokenBlacklisted = await blacklistTokenModel.findOne({ token });
    if (isTokenBlacklisted) {
      return res.status(401).json({ message: "Unauthorized: token has been revoked" });
    }

    const decodedToken = jwt.verify(token, process.env.JWT_SECRET);
    req.user = decodedToken;
    next();
  } catch (error) {
    if (
      error.name === "JsonWebTokenError" ||
      error.name === "TokenExpiredError" ||
      error.name === "NotBeforeError"
    ) {
      return res.status(401).json({ message: "Unauthorized: invalid or expired token" });
    }
    console.error("authMiddleware error:", error.message);
    return res.status(500).json({ message: "Internal server error" });
  }
}

module.exports = authMiddleware;