/**
 * Redact Worker entry: serves the built static app (env.ASSETS) and a tiny health endpoint.
 * AI sentence writing is OFF unless AI_API_KEY and AI_MODEL are configured on the server; this build
 * ships the adapter disabled and reports that honestly, so the client only ever uses offline templates.
 */
export interface Env {
  ASSETS: { fetch(request: Request): Promise<Response> };
}

const JSON_HEADERS = { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' };

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === '/api/health') {
      return new Response(JSON.stringify({ ok: true, ai: false }), { headers: JSON_HEADERS });
    }
    if (url.pathname.startsWith('/api/')) {
      return new Response(JSON.stringify({ ok: false, error: 'ai-unconfigured' }), { status: 503, headers: JSON_HEADERS });
    }
    return env.ASSETS.fetch(request);
  },
};
