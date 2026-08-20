# AcePrep

**AcePrep** is an AI-powered interview preparation platform that analyzes your resume against a job description and generates a personalized preparation report — including tailored technical and behavioral questions, skill gap analysis, a day-by-day study roadmap, and an AI-generated ATS-optimized resume PDF.

---

## 🚀 Features

- **AI Interview Report Generation** — Upload a resume (PDF/DOC/DOCX) and paste a job description; Gemini AI generates a full preparation report
- **Technical Question Bank** — 5+ role-specific technical questions with interviewer intent and suggested answers
- **Behavioral Question Bank** — STAR-method behavioral questions with structured answer guidance
- **Match Score** — A 0–100% match score comparing the candidate's profile to the job requirements
- **ATS Score** — Resume ATS friendliness score (0–100)
- **Skill Gap Analysis** — Identifies missing skills categorized by severity (high / medium / low)
- **7-Day Preparation Roadmap** — AI-generated day-by-day study plan with tasks
- **AI Resume PDF Generation** — Generates an ATS-optimized, human-sounding resume PDF via Puppeteer
- **User Authentication** — JWT-based registration, login, and logout with cookie-based token delivery
- **Report History** — View all previously generated reports per authenticated user
- **Protected Routes** — All interview features are accessible only to authenticated users

---

## 🏗️ Tech Stack

| Layer          | Technology                                                  |
|----------------|-------------------------------------------------------------|
| Frontend       | React 19, React Router 7, Axios, SCSS (Sass)                |
| Build Tool     | Vite 8                                                      |
| Backend        | Node.js, Express 5                                          |
| Database       | MongoDB, Mongoose 9                                         |
| Authentication | JWT (jsonwebtoken), bcrypt, HTTP-only cookies               |
| File Upload    | Multer (memory storage, 4 MB limit)                         |
| PDF Parsing    | pdf-parse                                                   |
| AI / LLM       | Google Gemini (`gemini-3-flash-preview`) via `@google/genai`|
| PDF Generation | Puppeteer (headless Chromium)                               |
| Validation     | Zod                                                         |
| Dev Tools      | Nodemon, ESLint                                             |

---

## 📐 System Architecture

AcePrep follows a classic three-tier architecture: a React SPA frontend, a REST API backend, and a MongoDB database. The backend also acts as an AI orchestration layer, calling Google Gemini for report generation and Puppeteer for PDF rendering.

```mermaid
flowchart LR
    User["👤 User Browser"]
    FE["⚛️ React Frontend\nVite Dev Server"]
    BE["🖥️ Express Backend\nPort 3000"]
    DB["🗄️ MongoDB\nPort 27017"]
    AI["🤖 Google Gemini API"]
    PUP["📄 Puppeteer\nHeadless Chrome"]

    User -->|HTTP| FE
    FE -->|REST API /api| BE
    BE -->|Mongoose| DB
    BE -->|generateContent| AI
    BE -->|page.pdf| PUP
    AI -->|JSON report| BE
    PUP -->|PDF buffer| BE
    BE -->|JSON / PDF| FE
```

**Key design points:**
- The Vite dev server proxies all `/api/*` requests to `localhost:3000`, eliminating CORS issues in development
- File uploads are kept **in memory** (Multer `memoryStorage`) — never written to disk
- JWT tokens are stored in `httpOnly` cookies, making them inaccessible to JavaScript
- Blacklisted tokens on logout are tracked in a separate MongoDB collection

---

## 📂 Project Structure

