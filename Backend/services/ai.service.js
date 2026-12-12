const { GoogleGenAI } = require("@google/genai")
const puppeteer = require("puppeteer")
const createDOMPurify = require("dompurify")
const { JSDOM } = require("jsdom")
const {
    interviewReportOutputSchema,
    resumePdfOutputSchema,
    formatZodError,
} = require("../src/validators/schemas")

// Lazy-initialize the default Gemini client so importing this module in tests or tools without an API key
// does not emit warnings or bind an unmockable singleton.
let customAiClient = null
let defaultAiClient = null

function getAiClient() {
    if (customAiClient) return customAiClient
    if (!defaultAiClient) {
        defaultAiClient = new GoogleGenAI({
            apiKey: process.env.GOOGLE_GENAI_API_KEY
        })
    }
    return defaultAiClient
}

function setAiClient(client) {
    customAiClient = client
}

function resetAiClient() {
    customAiClient = null
}

// Reuse one jsdom window so we do not allocate a new DOM environment on every PDF request
const { window: jsdomWindow } = new JSDOM("")
const DOMPurify = createDOMPurify(jsdomWindow)

function sanitizeResumeHtml(htmlContent) {
    // WHOLE_DOCUMENT + ADD_TAGS:['style'] keeps resume CSS/layout intact while stripping executable scripts,
    // frames, external resource links, and inline event handlers to prevent XSS/SSRF inside Puppeteer.
    return DOMPurify.sanitize(htmlContent, {
        WHOLE_DOCUMENT: true,
        ADD_TAGS: ["style"],
        FORBID_TAGS: ["script", "iframe", "object", "embed", "form", "input", "textarea", "button", "select", "link", "meta", "base"],
        FORBID_ATTR: ["onerror", "onload", "onclick", "onmouseover", "onfocus", "onblur", "srcdoc"]
    })
}




async function callWithRetry(fn, retries = 3) {
    for (let attempt = 1; attempt <= retries; attempt++) {
        try {
            return await fn();
        } catch (err) {
            const is429 = err?.status === 429 || err?.message?.includes("429") || err?.message?.includes("RESOURCE_EXHAUSTED");
            const is503 = err?.status === 503 || err?.message?.toLowerCase().includes("unavailable") || err?.message?.toLowerCase().includes("high demand");
            if ((is429 || is503) && attempt < retries) {
                // Parse retryDelay from error message e.g. "Please retry in 18.9s"
                const match = err.message?.match(/retry in (\d+(\.\d+)?)/i);
                const waitMs = match ? Math.ceil(parseFloat(match[1])) * 1000 : 20000;
                console.log(`Rate limited/unavailable. Retrying in ${waitMs / 1000}s (attempt ${attempt}/${retries})...`);
                await new Promise(r => setTimeout(r, waitMs));
            } else {
                throw err;
            }
        }
    }
}

async function generateAndValidateJson({ contents, schema, label, maxValidationRetries = 2 }) {
    let lastReason = "Unknown AI output error";

    // Retry when Gemini returns empty text, malformed JSON, or JSON failing Zod schema validation
    // so transient formatting glitches do not immediately fail the user's request or corrupt MongoDB writes.
    for (let attempt = 0; attempt <= maxValidationRetries; attempt++) {
        const response = await callWithRetry(() => getAiClient().models.generateContent({
            model: "gemini-3-flash-preview",
            contents,
            config: {
                responseMimeType: "application/json",
            }
        }));

        const text = response?.text;
        if (!text) {
            lastReason = "Empty response from Gemini AI";
            continue;
        }

        let parsed;
        try {
            parsed = JSON.parse(text);
        } catch (parseErr) {
            lastReason = `Malformed JSON from Gemini AI (${parseErr.message})`;
            continue;
        }

        const validation = schema.safeParse(parsed);
        if (validation.success) {
            return validation.data;
        }

        lastReason = formatZodError(validation.error);
    }

    const err = new Error(`Invalid AI response for ${label} after ${maxValidationRetries + 1} attempts: ${lastReason}`);
    err.status = 502;
    throw err;
}

