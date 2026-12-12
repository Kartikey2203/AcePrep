# AcePrep

**AcePrep** is an AI-powered interview preparation and resume rewriting platform built with React, Node.js, Express 5, MongoDB, Puppeteer, and the Google Gemini API (`@google/genai`). Users upload a PDF resume, provide a self-description and target job description, and receive a structured interview preparation report (match score, ATS score, technical & behavioral questions, skill gaps, and a 7-day plan) plus an ATS-friendly rewritten PDF resume.

---

## System Architecture

```mermaid
flowchart LR
    Browser["User Browser"]
    FE["React 19 + Vite SPA\n(/api dev proxy)"]
    API["Express 5 API\n(CORS Allowlist, Rate Limit, Global Error Handler)"]
    Auth["Auth Middleware\n(HTTP-only JWT + Blacklist Lookup)"]
    Upload["Multer Memory Storage\n(PDF-only, max 4 MB) + pdf-parse"]
    AI["ai.service.js\n(Zod Output Validation, Timeouts, 60s Deadline)"]
    Gemini["Google Gemini API\n(@google/genai)"]
    Purify["DOMPurify + jsdom\n(HTML Sanitizer)"]
    Chromium["Puppeteer Chromium\n(JS Off, Network Blocked, try/finally)"]
    DB[("MongoDB\n(User, InterviewReport, BlacklistToken)")]

    Browser -->|HTTP| FE
    FE -->|"/api/* (cookies)"| API
    API -->|"/health"| DB
    API --> Auth
    Auth --> DB
    Auth --> Upload
    Upload -->|Text or PDF bytes| AI
    AI -->|generateContent| Gemini
    Gemini -->|Validated JSON| AI
    AI -->|Save/Read Reports| DB
    AI -->|HTML| Purify
    Purify -->|Sanitized HTML| Chromium
    Chromium -->|PDF Buffer| API
```

### Key Hardening Controls
- **Auth & Authorization**: Passwords hashed with `bcrypt` (10 rounds); JWTs stored in `httpOnly`, `sameSite: 'lax'` cookies (`1h` on register, `1d` on login with matching `maxAge`); logout blacklists tokens in `BlacklistToken` with a `token` index and 24-hour TTL index; report reads and PDF generation are scoped by `user: req.user.id` and return `404` for unauthorized IDs.
- **Input & AI Output Validation**: Request bodies (`register`, `login`, report inputs) and Gemini JSON responses are validated with `zod` (`Backend/src/validators/schemas.js`), retrying invalid AI output up to 2 times within an overall `AI_REQUEST_DEADLINE_MS` (default `60000` ms) and per-call `GEMINI_TIMEOUT_MS` (default `30000` ms).
- **PDF Rendering Sandbox**: LLM-generated HTML is sanitized on the server via `DOMPurify` + `jsdom` (preserving `<style>` and inline CSS while stripping `<script>`, `<iframe>`, `<link>`, and `on*` handlers), rendered in Puppeteer with `setJavaScriptEnabled(false)`, all subresource network/file requests aborted, and `browser.close()` guaranteed in `try/finally`.
- **Edge & Error Handling**: Exact `CORS_ORIGINS` allowlist (`403` on mismatch), `express-rate-limit` on `/register`, `/login`, `POST /api/interview/`, and `POST /api/interview/resume/pdf/:interviewReportId`, configurable `TRUST_PROXY` (default `false`), startup env validation (`Backend/src/config/env.js`), `GET /health` DB readiness probe, and a global JSON error handler.

---

## Tech Stack

| Layer | Technology |
|---|---|
| Frontend | React 19, React Router 7, Axios, Sass, Vite 8 |
| Backend | Node.js, Express 5, Multer 2, `pdf-parse`, Zod 4 |
| Database | MongoDB, Mongoose 9 |
| Security | `bcrypt`, `jsonwebtoken`, `express-rate-limit`, `dompurify` + `jsdom` |
| AI & PDF | `@google/genai`, Puppeteer (Chromium) |
| Testing | `node --test`, `supertest` |