```
AcePrep/
├── Backend/
│   ├── server.js                  # Entry point — starts Express + DB
│   ├── .env                       # Environment variables
│   ├── services/
│   │   └── ai.service.js          # Gemini AI & Puppeteer PDF logic
│   └── src/
│       ├── app.js                 # Express app, middleware, route mounting
│       ├── config/
│       │   └── database.js        # MongoDB connection with retry
│       ├── controllers/
│       │   ├── auth.controller.js
│       │   └── interview.controller.js
│       ├── middlewares/
│       │   ├── auth.middleware.js  # JWT verification + blacklist check
│       │   └── file.middleware.js  # Multer config
│       ├── models/
│       │   ├── user.model.js
│       │   ├── interviewReport.model.js
│       │   └── blacklist.model.js
│       └── routes/
│           ├── auth.routes.js
│           └── interview.routes.js
│
└── Frontend/
    ├── vite.config.js             # Proxy config: /api → :3000
    └── src/
        ├── app.routes.jsx         # Client-side route definitions
        └── features/
            ├── auth/
            │   ├── auth.context.jsx        # Global auth state (React Context)
            │   ├── hooks/useAuth.js        # Auth actions hook
            │   ├── services/auth.api.js    # Axios calls to /api/auth
            │   └── pages/
            │       ├── login.jsx
            │       └── Register.jsx
            └── interview/
                ├── interview.context.jsx   # Interview state
                ├── hooks/useInterview.js   # Report actions hook
                ├── services/interview.api.js
                └── pages/
                    ├── Home.jsx            # Report generation form
                    └── interview.jsx       # Report viewer (questions, roadmap, scores)
```

---

## 🔄 Application Flow

### Report Generation
1. Authenticated user fills in **Job Description**, uploads **Resume** (PDF/DOC/DOCX), and writes a brief **About You** description
2. Frontend sends a `multipart/form-data` POST to `/api/interview/`
3. `authMiddleware` verifies the JWT from the HTTP-only cookie
4. `file.middleware.js` (Multer) buffers the uploaded file in memory (max 4 MB)
5. `interview.controller.js` parses the PDF using `pdf-parse`; if parsing fails, the raw buffer is forwarded directly to Gemini as `inlineData`
6. `ai.service.js` calls the Gemini API with a structured prompt and forces `responseMimeType: "application/json"` output
7. Gemini returns a JSON report (questions, skill gaps, roadmap, scores) which is saved to MongoDB
8. Frontend navigates to `/interview/:id` where the full report is displayed

### AI Resume PDF Download
1. User clicks **AI Generated Resume** on the report page
2. Frontend posts to `/api/interview/resume/pdf/:reportId`
3. Backend fetches the original report from MongoDB and calls `generateResumePDF()` in `ai.service.js`
4. Gemini generates an ATS-friendly HTML resume; Puppeteer renders it headlessly and returns a PDF buffer
5. Backend streams the PDF as `application/pdf` — browser prompts file download

---

## 🔐 Authentication & Security

| Aspect                    | Implementation                                                  |
|---------------------------|-----------------------------------------------------------------|
| Password hashing          | `bcrypt` with salt rounds of 10                                 |
| Token type                | JSON Web Token (JWT)                                            |
| Token storage             | `httpOnly` cookie (`secure: true` in production)                |
| Token expiry              | 1 day (`expiresIn: "1d"`)                                       |
| Token revocation (logout) | Token stored in `BlacklistToken` MongoDB collection             |
| Route protection          | `authMiddleware`: cookie → blacklist check → `jwt.verify()`     |
| CORS                      | Allowed only from `localhost` / `127.0.0.1` origins            |
| Secrets                   | `JWT_SECRET` and `GOOGLE_GENAI_API_KEY` loaded from `.env`      |

---

## 🗄️ Database

**Technology:** MongoDB with Mongoose ODM

### Collections

```mermaid
erDiagram
    User {
        ObjectId _id PK
        String username UK
        String email UK
        String password
    }
    InterviewReport {
        ObjectId _id PK
        ObjectId user FK
        String title
        String jobDescription
        String resume
        String selfDescription
        Number matchScore
        Number atsScore
        Array technicalQuestions
        Array behavioralQuestions
        Array skillGap
        Array preparationPlan
        Date createdAt
        Date updatedAt
    }
    BlacklistToken {
        ObjectId _id PK
        String token
        Date createdAt
    }
    User ||--o{ InterviewReport : "has many"
```

### Embedded Sub-documents in `InterviewReport`

