#!/usr/bin/env node
/**
 * Prepare the Electron shell: copy the self-hosted OCR/PDF runtime assets into public/, build the web app with
 * Vite, copy the finished `dist/` folder to `desktop/renderer/` and place the 1024px app icon where
 * electron-builder looks for it. The desktop app then ships exactly the same files as the website.
 * `VITE_GITHUB_REPO=owner/name` (set by the workflows) links the in-app download dialog to the releases page.
 *
 * Usage: npm run desktop:prepare   (then: cd desktop && npm install && npm start)
 */
import { copyFileSync, cpSync, existsSync, mkdirSync, rmSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import './copy-vendor-assets.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const dist = join(root, 'dist');
const renderer = join(root, 'desktop', 'renderer');
const buildDir = join(root, 'desktop', 'build');

const { build } = await import('vite');
await build({ root, logLevel: 'info' });

if (!existsSync(join(dist, 'index.html'))) {
  console.error('[redact] vite build did not produce dist/index.html');
  process.exit(1);
}

rmSync(renderer, { recursive: true, force: true });
mkdirSync(renderer, { recursive: true });
cpSync(dist, renderer, { recursive: true });

mkdirSync(buildDir, { recursive: true });
// electron-builder turns this 1024 px PNG into the Windows .ico and the macOS .icns by itself.
const icon = join(root, 'public', 'icons', 'icon-1024.png');
if (existsSync(icon)) {
  copyFileSync(icon, join(buildDir, 'icon.png'));
} else {
  const fallback = join(root, 'public', 'icons', 'icon-512.png');
  if (existsSync(fallback)) copyFileSync(fallback, join(buildDir, 'icon.png'));
}

console.log('[redact] desktop/renderer updated from dist/');
console.log('[redact] next: cd desktop && npm install && npm start   (or npm run dist to build an installer)');
