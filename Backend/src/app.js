const express = require("express");
const app = express()
const cookieParser=require("cookie-parser")
const cors = require("cors");

app.use(express.json());
app.use(cookieParser())

// Build an exact CORS origin allowlist from CORS_ORIGINS (comma-separated) instead of substring matching
// like origin.includes('localhost'), which can be bypassed by domains such as https://localhost.attacker.com.
const rawCorsOrigins = process.env.CORS_ORIGINS;
const defaultDevOrigins = process.env.NODE_ENV === "production"
    ? []
    : ["http://localhost:5173", "http://127.0.0.1:5173"];

const allowedOrigins = new Set(
    (rawCorsOrigins ? rawCorsOrigins.split(",") : defaultDevOrigins)
        .map((origin) => origin.trim().replace(/\/+$/, ""))
        .filter(Boolean)
);

app.use(cors({
    origin: function (origin, callback) {
        // Allow requests with no Origin header (e.g., curl, server-to-server, mobile apps)
        if (!origin) return callback(null, true);

        const normalizedOrigin = origin.replace(/\/+$/, "");
        if (allowedOrigins.has(normalizedOrigin)) {
            return callback(null, true);
        }

        callback(new Error("CORS not allowed"));
    },
    credentials: true
}));

//  reuire all routes here
const authRoutes=require("./routes/auth.routes")
const interviewRoutes=require("./routes/interview.routes")

//  use all routes here
app.use("/api/auth",authRoutes)
app.use("/api/interview",interviewRoutes)


module.exports = app;
