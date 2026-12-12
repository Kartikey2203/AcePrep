const { generatePdfFromHtml } = require("../services/ai.service");

// Smoke check for verifying Chromium + Puppeteer PDF generation inside Docker or locally
(async () => {
  const sampleHtml = `<!DOCTYPE html>
  <html>
    <head><style>body { font-family: Arial, sans-serif; } h1 { color: #1e3a8a; }</style></head>
    <body><h1>AcePrep Container PDF Check</h1><p>Verified Puppeteer rendering.</p></body>
  </html>`;

  const pdfBuffer = await generatePdfFromHtml(sampleHtml);
  const header = Buffer.from(pdfBuffer).subarray(0, 5).toString("ascii");

  if (header !== "%PDF-" || pdfBuffer.length < 1000) {
    throw new Error(`Unexpected PDF output (header=${header}, bytes=${pdfBuffer.length})`);
  }

  console.log(`PDF smoke check passed (${pdfBuffer.length} bytes, header=${header})`);
})();
