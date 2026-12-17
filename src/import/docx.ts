/**
 * DOCX text extraction without executing or trusting anything in the file (blueprint §04).
 *
 * The ZIP is read with a size filter so only `word/document.xml` is ever inflated, and only if its declared
 * uncompressed size is within bounds (zip-bomb guard). The XML is tokenised with a small scanner rather than
 * a DOM, so paragraphs AND table rows keep their order and column structure (term<TAB>meaning), and no HTML
 * is ever produced.
 */
import type { BankLine } from '../core/bankTypes';
import { ImportError, LIMITS } from './limits';
import { loadFflate } from './runtime';

const DOCX_MIME = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

export function isDocxZip(bytes: Uint8Array): boolean {
  return bytes.length > 4 && bytes[0] === 0x50 && bytes[1] === 0x4b && (bytes[2] === 0x03 || bytes[2] === 0x05 || bytes[2] === 0x07);
}

function decodeXmlEntities(text: string): string {
  return text.replace(/&(#x[0-9a-fA-F]+|#\d+|amp|lt|gt|quot|apos);/g, (_whole, ent: string) => {
    switch (ent) {
      case 'amp':
        return '&';
      case 'lt':
        return '<';
      case 'gt':
        return '>';
      case 'quot':
        return '"';
      case 'apos':
        return "'";
      default: {
        const code = ent[1] === 'x' || ent[1] === 'X' ? parseInt(ent.slice(2), 16) : parseInt(ent.slice(1), 10);
        if (!Number.isFinite(code) || code <= 0 || code > 0x10ffff) return '';
        try {
          return String.fromCodePoint(code);
        } catch {
          return '';
        }
      }
    }
  });
}

/** Read `word/document.xml` from a DOCX archive with an expansion limit. */
export async function readDocxDocumentXml(bytes: Uint8Array): Promise<string> {
  if (!isDocxZip(bytes)) throw new ImportError('docxInvalid', 'not a zip archive');
  let files: Record<string, Uint8Array>;
  try {
    const { unzipSync } = await loadFflate();
    files = unzipSync(bytes.slice(), {
      filter(file) {
        // Only inflate the main document part; skip media, embeddings, macros and everything else.
        if (file.name !== 'word/document.xml') return false;
        // Zip-bomb guard: the declared uncompressed size must stay within bounds.
        if (typeof file.originalSize === 'number' && file.originalSize > LIMITS.maxDocxXmlBytes) {
          throw new ImportError('docxInvalid', 'document.xml too large');
        }
        return true;
      },
    });
  } catch (err) {
    if (err instanceof ImportError) throw err;
    throw new ImportError('docxInvalid', err instanceof Error ? err.message : 'unzip failed');
  }
  const documentXml = files['word/document.xml'];
  if (!documentXml) throw new ImportError('docxInvalid', 'missing word/document.xml');
  if (documentXml.length > LIMITS.maxDocxXmlBytes) throw new ImportError('docxInvalid', 'document.xml too large');
  return new TextDecoder('utf-8').decode(documentXml);
}

/**
 * Turn WordprocessingML into plain text lines:
 *  - body paragraphs → one line each
 *  - table rows → one line per row, cells joined with TAB (term<TAB>meaning pairing survives)
 *  - `<mc:Fallback>` duplicates and deleted text (`w:delText`) are ignored
 */
export function docxXmlToLines(xml: string): string[] {
  const out: string[] = [];
  let paragraph = '';
  let inParagraph = false;
  let inText = false;
  let cellDepth = 0;
  let cellText = '';
  let rowCells: string[] | null = null;
  let tableDepth = 0;
  let skipDepth = 0; // inside mc:Fallback: duplicate content
  let deletedDepth = 0; // inside w:del / w:moveFrom: tracked deletions

  const flushParagraph = () => {
    if (skipDepth > 0 || deletedDepth > 0) {
      paragraph = '';
      return;
    }
    // Collapse runs of spaces but keep tabs written as <w:tab/> (used by the tricky-text test and real indents).
    const pieces = paragraph
      .split('\n')
      .map((p) =>
        p
          .replace(/[^\S\n\t]+/g, ' ')
          .replace(/ *\t */g, '\t')
          .trim(),
      );
    paragraph = '';
    for (const piece of pieces) {
      if (!piece) continue;
      if (cellDepth > 0) {
        cellText = cellText ? `${cellText} ${piece}` : piece;
      } else {
        out.push(piece);
      }
    }
  };

  const tagRe = /<[^>]*>|[^<]+/g;
  let match: RegExpExecArray | null;
  while ((match = tagRe.exec(xml)) !== null) {
    const token = match[0];
    if (token.charCodeAt(0) !== 0x3c) {
      // Character data: only inside <w:t> and not inside skipped regions.
      if (inText && skipDepth === 0 && deletedDepth === 0) paragraph += decodeXmlEntities(token);
      continue;
    }
    if (token.startsWith('<?') || token.startsWith('<!')) continue;
    const closing = token[1] === '/';
    const selfClosing = token.endsWith('/>');
    const name = /^<\/?\s*([\w:.-]+)/.exec(token)?.[1] ?? '';
    if (!name) continue;
    switch (name) {
      case 'w:tbl':
        if (!selfClosing) tableDepth += closing ? -1 : 1;
        if (tableDepth < 0) tableDepth = 0;
        break;
      case 'mc:Fallback':
        if (!selfClosing) skipDepth = Math.max(0, skipDepth + (closing ? -1 : 1));
        break;
      case 'w:del':
      case 'w:moveFrom':
        if (!selfClosing) deletedDepth = Math.max(0, deletedDepth + (closing ? -1 : 1));
        break;
      case 'w:tr':
        if (closing) {
          if (rowCells && rowCells.some((c) => c.trim())) out.push(rowCells.map((c) => c.replace(/\s+/g, ' ').trim()).join('\t'));
          rowCells = null;
        } else if (!selfClosing) {
          rowCells = [];
        }
        break;
      case 'w:tc':
        if (closing) {
          cellDepth = Math.max(0, cellDepth - 1);
          if (rowCells) rowCells.push(cellText);
          cellText = '';
        } else if (!selfClosing) {
          cellDepth += 1;
          cellText = '';
        }
        break;
      case 'w:p':
        if (closing) {
          inParagraph = false;
          flushParagraph();
        } else if (!selfClosing) {
          inParagraph = true;
          paragraph = '';
        }
        break;
      case 'w:t':
        if (closing) inText = false;
        else if (!selfClosing) inText = true;
        else inText = false;
        break;
      case 'w:tab':
        if (inParagraph && skipDepth === 0 && deletedDepth === 0) paragraph += cellDepth > 0 ? ' ' : '\t';
        break;
      case 'w:br':
      case 'w:cr':
        if (inParagraph && skipDepth === 0 && deletedDepth === 0) paragraph += cellDepth > 0 ? ' ' : '\n';
        break;
      default:
        break;
    }
  }
  return out.filter((line) => line.trim().length > 0);
}

/** Full DOCX → bank lines pipeline. */
export async function docxToLines(bytes: Uint8Array, sourceId: string, filename?: string): Promise<BankLine[]> {
  const xml = await readDocxDocumentXml(bytes);
  const raw = docxXmlToLines(xml);
  return raw.map((text, i) => ({ sourceId, filename, row: i + 1, text }));
}

export { DOCX_MIME };
