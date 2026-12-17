/**
 * Runtime loaders for the three heavy engines (fflate for DOCX unzip, PDF.js and Tesseract.js).
 *
 * None of them is bundled: their browser builds are copied next to the app under public/vendor and
 * public/ocr by scripts/copy-vendor-assets.mjs and imported at run time from an absolute URL. That keeps
 * the app shell small, lets the OCR/PDF data be cached on first use, and avoids pulling Node-oriented
 * package entry points into a browser bundle.
 */
type TesseractModule = typeof import('tesseract.js');
type PdfJsModule = typeof import('pdfjs-dist');

export interface FflateModule {
  unzipSync(
    data: Uint8Array,
    opts?: { filter?: (file: { name: string; size: number; originalSize: number; compression: number }) => boolean },
  ): Record<string, Uint8Array>;
}

function assetUrl(path: string): string {
  return new URL(path, document.baseURI).href;
}

/** `import()` hidden behind Function so no bundler tries to resolve the URL at build time. */
function runtimeImport(url: string): Promise<Record<string, unknown>> {
  return (Function('u', 'return import(u)') as (u: string) => Promise<Record<string, unknown>>)(url);
}

let fflatePromise: Promise<FflateModule> | null = null;

/**
 * Inject the module directly. Unit tests run in Node's module sandbox, where the Function-based dynamic
 * import used for browsers is unavailable, so tests supply `fflate` themselves.
 */
export function setFflateRuntime(mod: FflateModule): void {
  fflatePromise = Promise.resolve(mod);
}

/** Load the browser build of fflate from `vendor/fflate.mjs` (in Node tests: from public/vendor). */
export function loadFflate(): Promise<FflateModule> {
  if (!fflatePromise) {
    const url = typeof document !== 'undefined' ? assetUrl('vendor/fflate.mjs') : new URL('../../public/vendor/fflate.mjs', import.meta.url).href;
    fflatePromise = runtimeImport(url).then((mod) => {
      const named = typeof mod.unzipSync === 'function' ? mod : (mod.default as Record<string, unknown> | undefined);
      if (!named || typeof named.unzipSync !== 'function') throw new Error('fflate runtime missing');
      return named as unknown as FflateModule;
    });
  }
  return fflatePromise;
}

/** Load the browser build of Tesseract.js from `ocr/tesseract.esm.min.js`. */
export async function loadTesseract(): Promise<TesseractModule> {
  const mod = await runtimeImport(assetUrl('ocr/tesseract.esm.min.js'));
  const named = typeof mod.createWorker === 'function' ? mod : (mod.default as Record<string, unknown> | undefined);
  if (!named || typeof named.createWorker !== 'function') throw new Error('tesseract runtime missing');
  return named as unknown as TesseractModule;
}

/** Load the browser build of PDF.js from `vendor/pdf.mjs`. */
export async function loadPdfJs(): Promise<PdfJsModule> {
  const mod = await runtimeImport(assetUrl('vendor/pdf.mjs'));
  const named = typeof mod.getDocument === 'function' ? mod : (mod.default as Record<string, unknown> | undefined);
  if (!named || typeof named.getDocument !== 'function') throw new Error('pdf.js runtime missing');
  return named as unknown as PdfJsModule;
}
