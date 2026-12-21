// Demo mode backend: runs in the browser when no Supabase project is configured.
// It provides (1) a small stand-in for the Supabase client (sign-in, get_my_access, login_email) and
// (2) handlers for the REST endpoints the app calls (/api/log and /api/v2/*), all backed by
// localStorage. Loaded on demand by demo-boot.js; never used when Supabase is configured.

const KEY = 'booking:demo:v1';
const SESSION_KEY = 'booking:demo:session';
const ROLES = ['ADMIN', 'MANAGER', 'STAFF'];

/* ── Permissions (same codes and role defaults as supabase/migrations/0001_init.sql) ─────────────── */
const PERMS = [
  ['svc.airport.view', 'sidebar', '1. Airport', 10], ['svc.airport.edit', 'sidebar', '1. Airport — write', 11],
  ['svc.cartour.view', 'sidebar', '2. Car Tour', 20], ['svc.cartour.edit', 'sidebar', '2. Car Tour — write', 21],
  ['svc.taxi.view', 'sidebar', '3. Taxi', 30], ['svc.taxi.edit', 'sidebar', '3. Taxi — write', 31],
  ['svc.scheduled.view', 'sidebar', '4. Scheduled Tour', 40], ['svc.scheduled.edit', 'sidebar', '4. Scheduled — write', 41],
  ['svc.legacy.view', 'sidebar', 'Retired services (history only)', 90],
  ['tab.driver.view', 'detail', '1. Driver', 110], ['tab.guest.view', 'detail', '2. Guest', 120],
  ['tab.calendar.view', 'detail', 'G. Calendar', 130], ['tab.calendar.submit', 'detail', 'G. Calendar submit', 131],
  ['quote.compare.view', 'quote', 'Quote Comparison', 210], ['quote.compare.import', 'quote', 'Rate import', 211],
  ['history.view.own', 'history', 'History (own)', 310], ['history.view.all', 'history', 'History (all)', 311],
  ['history.edit', 'history', 'History edit', 312], ['history.delete', 'history', 'History delete', 313],
  ['history.calendar.push', 'history', 'Save to Calendar', 314],
  ['ai.parse.run', 'settings', 'AI Auto-Analysis', 410],
  ['settings.view', 'settings', 'Settings page', 510], ['settings.users.manage', 'settings', 'User management', 511],
  ['settings.perms.manage', 'settings', 'Permission control', 512], ['settings.api.manage', 'settings', 'API integration keys', 513],
  ['settings.audit.view', 'settings', 'Audit log', 514],
].map(([code, category, label, sort_order]) => ({ code, category, label_ko: label, label_en: label, sort_order }));

const STAFF_CODES = ['svc.airport.view', 'svc.airport.edit', 'svc.cartour.view', 'svc.cartour.edit', 'svc.taxi.view', 'svc.taxi.edit',
  'svc.scheduled.view', 'svc.scheduled.edit', 'svc.legacy.view', 'tab.driver.view', 'tab.guest.view', 'tab.calendar.view',
  'tab.calendar.submit', 'quote.compare.view', 'history.view.own', 'history.edit', 'history.calendar.push', 'ai.parse.run'];
const MANAGER_EXCLUDE = ['settings.perms.manage', 'settings.api.manage', 'settings.audit.view'];
const ROLE_PERMS = [
  ...PERMS.map((p) => ({ role: 'ADMIN', code: p.code })),
  ...PERMS.filter((p) => !MANAGER_EXCLUDE.includes(p.code)).map((p) => ({ role: 'MANAGER', code: p.code })),
  ...STAFF_CODES.map((code) => ({ role: 'STAFF', code })),
];

