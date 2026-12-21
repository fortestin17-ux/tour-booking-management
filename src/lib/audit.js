// ═══════════════════════════════════════════════════════════════════════════
//  src/lib/audit.js — 감사 로그 기록 (서버 전용)
//  audit_log 는 브라우저가 쓸 수 없는 테이블(RLS 쓰기 정책 없음)이라 service_role 로 쓴다.
//  감사 기록 실패가 본 작업을 되돌리지는 않는다 — 대신 콘솔에 남긴다.
// ═══════════════════════════════════════════════════════════════════════════
import { getSupabaseAdmin } from './supabaseClient.js';

export async function writeAudit(env, user, { action, targetType = null, targetId = null, diff = null, ip = null }) {
  const { error } = await getSupabaseAdmin(env).from('audit_log').insert({
    actor_id: user?.id ?? null,
    actor_name: user?.displayName ?? null,
    action,
    target_type: targetType,
    target_id: targetId == null ? null : String(targetId),
    diff_json: diff,
    ip,
  });
  if (error) console.warn('[audit] write failed:', action, error.message);
}