| Sub-document          | Fields                                              |
|-----------------------|-----------------------------------------------------|
| `technicalQuestions`  | `question`, `intention`, `answer`                   |
| `behavioralQuestions` | `question`, `intention`, `answer`                   |
| `skillGap`            | `skill`, `severity` (enum: `high`/`medium`/`low`)   |
| `preparationPlan`     | `day` (Number), `focus` (String), `tasks` ([String])|

---

## 🔌 API Documentation

### Auth Routes — `/api/auth`

| Method | Endpoint               | Purpose                             | Auth Required |
|--------|------------------------|-------------------------------------|---------------|
| POST   | `/api/auth/register`   | Register a new user                 | No            |
| POST   | `/api/auth/login`      | Login and receive JWT cookie        | No            |
| GET    | `/api/auth/logout`     | Logout and blacklist token          | No            |
| GET    | `/api/auth/get-me`     | Get the current authenticated user  | Yes           |

**POST `/api/auth/register`**
```json
// Request Body
{ "username": "kartik", "email": "kartik@example.com", "password": "secure123" }

// Response 201
{ "message": "User registered successfully", "user": { "id": "...", "username": "kartik", "email": "kartik@example.com" } }
```

**POST `/api/auth/login`** *(accepts email or username in the `email` field)*
```json
// Request Body
{ "email": "kartik@example.com", "password": "secure123" }

// Response 200
{ "message": "User logged in successfully", "user": { "id": "...", "username": "kartik", "email": "kartik@example.com" } }
```

---

### Interview Routes — `/api/interview`

All routes require a valid JWT cookie.

| Method | Endpoint                              | Purpose                               | Auth Required |
|--------|---------------------------------------|---------------------------------------|---------------|
| POST   | `/api/interview/`                     | Generate interview report (multipart) | Yes           |
| GET    | `/api/interview/`                     | Get all reports for current user      | Yes           |
| GET    | `/api/interview/:id`                  | Get a single report by ID             | Yes           |
| POST   | `/api/interview/resume/pdf/:reportId` | Generate and download AI resume PDF   | Yes           |

**POST `/api/interview/`** — `multipart/form-data`
```
Fields:
  resume          — File  (PDF, DOC, DOCX · max 4 MB)
  jobDescription  — String (full job posting text)
  selfDescription — String (candidate background summary)

Response 201:
{
  "success": true,
  "data": {
    "_id": "...",
    "title": "Frontend Engineer",
    "matchScore": 85,
    "atsScore": 72,
    "technicalQuestions": [...],
    "behavioralQuestions": [...],
    "skillGap": [...],
    "preparationPlan": [...]
  }
}
```

---

## 🤖 AI/ML Integration

**Model:** Google Gemini `gemini-3-flash-preview`

**Report Generation Pipeline:**
1. Resume is parsed locally with `pdf-parse`; if parsing fails, the raw binary buffer is base64-encoded and sent as Gemini `inlineData`
2. A structured prompt (resume + self-description + job description) is sent with `responseMimeType: "application/json"` to force valid JSON output
3. Gemini returns: `title`, `matchScore`, `atsScore`, `technicalQuestions[]`, `behavioralQuestions[]`, `skillGaps[]`, `preparationPlan[]`
4. JSON is parsed and persisted to MongoDB

**Retry Logic:** `callWithRetry()` handles `429 RESOURCE_EXHAUSTED` and `503` errors with automatic backoff, parsing the exact `retry in Xs` delay from the Gemini error message.

**PDF Generation Pipeline:**
1. Gemini is prompted to generate an ATS-friendly HTML resume based on existing report data
2. Puppeteer renders the HTML in a headless Chromium instance and exports it as an A4 PDF
3. The PDF buffer is streamed directly to the browser as a file download

> **Limitation:** The Gemini free tier has rate limits. During high demand, users may experience a short wait while the retry logic completes.

---

## 📸 Screenshots

### Home — Interview Report Generator
![Interview Report Generator](./Screenshot%202026-08-20%20102932.png)

### Interview Report — AI Questions, Match Score & Skill Gaps
![Interview Report View](./Screenshot%202026-08-20%20103350.png)

---

## ⚙️ Installation & Setup

### Prerequisites

