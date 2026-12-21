// ═══════════════════════════════════════════════════════════════════════════
//  v2/functions/api/v2/users/permissions.js   —  NEW VERSION 2.0
//  POST /api/v2/users/permissions   { userId, grants: { "<code>": true|false|null } }
//    true  → 허용 override,  false → 차단 override,  null → override 제거(역할 기본값)
//  요구사항 2번: "시스템 세부 기능 접근 권한을 제어하는 UI" 의 저장 엔드포인트.
// ═══════════════════════════════════════════════════════════════════════════

import { getSupabaseAdmin } from '../../../../src/lib/supabaseClient.js';
import { writeAudit } from '../../../../src/lib/audit.js';

const json = (d, s = 200) => new Response(JSON.stringify(d), { status: s, headers: { 'Content-Type': 'application/json' } });

export async function onRequestPost({ request, env, data }) {
  const { user, sb } = data;

  let b;
  try { b = await request.json(); } catch { return json({ error: 'bad_request' }, 400); }
  const userId = String(b.userId || '');
  const grants = b.grants && typeof b.grants === 'object' ? b.grants : null;
  if (!userId || !grants) return json({ error: 'bad_request' }, 400);

  const { data: target } = await getSupabaseAdmin(env).from('profiles').select('id, username, role').eq('id', userId).maybeSingle();
  if (!target) return json({ error: 'not_found' }, 404);
  // 마스터의 권한은 애초에 무제한이라 override 대상이 아니다
  if (target.role === 'ADMIN') return json({ error: 'admin_has_unlimited_access' }, 409);

  const { data: permRows, error: permErr } = await sb.from('permissions').select('code');
  if (permErr) return json({ error: 'db_error', detail: permErr.message }, 500);
  const valid = new Set(permRows.map((r) => r.code));

  const upserts = [], removals = [];
  for (const [code, val] of Object.entries(grants)) {
    if (!valid.has(code)) return json({ error: 'unknown_permission', code }, 400);
    if (val === null) removals.push(code);
    else upserts.push({ user_id: userId, code, allow: !!val, granted_by: user.id, granted_at: new Date().toISOString() });
  }

  // 요청자 권한 클라이언트로 쓴다 — RLS(user_perms_write)가 settings.perms.manage 를 다시 확인
  if (upserts.length) {
    const { error } = await sb.from('user_permissions').upsert(upserts, { onConflict: 'user_id,code' });
    if (error) return json({ error: 'save_failed', detail: error.message }, 403);
  }
  if (removals.length) {
    const { error } = await sb.from('user_permissions').delete().eq('user_id', userId).in('code', removals);
    if (error) return json({ error: 'save_failed', detail: error.message }, 403);
  }
  // 세션을 끊을 필요가 없다 — 미들웨어와 RLS 가 매 요청마다 DB 의 현재 권한을 읽는다.

  await writeAudit(env, user, { action: 'perm.update', targetType: 'users', targetId: userId, diff: grants });
  return json({ ok: true, applied: Object.keys(grants).length });
}
