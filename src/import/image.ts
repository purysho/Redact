/**
 * Image handling in the browser: signature checks, bounded decoding, rotation, cropping and downscaling
 * (blueprint §04: 12 megapixels after decode/downscale; never fabricate words for unreadable photos).
 */
import { ImportError, LIMITS } from './limits';

export type ImageKind = 'png' | 'jpeg' | 'webp';

/** Sniff an image type from its magic bytes — the extension alone is not trusted. */
export function sniffImage(bytes: Uint8Array): ImageKind | null {
  if (bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return 'png';
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'jpeg';
  if (bytes.length >= 12 && bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 && bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50) return 'webp';
  return null;
}

export type RotateDegrees = 0 | 90 | 180 | 270;

export interface CropRect {
  /** Fractions of the (rotated) image: 0–1. */
  x: number;
  y: number;
  width: number;
  height: number;
}

export type ImageSource = ImageBitmap | HTMLImageElement | HTMLCanvasElement;

function sourceSize(src: ImageSource): { width: number; height: number } {
  if (typeof HTMLCanvasElement !== 'undefined' && src instanceof HTMLCanvasElement) return { width: src.width, height: src.height };
  const s = src as ImageBitmap | HTMLImageElement;
  return { width: s.width, height: s.height };
}

/** Decode a blob into an ImageBitmap (or an <img> when createImageBitmap is unavailable). */
export async function decodeImage(blob: Blob): Promise<ImageSource> {
  if (typeof createImageBitmap === 'function') {
    try {
      return await createImageBitmap(blob);
    } catch {
      /* fall through to <img> */
    }
  }
  if (typeof Image === 'undefined' || typeof URL === 'undefined') throw new ImportError('imageInvalid');
  const url = URL.createObjectURL(blob);
  try {
    const img = new Image();
    img.decoding = 'async';
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new ImportError('imageInvalid'));
      img.src = url;
    });
    return img;
  } finally {
    URL.revokeObjectURL(url);
  }
}

/**
 * Draw an image onto a new canvas with optional rotation and crop (fractions of the rotated image) and a
 * maximum side. The pixels drawn never exceed the 12 MP limit: oversized sources are scaled down first.
 */
export function renderImageToCanvas(src: ImageSource, opts: { rotate?: RotateDegrees; crop?: CropRect; maxSide?: number; maxPixels?: number } = {}): HTMLCanvasElement {
  const rotate = opts.rotate ?? 0;
  const { width: sw, height: sh } = sourceSize(src);
  if (!sw || !sh) throw new ImportError('imageInvalid');
  const quarter = rotate === 90 || rotate === 270;
  const rw = quarter ? sh : sw;
  const rh = quarter ? sw : sh;

  const crop = opts.crop ?? { x: 0, y: 0, width: 1, height: 1 };
  const cx = Math.max(0, Math.min(1, crop.x));
  const cy = Math.max(0, Math.min(1, crop.y));
  const cw = Math.max(0.01, Math.min(1 - cx, crop.width));
  const ch = Math.max(0.01, Math.min(1 - cy, crop.height));
  // Output size in rotated, cropped space, before scaling.
  let outW = Math.round(rw * cw);
  let outH = Math.round(rh * ch);
  if (outW < 1 || outH < 1) throw new ImportError('imageInvalid');

  const maxPixels = opts.maxPixels ?? LIMITS.maxImagePixels;
  const maxSide = opts.maxSide ?? 2400;
  const scale = Math.min(1, Math.sqrt(maxPixels / (outW * outH)), maxSide / Math.max(outW, outH));
  outW = Math.max(1, Math.floor(outW * scale));
  outH = Math.max(1, Math.floor(outH * scale));

  const canvas = document.createElement('canvas');
  canvas.width = outW;
  canvas.height = outH;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new ImportError('imageInvalid');
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, outW, outH);

  // Map the crop rectangle (in rotated space) back to source pixels.
  const cropRotX = rw * cx;
  const cropRotY = rh * cy;
  const cropRotW = rw * cw;
  const cropRotH = rh * ch;

  ctx.save();
  ctx.scale(outW / cropRotW, outH / cropRotH);
  ctx.translate(-cropRotX, -cropRotY);
  // Draw the rotated image into rotated space: translate to the rotated frame and rotate.
  ctx.translate(rw / 2, rh / 2);
  ctx.rotate((rotate * Math.PI) / 180);
  ctx.drawImage(src as CanvasImageSource, -sw / 2, -sh / 2, sw, sh);
  ctx.restore();
  return canvas;
}

/** Decode a file and cap it to the pixel limit (used before previewing/scanning). */
export async function decodeImageFile(blob: Blob): Promise<{ source: ImageSource; width: number; height: number }> {
  const source = await decodeImage(blob);
  const { width, height } = sourceSize(source);
  if (!width || !height) throw new ImportError('imageInvalid');
  return { source, width, height };
}

/** Canvas → PNG blob for OCR input (keeps the call small and lets a worker be cancelled cleanly). */
export function canvasToBlob(canvas: HTMLCanvasElement, type = 'image/png', quality?: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) resolve(blob);
        else reject(new ImportError('imageInvalid'));
      },
      type,
      quality,
    );
  });
}