/* Route → required permission (mirrors functions/api/v2/_middleware.js). */
const ROUTE_PERMISSIONS = [
  ['POST', '/api/v2/history', 'history.edit'], ['GET', '/api/v2/history', 'history.view.own'], ['DELETE', '/api/v2/history', 'history.delete'],
  ['POST', '/api/v2/calendar/test', 'settings.api.manage'], ['GET', '/api/v2/quotes/compare', 'quote.compare.view'],
  ['POST', '/api/v2/quotes/import', 'quote.compare.import'], ['POST', '/api/v2/ai/parse', 'ai.parse.run'],
  ['POST', '/api/v2/ai/test', 'settings.api.manage'], ['GET', '/api/v2/settings', 'settings.view'],
  ['POST', '/api/v2/settings', 'settings.api.manage'], ['GET', '/api/v2/payment-fields', 'settings.view'],
  ['POST', '/api/v2/payment-fields', 'settings.api.manage'], ['GET', '/api/v2/users', 'settings.users.manage'],
  ['POST', '/api/v2/users', 'settings.users.manage'], ['PATCH', '/api/v2/users', 'settings.users.manage'],
  ['DELETE', '/api/v2/users', 'settings.users.manage'], ['POST', '/api/v2/users/permissions', 'settings.perms.manage'],
].sort((a, b) => b[1].length - a[1].length);

const SETTING_KEYS = {
  'calendar.endpoint_url': { secret: false, label: 'Calendar dashboard endpoint URL' },
  'calendar.api_secret': { secret: true, label: 'App API secret (HMAC signing key)' },
  'calendar.enabled': { secret: false, label: 'Calendar integration enabled' },
  'gemini.api_key': { secret: true, label: 'Gemini API key' },
  'gemini.model': { secret: false, label: 'Gemini model' },
  'gemini.enabled': { secret: false, label: 'AI auto-analysis enabled' },
  'quotes.sheet_id': { secret: false, label: 'Quote comparison Google Sheet ID' },
  'quotes.sheet_api_key': { secret: true, label: 'Google Sheets API key' },
};

/* ── Store ───────────────────────────────────────────────────────────────────────────────────────── */
function seed() {
  const now = new Date().toISOString();
  const mk = (id, username, displayName, role, letter, password) => ({
    id, email: username + '@demo.local', username, display_name: displayName, role, letter_code: letter, locale: 'en',
    is_active: true, must_change_pw: false, created_at: now, last_login_at: null, password,
  });
  return {
    profiles: [
      mk('demo-admin', 'admin', 'Demo Admin', 'ADMIN', 'A', 'admin1234'),
      mk('demo-manager', 'manager', 'Demo Manager', 'MANAGER', 'M', 'manager1234'),
      mk('demo-staff', 'staff', 'Demo Staff', 'STAFF', 'S', 'staff1234'),
    ],
    overrides: [],
    settings: {},
    sidebar: null,
    log: {},
    paymentFields: [
      { id: 'pf-1', key: 'agency_fee', label: { ko: 'Agency Fee', en: 'Agency Fee', vi: 'Agency Fee', zh: 'Agency Fee', ja: 'Agency Fee' }, kind: 'amount', order_no: 1, active: true },
    ],
  };
}
function load() {
  try { const raw = localStorage.getItem(KEY); if (raw) return JSON.parse(raw); } catch (_) { /* fall through */ }
  const s = seed(); save(s); return s;
}
function save(db) { try { localStorage.setItem(KEY, JSON.stringify(db)); } catch (_) { /* storage full or blocked */ } }
const nowIso = () => new Date().toISOString();

/* ── Access helpers ──────────────────────────────────────────────────────────────────────────────── */
function accessOf(db, p) {
  const base = new Set(ROLE_PERMS.filter((r) => r.role === p.role).map((r) => r.code));
  const denies = [];
  db.overrides.filter((o) => o.user_id === p.id).forEach((o) => { if (o.allow) base.add(o.code); else { base.delete(o.code); denies.push(o.code); } });
  return {
    id: p.id, email: p.email, username: p.username, displayName: p.display_name, role: p.role, letterCode: p.letter_code,
    locale: p.locale, isActive: p.is_active, mustChangePw: p.must_change_pw, perms: [...base].sort(), denies: denies.sort(),
  };
}
const isMaster = (u) => !!u && u.role === 'ADMIN';
function can(u, code) {
  if (!u) return false;
  if (isMaster(u)) return true;
  if (u.denies.includes(code)) return false;
  return u.perms.includes(code);
}
function sessionUser(db) {
  try {
    const s = JSON.parse(localStorage.getItem(SESSION_KEY) || 'null');
    const p = s && db.profiles.find((x) => x.id === s.user.id);
    return p ? { profile: p, access: accessOf(db, p) } : null;
  } catch (_) { return null; }
}

