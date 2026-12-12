const test = require("node:test");
const assert = require("node:assert/strict");
const express = require("express");
const upload = require("../src/middlewares/file.middleware");

test("upload middleware accepts PDF files and rejects DOC/DOCX files", async () => {
  const app = express();
  app.post("/upload", upload.single("resume"), (req, res) => {
    res.status(200).json({ ok: true, filename: req.file?.originalname });
  });
  app.use((err, _req, res, _next) => {
    res.status(err.status || 400).json({ success: false, message: err.message });
  });

  const server = app.listen(0);
  try {
    const port = server.address().port;
    const url = `http://127.0.0.1:${port}/upload`;

    const pdfForm = new FormData();
    pdfForm.append("resume", new Blob(["%PDF-1.4\n"], { type: "application/pdf" }), "resume.pdf");
    const pdfRes = await fetch(url, { method: "POST", body: pdfForm });
    assert.equal(pdfRes.status, 200);
    const pdfJson = await pdfRes.json();
    assert.equal(pdfJson.filename, "resume.pdf");

    const docxForm = new FormData();
    docxForm.append(
      "resume",
      new Blob(["fake docx"], {
        type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      }),
      "resume.docx"
    );
    const docxRes = await fetch(url, { method: "POST", body: docxForm });
    assert.equal(docxRes.status, 400);
    const docxJson = await docxRes.json();
    assert.equal(docxJson.message, "Only PDF resume files are allowed");
  } finally {
    server.close();
  }
});
