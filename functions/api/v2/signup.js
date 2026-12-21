// ═══════════════════════════════════════════════════════════════════════════
//  functions/api/v2/signup.js  —  PUBLIC (listed in PUBLIC_PATHS of _middleware.js)
//  POST /api/v2/signup   { name, username, password, turnstileToken? }
//
//  Username-only sign-up. Supabase Auth needs an email, so the account gets a hidden stand-in
//  address <uuid>@users.noemail.invalid (.invalid is reserved: nobody can receive mail there).
//  The account has NO app_metadata.app, so handle_new_user ignores it = no access until an
//  admin approves it. The browser then signs in once with the returned stand-in email, calls
//  request_access, and signs out.
//
//  Limits: 5 attempts per IP per hour, 100 per hour overall (table signup_throttle).
//  Turnstile is checked only when TURNSTILE_SECRET_KEY is set (see DEPLOY notes in the plan).
//  Error codes: invalid_name, invalid_username, weak_password, username_taken,
//               too_many_attempts, captcha_failed, create_failed.
// ═══════════════════════════════════════════════════════════════════════════

import { getSupabaseAdmin } from '../../../src/lib/supabaseClient.js';

const json = (d, s = 200) => new Response(JSON.stringify(d), { status: s, headers: { 'Content-Type': 'application/json' } });
const likeExact = (s) => s.replace(/[\\%_]/g, (c) => '\\' + c);
export const STANDIN_DOMAIN = 'users.noemail.invalid';
const PER_IP = 5, OVERALL = 100;

async function sha256(s) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

async function captchaOk(env, token, ip) {
  if (!env.TURNSTILE_SECRET_KEY) return true;          // not configured = not enforced
  if (!token) return false;
  const body = new URLSearchParams({ secret: env.TURNSTILE_SECRET_KEY, response: String(token) });
  if (ip) body.set('remoteip', ip);
  try {
    const r = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', { method: 'POST', body });
    return !!(await r.json()).success;
  } catch { return false; }
}

export async function onRequestPost({ request, env }) {
  let b;
  try { b = await request.json(); } catch { return json({ error: 'bad_request' }, 400); }
  const name = String(b.name || '').trim();
  const username = String(b.username || '').trim();
  const password = String(b.password || '');

  if (name.length < 2 || name.length > 60 || /[\u0000-\u001f\u007f]/.test(name)) return json({ error: 'invalid_name' }, 400);
  if (username.length < 2 || username.length > 32 || username.includes('@') || /[\u0000-\u001f\u007f]/.test(username)) return json({ error: 'invalid_username' }, 400);
  if (password.length < 6 || password.length > 72) return json({ error: 'weak_password' }, 400);

  const ip = request.headers.get('CF-Connecting-IP') || '';
  if (!(await captchaOk(env, b.turnstileToken, ip))) return json({ error: 'captcha_failed' }, 400);

  const admin = getSupabaseAdmin(env);
  const since = new Date(Date.now() - 3600 * 1000).toISOString();
  const ipHash = await sha256(`${env.SUPABASE_URL}|${ip || 'unknown'}`);
  const [mine, all] = await Promise.all([
    admin.from('signup_throttle').select('id', { count: 'exact', head: true }).eq('ip_hash', ipHash).gte('created_at', since),
    admin.from('signup_throttle').select('id', { count: 'exact', head: true }).gte('created_at', since),
  ]);
  if (mine.error || all.error) return json({ error: 'create_failed' }, 500);
  if ((mine.count || 0) >= PER_IP || (all.count || 0) >= OVERALL) return json({ error: 'too_many_attempts' }, 429);
  await admin.from('signup_throttle').insert({ ip_hash: ipHash });   // every attempt counts, successful or not

  const [prof, req] = await Promise.all([
    admin.from('profiles').select('id').ilike('username', likeExact(username)).maybeSingle(),
    admin.from('access_requests').select('user_id').eq('status', 'pending').ilike('username', likeExact(username)).maybeSingle(),
  ]);
  if (prof.data || req.data) return json({ error: 'username_taken' }, 409);

  const email = `${crypto.randomUUID()}@${STANDIN_DOMAIN}`;
  const { data: created, error } = await admin.auth.admin.createUser({
    email, password, email_confirm: true,
    user_metadata: { full_name: name, username_requested: username },
  });
  if (error || !created?.user) return json({ error: 'create_failed' }, 500);
  return json({ ok: true, email });
}
