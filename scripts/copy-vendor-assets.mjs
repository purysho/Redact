#!/usr/bin/env node
/**
 * Copy self-hosted runtime assets into public/ so they are served next to the app and cached offline:
 *
 *   public/vendor/fflate.mjs                 fflate browser build       (DOCX unzip, loaded by src/import/runtime.ts)
 *   public/vendor/pdf.mjs                    PDF.js browser build       (classic worker API in src/import/runtime.ts)
 *   public/vendor/pdf.worker.min.mjs         PDF.js worker
 *   public/ocr/tesseract.esm.min.js          Tesseract.js browser build (classic worker API in src/import/runtime.ts)
 *   public/ocr/worker.min.js                 Tesseract.js worker script
 *   public/ocr/core/*                        Tesseract WASM core (js glue + wasm)
 *   public/ocr/lang/eng.traineddata.gz       English language data
 *   public/ocr/lang/chi_sim.traineddata.gz   Simplified Chinese language data
 *
 * Safe to run repeatedly; missing optional files are reported but do not fail the copy of the rest.
 */
import { copyFileSync, existsSync, mkdirSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const from = (...p) => join(root, 'node_modules', ...p);
const to = (...p) => join(root, 'public', ...p);

let copied = 0;
const missing = [];

function copy(src, dest) {
  if (!existsSync(src)) {
    missing.push(src);
    return false;
  }
  mkdirSync(dirname(dest), { recursive: true });
  copyFileSync(src, dest);
  copied++;
  return true;
}

function copyAll(dir, destDir, filter = () => true) {
  if (!existsSync(dir)) {
    missing.push(dir);
    return;
  }
  mkdirSync(destDir, { recursive: true });
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isFile() && filter(name)) {
      copy(full, join(destDir, name));
    }
  }
}

// ── fflate (DOCX unzip, imported at run time) ───────────────────────────────
copy(from('fflate', 'esm', 'browser.js'), to('vendor', 'fflate.mjs'));

// ── PDF.js ──────────────────────────────────────────────────────────────────
const pdfBuild = from('pdfjs-dist', 'build');
copy(join(pdfBuild, 'pdf.mjs'), to('vendor', 'pdf.mjs'));
copy(join(pdfBuild, 'pdf.worker.min.mjs'), to('vendor', 'pdf.worker.min.mjs'));
copy(join(pdfBuild, 'pdf.worker.mjs'), to('vendor', 'pdf.worker.min.mjs'));

// ── Tesseract.js runtime ────────────────────────────────────────────────────
const tessDist = from('tesseract.js', 'dist');
const tessEsm = ['tesseract.esm.min.js', 'tesseract.esm.js'].map((f) => join(tessDist, f)).find((f) => existsSync(f));
if (tessEsm) copy(tessEsm, to('ocr', 'tesseract.esm.min.js'));
else missing.push(join(tessDist, 'tesseract.esm.min.js'));
copy(join(tessDist, 'worker.min.js'), to('ocr', 'worker.min.js'));

// ── Tesseract WASM core ─────────────────────────────────────────────────────
copyAll(from('tesseract.js-core'), to('ocr', 'core'), (name) => /\.(js|wasm)$/.test(name));

// ── Language data ───────────────────────────────────────────────────────────
function findTrainedData(pkg, lang) {
  const base = from(pkg);
  if (!existsSync(base)) return null;
  const candidates = [];
  const walk = (dir) => {
    for (const name of readdirSync(dir)) {
      const full = join(dir, name);
      if (statSync(full).isDirectory()) walk(full);
      else if (name === `${lang}.traineddata.gz`) candidates.push(full);
    }
  };
  walk(base);
  // Prefer the "best_int" variant, which is the one Tesseract.js recommends for accuracy.
  candidates.sort((a, b) => Number(b.includes('best')) - Number(a.includes('best')) || a.length - b.length);
  return candidates[0] ?? null;
}
for (const [pkg, lang] of [
  ['@tesseract.js-data/eng', 'eng'],
  ['@tesseract.js-data/chi_sim', 'chi_sim'],
]) {
  const found = findTrainedData(pkg, lang);
  if (found) copy(found, to('ocr', 'lang', `${lang}.traineddata.gz`));
  else missing.push(`${pkg}: ${lang}.traineddata.gz`);
}

writeFileSync(to('vendor', '.gitkeep'), '', { flag: 'w' });
console.log(`[redact] copied ${copied} runtime asset(s) into public/`);
if (missing.length > 0) {
  console.warn(`[redact] ${missing.length} asset(s) not found (PDF/OCR import will report itself unavailable):`);
  for (const m of missing) console.warn('  - ' + m.replace(root + '/', '').replace(root + '\\', ''));
  // Do not fail the build: lists, text and DOCX import still work without OCR/PDF;
  if (process.env.REDACT_STRICT_ASSETS === '1') process.exitCode = 1;
}
