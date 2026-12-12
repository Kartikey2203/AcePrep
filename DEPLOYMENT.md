# AcePrep Production Deployment Checklist (Free Host + MongoDB Atlas)

Use this checklist when deploying AcePrep to a free container/Node host (e.g., Render, Fly.io, Railway) paired with MongoDB Atlas and a static frontend host (e.g., Vercel, Netlify).

---

## 1. MongoDB Atlas Setup
- [ ] Create a free **M0** cluster in MongoDB Atlas.
- [ ] Create a dedicated database user with read/write access only to the AcePrep database (avoid using an Atlas admin account).
- [ ] Configure **Network Access**: whitelist your backend host's outbound IPs (or `0.0.0.0/0` only if your free-tier PaaS uses dynamic egress IPs, relying on strong credentials and TLS).
- [ ] Copy the SRV connection string (`mongodb+srv://...`) into `MONGO_URI` with the database name included.

---

## 2. Backend Deployment (`Backend/Dockerfile`)
- [ ] Deploy the `Backend/` directory using `Backend/Dockerfile` so system Chromium (`PUPPETEER_EXECUTABLE_PATH=/usr/bin/chromium`) and `dumb-init` are available for Puppeteer PDF rendering.
- [ ] Set all required environment variables on the host:
  - `NODE_ENV=production` *(enables `Secure` JWT cookies and hides internal 500 error details)*
  - `MONGO_URI=<atlas-srv-uri>`
  - `JWT_SECRET=<random-64-char-secret>`
  - `GOOGLE_GENAI_API_KEY=<gemini-api-key>`
  - `CORS_ORIGINS=https://<your-frontend-domain>` *(exact origin, no trailing slash)*
  - `TRUST_PROXY=1` *(required behind Render/Railway/Cloudflare proxies so `express-rate-limit` reads client IPs accurately)*
  - `PORT=3000` *(or let the platform inject `PORT`)*
  - `GEMINI_MODEL=gemini-3-flash-preview`
  - `GEMINI_TIMEOUT_MS=30000`
  - `PUPPETEER_TIMEOUT_MS=20000`
  - `AI_REQUEST_DEADLINE_MS=60000` *(ensure this is lower than your host's HTTP gateway timeout—e.g., set `50000` if your host cuts off requests at `60s`)*
- [ ] Set the platform health check path to `GET /health` (expects HTTP `200` once Atlas is connected).
- [ ] Watch free-tier RAM (typically 512 MB): headless Chromium spikes memory during PDF rendering, so keep `RATE_LIMIT_PDF_MAX` conservative (default `10` per 15 min) and monitor for OOM restarts.

---

## 3. Frontend Build & API URL Configuration
In the current codebase, `Frontend/vite.config.js` proxies `/api` to `http://localhost:3000` **only in Vite dev mode**, while `Frontend/src/features/auth/services/auth.api.js` (`baseURL: "/api/auth"`) and `Frontend/src/features/interview/services/interview.api.js` (`baseURL: "/api"`) make relative requests.

Choose **one** of these production routing options before deploying `Frontend/` (`npm run build` → `Frontend/dist`):

- **Option A — Recommended (Same-Origin Reverse Proxy / Platform Rewrites)**:
  - Host the built SPA on Vercel/Netlify (or behind Nginx/Cloudflare) and add a rewrite rule forwarding `/api/*` → `https://<your-backend-host>/api/*`.
  - Add a SPA fallback rewrite so client routes (`/login`, `/register`, `/interview/:interviewId`) serve `/index.html`.
  - Why this is preferred: keeps API requests same-origin so `httpOnly` + `sameSite: 'lax'` cookies work reliably without third-party cookie restrictions.

- **Option B — Separate Frontend & Backend Domains**:
  - Update `auth.api.js` and `interview.api.js` to prepend `import.meta.env.VITE_API_URL` (e.g., `VITE_API_URL=https://<your-backend-host>`) at build time.
  - Set `CORS_ORIGINS=https://<your-frontend-domain>` on the backend.
  - Update cookie `sameSite` in `Backend/src/controllers/auth.controller.js` from `'lax'` to `'none'` (with `secure: true` over HTTPS), noting that browsers with strict third-party cookie blocking (e.g., Safari ITP / Incognito) may still reject cross-site cookies.

---

## 4. Post-Deploy Smoke Checks
- [ ] `GET https://<backend>/health` returns `200` with `"status": "ok"` and `"database": { "ready": true }`.
- [ ] Disallowed `Origin` header to an API endpoint returns `403` (`CORS not allowed`).
- [ ] Register / Login sets an `HttpOnly; Secure` cookie, and `POST /api/auth/logout` invalidates subsequent requests (`401`).
- [ ] Uploading a non-PDF file returns `400`; uploading a valid PDF generates a report (`201`) and downloads a rendered PDF (`200`, `application/pdf`).
