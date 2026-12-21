// ═══════════════════════════════════════════════════════════════════════════
//  v2/functions/api/v2/users/index.js   —  NEW VERSION 2.0 (Supabase)
//  직원 계정 생성/수정/삭제 (관리자 전용 — 미들웨어가 settings.users.manage 확인)
//  GET    /api/v2/users
//  POST   /api/v2/users            { email, username, displayName, password, role, letterCode }
//  PATCH  /api/v2/users?id=...     { displayName?, role?, isActive?, password?, letterCode? }
//  DELETE /api/v2/users?id=...     (기본은 비활성화. hard=1 이면 실삭제)
//
//  계정(이메일/비밀번호/세션)은 Supabase Auth, 앱 정보(역할/이니셜/활성)는 profiles.
//  ★ auth 계정은 같은 Supabase 프로젝트의 다른 대시보드와 공유된다. 그래서
//    비활성화/삭제는 '예약 대시보드 프로필'에만 적용하고 auth 계정은 차단·삭제하지 않는다.
//    (비활성 계정은 미들웨어와 RLS 가 매 요청마다 막는다)
//  · 프로필 조회/수정은 요청자 권한 클라이언트(data.sb) → RLS 가 한 번 더 막는다.
//  · Auth 계정 생성/비밀번호 변경은 service_role(getSupabaseAdmin) 전용 API.
//  응답 모양(snake_case, 1/0 플래그)은 D1 시절과 동일하게 유지한다 — 설정 화면 무수정.
// ═══════════════════════════════════════════════════════════════════════════

import { isMaster } from '../../../../src/lib/rbac.js';
import { getSupabaseAdmin } from '../../../../src/lib/supabaseClient.js';
import { writeAudit } from '../../../../src/lib/audit.js';

const json = (d, s = 200) => new Response(JSON.stringify(d), { status: s, headers: { 'Content-Type': 'application/json' } });
const STANDIN_RE = /@users\.noemail\.invalid$/i;   // hidden address of username-only sign-ups (see signup.js)
const ROLE_ORDER = { ADMIN: 0, MANAGER: 1, STAFF: 2 };
const likeExact = (s) => s.replace(/[\\%_]/g, (c) => '\\' + c);   // ILIKE 를 대소문자 무시 '=' 로 쓰기

async function activeAdminsExcept(admin, id) {
  const { count } = await admin.from('profiles').select('id', { count: 'exact', head: true })
    .eq('role', 'ADMIN').eq('is_active', true).neq('id', id);
  return count || 0;
}

export async function onRequestGet({ env, data }) {
  const sb = data.sb;
  const [profiles, perms, rolePerms, overrides, authUsers] = await Promise.all([
    // 매니저에게는 ADMIN(마스터) 계정이 RLS(profiles_read)에서 이미 빠져서 온다 —
    // 화면뿐 아니라 네트워크 응답 자체에서도 숨겨진다.
    sb.from('profiles').select('id, email, username, display_name, role, letter_code, locale, is_active, must_change_pw, created_at'),
    sb.from('permissions').select('code, category, label_ko, label_en, sort_order').order('sort_order'),
    sb.from('role_permissions').select('role, code'),
    sb.from('user_permissions').select('user_id, code, allow'),
    getSupabaseAdmin(env).auth.admin.listUsers({ page: 1, perPage: 1000 }),
  ]);
  const failed = [profiles, perms, rolePerms, overrides].find((r) => r.error);
  if (failed) return json({ error: 'db_error', detail: failed.error.message }, 500);

  const lastLogin = new Map((authUsers.data?.users || []).map((u) => [u.id, u.last_sign_in_at || null]));
  const ovCount = new Map();
  for (const o of overrides.data) ovCount.set(o.user_id, (ovCount.get(o.user_id) || 0) + 1);

  const users = profiles.data
    .filter((u) => isMaster(data.user) || u.role !== 'ADMIN')
    .sort((a, b) => ROLE_ORDER[a.role] - ROLE_ORDER[b.role] || a.username.localeCompare(b.username))
    .map((u) => ({
      ...u,
      is_active: u.is_active ? 1 : 0,
      must_change_pw: u.must_change_pw ? 1 : 0,
      last_login_at: lastLogin.get(u.id) || null,
      legacy_password: 0,
      override_count: ovCount.get(u.id) || 0,
    }));

  return json({
    ok: true,
    users,
    permissions: perms.data,
    rolePermissions: rolePerms.data,
    overrides: overrides.data.map((o) => ({ ...o, allow: o.allow ? 1 : 0 })),
  });
}