/* ── Fake Supabase client ────────────────────────────────────────────────────────────────────────── */
let listeners = [];
function emit(event, session) { listeners.slice().forEach((cb) => setTimeout(() => { try { cb(event, session); } catch (_) { /* ignore */ } }, 0)); }
function currentSession() { try { return JSON.parse(localStorage.getItem(SESSION_KEY) || 'null'); } catch (_) { return null; } }
function setSession(p) {
  const s = p ? { access_token: 'demo-token', refresh_token: 'demo-refresh', user: { id: p.id, email: p.email } } : null;
  if (s) localStorage.setItem(SESSION_KEY, JSON.stringify(s)); else localStorage.removeItem(SESSION_KEY);
  return s;
}
const ok = (data) => Promise.resolve({ data, error: null });

let client = null;
export function getDemoClient() {
  if (client) return Promise.resolve(client);
  client = {
    demo: true,
    auth: {
      getSession: () => ok({ session: sessionUser(load()) ? currentSession() : null }),
      getUser: () => ok({ user: (currentSession() || {}).user || null }),
      refreshSession: () => ok({ session: sessionUser(load()) ? currentSession() : null }),
      onAuthStateChange(cb) {
        listeners.push(cb);
        return { data: { subscription: { unsubscribe: () => { listeners = listeners.filter((l) => l !== cb); } } } };
      },
      signInWithPassword({ email, password }) {
        const db = load();
        const p = db.profiles.find((x) => x.email.toLowerCase() === String(email || '').toLowerCase() && x.password === password);
        if (!p) return Promise.resolve({ data: { session: null }, error: { message: 'Invalid login credentials', status: 400 } });
        p.last_login_at = nowIso(); save(db);
        const s = setSession(p); emit('SIGNED_IN', s);
        return ok({ session: s, user: s.user });
      },
      signOut() { setSession(null); emit('SIGNED_OUT', null); return Promise.resolve({ error: null }); },
      signUp: () => Promise.resolve({ data: { user: null, session: null }, error: { message: 'Sign-up is disabled in demo mode.' } }),
      signInWithOAuth: () => Promise.resolve({ data: null, error: { message: 'Google sign-in is not available in demo mode.' } }),
      resetPasswordForEmail: () => ok({}),
      updateUser({ password }) {
        const db = load(); const u = sessionUser(db);
        if (!u) return Promise.resolve({ data: null, error: { message: 'Not signed in' } });
        if (password) { u.profile.password = password; u.profile.must_change_pw = false; save(db); }
        return ok({ user: (currentSession() || {}).user });
      },
    },
    rpc(name, args) {
      const db = load(); args = args || {};
      if (name === 'login_email') {
        const v = String(args.p_login || '').trim().toLowerCase();
        const p = db.profiles.find((x) => x.is_active && (x.username.toLowerCase() === v || x.email.toLowerCase() === v));
        return ok(p ? p.email : null);
      }
      if (name === 'get_my_access') { const u = sessionUser(db); return ok(u ? u.access : null); }
      if (name === 'list_access_requests') return ok([]);
      return ok(null);   // request_access, dismiss_access_request, ...
    },
  };
  return Promise.resolve(client);
}

/* ── REST handlers ───────────────────────────────────────────────────────────────────────────────── */
const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json; charset=utf-8' } });
const demoOnly = () => json({ error: 'not_available_in_demo', hint: 'This needs a connected backend and is not available in demo mode.' }, 503);

const DATE_RE = /^\d{8}$/;
const rand4 = () => Math.random().toString(36).slice(2, 6);
function kstParts(d = new Date()) {
  const t = new Date(d.getTime() + 9 * 3600e3).toISOString();
  return { date: t.slice(0, 10).replace(/-/g, ''), time: t.slice(11, 19).replace(/:/g, '') };
}

