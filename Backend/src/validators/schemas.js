const { z } = require("zod");

// Request body schemas
const registerSchema = z.object({
  username: z
    .string({ error: "Username is required" })
    .trim()
    .min(3, "Username must be at least 3 characters")
    .max(50, "Username must be at most 50 characters"),
  email: z
    .string({ error: "Email is required" })
    .trim()
    .email("Valid email address is required")
    .max(255, "Email is too long"),
  password: z
    .string({ error: "Password is required" })
    .min(6, "Password must be at least 6 characters")
    .max(128, "Password must be at most 128 characters"),
});

const loginSchema = z
  .object({
    email: z.string().trim().min(1).max(255).optional(),
    username: z.string().trim().min(1).max(255).optional(),
    password: z
      .string({ error: "Password is required" })
      .min(1, "Password is required")
      .max(128, "Password is too long"),
  })
  .refine((data) => Boolean(data.email || data.username), {
    message: "Email or username is required",
  });

const generateReportBodySchema = z.object({
  selfDescription: z
    .string({ error: "Self description is required" })
    .trim()
    .min(1, "Self description is required")
    .max(10000, "Self description must be at most 10000 characters"),
  jobDescription: z
    .string({ error: "Job description is required" })
    .trim()
    .min(1, "Job description is required")
    .max(20000, "Job description must be at most 20000 characters"),
});

// AI output schemas — mirror interviewReport.model.js constraints so malformed LLM JSON is caught before DB writes
const questionItemSchema = z.object({
  question: z.string().min(1),
  intention: z.string().min(1),
  answer: z.string().min(1),
});

const interviewReportOutputSchema = z.object({
  title: z.string().min(1),
  matchScore: z.number().min(0).max(100),
  atsScore: z.number().min(0).max(100),
  technicalQuestions: z.array(questionItemSchema).min(1),
  behavioralQuestions: z.array(questionItemSchema).min(1),
  skillGaps: z
    .array(
      z.object({
        skill: z.string().min(1),
        severity: z.enum(["low", "medium", "high"]),
      })
    )
    .min(1),
  preparationPlan: z
    .array(
      z.object({
        day: z.number().int().min(1),
        focus: z.string().min(1),
        tasks: z.array(z.string().min(1)).min(1),
      })
    )
    .min(1),
});

const resumePdfOutputSchema = z.object({
  html: z.string().min(1, "Generated resume HTML must not be empty"),
});

function formatZodError(error) {
  return error.issues
    .map((issue) => (issue.path.length ? `${issue.path.join(".")}: ${issue.message}` : issue.message))
    .join("; ");
}

module.exports = {
  registerSchema,
  loginSchema,
  generateReportBodySchema,
  interviewReportOutputSchema,
  resumePdfOutputSchema,
  formatZodError,
};
