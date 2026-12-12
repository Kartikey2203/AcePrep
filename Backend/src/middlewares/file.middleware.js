const multer = require("multer");

const storage = multer.memoryStorage();

function fileFilter(_req, file, cb) {
  const isPdfMime = file?.mimetype === "application/pdf";
  const isPdfExt =
    typeof file?.originalname === "string" &&
    file.originalname.toLowerCase().endsWith(".pdf");

  // Reject non-PDF uploads upfront because pdf-parse only parses PDFs and decoding binary DOC/DOCX
  // buffers as UTF-8 sends garbled text to Gemini.
  if (isPdfMime && isPdfExt) {
    return cb(null, true);
  }

  const err = new Error("Only PDF resume files are allowed");
  err.status = 400;
  return cb(err, false);
}

const upload = multer({
  storage,
  fileFilter,
  limits: {
    fileSize: 1024 * 1024 * 4, // 4MB
  },
});

module.exports = upload;