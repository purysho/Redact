#!/usr/bin/env node
/**
 * Prepare the Electron shell: copy the self-hosted OCR/PDF runtime assets into public/, build the web app with
 * Vite, copy the finished `dist/` folder to `desktop/renderer/` and place the 512px app icon where
 * electron-builder looks for it. The desktop app then ships exactly the same files as the website.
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
const icon = join(root, 'public', 'icons', 'icon-512.png');
if (existsSync(icon)) copyFileSync(icon, join(buildDir, 'icon.png'));

console.log('[redact] desktop/renderer updated from dist/');
console.log('[redact] next: cd desktop && npm install && npm start   (or npm run dist to build an installer)');
