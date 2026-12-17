# Redact

**Remember what disappears.** Redact is a teacher-first, local-first retrieval-practice studio that runs in the
browser. Paste a vocabulary list, upload a document or photograph a textbook page, review the terms, and generate
sentences — then project them in a dark, keyboard-driven presentation where words vanish and students bring them
back.

No student accounts. No analytics. Nothing leaves the device unless you explicitly configure the optional AI
sentence endpoint on your own server (it is **off** by default and no AI adapter ships enabled).

## What it does

1. **Import** — paste text, or upload TXT, CSV, DOCX, text PDFs, scanned PDFs (OCR) and PNG/JPEG/WebP images; or
   scan a page with the camera.
2. **Review** — editable vocabulary bank (term, meaning, word type) or keep existing text and hide the words you
   choose in presentation.
3. **Sentences** — eight offline template sentences by default (learner level pre-A1 to C1, tense, topic, hint
   language, British/American spelling). Unknown words are flagged for review rather than filled with nonsense.
   You can edit any sentence or write your own.
4. **Present** — full-screen activities over your approved sentences:
   - **Mark text** — click words to redact them, reveal one at a time.
   - **Vocabulary cloze** — target words hidden in each sentence.
   - **Progressive disappearance** — 15 % → 30 % → 50 % → 75 % → 100 % of the sentence disappears, one level at a time.
   - **Sentence reconstruction** — the sentence hides in chunks; reveal or rebuild it.

Presentation keyboard shortcuts: `Space` reveal next · `←` `→` previous/next card · `↑` `↓` harder/easier ·
`R` reveal all · `H` hide again · `T` show/hide the hint · `F` fullscreen · `Esc` exit.

The interface is available in **English (en-GB)** and **简体中文 (zh-Hans)**; content language is independent of
the interface language.

## Quick start

Requires **Node.js 22.12 or newer**.

```bash
npm install
npm run dev        # http://localhost:5173
```

| Script | What it does |
| --- | --- |
| `npm run dev` | Start the local dev server (copies runtime assets first). |
| `npm run typecheck` | `tsc --noEmit`. |
| `npm test` | Unit tests (Vitest). |
| `npm run build` | Copy PDF/OCR runtime assets, type-check, then build to `dist/` with CSP and offline service worker. |
| `npm run preview` | Serve the production build locally. |
| `npm run desktop:prepare` | Build the web app and copy it into `desktop/renderer` for the Electron shell. |
| `npm run icons` | Regenerate the PNG app icons. |

## Offline support

The production build is an installable PWA. The service worker (`dist/sw.js`, generated at build time) precaches
the app shell; PDF.js, Tesseract.js, the OCR WASM core and the English / Simplified Chinese language data are
self-hosted under `public/vendor` and `public/ocr` (copied from `node_modules` by `npm run ocr:assets`, not
committed) and cached on first use. OCR data is downloaded once, then scanning works offline.

## Import limits

| Limit | Value |
| --- | --- |
| Files per import | 10 |
| File size | 15 MB each, 40 MB total |
| PDF | text-based or scanned (OCR), up to 20 pages per file |
| Images | up to 12 megapixels |
| Terms per lesson | 200 |
| Source text | 20,000 characters |
| OCR | words below 75 % confidence are flagged for checking |

DOCX files are read without trusting their content: only `word/document.xml` is inflated, with a size cap
(zip-bomb guard). PDFs and images are never executed.

## Privacy and security model

- Lessons and presentation state are stored in the browser (IndexedDB; falls back to memory with a visible warning
  if storage is blocked). JSON backup export/import is available in Settings.
- The production build carries a strict Content-Security-Policy (`default-src 'self'`).
- No secrets are ever placed in the client bundle. The optional server route (`server/worker.ts`) only reports
  `/api/health` → `{ "ok": true, "ai": false }` and answers other `/api/*` requests with
  `503 ai-unconfigured`.
- **AI sentence writing is not implemented in this release.** The Sentences screen lets you pick the AI engine, but
  it only shows a notice that it is unavailable.

See [SECURITY.md](SECURITY.md) for reporting a vulnerability.

## Desktop app (Electron)

`desktop/` contains an Electron shell that wraps the same web build.

```bash
npm run desktop:prepare
cd desktop
npm install
npm start            # run the app locally
npm run dist         # build an installer for the current OS (needs the desktop dependencies installed)
```

Installers are built in CI when you push a tag such as `v1.0.0` (`.github/workflows/release.yml`):

- Windows — NSIS installer (x64)
- macOS — DMG (Intel and Apple silicon), unsigned
- Linux — AppImage and `.deb` (x64)

The desktop shell has no Node.js access in the page, blocks navigation away from the bundled files, opens external
links in the system browser, and denies all permission requests except the camera (for scanning).

## Deployment

- **GitHub Pages** — push to `main`; `.github/workflows/pages.yml` builds and deploys `dist/`. In the repository
  settings, set *Pages → Build and deployment → Source* to **GitHub Actions**. The relative `base: './'` means the
  same build works at `https://<user>.github.io/<repo>/`.
- **Cloudflare Workers** — `wrangler.jsonc` serves `dist/` as static assets and `server/worker.ts` for `/api/*`.
  Build first (`npm run build`), then `npx wrangler deploy`.

## Project layout

```
src/core/       domain logic: parsing, masks, inflection, lexicon, templates, validation, session
src/import/     TXT/CSV/DOCX/PDF/image/OCR import pipeline and runtime loaders
src/storage/    IndexedDB store, preferences, backup files
src/ui/         React views: Home, Review, Generate, Present and dialogs
src/i18n/       en-GB and zh-Hans dictionaries
server/         optional Worker entry point (AI disabled)
desktop/        Electron main/preload and electron-builder config
scripts/        runtime asset copying, icons, desktop preparation, build helpers
tests/unit/     Vitest suites
```

## Licence

[MIT](LICENSE)
