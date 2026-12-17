/**
 * Ambient types for the browser ESM files of PDF.js and Tesseract.js, which are imported by file path
 * in src/import/runtime.ts so bundlers pick the browser builds. Their public API is the package's own.
 */
declare module 'pdfjs-dist/build/pdf.mjs' {
  export * from 'pdfjs-dist';
}

declare module 'tesseract.js/dist/tesseract.esm.min.js' {
  export * from 'tesseract.js';
}
