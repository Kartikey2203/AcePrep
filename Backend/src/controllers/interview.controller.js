const mongoose = require("mongoose");
const pdfParse = require("pdf-parse");
const { generateInterviewReport: generateInterviewReportAI, generateResumePDF: generateResumePDFAI } = require("../../services/ai.service");
const InterviewReportModel = require("../models/interviewReport.model");
const { generateReportBodySchema, formatZodError } = require("../validators/schemas");


/*
*@description:Generate interview report
*/
async function generateInterviewReport(req, res) {
  try {
    console.log("generateInterviewReport - req.file:", req.file ? `size: ${req.file.size}` : "NO FILE");
    console.log("generateInterviewReport - req.body:", Object.keys(req.body));
    console.log("generateInterviewReport - req.user:", req.user ? req.user.id : "NO USER");
    
    const resumeFile = req.file;
    
    if (!resumeFile) {
      console.error("Error: Resume file is required");
      return res.status(400).json({ success: false, message: "Resume file is required" });
    }

    // Validate and bound text inputs with Zod before passing them to the LLM prompt
    const parsedBody = generateReportBodySchema.safeParse(req.body || {});
    if (!parsedBody.success) {
      return res.status(400).json({ success: false, message: formatZodError(parsedBody.error) });
    }

    let resumeContent = "";
    let resumeBuffer = null;
    let resumeMimeType = null;

    try {
      // Parse PDF if it's a PDF
      if (resumeFile.mimetype === "application/pdf" || resumeFile.originalname.toLowerCase().endsWith(".pdf")) {
        const resumeData = await pdfParse(resumeFile.buffer);
        resumeContent = resumeData.text;
      } else {
        resumeContent = resumeFile.buffer.toString("utf-8"); // Fallback for txt docs
      }
    } catch (parseError) {
      console.warn("Failed to parse document text locally, falling back to AI:", parseError.message);
      // Give the buffer to Gemini instead
      resumeContent = "";
      resumeBuffer = resumeFile.buffer;
      resumeMimeType = resumeFile.mimetype === "application/pdf" ? "application/pdf" : "text/plain";
    }
    
    const { selfDescription, jobDescription } = parsedBody.data;
    
    console.log("Generating interview report with:", { resumeSize: resumeContent.length, hasBuffer: !!resumeBuffer, selfDescription, jobDescription });
    
    const interviewReportbyAI = await generateInterviewReportAI({
      resume: resumeContent,
      resumeBuffer,
      resumeMimeType,
      selfDescription,
      jobDescription,
    });

    const interviewReport = await InterviewReportModel.create({
      user: req.user.id,
      resume: resumeContent || "Parsed by AI directly from document.",
      selfDescription,
      jobDescription,
      ...interviewReportbyAI,
      skillGap: interviewReportbyAI.skillGaps,
    });

    res.status(201).json({
      success: true,
      message: "Interview report generated successfully",
      data: interviewReport,
    });
  } catch (error) {
    console.error("Interview report error:", error?.message || error);
    const errorMessage = error?.message || "Failed to generate report";
    if (error?.status === 503 || (errorMessage && errorMessage.toLowerCase().includes("unavailable"))) {
      return res.status(503).json({ success: false, message: "AI service unavailable right now due to high demand. Please try again in a moment." });
    }
    if (error?.status === 502) {
      return res.status(502).json({ success: false, message: errorMessage });
    }
    if (error?.status === 504) {
      return res.status(504).json({ success: false, message: errorMessage });
    }
    res.status(500).json({ success: false, message: errorMessage });
  }
}

/*
*@description:Generate interview report
*/

async function getInterviewReport(req, res) {
  try {
    // Reject malformed IDs with 400 before querying MongoDB
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({ success: false, message: "Invalid interview report ID" });
    }

    const interviewReport = await InterviewReportModel.findOne({
      _id: req.params.id,
      user: req.user.id,
    });

    // Return 404 when the report does not exist or belongs to a different user
    if (!interviewReport) {
      return res.status(404).json({ success: false, message: "Interview report not found" });
    }

    res.status(200).json({
      success: true,
      message: "Interview report fetched successfully",
      data: interviewReport,
    });
  } catch (error) {
    console.error("Interview report error:", error);
    res.status(500).json({ success: false, message: "Failed to fetch report" });
  }
}

/*
*@description:Get all interview reports
*/

async function getAllInterviewReports(req, res) {
  try {
    // Handle old tokens that might have stored _id instead of id
    const userId = req.user.id || req.user._id;
    if (!userId) {
      return res.status(401).json({ success: false, message: "Invalid user token configuration" });
    }

    const interviewReports = await InterviewReportModel.find({ user: userId }).sort({ createdAt: -1 })
    .populate("user", "username")
    .select("-resume -selfDescription -__v -technicalQuestions -behavioralQuestions -skillGap -preparationPlan");
    res.status(200).json({
      success: true,
      message: "Interview reports fetched successfully",
      data: interviewReports,
    });
  } catch (error) {
    console.error("Interview report error:", error);
    res.status(500).json({ success: false, message: "Failed to fetch reports" });
  }
}

/*
*@description:Generate resume PDF
*/

async function generateResumePDF(req, res) {
  try {
    const { interviewReportId } = req.params;

    // Validate ObjectId format before querying so malformed IDs return 400 instead of a Mongoose CastError 500
    if (!mongoose.isValidObjectId(interviewReportId)) {
      return res.status(400).json({ success: false, message: "Invalid interview report ID" });
    }

    // Scope by req.user.id to prevent IDOR, and populate only username/email (excluding password hash) so AI gets real contact info instead of a raw ObjectId
    const interviewReport = await InterviewReportModel.findOne({
      _id: interviewReportId,
      user: req.user.id,
    }).populate("user", "username email");

    if (!interviewReport) {
      return res.status(404).json({ success: false, message: "Interview report not found" });
    }

    const { resume, jobDescription, selfDescription, user } = interviewReport;
    // Match generateResumePDFAI(resume, selfDescription, jobDescription, userInfo) parameter order so descriptions are not swapped
    const resumePDFBuffer = await generateResumePDFAI(resume, selfDescription, jobDescription, user);

    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Content-Disposition", "attachment; filename=resume.pdf");
    res.send(resumePDFBuffer);
  } catch (error) {
    console.error("Generate resume PDF error:", error?.message || error);
    const errorMessage = error?.message || "Failed to generate resume PDF";
    if (error?.status === 503 || (errorMessage && errorMessage.toLowerCase().includes("unavailable"))) {
      return res.status(503).json({ success: false, message: "AI service unavailable right now due to high demand. Please try again in a moment." });
    }
    if (error?.status === 502) {
      return res.status(502).json({ success: false, message: errorMessage });
    }
    if (error?.status === 504) {
      return res.status(504).json({ success: false, message: errorMessage });
    }
    res.status(500).json({ success: false, message: "Failed to generate resume PDF" });
  }
}
module.exports = { generateInterviewReport, getInterviewReport, getAllInterviewReports, generateResumePDF };