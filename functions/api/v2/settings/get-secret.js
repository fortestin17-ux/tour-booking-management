// ═══════════════════════════════════════════════════════════════════════════
//  v2/functions/api/v2/settings/get-secret.js  —  서버 내부 전용 헬퍼
//  HTTP 라우트가 아니라 다른 Functions 가 import 해서 쓰는 모듈이다.
//  (파일명이 라우트로도 노출되므로 onRequest 를 정의하지 않아 404 가 난다 —
//   즉 외부에서는 어떤 방법으로도 복호화된 시크릿을 꺼낼 수 없다.)
//  integration_settings 는 서버 전용 테이블 → service_role 클라이언트로 읽는다.
// ═══════════════════════════════════════════════════════════════════════════
import { decryptSecret } from '../../../../src/lib/crypto.js';
import { getSupabaseAdmin } from '../../../../src/lib/supabaseClient.js';

export async function readSetting(env, key) {
  const { data: row, error } = await getSupabaseAdmin(env)
    .from('integration_settings')
    .select('is_secret, value_plain, value_cipher, value_iv')
    .eq('key', key)
    .maybeSingle();
  if (error || !row) return null;
  if (!row.is_secret) return row.value_plain;
  if (!row.value_cipher) return null;
  try {
    return await decryptSecret(row.value_cipher, row.value_iv, env.SETTINGS_MASTER_KEY);
  } catch {
    return null;   // 마스터키 회전 실패 등 — 호출측이 412 로 안내
  }
}