export async function onRequestPost({ request, env, data }) {
  const { user } = data;
  let b;
  try { b = await request.json(); } catch { return json({ error: 'bad_request' }, 400); }

  // Approve a username-only request: the account already exists (made by /api/v2/signup);
  // no email or password is typed. Only valid for stand-in accounts.
  if (b.requestUserId) return approveRequest({ env, data, b });

  const email = String(b.email || '').trim().toLowerCase();
  const username = String(b.username || '').trim();
  const displayName = String(b.displayName || username).trim();
  const password = String(b.password || '');
  const role = ['ADMIN', 'MANAGER', 'STAFF'].includes(b.role) ? b.role : 'STAFF';

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return json({ error: 'invalid_email' }, 400);
  if (!/^[\w가-힣.\-]{2,32}$/u.test(username)) return json({ error: 'invalid_username' }, 400);
  if (password.length < 8) return json({ error: 'weak_password', hint: '8자 이상' }, 400);
  // 마스터만 다른 마스터/매니저를 만들 수 있다 — 매니저는 STAFF 계정만 생성 가능
  if ((role === 'ADMIN' || role === 'MANAGER') && !isMaster(user)) return json({ error: 'forbidden_role_escalation' }, 403);

  const admin = getSupabaseAdmin(env);
  const { data: dup } = await admin.from('profiles').select('id').ilike('username', likeExact(username)).maybeSingle();
  if (dup) return json({ error: 'username_taken' }, 409);

  const profile = {
    invited: true, username, role, display_name: displayName, locale: b.locale || 'ko',
    letter_code: (b.letterCode || displayName[0] || 'X').toUpperCase().slice(0, 1),
  };

  // app_metadata.app 은 service_role 만 쓸 수 있다 → handle_new_user 트리거가
  // 이 값으로 활성 프로필을 만든다. user_metadata 는 권한 판정에 쓰지 않는다.
  const { data: created, error } = await admin.auth.admin.createUser({
    email, password, email_confirm: true, app_metadata: { app: profile },
  });

  let userId = created?.user?.id, existingAccount = false;
  if (!error) {
    // 트리거가 프로필을 만들었는지 확인하고, 없으면 여기서 만든다 (이중 안전장치)
    const { data: made } = await admin.from('profiles').select('id').eq('id', userId).maybeSingle();
    if (!made) {
      const { error: insErr } = await admin.from('profiles').insert({
        id: userId, email, username, display_name: displayName, role,
        letter_code: profile.letter_code, locale: profile.locale, is_active: true,
      });
      if (insErr) return json({ error: 'create_failed', detail: insErr.message }, 500);
    }
  } else {
    const taken = error.code === 'email_exists' || /already/i.test(error.message);
    if (!taken) return json({ error: 'create_failed', detail: error.message }, 500);
    // 다른 대시보드에서 이미 만든 계정 → 예약 대시보드에만 추가 (비밀번호는 그대로 둔다)
    const { data: foundId } = await admin.rpc('find_auth_user', { p_email: email });
    if (!foundId) return json({ error: 'email_taken' }, 409);
    const { error: insErr } = await admin.from('profiles').insert({
      id: foundId, email, username, display_name: displayName, role,
      letter_code: profile.letter_code, locale: profile.locale, is_active: true,
    });
    if (insErr) return json({ error: insErr.code === '23505' ? 'email_taken' : 'create_failed', detail: insErr.message }, 409);
    userId = foundId; existingAccount = true;
  }

  await writeAudit(env, user, { action: 'user.create', targetType: 'users', targetId: userId, diff: { username, email, role, existingAccount } });
  return json({ ok: true, id: userId, username, role, existingAccount });
}

