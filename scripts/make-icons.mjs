#!/usr/bin/env node
/**
 * Draw the Redact app icons (public/icons/icon-192.png, icon-512.png, icon-1024.png) with no dependencies.
 * The 1024 px file is what electron-builder turns into the Windows .ico and the macOS .icns.
 * The mark is the same as public/favicon.svg: three redaction bars on ink, the last one breaking out in lime.
 * Shapes are rasterised at 4× and box-filtered down for clean edges.
 */
import { deflateSync } from 'node:zlib';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(root, 'public', 'icons');

// ── tiny PNG encoder (RGBA, 8-bit) ──────────────────────────────────────────
const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body), 0);
  return Buffer.concat([len, body, crc]);
}

function encodePng(width, height, rgba) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // colour type RGBA
  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 0; // filter: none
    Buffer.from(rgba.buffer, rgba.byteOffset + y * stride, stride).copy(raw, y * (stride + 1) + 1);
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

// ── drawing ─────────────────────────────────────────────────────────────────
function inRoundRect(x, y, rx, ry, rw, rh, r) {
  if (x < rx || y < ry || x > rx + rw || y > ry + rh) return false;
  const dx = Math.max(rx + r - x, 0, x - (rx + rw - r));
  const dy = Math.max(ry + r - y, 0, y - (ry + rh - r));
  return dx * dx + dy * dy <= r * r;
}

function hex(value, alpha = 1) {
  const n = parseInt(value.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255, Math.round(alpha * 255)];
}

function over(dst, i, src) {
  const a = src[3] / 255;
  const da = dst[i + 3] / 255;
  const outA = a + da * (1 - a);
  if (outA === 0) return;
  for (let c = 0; c < 3; c++) dst[i + c] = Math.round((src[c] * a + dst[i + c] * da * (1 - a)) / outA);
  dst[i + 3] = Math.round(outA * 255);
}

const INK = hex('#18181B');
const PAPER = hex('#F8FAFC');
const LIME = hex('#A3E635');
const LIME_SOFT = hex('#A3E635', 0.35);

/** Bars in the 40×40 viewBox of favicon.svg. */
const BARS = [
  [9, 11, 22, 4.4, 1.6, PAPER],
  [9, 18, 14, 4.4, 1.6, PAPER],
  [9, 25, 8, 4.4, 1.6, LIME],
  [19.5, 25, 11.5, 4.4, 1.6, LIME_SOFT],
];

function drawIcon(size) {
  const S = 4; // supersample
  const W = size * S;
  const big = new Uint8Array(W * W * 4);
  const k = W / 40;
  for (let y = 0; y < W; y++) {
    for (let x = 0; x < W; x++) {
      const px = (x + 0.5) / k;
      const py = (y + 0.5) / k;
      const i = (y * W + x) * 4;
      if (inRoundRect(px, py, 2, 2, 36, 36, 10)) over(big, i, INK);
      for (const [bx, by, bw, bh, br, color] of BARS) {
        if (inRoundRect(px, py, bx, by, bw, bh, br)) over(big, i, color);
      }
    }
  }
  // Box-filter down.
  const out = new Uint8Array(size * size * 4);
  const n = S * S;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let r = 0, g = 0, b = 0, a = 0;
      for (let sy = 0; sy < S; sy++) {
        for (let sx = 0; sx < S; sx++) {
          const i = ((y * S + sy) * W + (x * S + sx)) * 4;
          const alpha = big[i + 3] / 255;
          r += big[i] * alpha;
          g += big[i + 1] * alpha;
          b += big[i + 2] * alpha;
          a += alpha;
        }
      }
      const o = (y * size + x) * 4;
      if (a > 0) {
        out[o] = Math.round(r / a);
        out[o + 1] = Math.round(g / a);
        out[o + 2] = Math.round(b / a);
      }
      out[o + 3] = Math.round((a / n) * 255);
    }
  }
  return encodePng(size, size, out);
}

mkdirSync(OUT, { recursive: true });
for (const size of [192, 512, 1024]) {
  const png = drawIcon(size);
  writeFileSync(join(OUT, `icon-${size}.png`), png);
  console.log(`[redact] wrote public/icons/icon-${size}.png (${png.length} bytes)`);
}
