# Redact — build status

Source of truth for what exists, what is verified, and what is not. Updated 2026-12-17.

## State: v1.0 feature-complete for the P0 web app; desktop installer pipeline written but not yet run; AI adapter not built

Last checks (Linux VM, after the screenshot work): `tsc --noEmit` exit 0, Vitest 111/111, `npm run build` exit 0
(`sw.js` precaches 12 files), `npm run screenshots` exit 0. README screenshots (`docs/screenshots/01-home.png` …
`06-cloze.png`, 1440×900) and `docs/social-preview.png` (1280×640) were captured from the production build with
headless Chromium (`scripts/capture-screenshots.mjs`, `playwright-core` 1.66.0 installed with `--no-save`) and
inspected: toast-free, Chinese hint glyphs render, the progressive card hides the target word. The 1024 px icon
is generated (`npm run icons`) and the release/download-dialog work from the previous turn is included.

The web app builds, is covered by unit tests, and was exercised in a browser preview. The Electron shell and
GitHub Actions workflows are written but have not been run in CI or used to produce installers. AI sentence writing
is not implemented.

## Verified

- `npx tsc --noEmit` — exits 0.
- `npx vitest run` — 4 files, 111 tests passing (core, import, storage, i18n). Run both in a clean Linux checkout
  (npm 12 / Node 24) and on Windows PowerShell (Node + npm from npmjs, project extracted to
  `C:\Users\olive\Downloads\Redact`).
- `npm run build` — succeeds: type-check, Vite build, runtime assets copied to `dist/vendor` and `dist/ocr`
  (PDF.js, Tesseract.js core + `eng`/`chi_sim` data, fflate), `dist/sw.js` generated with 11 precached files,
  CSP meta tag injected.
- Browser preview (Chromium, desktop viewport): home screen; sample lesson opens in Review; Continue reaches
  Sentences with ten pre-approved template sentences; Present opens the dark activity chooser; starting Progressive
  disappearance shows the first card with redaction bars; pressing `T` shows the Chinese hint and the footer button
  changes to "Hide hint". No console or page errors in those checks. The Chinese-interface strings were checked by
  the i18n test (identical keys/placeholders) but the zh-Hans screens were not visually inspected.

## Implemented but not yet exercised end to end in a browser

- **Import**: TXT/CSV and DOCX parsing are unit-tested (including zip-bomb guard); PDF text extraction is
  unit-tested with a real PDF; image decode, camera scan and Tesseract OCR code paths exist and runtime assets are
  copied at build time, but a full upload/scan was not run in the preview. Not verified on a real phone camera.
- **Present**: Vocabulary cloze, Mark text, Sentence reconstruction, timer, fullscreen and the keyboard shortcuts
  are implemented; only Progressive disappearance and the `T` hint toggle were exercised in the preview.
- **Storage**: IndexedDB persistence, backup export/import, memory fallback and prefs are unit-tested against fake
  IndexedDB; not verified across real browser restarts.
- **Service worker / PWA install**: `sw.js` is generated at build time; offline reload and "Install app" were not
  tested in a browser.
- **Electron desktop shell** (`desktop/`): main process, preload, electron-builder config (one-click NSIS, DMG +
  zip for x64/arm64, AppImage + deb, 1024 px icon) and `scripts/prepare-desktop.mjs` are written and the prepare
  step runs; Electron is not installed in the build workspace, so `npm start` and `npm run dist` have never been
  run and no installer exists yet.
- **GitHub workflows**: `.github/workflows/{ci,pages,release}.yml` are written but have never run on GitHub.
  `release.yml` builds on a `v*` tag or manual dispatch: a matrix job builds the Windows NSIS installer, macOS
  DMG/zip (x64 + arm64) and Linux AppImage/deb without publishing, then a single job creates or updates the GitHub
  Release and attaches the files using the preinstalled `gh` CLI. Config was reviewed by hand only; the first run
  on GitHub is the real test.
- **In-app download dialog link**: when built with `VITE_GITHUB_REPO=owner/repo` (set automatically by the Pages and
  Release workflows) the "Install Redact on your computer" dialog links to the repository's Releases page. The
  empty-URL fallback was seen in the preview; the link branch was not exercised in a browser.

## Not built

- **Optional AI sentence adapter** (`/api/generate`): not implemented. `server/worker.ts` answers `/api/health`
  with `{ "ok": true, "ai": false }` and other `/api/*` routes with `503 ai-unconfigured`. The Sentences screen
  offers the AI engine option but shows an "unavailable" notice when selected. No `AI_API_KEY` secret is declared.
- Installers for Windows/macOS/Linux, hosted web deployment and a published GitHub repository.

## How to run

```bash
npm install
npm run dev       # http://localhost:5173
npm run typecheck
npm test
npm run build
```

## How to continue

1. Run `npm run dev` and exercise the import paths (TXT, CSV, DOCX, text PDF, scanned PDF, photo) in a browser.
2. `npm run desktop:prepare`, then `cd desktop && npm install && npm start` to smoke-test the Electron shell; then
   `npm run dist` on each OS (or push a `v*` tag for the release workflow).
3. Decide whether the optional AI adapter is wanted; if so, add it behind a Worker secret and keep AI off by default.
4. Only tag v1.0 after the features above are marked verified with real evidence.

Never commit secrets: an AI key belongs in Worker secrets (or the host's secret settings), never in files.