- **Node.js** v18+ (v22 recommended)
- **MongoDB** running locally on port `27017`, **or** a MongoDB Atlas cluster with your IP whitelisted
- **Google AI Studio API Key** — [Get one here](https://aistudio.google.com/)

### Clone Repository

```bash
git clone <your-repository-url>
cd AcePrep
```

### Install Dependencies

```bash
# Backend
cd Backend
npm install

# Frontend (open a second terminal)
cd Frontend
npm install
```

### Environment Variables

Create `Backend/.env`:

```env
# MongoDB — local instance
MONGO_URI=mongodb://127.0.0.1:27017/interview-master

# Strong random secret for signing JWTs
JWT_SECRET=your_strong_random_secret_here

# Google AI Studio key
GOOGLE_GENAI_API_KEY=your_google_genai_api_key_here
```

> ⚠️ Never commit `.env` to version control. It is already in `.gitignore`.

### Run the Application

**Terminal 1 — Backend:**
```bash
cd Backend
npm run dev
# → Server running on http://localhost:3000
```

**Terminal 2 — Frontend:**
```bash
cd Frontend
npm run dev
# → Vite dev server at http://localhost:5173
```

Open `http://localhost:5173` in your browser.

---

## 🧪 Testing

No automated tests are currently implemented. The `test` script in `package.json` is a placeholder (`echo "Error: no test specified"`).

Manual testing can be done through the browser UI or directly against the API with `curl` or PowerShell's `Invoke-RestMethod`.

---

## 🚀 Deployment

No deployment configuration (Dockerfile, CI/CD, or cloud manifests) is present in the project at this time.

**Potential deployment approach:**

| Component | Recommended Service |
|---|---|
| Frontend (static) | Vercel, Netlify, or GitHub Pages (`npm run build` → `dist/`) |
| Backend (Node.js) | Railway, Render, or Fly.io |
| Database | MongoDB Atlas (free tier) |

Set `NODE_ENV=production` in the backend environment so JWT cookies are sent with `Secure: true`.

---

## 🧠 Technical Highlights

1. **In-memory file handling** — Multer uses `memoryStorage()`, keeping uploaded resumes in RAM and avoiding disk I/O and cleanup
2. **Dual-mode AI input** — If PDF parsing fails locally, the raw binary is base64-encoded and sent as Gemini `inlineData`, making the pipeline robust to edge-case documents
3. **JWT token blacklisting** — Logout is implemented with a `BlacklistToken` collection, ensuring tokens cannot be reused after a user logs out
4. **Forced structured AI output** — `responseMimeType: "application/json"` guarantees parseable JSON from Gemini without fragile regex or markdown stripping
5. **Parsed retry backoff** — `callWithRetry()` extracts the `retry in Xs` hint from Gemini rate-limit errors and waits the exact suggested duration before retrying
6. **Puppeteer server-side PDF** — HTML-to-PDF conversion happens on the server, ensuring consistent output independent of the client's browser or OS
7. **Feature-based frontend architecture** — Code organized by domain (`auth/`, `interview/`), each with its own context, hooks, services, and pages — high cohesion, low coupling
8. **Vite proxy for cookie passthrough** — `cookieDomainRewrite: 'localhost'` in `vite.config.js` ensures cookies set by the backend are correctly sent back through the proxy in development

---

## 💡 Key Engineering Decisions

| Decision | Reasoning |
|---|---|
| **HTTP-only cookies for JWT** | Prevents XSS token theft compared to `localStorage`; essential for a security-sensitive app |
| **MongoDB embedded sub-documents** | Interview reports are always read as a whole; embedding questions and gaps avoids joins and keeps queries fast |
| **Multer `memoryStorage`** | Avoids disk writes and cleanup logic; appropriate given the enforced 4 MB file size limit |
| **`responseMimeType: "application/json"`** | Constrains Gemini's output format at the API level rather than relying on prompt instructions, making parsing reliable |
| **Token blacklisting on logout** | JWTs are stateless; the blacklist collection provides server-side revocation without switching to sessions |
| **Puppeteer for PDF** | Enables full CSS rendering fidelity (fonts, layout, colors) that lightweight PDF libraries cannot match |

---

## ⚠️ Limitations

- No email verification on registration
- No request rate limiting — a single user can trigger many expensive Gemini API calls
- Gemini free-tier rate limits may cause temporary 503 responses during high demand
- No automated tests (unit or integration)
- No JWT refresh token — users must log in again after 1 day
- Puppeteer downloads a ~300 MB Chromium binary, significantly increasing backend deployment size

---

## 🔮 Future Improvements

- [ ] Add `express-rate-limit` middleware per user and IP
- [ ] Implement email verification on registration
- [ ] Add a refresh token mechanism for seamless session extension
- [ ] Write unit and integration tests (Jest + Supertest)
- [ ] Add GitHub Actions CI/CD pipeline (lint, test, deploy on push)
- [ ] Containerize with Docker and Docker Compose
- [ ] Support native `.docx` text extraction
- [ ] Explore lighter PDF alternatives (e.g., `@react-pdf/renderer`) to reduce deployment size

---

## 👨‍💻 Interview Talking Points

### Key Technical Decisions

| Decision | Explanation |
|---|---|
| JWT in HTTP-only cookies | Chose cookies over `localStorage` to prevent XSS attacks from stealing auth tokens |
| Multer memory storage | Kept files in RAM; disk writes would require cleanup logic and are unnecessary below 4 MB |
| Gemini `responseMimeType: "application/json"` | Guarantees parseable JSON from the AI without fragile string parsing |
| MongoDB embedded documents | Interview reports are atomic reads; embedding avoids unnecessary collection joins |
| Token blacklisting | JWTs can't be natively invalidated; the blacklist collection provides safe logout |

### Challenging Problems & How They Were Solved

| Problem | Solution |
|---|---|
| PDF parsing failures for certain documents | Added a fallback path: send the raw buffer as base64 `inlineData` directly to Gemini |
| Gemini rate limiting (429/503 errors) | `callWithRetry()` parses the `retry in Xs` hint and waits the exact suggested delay |
| Cookies not forwarded through Vite proxy | Set `withCredentials: true` on Axios and `cookieDomainRewrite: 'localhost'` in `vite.config.js` |
| Frontend crash on failed registration | Fixed by making `registerUser` re-throw errors and guarding `data && data.user` in `useAuth.js` |
| Unconditional navigation after failed register | Added return-value-based navigation — `navigate("/")` only fires when `handleRegister` returns `true` |

### Likely Interviewer Questions

| Question | Short Answer |
|---|---|
| *"Why JWT instead of sessions?"* | JWTs are stateless and scale horizontally. I added a blacklist collection to handle logout — the main stateful tradeoff. |
| *"How do you handle file uploads securely?"* | Files are kept in memory with Multer, limited to 4 MB, and never written to disk. The frontend restricts accepted file types to PDF/DOC/DOCX. |
| *"What if the Gemini API is unavailable?"* | `callWithRetry()` retries up to 3 times using the delay from the error message. After all retries fail, the controller returns a 503 with a user-friendly message. |
| *"How is the PDF generated?"* | Gemini generates an HTML string; Puppeteer renders it in headless Chrome and exports A4 PDF. The buffer is streamed to the client. |
| *"How would you scale this?"* | Add rate limiting, move Puppeteer to a separate queue-based service (Bull + Redis), use MongoDB Atlas, and deploy the frontend to a CDN. |

---

## 📌 Quick Summary

| | |
|---|---|
| **Purpose** | AI-powered interview prep: resume analysis, custom question generation, skill gap detection, PDF resume export |
| **Main Technologies** | React 19 · Express 5 · MongoDB · Google Gemini AI · Puppeteer · JWT |
| **Main Technical Achievement** | End-to-end AI pipeline — resume upload → PDF parsing → Gemini structured report → MongoDB persistence → Puppeteer PDF export |
| **Key Engineering Takeaway** | Combining forced structured output (`responseMimeType: "application/json"`) with a resilient retry strategy turns an LLM integration from a prototype into a production-grade feature |