async function logApi(method, url, body) {
  const db = load(); const q = url.searchParams;
  const action = q.get('action') || ''; const date = q.get('date') || ''; const type = q.get('type') || '';
  const keys = () => Object.keys(db.log);
  if (method === 'GET') {
    if (action === 'approvals') {
      const st = q.get('status') || '';
      return json(keys().filter((k) => k.startsWith('approval_')).map((k) => ({ ...db.log[k], _kvKey: k }))
        .filter((e) => !st || e.status === st).sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || ''))));
    }
    if (action === 'calendar_pending') return json(keys().filter((k) => k.startsWith('log_') && db.log[k].submitted && !db.log[k].calendarAccepted).map((k) => ({ ...db.log[k], _kvKey: k })));
    if (action === 'dates') return json([...new Set(keys().filter((k) => k.startsWith('log_')).map((k) => (k.match(/^log_(\d{8})_/) || [])[1]).filter(Boolean))].sort().reverse());
    if (date) {
      if (!DATE_RE.test(date)) return json({ error: 'bad date' }, 400);
      return json(keys().filter((k) => k.startsWith('log_' + date + '_')).sort().reverse().map((k) => ({ ...db.log[k], _kvKey: k })));
    }
    return json({ error: 'date required' }, 400);
  }
  if (method === 'POST') {
    if (action === 'update_approval' || action === 'update_log') {
      const key = q.get('key') || ''; if (!key) return json({ error: 'key required' }, 400);
      if (!db.log[key]) return json({ error: 'not found' }, 404);
      db.log[key] = { ...db.log[key], ...body, ...(action === 'update_approval' ? { updatedAt: nowIso() } : {}) }; save(db);
      return json({ ok: true });
    }
    if (type === 'approval') {
      const { date: d, time: t } = kstParts(); const key = `approval_${d}_${t}_${rand4()}`;
      db.log[key] = { ...body, createdAt: nowIso(), status: body.status || 'pending' }; save(db);
      return json({ ok: true, key });
    }
    if (!DATE_RE.test(date)) return json({ error: 'date required' }, 400);
    const keyFor = (e) => `log_${date}_${String(e.ts || '').replace(/:/g, '')}_${rand4()}`;
    if (Array.isArray(body)) {
      body.forEach((e) => { const k = e._kvKey && /^log_\d{8}_/.test(e._kvKey) ? e._kvKey : keyFor(e); if (!db.log[k]) db.log[k] = { ...e }; });
      save(db); return json({ ok: true });
    }
    const key = keyFor(body);
    // One booking = one card per template slot: a new save replaces older copies of the same slot.
    const no = body.state && body.state.bookingNo;
    const replaced = [];
    if (no) keys().forEach((k) => {
      const o = db.log[k];
      if (k.startsWith('log_') && o.state && o.state.bookingNo === no && o.state.tpl === body.state.tpl) { replaced.push(k); delete db.log[k]; }
    });
    db.log[key] = { ...body }; save(db);
    return json({ ok: true, key, replaced });
  }
  if (method === 'DELETE') {
    const key = q.get('key') || '';
    if (q.get('all') === '1') keys().filter((k) => k.startsWith('log_')).forEach((k) => delete db.log[k]);
    else if (key) delete db.log[key];
    else if (date) { if (!DATE_RE.test(date)) return json({ error: 'bad date' }, 400); keys().filter((k) => k.startsWith('log_' + date)).forEach((k) => delete db.log[k]); }
    else return json({ error: 'key, date, or all required' }, 400);
    save(db); return json({ ok: true });
  }
  return json({ error: 'method_not_allowed' }, 405);
}

const STANDIN_RE = /@users\.noemail\.invalid$/i;
const activeAdminsExcept = (db, id) => db.profiles.filter((p) => p.role === 'ADMIN' && p.is_active && p.id !== id).length;
const pub = (p) => { const { password, ...rest } = p; return rest; };

