const express = require("express");
const cookieParser = require("cookie-parser");
const cors = require("cors");
const multer = require("multer");
const mongoose = require("mongoose");

const app = express();

const DB_READY_STATES = {
    0: "disconnected",
    1: "connected",
    2: "connecting",
    3: "disconnecting",
};

function parseTrustProxy(value) {
    // Default to off (false) so clients cannot spoof X-Forwarded-For headers when not behind a reverse proxy.
    // Enable via TRUST_PROXY (e.g., "1", "true", or "loopback") only when deployed behind a trusted proxy.
    if (!value || value === "false" || value === "0") return false;
    if (value === "true") return true;
    const asNumber = Number(value);
    if (Number.isInteger(asNumber) && asNumber > 0) return asNumber;
    return value;
}

app.set("trust proxy", parseTrustProxy(process.env.TRUST_PROXY));

app.use(express.json());
app.use(cookieParser());

function getAllowedOrigins() {
    // Build an exact CORS origin allowlist from CORS_ORIGINS (comma-separated) instead of substring matching
    // like origin.includes('localhost'), which can be bypassed by domains such as https://localhost.attacker.com.
    const rawCorsOrigins = process.env.CORS_ORIGINS;
    const defaultDevOrigins = process.env.NODE_ENV === "production"
        ? []
        : ["http://localhost:5173", "http://127.0.0.1:5173"];

    return new Set(
        (rawCorsOrigins ? rawCorsOrigins.split(",") : defaultDevOrigins)
            .map((origin) => origin.trim().replace(/\/+$/, ""))
            .filter(Boolean)
    );
}

app.use(cors({
    origin: function (origin, callback) {
        // Allow requests with no Origin header (e.g., curl, server-to-server, mobile apps)
        if (!origin) return callback(null, true);

        const normalizedOrigin = origin.replace(/\/+$/, "");
        if (getAllowedOrigins().has(normalizedOrigin)) {
            return callback(null, true);
        }

        const corsError = new Error("CORS not allowed");
        corsError.status = 403;
        callback(corsError);
    },
    credentials: true
}));

// Readiness endpoint for Docker and load balancers — returns 200 only when MongoDB is connected
app.get("/health", (_req, res) => {
    const readyState = mongoose.connection.readyState;
    const dbConnected = readyState === 1;
    return res.status(dbConnected ? 200 : 503).json({
        status: dbConnected ? "ok" : "degraded",
        uptimeSeconds: Math.floor(process.uptime()),
        timestamp: new Date().toISOString(),
        database: {
            ready: dbConnected,
            state: DB_READY_STATES[readyState] || "unknown",
        },
    });
});

// Require all routes here
const authRoutes = require("./routes/auth.routes");
const interviewRoutes = require("./routes/interview.routes");

// Mount all routes here
app.use("/api/auth", authRoutes);
app.use("/api/interview", interviewRoutes);

// Global error handler — maps CORS, malformed JSON, and upload failures to proper 4xx codes
// and hides unexpected internal error details in production.
app.use((err, _req, res, _next) => {
    if (err?.message === "CORS not allowed") {
        return res.status(403).json({ success: false, message: "CORS not allowed" });
    }

    if (err instanceof SyntaxError && err.status === 400 && "body" in err) {
        return res.status(400).json({ success: false, message: "Invalid JSON payload" });
    }

    if (err instanceof multer.MulterError) {
        const status = err.code === "LIMIT_FILE_SIZE" ? 413 : 400;
        return res.status(status).json({ success: false, message: err.message });
    }

    if (err?.status && err.status >= 400 && err.status < 500) {
        return res.status(err.status).json({ success: false, message: err.message });
    }

    console.error("Unhandled Express error:", err?.message || err);
    const isProduction = process.env.NODE_ENV === "production";
    return res.status(err?.status || 500).json({
        success: false,
        message: isProduction ? "Internal server error" : (err?.message || "Internal server error"),
    });
});

app.parseTrustProxy = parseTrustProxy;
module.exports = app;
