// ═══════════════════════════════════════════════════════════════════════════
//  v2/src/lib/api.js   —  NEW VERSION 2.0
//  프론트 공용 API 클라이언트. 401 이 오면 자동으로 refresh 후 1회 재시도한다.
// ═══════════════════════════════════════════════════════════════════════════

let csrfToken = null;
export const setCsrfToken = (t) => { csrfToken = t; };
export const getCsrfToken = () => csrfToken;

let refreshing = null;   // 동시 401 이 여러 개 떠도 refresh 는 한 번만

async function refresh() {
  refreshing ??= fetch('/api/v2/auth/refresh', { method: 'POST', credentials: 'same-origin' })
    .then((r) => (r.ok ? r.json() : null))
    .then((d) => { if (d?.csrfToken) csrfToken = d.csrfToken; return d; })
    .finally(() => { refreshing = null; });
  return refreshing;
}

export async function api(path, { method = 'GET', body, signal, retry = true } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (csrfToken && !['GET', 'HEAD'].includes(method)) headers['X-CSRF-Token'] = csrfToken;

  const res = await fetch(path, {
    method, headers, signal,
    credentials: 'same-origin',
    body: body === undefined ? undefined : JSON.stringify(body),
  });

  if (res.status === 401 && retry) {
    const ok = await refresh();
    if (ok) return api(path, { method, body, signal, retry: false });
  }

  const text = await res.text();
  let data;
  try { data = text ? JSON.parse(text) : {}; } catch { data = { raw: text }; }

  if (!res.ok) {
    const err = new Error(data.error || data.message || `HTTP ${res.status}`);
    err.status = res.status; err.data = data;
    throw err;
  }
  return data;
}

export const login = (gate, username, password) =>
  api('/api/v2/auth/login', { method: 'POST', body: { gate, username, password } })
    .then((d) => { if (d.csrfToken) csrfToken = d.csrfToken; return d; });

export const logout  = () => api('/api/v2/auth/logout', { method: 'POST' });
export const me      = () => api('/api/v2/auth/me');
