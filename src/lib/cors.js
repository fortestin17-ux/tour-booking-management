// Cross-origin access for the API (/api/log and /api/v2/*).
// Same-origin calls need no CORS. Other origins are allowed only if listed in the
// comma-separated LOG_CORS_ORIGINS env var (e.g. an optional integration or a preview site).
// Every request still needs a signed-in account; CORS only decides which sites'
// pages may read the response.
const CORS = {
  'Access-Control-Allow-Methods': 'GET, POST, PATCH, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
};

export function corsFor(request, env) {
  const origin = request.headers.get('Origin') || '';
  const extra = String(env.LOG_CORS_ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean);
  const ok = origin && (origin === new URL(request.url).origin
    || extra.includes(origin));
  return ok ? { ...CORS, 'Access-Control-Allow-Origin': origin, Vary: 'Origin' } : { Vary: 'Origin' };
}

// Copy of `res` with this request's CORS headers (responses from next() are immutable).
export function withCors(request, env, res) {
  const headers = new Headers(res.headers);
  for (const [k, v] of Object.entries(corsFor(request, env))) headers.set(k, v);
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
}