async function generateInterviewReport({ resume, resumeBuffer, resumeMimeType, selfDescription, jobDescription }) {

    const promptText = `You are an expert interview coach and career advisor. Analyze the following candidate profile and job description, then generate a comprehensive interview preparation report.

${resume ? `CANDIDATE RESUME:\n${resume}\n` : `(A candidate resume document is attached to this prompt.)\n`}
CANDIDATE SELF-DESCRIPTION:
${selfDescription}

JOB DESCRIPTION:
${jobDescription}

Generate a detailed JSON report with ALL of the following fields filled out completely. Do NOT leave any array empty.

Return ONLY a valid JSON object with this EXACT structure:
{
  "title": "<job title from job description>",
  "matchScore": <number 0-100 indicating how well the candidate matches the job>,
  "technicalQuestions": [
    {
      "question": "<specific technical question based on job requirements and candidate background>",
      "intention": "<why an interviewer would ask this question>",
      "answer": "<detailed guide on how to answer this question with key points to cover>"
    }
  ],
  "behavioralQuestions": [
    {
      "question": "<behavioral question using STAR method topics>",
      "intention": "<why an interviewer would ask this question>",
      "answer": "<how to structure and answer this using the STAR method with specific examples>"
    }
  ],
  "skillGaps": [
    {
      "skill": "<skill the candidate is missing or weak in based on job requirements>",
      "severity": "<low|medium|high>"
    }
  ],
  "preparationPlan": [
    {
      "day": <day number starting from 1>,
      "focus": "<main topic to focus on this day>",
      "tasks": ["<specific task 1>", "<specific task 2>", "<specific task 3>"]
    }
  ],
  "atsScore": <number 0-100 indicating ATS friendliness of the resume>
}

REQUIREMENTS:
- technicalQuestions: generate at least 5 questions specific to the job requirements
- behavioralQuestions: generate at least 3 questions
- skillGaps: identify at least 2-3 gaps comparing resume to job requirements
- preparationPlan: create a 7-day preparation plan
- matchScore: be honest and precise based on skill alignment
- All answers must be detailed and actionable, not generic

Return ONLY the JSON, no markdown, no explanation.`

    let requestContents = promptText;
    
    if (resumeBuffer && resumeMimeType) {
        requestContents = [
            {
                inlineData: {
                    data: resumeBuffer.toString("base64"),
                    mimeType: resumeMimeType
                }
            },
            { text: promptText }
        ];
    }

    return generateAndValidateJson({
        contents: requestContents,
        schema: interviewReportOutputSchema,
        label: "interviewReport",
        maxValidationRetries: 2,
    });
}

async function generatePdfFromHtml(htmlContent) {
    const sanitizedHtml = sanitizeResumeHtml(htmlContent);

    const browser = await puppeteer.launch({
        headless: true,
        args: ['--no-sandbox', '--disable-setuid-sandbox']
    });

    try {
        const page = await browser.newPage();

        // Disable JS execution inside Chromium as defense-in-depth in case any script payload survives HTML sanitization
        await page.setJavaScriptEnabled(false);

        // Block all subresource/network/file requests so untrusted HTML cannot trigger SSRF or exfiltrate local files
        await page.setRequestInterception(true);
        page.on("request", (req) => req.abort());

        await page.setContent(sanitizedHtml, { waitUntil: "domcontentloaded" });
        const pdf = await page.pdf({
            format: 'A4',
            printBackground: true,
            margin: { top: '1cm', right: '1cm', bottom: '1cm', left: '1cm' }
        });
        return pdf;
    } finally {
        // Always close Chromium even if rendering fails, preventing leaked browser processes from exhausting server memory
        await browser.close();
    }
}

async function generateResumePDF(resume, selfDescription, jobDescription, userInfo) {

  const promptText = `Generate a resume in HTML format based on the following information:

${userInfo ? `CONTACT INFORMATION:\nMake sure to explicitly include the candidate's Contact Information clearly integrated at the top of the resume:\nName: ${userInfo.username}\nEmail: ${userInfo.email}\n` : ""}
${resume ? `CANDIDATE RESUME:\n${resume}\n` : `(A candidate resume document is attached to this prompt.)\n`}
CANDIDATE SELF-DESCRIPTION:
${selfDescription}

JOB DESCRIPTION:
${jobDescription}

GUIDELINES:
- The content should sound natural and human-written, not AI-generated.
- Use a simple, professional, ATS-friendly layout (clean fonts, avoid complex tables/columns), targeting 1-2 pages when converted to PDF.
- The response should be a JSON object with the single field "html" containing the HTML string.

Return ONLY the JSON, no markdown, no explanation.`

  const jsonContent = await generateAndValidateJson({
    contents: promptText,
    schema: resumePdfOutputSchema,
    label: "resumePdf",
    maxValidationRetries: 2,
  });

  const pdfBuffer = await generatePdfFromHtml(jsonContent.html);
  return pdfBuffer;
}

module.exports = {
  generateInterviewReport,
  generateResumePDF,
  generatePdfFromHtml,
  sanitizeResumeHtml,
  setAiClient,
  resetAiClient,
}

// async function generateContent(prompt) {
//     const result = await model.generateContent(prompt);
//     const response = await result.response;
//     const text = response.text();
//     return text;
// }