async function usersApi(method, path, url, body, user, db) {
  if (path === '/api/v2/users/permissions') {
    if (method !== 'POST') return json({ error: 'method_not_allowed' }, 405);
    const userId = String(body.userId || ''); const grants = body.grants && typeof body.grants === 'object' ? body.grants : null;
    if (!userId || !grants) return json({ error: 'bad_request' }, 400);
    const target = db.profiles.find((p) => p.id === userId);
    if (!target) return json({ error: 'not_found' }, 404);
    if (target.role === 'ADMIN') return json({ error: 'admin_has_unlimited_access' }, 409);
    const valid = new Set(PERMS.map((p) => p.code));
    for (const code of Object.keys(grants)) if (!valid.has(code)) return json({ error: 'unknown_permission', code }, 400);
    for (const [code, val] of Object.entries(grants)) {
      db.overrides = db.overrides.filter((o) => !(o.user_id === userId && o.code === code));
      if (val !== null) db.overrides.push({ user_id: userId, code, allow: !!val });
    }
    save(db); return json({ ok: true, applied: Object.keys(grants).length });
  }
  const id = url.searchParams.get('id');
  if (method === 'GET') {
    const users = db.profiles.filter((u) => isMaster(user) || u.role !== 'ADMIN')
      .sort((a, b) => ROLES.indexOf(a.role) - ROLES.indexOf(b.role) || a.username.localeCompare(b.username))
      .map((u) => ({ ...pub(u), is_active: u.is_active ? 1 : 0, must_change_pw: u.must_change_pw ? 1 : 0, legacy_password: 0, override_count: db.overrides.filter((o) => o.user_id === u.id).length }));
    return json({ ok: true, users, permissions: PERMS, rolePermissions: ROLE_PERMS, overrides: db.overrides.map((o) => ({ ...o, allow: o.allow ? 1 : 0 })) });
  }
  if (method === 'POST') {
    if (body.requestUserId) return json({ error: 'not_found' }, 404);
    const email = String(body.email || '').trim().toLowerCase(); const username = String(body.username || '').trim();
    const displayName = String(body.displayName || username).trim(); const password = String(body.password || '');
    const role = ROLES.includes(body.role) ? body.role : 'STAFF';
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return json({ error: 'invalid_email' }, 400);
    if (!/^[\w.\-]{2,32}$/u.test(username)) return json({ error: 'invalid_username' }, 400);
    if (password.length < 8) return json({ error: 'weak_password' }, 400);
    if ((role === 'ADMIN' || role === 'MANAGER') && !isMaster(user)) return json({ error: 'forbidden_role_escalation' }, 403);
    if (db.profiles.some((p) => p.username.toLowerCase() === username.toLowerCase())) return json({ error: 'username_taken' }, 409);
    if (db.profiles.some((p) => p.email.toLowerCase() === email)) return json({ error: 'email_taken' }, 409);
    const p = { id: 'u-' + Math.random().toString(36).slice(2, 10), email, username, display_name: displayName, role, letter_code: String(body.letterCode || displayName[0] || 'X').toUpperCase().slice(0, 1), locale: body.locale || 'en', is_active: true, must_change_pw: false, created_at: nowIso(), last_login_at: null, password };
    db.profiles.push(p); save(db);
    return json({ ok: true, id: p.id, username, role, existingAccount: false });
  }
  if (!id) return json({ error: 'id_required' }, 400);
  const target = db.profiles.find((p) => p.id === id);
  if (!target) return json({ error: 'not_found' }, 404);
  if (method === 'PATCH') {
    const b = body;
    if (target.id === user.id) {
      if (b.isActive === false) return json({ error: 'cannot_disable_self' }, 400);
      if (b.role != null && b.role !== target.role) return json({ error: 'cannot_change_own_role' }, 400);
    }
    if (target.role === 'ADMIN' && !isMaster(user)) return json({ error: 'forbidden' }, 403);
    if (b.role != null && !isMaster(user)) return json({ error: 'forbidden_role_escalation' }, 403);
    if (target.role === 'ADMIN' && (b.isActive === false || (b.role && b.role !== 'ADMIN')) && !activeAdminsExcept(db, id)) return json({ error: 'last_admin_protected' }, 409);
    if (b.password && String(b.password).length < 8) return json({ error: 'weak_password' }, 400);
    let changed = false;
    if (b.displayName != null) { target.display_name = String(b.displayName).trim(); changed = true; }
    if (b.role != null && ROLES.includes(b.role)) { target.role = b.role; changed = true; }
    if (b.letterCode != null) { target.letter_code = String(b.letterCode).toUpperCase().slice(0, 1); changed = true; }
    if (b.locale != null) { target.locale = String(b.locale); changed = true; }
    if (b.isActive != null) { target.is_active = !!b.isActive; changed = true; }
    if (b.password) { target.password = String(b.password); target.must_change_pw = b.mustChangePw !== false; changed = true; }
    if (b.email != null) {
      const e = String(b.email).trim().toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e) || STANDIN_RE.test(e)) return json({ error: 'invalid_email' }, 400);
      if (e !== target.email && db.profiles.some((p) => p.email.toLowerCase() === e)) return json({ error: 'email_taken' }, 409);
      target.email = e; changed = true;
    }
    if (!changed) return json({ error: 'nothing_to_update' }, 400);
    save(db); return json({ ok: true });
  }
  if (method === 'DELETE') {
    if (id === user.id) return json({ error: 'cannot_delete_self' }, 409);
    if ((target.role === 'ADMIN' || target.role === 'MANAGER') && !isMaster(user)) return json({ error: 'forbidden' }, 403);
    if (target.role === 'ADMIN' && !activeAdminsExcept(db, id)) return json({ error: 'last_admin_protected' }, 409);
    if (url.searchParams.get('hard') === '1') { db.profiles = db.profiles.filter((p) => p.id !== id); db.overrides = db.overrides.filter((o) => o.user_id !== id); }
    else target.is_active = false;
    save(db); return json({ ok: true, mode: url.searchParams.get('hard') === '1' ? 'hard' : 'soft' });
  }
  return json({ error: 'method_not_allowed' }, 405);
}

