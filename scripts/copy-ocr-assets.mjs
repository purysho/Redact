#!/usr/bin/env node
// Copies the self-hosted PDF.js / Tesseract.js runtime and OCR language data into public/.
// Single implementation lives in copy-vendor-assets.mjs; this alias keeps the documented script name working.
import './copy-vendor-assets.mjs';
