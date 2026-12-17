/**
 * Build-time helpers used by vite.config.ts:
 *  - production Content-Security-Policy meta tag
 *  - versioned service worker generated from the real build output (offline shell + cached OCR assets)
 */
import { createHash } from 'node:crypto';
import { readdirSync, statSync, writeFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import type { Plugin } from 'vite';

/** Same-origin everything. OCR (wasm) and workers are the only extras. */
export const PRODUCTION_CSP = [
  "default-src 'self'",
  "script-src 'self' 'wasm-unsafe-eval'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self'",
  "connect-src 'self'",
  "worker-src 'self' blob:",
  "frame-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'none'",
].join('; ');

function walk(dir: string, base = dir): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    const st = statSync(full);
    if (st.isDirectory()) out.push(...walk(full, base));
    else out.push(relative(base, full).split(sep).join('/'));
  }
  return out;
}

export function serviceWorkerSource(precache: string[], version: string): string {
  return `/* Redact service worker — generated at build time. Do not edit dist/sw.js directly. */
const VERSION = ${JSON.stringify(version)};
const CORE = 'redact-core-' + VERSION;
const RUNTIME = 'redact-runtime-v1';
const PRECACHE = ${JSON.stringify(precache)};

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CORE);
    const scope = self.registration.scope;
    await Promise.all(PRECACHE.map(async (path) => {
      try {
        const url = new URL(path, scope).toString();
        const res = await fetch(url, { cache: 'reload' });
        if (res.ok) await cache.put(url, res);
      } catch (err) { /* a missing optional file must not block install */ }
    }));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((k) => k.startsWith('redact-core-') && k !== CORE).map((k) => caches.delete(k)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.includes('/api/')) return; // never cache generation requests

  if (req.mode === 'navigate') {
    event.respondWith((async () => {
      const cache = await caches.open(CORE);
      const shell = await cache.match(new URL('index.html', self.registration.scope).toString());
      if (shell) return shell;
      try { return await fetch(req); } catch (err) { return new Response('Offline and no cached copy of Redact is available yet.', { status: 503, headers: { 'content-type': 'text/plain' } }); }
    })());
    return;
  }

  event.respondWith((async () => {
    const core = await caches.open(CORE);
    const hit = await core.match(req, { ignoreSearch: true });
    if (hit) return hit;
    const runtime = await caches.open(RUNTIME);
    const cached = await runtime.match(req);
    if (cached) return cached;
    try {
      const res = await fetch(req);
      if (res && res.ok && res.type === 'basic' && /\\/ocr\\/|\\/icons\\//.test(url.pathname)) {
        runtime.put(req, res.clone()).catch(() => {});
      }
      return res;
    } catch (err) {
      if (req.destination === 'document') {
        const shell = await core.match(new URL('index.html', self.registration.scope).toString());
        if (shell) return shell;
      }
      throw err;
    }
  })());
});
`;
}

export function redactBuildExtras(): Plugin {
  let outDir = 'dist';
  return {
    name: 'redact-build-extras',
    configResolved(config) {
      outDir = config.build.outDir;
    },
    transformIndexHtml: {
      order: 'post',
      handler(html, ctx) {
        if (!ctx.server) {
          html = html.replace(
            '</title>',
            '</title>\n    <meta http-equiv="Content-Security-Policy" content="' + PRODUCTION_CSP + '" />',
          );
        }
        return html;
      },
    },
    closeBundle() {
      const files = walk(outDir);
      // OCR runtime + models (cached on first use by the runtime cache, not precached) and the SW itself are excluded.
      const precache = files
        .filter((f) => !f.startsWith('ocr/') && f !== 'sw.js' && !f.endsWith('.map'))
        .sort();
      const hash = createHash('sha256').update(precache.join('|'));
      for (const f of precache) {
        try {
          hash.update(statSync(join(outDir, f)).size.toString());
        } catch {
          /* ignore */
        }
      }
      const version = hash.digest('hex').slice(0, 10);
      writeFileSync(join(outDir, 'sw.js'), serviceWorkerSource(precache, version), 'utf8');
      // eslint-disable-next-line no-console
      console.log(`[redact] generated sw.js with ${precache.length} precached files (${version})`);
    },
  };
}
