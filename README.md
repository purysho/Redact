# Redact

**Remember what disappears.** Redact is a teacher-first, local-first retrieval-practice studio that runs in the
browser. Paste a vocabulary list, upload a document or photograph a textbook page, review the terms, and generate
sentences — then project them in a dark, keyboard-driven presentation where words vanish and students bring them
back.

![Redact — progressive disappearance in presentation mode, with a Chinese hint](docs/social-preview.png)

No student accounts. No analytics. Nothing leaves the device unless you explicitly configure the optional AI
sentence endpoint on your own server (it is **off** by default and no AI adapter ships enabled).

## Download

[![Download for Windows x64](https://img.shields.io/badge/Download-Windows%20x64-0078D4?style=for-the-badge&logo=windows&logoColor=white)](https://github.com/purysho/Redact/releases/latest/download/Redact-1.0.0-win-x64.exe)
[![Download for macOS Apple silicon](https://img.shields.io/badge/Download-macOS%20Apple%20silicon-333333?style=for-the-badge&logo=apple&logoColor=white)](https://github.com/purysho/Redact/releases/latest/download/Redact-1.0.0-mac-arm64.dmg)
[![Download for macOS Intel](https://img.shields.io/badge/Download-macOS%20Intel-333333?style=for-the-badge&logo=apple&logoColor=white)](https://github.com/purysho/Redact/releases/latest/download/Redact-1.0.0-mac-x64.dmg)
[![Download for Linux AppImage](https://img.shields.io/badge/Download-Linux%20AppImage-FCC624?style=for-the-badge&logo=linux&logoColor=black)](https://github.com/purysho/Redact/releases/latest/download/Redact-1.0.0-linux-x86_64.AppImage)
[![Download for Linux .deb](https://img.shields.io/badge/Download-Linux%20.deb-A81D33?style=for-the-badge&logo=debian&logoColor=white)](https://github.com/purysho/Redact/releases/latest/download/Redact-1.0.0-linux-amd64.deb)

Windows is a one-click installer. macOS and Linux builds are not code-signed yet, so the first launch shows a warning — see [About the warnings](#installers-from-github-releases). Older versions and the macOS `.zip` builds are on the [Releases page](https://github.com/purysho/Redact/releases).

## Screenshots

All screenshots are of the real production build, captured on the sample lesson ("Emergency words").

| Home | Review |
| --- | --- |
| ![Home: paste, upload, scan, or try the sample lesson](docs/screenshots/01-home.png) | ![Review: editable vocabulary bank with terms, meanings and word types](docs/screenshots/02-review.png) |
| **Sentences** | **Choose an activity** |
| ![Sentences: level, tense, topic and spelling settings with editable offline-template sentences](docs/screenshots/03-sentences.png) | ![Present: choose between mark text, vocabulary cloze, progressive disappearance and sentence reconstruction](docs/screenshots/04-chooser.png) |
| **Progressive disappearance** | **Vocabulary cloze** |
| ![Presentation: a sentence with the target word and another word hidden, and a Simplified Chinese hint below](docs/screenshots/05-progressive.png) | ![Presentation: vocabulary cloze hiding the target word, with the hint visible](docs/screenshots/06-cloze.png) |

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
| `npm run screenshots` | Re-capture the README screenshots and the social preview from the production build (see below). |

### Refreshing the screenshots

`docs/screenshots/*.png` and `docs/social-preview.png` are produced by `scripts/capture-screenshots.mjs`, which
builds the app, serves it with `vite preview` and drives the sample lesson in a headless Chromium. Playwright is not
a project dependency; install it only when you want to re-capture:

```bash
npm install --no-save playwright-core
npx playwright-core install chromium-headless-shell
npm run screenshots
```

On a minimal Linux machine the browser also needs `libatk-bridge2.0-0` and a CJK font (for example
`fonts-wqy-zenhei`) so the Chinese hints render. To set the repository's **Social preview** image on GitHub, open
the repository → *Settings* → *Social preview* and upload `docs/social-preview.png` (1280 × 640).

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

The desktop app is the same web build inside an Electron shell, with the PDF and OCR engines bundled so nothing
needs to be downloaded at first use.

### Installers from GitHub Releases

Pushing one version tag builds all three installers and attaches them to a GitHub Release
(`.github/workflows/release.yml`). **Actions → Build desktop installers → Run workflow** does the same without a
tag. Download them from the repository's **Releases** page:

| OS | File | Notes |
| --- | --- | --- |
| Windows 10/11 (x64) | `Redact-<version>-win-x64.exe` | One-click installer for the current user; no admin prompt, no options to click through. |
| macOS (Apple silicon) | `Redact-<version>-mac-arm64.dmg` | Open the DMG and drag Redact to Applications. |
| macOS (Intel) | `Redact-<version>-mac-x64.dmg` | Same. |
| Linux (x64) | `Redact-<version>-linux-x64.AppImage` | `chmod +x Redact-*.AppImage` and run it. |
| Debian/Ubuntu | `Redact-<version>-linux-x64.deb` | `sudo apt install ./Redact-<version>-linux-x64.deb`. |

A `.zip` build is published for macOS as well (handy for managed Macs and future auto-updates).

**About the warnings.** The builds are not code-signed, so the first launch shows a warning:

- **Windows:** *"Windows protected your PC"* → **More info → Run anyway**.
- **macOS:** right-click (or Control-click) the app → **Open** → **Open**; or *System Settings → Privacy &
  Security → Open Anyway*. If macOS says the app is damaged, run `xattr -dr com.apple.quarantine /Applications/Redact.app`.

These warnings go away only with paid Apple Developer ID / Windows code-signing certificates, which can be added
later as repository secrets without changing the workflow.

### Building the desktop app locally

```bash
npm run desktop:prepare
cd desktop
npm install
npm start            # run the app locally
npm run dist         # build an installer for the current OS
```

The desktop shell has no Node.js access in the page, blocks navigation away from the bundled files, opens external
links in the system browser, and denies all permission requests except the camera (for scanning).

### Linking the website to the downloads

The "Install Redact on your computer" dialog links to `https://github.com/<owner>/<repo>/releases/latest` when the
app is built with `VITE_GITHUB_REPO=owner/repo`. Both the Pages and the Release workflows set this automatically;
for local builds it is empty and the dialog explains that no release exists yet.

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
scripts/        runtime asset copying, icons, desktop preparation, screenshot capture, build helpers
docs/           README screenshots and the GitHub social preview
tests/unit/     Vitest suites
```

## Licence

[MIT](LICENSE)
