// ═══════════════════════════════════════════════════════════════════════════
//  functions/api/v2/account/email.js  —  signed-in account, any role
//  POST /api/v2/account/email   { verifyToken }
//
//  Option 2: a username-only person links a real recovery email themselves.
//  Proof of ownership = Supabase's own verification mail. The browser asked Supabase to mail a
//  sign-in link to the address from a throw-away client; opening that link yields a session for a
//  BRAND-NEW auth user that owns the address (verifyToken). Here we check that, delete that
//  throw-away user, and move the address onto the caller's own account (keeps username, password,
//  profile). Only valid while the caller's email is still the hidden stand-in.
//
//  Safety: if the address already belongs to an older / real account, the link signs in as THAT
//  account instead; it is not fresh, so we refuse (email_in_use) and delete nothing.
//  Errors: email_not_editable, invalid_verification, email_in_use, update_failed.
// ═══════════════════════════════════════════════════════════════════════════

import { getSupabaseAdmin } from '../../../../src/lib/supabaseClient.js';
import { writeAudit } from '../../../../src/lib/audit.js';

const json = (d, s = 200) => new Response(JSON.stringify(d), { status: s, headers: { 'Content-Type': 'application/json' } });
const STANDIN_RE = /@users\.noemail\.invalid$/i;
const FRESH_MS = 15 * 60 * 1000;
const PLAIN_META = new Set(['email', 'email_verified', 'phone_verified', 'sub']);   // what an OTP-created user carries

export async function onRequestPost({ request, env, data }) {
  const { user } = data;
  let b;
  try { b = await request.json(); } catch { return json({ error: 'bad_request' }, 400); }
  if (!STANDIN_RE.test(user.email || '')) return json({ error: 'email_not_editable' }, 409);

  const admin = getSupabaseAdmin(env);
  const { data: got, error: gErr } = await admin.auth.getUser(String(b.verifyToken || ''));
  const tmp = got?.user;
  if (gErr || !tmp || !tmp.email || !tmp.email_confirmed_at) return json({ error: 'invalid_verification' }, 400);
  if (tmp.id === user.id) return json({ error: 'invalid_verification' }, 400);

  const email = tmp.email.toLowerCase();
  if (STANDIN_RE.test(email)) return json({ error: 'invalid_verification' }, 400);

  // The throw-away user must look exactly like one made by the verification link, and be recent.
  const providers = tmp.app_metadata?.providers || [];
  const plainMeta = Object.keys(tmp.user_metadata || {}).every((k) => PLAIN_META.has(k));
  // Fresh = the address was confirmed just now (by this link). Not created_at: an earlier, never-finished
  // attempt leaves an unconfirmed user behind, and a real older account has an old email_confirmed_at.
  const fresh = Date.now() - new Date(tmp.email_confirmed_at).getTime() < FRESH_MS;
  const emailOnly = providers.length <= 1 && (providers[0] || 'email') === 'email';
  const { data: hasProfile } = await admin.from('profiles').select('id').eq('id', tmp.id).maybeSingle();
  if (!fresh || !plainMeta || !emailOnly || tmp.app_metadata?.app || hasProfile) return json({ error: 'email_in_use' }, 409);

  const { data: inProfile } = await admin.from('profiles').select('id').ilike('email', email.replace(/[\\%_]/g, (c) => '\\' + c)).maybeSingle();
  if (inProfile) return json({ error: 'email_in_use' }, 409);

  // Free the address (throw-away user only), then move it onto the caller's account.
  const del = await admin.auth.admin.deleteUser(tmp.id);
  if (del.error) return json({ error: 'update_failed', detail: del.error.message }, 500);
  const upd = await admin.auth.admin.updateUserById(user.id, { email, email_confirm: true });
  if (upd.error) return json({ error: /already|exists/i.test(upd.error.message) ? 'email_in_use' : 'update_failed', detail: upd.error.message }, 500);
  const { error: pErr } = await admin.from('profiles').update({ email }).eq('id', user.id);
  if (pErr) return json({ error: 'update_failed', detail: pErr.message }, 500);

  await writeAudit(env, user, { action: 'user.email.self', targetType: 'users', targetId: user.id, diff: { emailSet: email } });
  return json({ ok: true, email });
}
