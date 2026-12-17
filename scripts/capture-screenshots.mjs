#!/usr/bin/env node
/**
 * Capture the README screenshots in docs/screenshots/ from the real production build.
 *
 *   npm install
 *   npm install --no-save playwright-core
 *   npx playwright-core install chromium-headless-shell
 *   npm run screenshots
 *
 * The script builds the web app into dist/, serves it with `vite preview`, drives the sample lesson with a
 * headless Chromium (the same clicks a teacher makes: Home → Review → Sentences → Present) and writes:
 *
 *   docs/screenshots/01-home.png          Home: paste, upload, scan, sample lesson
 *   docs/screenshots/02-review.png        Review: editable vocabulary bank
 *   docs/screenshots/03-sentences.png     Sentences: settings and editable offline-template sentences
 *   docs/screenshots/04-chooser.png       Present: activity chooser and keyboard shortcuts
 *   docs/screenshots/05-progressive.png   Present: progressive disappearance with the hint shown
 *   docs/screenshots/06-cloze.png         Present: vocabulary cloze with the hint shown
 *   docs/social-preview.png               GitHub social preview (1280 × 640, a presentation slide)
 *
 * `playwright-core` is intentionally not a dependency: only this script needs it, and only when the UI changes.
 */
import { mkdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import './copy-vendor-assets.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const outDir = join(root, 'docs', 'screenshots');
mkdirSync(outDir, { recursive: true });

let chromium;
try {
  ({ chromium } = await import('playwright-core'));
} catch {
  console.error('[redact] playwright-core is not installed. Run: npm install --no-save playwright-core && npx playwright-core install chromium-headless-shell');
  process.exit(1);
}

const { build, preview } = await import('vite');
await build({ root, logLevel: 'warn' });

const server = await preview({ root, preview: { port: 4174, strictPort: false }, logLevel: 'warn' });
const url = server.resolvedUrls?.local?.[0] ?? 'http://localhost:4174/';

const browser = await chromium.launch({ args: ['--no-sandbox'] });
let exitCode = 0;

async function openPage(viewport) {
  const context = await browser.newContext({ viewport, deviceScaleFactor: 1, locale: 'en-GB', colorScheme: 'light' });
  const page = await context.newPage();
  page.on('pageerror', (err) => console.warn('[redact] page error:', err.message));
  await page.goto(url, { waitUntil: 'load' });
  await page.waitForSelector('.sample-panel');
  return { context, page };
}

/** Wait until notification toasts have faded so they never overlap a screenshot. */
async function settle(page) {
  await page
    .waitForFunction(() => document.querySelectorAll('.toast').length === 0, undefined, { timeout: 6000 })
    .catch(() => undefined);
  await page.waitForTimeout(350);
}

async function shot(page, name) {
  await settle(page);
  const file = join(outDir, name);
  await page.screenshot({ path: file, fullPage: false });
  console.log('[redact] wrote docs/screenshots/' + name);
}

/** Home → sample lesson → Review → Sentences → Present chooser. */
async function walkToChooser(page) {
  await page.click('.sample-panel');
  await page.waitForSelector('.side-panel .btn-primary');
  await page.click('.side-panel .btn-primary');
  await page.waitForSelector('.gen-foot .btn-primary');
  await page.waitForSelector('.gen-card');
  await page.click('.gen-foot .btn-primary');
  await page.waitForSelector('.chooser-actions .p-btn.primary');
}

/**
 * Open Progressive disappearance on the sample lesson with the hint toggled on (T).
 * The hidden words are seeded from the session seed and the card id, so the first card differs on every run.
 * Retry with a fresh sample until the target word itself ("ambulance") is one of the hidden words.
 */
async function openProgressiveSlide({ width, height }) {
  for (let attempt = 0; attempt < 15; attempt++) {
    const session = await openPage({ width, height });
    await walkToChooser(session.page);
    await session.page.click('.chooser-mode:nth-child(3)');
    await session.page.click('.chooser-actions .p-btn.primary');
    await session.page.waitForSelector('.present-bottom');
    const targetVisible = await session.page.evaluate(() => {
      const sentence = document.querySelector('.p-sentence');
      return sentence ? sentence.textContent.includes('ambulance') : true;
    });
    if (!targetVisible) {
      await session.page.keyboard.press('t');
      await settle(session.page);
      return session;
    }
    await session.context.close();
  }
  throw new Error('no progressive seed hid the target word after 15 attempts');
}

try {
  // ── desktop flow ──────────────────────────────────────────────────────────
  const { context, page } = await openPage({ width: 1440, height: 900 });

  // 01 Home
  await page.waitForTimeout(500);
  await shot(page, '01-home.png');

  // 02 Review
  await page.click('.sample-panel');
  await page.waitForSelector('.side-panel .btn-primary');
  await shot(page, '02-review.png');

  // 03 Sentences
  await page.click('.side-panel .btn-primary');
  await page.waitForSelector('.gen-card');
  await shot(page, '03-sentences.png');

  // 04 Activity chooser
  await page.click('.gen-foot .btn-primary');
  await page.waitForSelector('.chooser-actions .p-btn.primary');
  await shot(page, '04-chooser.png');

  await context.close();

  // 05 Progressive disappearance: target word hidden, hint toggled on (T)
  const progressive = await openProgressiveSlide({ width: 1440, height: 900 });
  await shot(progressive.page, '05-progressive.png');
  await progressive.context.close();

  // 06 Vocabulary cloze: fresh load so it starts from the beginning
  const second = await openPage({ width: 1440, height: 900 });
  await walkToChooser(second.page);
  await second.page.click('.chooser-mode:nth-child(2)');
  await second.page.click('.chooser-actions .p-btn.primary');
  await second.page.waitForSelector('.present-bottom');
  await shot(second.page, '06-cloze.png');
  await second.context.close();

  // Social preview: a presentation slide at 1280 × 640 (GitHub's recommended size)
  const social = await openProgressiveSlide({ width: 1280, height: 640 });
  await social.page.screenshot({ path: join(root, 'docs', 'social-preview.png') });
  console.log('[redact] wrote docs/social-preview.png');
  await social.context.close();
} catch (err) {
  exitCode = 1;
  console.error('[redact] screenshot capture failed:', err);
} finally {
  await browser.close();
  await new Promise((resolveClose) => server.httpServer.close(resolveClose));
  process.exit(exitCode);
}