async function approveRequest({ env, data, b }) {
  const { user } = data;
  const role = ['ADMIN', 'MANAGER', 'STAFF'].includes(b.role) ? b.role : 'STAFF';
  if ((role === 'ADMIN' || role === 'MANAGER') && !isMaster(user)) return json({ error: 'forbidden_role_escalation' }, 403);

  const admin = getSupabaseAdmin(env);
  const { data: got, error: gErr } = await admin.auth.admin.getUserById(String(b.requestUserId));
  const au = got?.user;
  if (gErr || !au) return json({ error: 'not_found' }, 404);
  if (!STANDIN_RE.test(au.email || '')) return json({ error: 'not_username_request' }, 400);
  const username = String(au.user_metadata?.username_requested || '').trim();
  if (!username) return json({ error: 'not_username_request' }, 400);

  const { data: has } = await admin.from('profiles').select('id').eq('id', au.id).maybeSingle();
  if (has) return json({ error: 'already_approved' }, 409);
  const { data: dup } = await admin.from('profiles').select('id').ilike('username', likeExact(username)).maybeSingle();
  if (dup) return json({ error: 'username_taken' }, 409);

  const displayName = String(b.displayName || au.user_metadata?.full_name || username).trim();
  const { error } = await admin.from('profiles').insert({
    id: au.id, email: au.email.toLowerCase(), username, display_name: displayName, role,
    letter_code: String(b.letterCode || displayName[0] || 'X').toUpperCase().slice(0, 1),
    locale: b.locale || 'ko', is_active: true,
  });
  if (error) return json({ error: error.code === '23505' ? 'username_taken' : 'create_failed', detail: error.message }, 409);
  await writeAudit(env, user, { action: 'user.create', targetType: 'users', targetId: au.id, diff: { username, role, fromRequest: true } });
  return json({ ok: true, id: au.id, username, role, existingAccount: false });
}

export async function onRequestPatch({ request, env, data }) {
  const { user, sb } = data;
  const id = new URL(request.url).searchParams.get('id');
  if (!id) return json({ error: 'id_required' }, 400);

  let b;
  try { b = await request.json(); } catch { return json({ error: 'bad_request' }, 400); }

  const admin = getSupabaseAdmin(env);
  const { data: target } = await admin.from('profiles').select('id, username, role, email').eq('id', id).maybeSingle();
  if (!target) return json({ error: 'not_found' }, 404);

  // ★ 자기 자신을 비활성화하거나 강등하는 것을 막는다 (실제로 스스로 잠긴 사례가 있었다)
  if (target.id === user.id) {
    if (b.isActive === false) return json({ error: 'cannot_disable_self' }, 400);
    if (b.role != null && b.role !== target.role) return json({ error: 'cannot_change_own_role' }, 400);
  }

  if (target.role === 'ADMIN' && !isMaster(user)) return json({ error: 'forbidden' }, 403);
  // 매니저는 STAFF 계정만 수정할 수 있다 (RLS profiles_update 와 같은 규칙 — 비밀번호 포함)
  if (target.role !== 'STAFF' && !isMaster(user) && target.id !== user.id) return json({ error: 'forbidden' }, 403);
  if (b.role != null && !isMaster(user)) return json({ error: 'forbidden_role_escalation' }, 403);

  // 마지막 남은 활성 마스터를 잠그거나 강등하는 것을 막는다 (시스템 잠금 방지)
  if (target.role === 'ADMIN' && (b.isActive === false || (b.role && b.role !== 'ADMIN'))) {
    if (!(await activeAdminsExcept(admin, id))) return json({ error: 'last_admin_protected' }, 409);
  }

  // Option 1: the admin attaches a real email to a username-only (stand-in) account. The admin
  // vouches for the address, so it is marked confirmed. Username and password stay as they are.
  let newEmail = null;
  if (b.email != null) {
    newEmail = String(b.email).trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(newEmail) || STANDIN_RE.test(newEmail)) return json({ error: 'invalid_email' }, 400);
    // username-only accounts: any admin/manager (within their usual limits); a real email: master admin only
    if (!STANDIN_RE.test(target.email || '') && !isMaster(user)) return json({ error: 'email_not_editable' }, 409);
    if (newEmail === String(target.email || '').toLowerCase()) {
      newEmail = null;                                   // unchanged: nothing to do
    } else {
      const { data: owner } = await admin.rpc('find_auth_user', { p_email: newEmail });
      const { data: inProfile } = await admin.from('profiles').select('id').ilike('email', likeExact(newEmail)).maybeSingle();
      if (owner || inProfile) return json({ error: 'email_taken' }, 409);
    }
  }

  const patch = {};
  if (b.displayName != null) patch.display_name = String(b.displayName).trim();
  if (b.role != null && ['ADMIN', 'MANAGER', 'STAFF'].includes(b.role)) patch.role = b.role;
  if (b.letterCode != null) patch.letter_code = String(b.letterCode).toUpperCase().slice(0, 1);
  if (b.locale != null) patch.locale = String(b.locale);
  if (b.isActive != null) patch.is_active = !!b.isActive;
  if (b.password && String(b.password).length < 8) return json({ error: 'weak_password' }, 400);
  if (b.password) patch.must_change_pw = b.mustChangePw !== false;
  if (!Object.keys(patch).length && !b.password && !newEmail) return json({ error: 'nothing_to_update' }, 400);

  if (Object.keys(patch).length) {
    const { data: rows, error } = await sb.from('profiles').update(patch).eq('id', id).select('id');
    if (error) return json({ error: 'update_failed', detail: error.message }, 500);
    if (!rows.length) return json({ error: 'forbidden' }, 403);   // RLS 가 막음
  }

  // Auth 쪽 반영은 비밀번호뿐. (활성/비활성은 profiles.is_active 로만 — auth 계정은
  //  다른 대시보드와 공유되므로 차단하지 않는다)
  if (b.password) {
    const { error } = await admin.auth.admin.updateUserById(id, { password: String(b.password) });
    if (error) return json({ error: 'auth_update_failed', detail: error.message }, 500);
  }
  if (newEmail) {
    const { error } = await admin.auth.admin.updateUserById(id, { email: newEmail, email_confirm: true });
    if (error) return json({ error: /already|exists/i.test(error.message) ? 'email_taken' : 'auth_update_failed', detail: error.message }, 500);
    const { error: pErr } = await admin.from('profiles').update({ email: newEmail }).eq('id', id);
    if (pErr) return json({ error: 'update_failed', detail: pErr.message }, 500);
  }

  await writeAudit(env, user, { action: 'user.update', targetType: 'users', targetId: id, diff: { fields: Object.keys(b).filter((k) => k !== 'password'), ...(newEmail ? { emailSet: newEmail } : {}) } });
  return json({ ok: true });
}

