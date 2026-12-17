# Security policy

Redact handles documents that teachers upload, so untrusted input is treated carefully by design:

- DOCX files are read by inflating only `word/document.xml`, with a declared-size cap (zip-bomb guard); nothing in
  the archive is executed.
- PDFs, images and OCR are processed locally in the browser; files are never uploaded by the app.
- Lessons and sessions live in the browser's IndexedDB. Nothing is sent to a server by default. The only network
  request the app makes on its own is `GET /api/health` to check whether AI sentence writing is configured.
- The production build ships a strict Content-Security-Policy (`default-src 'self'`), injects no third-party
  scripts, and contains no secrets.
- The AI sentence endpoint is disabled in this release (`/api/health` reports `"ai": false`; other `/api/*` routes
  answer `503 ai-unconfigured`).

## Reporting a vulnerability

Please open a private security advisory through the repository's **Security** tab (GitHub advisories), or contact the
maintainer directly if you have their address. Include steps to reproduce and the affected file or screen. Please do
not open a public issue for security problems.

This is a volunteer-run project; there is no bug bounty, but reports are read and acknowledged as soon as possible.

## Secrets

Never commit API keys or tokens. The optional AI key, if a server adapter is added later, belongs in the host's
secret settings (for example Cloudflare Worker secrets), never in `.env` files, `wrangler.jsonc` or the client
bundle.