---

## Setup & Running Locally

### Prerequisites
- **Node.js** 22+
- **MongoDB** (local on `27017` or MongoDB Atlas)
- **Google Gemini API Key** from Google AI Studio

### 1. Configure Environment Variables
Copy `Backend/.env.example` to `Backend/.env` and fill in your secrets:

| Variable | Required | Default | Purpose |
|---|---|---|---|
| `MONGO_URI` | Yes | — | MongoDB connection string |
| `JWT_SECRET` | Yes | — | Secret key used to sign/verify JWTs |
| `GOOGLE_GENAI_API_KEY` | Yes | — | Gemini API key |
| `PORT` | No | `3000` | Express server port |
| `NODE_ENV` | No | `development` | Enables `Secure` cookies and production error redaction when `production` |
| `GEMINI_MODEL` | No | `gemini-3-flash-preview` | Gemini model ID |
| `GEMINI_TIMEOUT_MS` | No | `30000` | Per-call Gemini timeout (ms) |
| `PUPPETEER_TIMEOUT_MS` | No | `20000` | Puppeteer launch/render/PDF timeout (ms) |
| `AI_REQUEST_DEADLINE_MS` | No | `60000` | Overall per-request deadline across retries (ms) |
| `CORS_ORIGINS` | No | `http://localhost:5173` (dev) | Comma-separated exact allowed browser origins |
| `TRUST_PROXY` | No | `false` | Express `trust proxy` setting (`false`, `true`, `1`, `loopback`, etc.) |
| `RATE_LIMIT_AUTH_MAX` | No | `20` | Max `/register` & `/login` requests per 15 min per IP |
| `RATE_LIMIT_REPORT_MAX` | No | `10` | Max report generations per 15 min per IP |
| `RATE_LIMIT_PDF_MAX` | No | `10` | Max PDF generations per 15 min per IP |

### 2. Run with Node.js (Dev)
```bash
# Terminal 1 — Backend
cd Backend
npm install
npm run dev

# Terminal 2 — Frontend
cd Frontend
npm install
npm run dev
```
Open `http://localhost:5173`. Vite proxies `/api/*` to `http://localhost:3000`.

### 3. Run with Docker Compose (Backend + MongoDB)
```bash
# Set required secrets in your shell or a root .env file:
# JWT_SECRET=... GOOGLE_GENAI_API_KEY=...
docker compose up --build
```
Verify readiness: `curl http://localhost:3000/health` (returns `200` with `status: "ok"` once MongoDB is connected, `503` if disconnected).

---

## Running Tests

```bash
# Backend unit & supertest integration suite (22 tests)
npm test --prefix Backend

# Frontend production build check
npm run build --prefix Frontend
```

---

## Known Limitations

- **Synchronous AI & PDF Execution**: Report generation and Puppeteer PDF rendering run synchronously inside the HTTP request-response cycle (no Redis/BullMQ background queue or async job polling). Requests exceeding `AI_REQUEST_DEADLINE_MS` (`60s`) fail with `504`.
- **Mocked Automated Tests**: All 22 automated backend tests use mocked Gemini clients (`setAiClient`) and in-memory stubbed Mongoose models (`node:test` mocks) rather than a live MongoDB or live Gemini API call.
- **In-Memory Rate Limiting**: `express-rate-limit` uses the default per-process `MemoryStore`, so limits are not shared across multiple horizontal backend replicas without adding a shared Redis store.
- **PDF-Only Uploads**: Only `.pdf` (`application/pdf`) files up to 4 MB are accepted; `.doc` and `.docx` files are rejected at upload time.
- **Auth Session Scope**: Single-factor auth with no email verification, password reset, or refresh-token rotation (`1h` register / `1d` login cookie expiry).
- **Frontend Production API Routing**: `Frontend/src/features/*/services/*.api.js` currently use relative `/api` URLs backed by Vite's dev proxy; cross-origin production deployments require a reverse proxy or updating Axios `baseURL` to use an environment variable (see `DEPLOYMENT.md`).