export async function onRequestDelete({ request, env, data }) {
  const { user, sb } = data;
  const url = new URL(request.url);
  const id = url.searchParams.get('id');
  const hard = url.searchParams.get('hard') === '1';
  if (!id) return json({ error: 'id_required' }, 400);
  if (id === user.id) return json({ error: 'cannot_delete_self' }, 409);

  const admin = getSupabaseAdmin(env);
  const { data: target } = await admin.from('profiles').select('id, username, role, email').eq('id', id).maybeSingle();
  if (!target) return json({ error: 'not_found' }, 404);
  // 매니저는 ADMIN 은 물론 다른 MANAGER 계정도 삭제할 수 없다 — STAFF 만 삭제 대상.
  if ((target.role === 'ADMIN' || target.role === 'MANAGER') && !isMaster(user)) return json({ error: 'forbidden' }, 403);
  if (target.role === 'ADMIN' && !(await activeAdminsExcept(admin, id))) return json({ error: 'last_admin_protected' }, 409);

  if (hard) {
    // 예약 대시보드 프로필만 삭제(user_permissions 는 cascade). auth 계정은 다른 앱과 공유되므로
    // 남겨둔다. 최고 관리자는 DB 트리거가 거부한다.
    const { error } = await admin.from('profiles').delete().eq('id', id);
    if (error) return json({ error: 'delete_failed', detail: error.message }, 409);
    // 초대 표식도 지워서, 나중에 auth 메타데이터가 바뀌어도 프로필이 되살아나지 않게 한다
    await admin.auth.admin.updateUserById(id, { app_metadata: { app: null } });
    // A deleted account must not come back as an access request: drop its request row too.
    await admin.from('access_requests').delete().eq('user_id', id);
    // A username-only account's login (hidden stand-in email) belongs to Booking alone, so remove it
    // completely. Real-email logins are shared with other systems and are left alone.
    if (STANDIN_RE.test(target.email || '')) {
      const del = await admin.auth.admin.deleteUser(id);
      if (del.error) return json({ ok: true, mode: 'hard', loginKept: true, detail: del.error.message });
    }
  } else {
    // 기본은 비활성화(soft). 이력의 작성자 추적이 끊기지 않도록 실삭제는 명시 요청 시에만.
    const { data: rows, error } = await sb.from('profiles').update({ is_active: false }).eq('id', id).select('id');
    if (error) return json({ error: 'update_failed', detail: error.message }, 500);
    if (!rows.length) return json({ error: 'forbidden' }, 403);
  }

  await writeAudit(env, user, { action: hard ? 'user.delete.hard' : 'user.deactivate', targetType: 'users', targetId: id, diff: { username: target.username } });
  return json({ ok: true, mode: hard ? 'hard' : 'soft' });
}