function emptySidebar() {
  return { overrides: {}, custom: [], hiddenNav: { groups: [], items: [] }, customNav: { groups: [], items: [] }, tplCustom: { hidden: [], added: [], labels: {} }, fieldCustoms: {}, editLists: {}, phrases: {}, brand: {} };
}

export async function handle(path, input, init) {
  const method = String((init && init.method) || (input && input.method) || 'GET').toUpperCase();
  const url = new URL(path, location.origin);
  const p = url.pathname;
  if (p === '/api/public-config') return json({ supabaseUrl: null, supabaseAnonKey: null, turnstileSiteKey: null });
  if (p === '/api/v2/health') return json({ ok: true, demo: true });
  if (p === '/api/v2/signup') return json({ error: 'signup_disabled', hint: 'Sign-up is disabled in demo mode.' }, 503);
  if (method === 'OPTIONS') return new Response(null, { status: 204 });

  const db = load(); const su = sessionUser(db);
  if (!su || !su.profile.is_active) return json({ error: 'unauthorized' }, 401);
  const user = su.access;

  let body = {};
  const raw = init && init.body != null ? init.body : null;
  if (typeof raw === 'string' && raw) { try { body = JSON.parse(raw); } catch (_) { return json({ error: 'bad_request' }, 400); } }

  if (p === '/api/log') {
    if (method === 'DELETE' && !can(user, 'history.delete')) return json({ error: 'forbidden', hint: 'history.delete permission required' }, 403);
    return logApi(method, url, body);
  }

  for (const [m, route, code] of ROUTE_PERMISSIONS) {
    if (m === method && p.startsWith(route)) { if (!can(user, code)) return json({ error: 'forbidden', need: code }, 403); break; }
  }

  if (p === '/api/v2/auth/me') return json({ ok: true, user });
  if (p === '/api/v2/users' || p === '/api/v2/users/permissions') return usersApi(method, p, url, body, user, db);

  if (p === '/api/v2/settings') {
    if (method === 'GET') {
      const items = Object.entries(SETTING_KEYS).map(([key, meta]) => {
        const r = db.settings[key];
        return { key, label: meta.label, isSecret: meta.secret, configured: !!r, value: meta.secret ? null : (r ? r.value : null), hint: meta.secret && r ? r.hint : null, keyVersion: r ? 1 : null, updatedAt: r ? r.updatedAt : null, updatedBy: r ? user.displayName : null };
      });
      return json({ ok: true, items, health: [] });
    }
    const entries = Array.isArray(body.entries) ? body.entries : [];
    if (!entries.length) return json({ error: 'no_entries' }, 400);
    const applied = [];
    for (const e of entries) {
      const meta = SETTING_KEYS[e.key];
      if (!meta) return json({ error: 'unknown_key', key: e.key }, 400);
      if (e.value === null || e.value === '') { delete db.settings[e.key]; applied.push({ key: e.key, action: 'deleted' }); }
      else if (meta.secret) { const hint = '••••' + String(e.value).slice(-4); db.settings[e.key] = { hint, updatedAt: nowIso() }; applied.push({ key: e.key, action: 'encrypted', hint }); }
      else { db.settings[e.key] = { value: String(e.value), updatedAt: nowIso() }; applied.push({ key: e.key, action: 'saved' }); }
    }
    save(db); return json({ ok: true, applied });
  }

  if (p === '/api/v2/sidebar') {
    if (method === 'GET') return json({ ok: true, config: db.sidebar || emptySidebar() });
    if (!isMaster(user)) return json({ error: 'forbidden' }, 403);
    const cfg = body.config;
    if (!cfg || typeof cfg !== 'object') return json({ error: 'invalid_config', detail: 'config must be an object' }, 400);
    const storedVersion = db.sidebar && typeof db.sidebar.version === 'number' ? db.sidebar.version : 0;
    if ((typeof cfg.version === 'number' ? cfg.version : 0) !== storedVersion) return json({ error: 'version_conflict', config: db.sidebar || emptySidebar() }, 409);
    cfg.version = storedVersion + 1; db.sidebar = cfg; save(db);
    return json({ ok: true, config: cfg });
  }

  if (p === '/api/v2/payment-fields') {
    if (method === 'GET') return json({ ok: true, fields: db.paymentFields.filter((f) => f.active).sort((a, b) => a.order_no - b.order_no) });
    if (body.action === 'create') {
      const key = String(body.key || '').trim();
      if (!/^[a-z][a-z0-9_]{1,39}$/.test(key)) return json({ error: 'invalid_key' }, 400);
      if (!body.label || typeof body.label !== 'object' || !body.label.ko) return json({ error: 'label_required' }, 400);
      if (db.paymentFields.some((f) => f.key === key)) return json({ error: 'key_taken' }, 409);
      const field = { id: 'pf-' + Math.random().toString(36).slice(2, 8), key, label: body.label, kind: ['amount', 'number', 'text'].includes(body.kind) ? body.kind : 'amount', order_no: Math.max(0, ...db.paymentFields.map((f) => f.order_no)) + 1, active: true };
      db.paymentFields.push(field); save(db); return json({ ok: true, field });
    }
    if (body.action === 'update') {
      const f = db.paymentFields.find((x) => x.id === String(body.id || ''));
      if (!f) return json({ error: 'db_error', detail: 'not found' }, 404);
      if (body.label && typeof body.label === 'object') f.label = body.label;
      if (Number.isFinite(body.order_no)) f.order_no = body.order_no;
      if (typeof body.active === 'boolean') f.active = body.active;
      save(db); return json({ ok: true, field: f });
    }
    return json({ error: 'unknown_action' }, 400);
  }

  if (p === '/api/v2/ai/parse') {
    const text = String(body.raw || '');
    if (!text.trim()) return json({ error: 'empty_input', message: 'Enter the customer message first.' }, 400);
    try {
      const { analyzeInquiry, DEFAULT_MODEL } = await import('../server/services/geminiParser.js');
      const r = await analyzeInquiry({ raw: text, apiKey: null, model: DEFAULT_MODEL, hintSvc: body.hintSvc || '' });
      return json({
        ok: true, serviceType: r.serviceType, navGroup: r.navGroup, navSub: r.navSub, fields: r.fields, uiFields: r.uiFields,
        fieldSource: r.fieldSource, dateISO: r.dateISO, paxTotal: r.paxTotal, confidence: r.confidence, notes: r.notes,
        usedFallback: true, aiError: null, model: r.model, latencyMs: r.latencyMs,
      });
    } catch (e) { return json({ error: 'parse_failed', detail: String(e && e.message || e) }, 500); }
  }

  if (p === '/api/v2/quotes/compare') return json({ ok: true, drivers: [], items: [], count: 0, facets: { countries: [], cities: [], vehicles: [] } });
  if (p === '/api/v2/quotes/import' || p === '/api/v2/calendar/test' || p === '/api/v2/ai/test' || p === '/api/v2/account/email') return demoOnly();

  return json({ error: 'not_found' }, 404);
}
