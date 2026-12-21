// ═══════════════════════════════════════════════════════════════════════════
//  v2/functions/api/v2/settings/index.js   —  NEW VERSION 2.0
//  GET  /api/v2/settings          → 설정 목록 (시크릿은 마스킹된 hint 만 반환)
//  POST /api/v2/settings          → 설정 저장 (시크릿은 AES-256-GCM 암호화 후 저장)
//
//  요구사항 4번 후반부 + 5번 전반부:
//    'App API Secret', 'Endpoint URL', 'Gemini Enterprise API Key' 등 외부 연동
//    환경변수를 안전하게 암호화해 DB 에 보관/관리한다.
//
//  ★ 절대 규칙 ★  복호화된 시크릿은 어떤 응답에도 실리지 않는다.
//     화면에는 value_hint('AIza••••Dk3Q') 와 '설정됨/미설정' 상태만 내려간다.
// ═══════════════════════════════════════════════════════════════════════════

import { encryptSecret, maskSecret } from '../../../../src/lib/crypto.js';
import { getSupabaseAdmin } from '../../../../src/lib/supabaseClient.js';
import { writeAudit } from '../../../../src/lib/audit.js';

const json = (d, s = 200) => new Response(JSON.stringify(d), { status: s, headers: { 'Content-Type': 'application/json' } });

/** 허용 키 화이트리스트 — 임의 키 주입으로 DB 를 오염시키지 못하게 한다 */
const ALLOWED = {
  'calendar.endpoint_url': { secret: false, label: '캘린더 대시보드 Endpoint URL', validate: isHttpsUrl },
  'calendar.api_secret':   { secret: true,  label: 'App API Secret (HMAC 서명키)' },
  'calendar.enabled':      { secret: false, label: '캘린더 연동 사용', validate: (v) => v === 'true' || v === 'false' },
  'gemini.api_key':        { secret: true,  label: 'Gemini Enterprise API Key' },
  'gemini.model':          { secret: false, label: 'Gemini 모델명', validate: (v) => /^[\w.\-]{3,60}$/.test(v) },
  'gemini.enabled':        { secret: false, label: 'AI 자동분석 사용', validate: (v) => v === 'true' || v === 'false' },
  'quotes.sheet_id':       { secret: false, label: '견적비교 Google Sheet ID' },
  'quotes.sheet_api_key':  { secret: true,  label: 'Google Sheets API Key' },
};

function isHttpsUrl(v) {
  try {
    const u = new URL(v);
    // 평문 http 와 사설망 주소는 거부 — 시크릿이 붙은 웹훅이 새어나가지 않도록
    if (u.protocol !== 'https:') return false;
    if (/^(localhost|127\.|10\.|192\.168\.|169\.254\.)/.test(u.hostname)) return false;
    return true;
  } catch { return false; }
}

// integration_settings / integration_health 는 서버 전용 테이블(RLS 정책 없음) → service_role.
// 접근 권한은 미들웨어(settings.view / settings.api.manage)가 이미 확인했다.
// ───────────────────────────────────────────────────────────────────────────
export async function onRequestGet({ env }) {
  const admin = getSupabaseAdmin(env);
  const [rs, health] = await Promise.all([
    admin.from('integration_settings')
      .select('key, is_secret, value_plain, value_hint, key_version, updated_at, updater:profiles!integration_settings_updated_by_fkey(display_name)')
      .order('key'),
    admin.from('integration_health').select('provider, status, latency_ms, message, checked_at'),
  ]);
  if (rs.error) return json({ error: 'db_error', detail: rs.error.message }, 500);

  const stored = new Map(rs.data.map((r) => [r.key, r]));
  const items = Object.entries(ALLOWED).map(([key, meta]) => {
    const r = stored.get(key);
    return {
      key,
      label: meta.label,
      isSecret: meta.secret,
      configured: !!r && (meta.secret ? !!r.value_hint : r.value_plain != null),
      // 시크릿은 마스킹만, 평문 설정은 값 그대로 (URL/모델명은 화면에서 확인해야 함)
      value: meta.secret ? null : (r?.value_plain ?? null),
      hint: meta.secret ? (r?.value_hint ?? null) : null,
      keyVersion: r?.key_version ?? null,
      updatedAt: r?.updated_at ?? null,
      updatedBy: r?.updater?.display_name ?? null,
    };
  });

  return json({ ok: true, items, health: health.data || [] });
}

// ───────────────────────────────────────────────────────────────────────────
// POST body: { entries: [{ key, value }] }   value=null → 해당 설정 삭제
export async function onRequestPost({ request, env, data }) {
  const { user } = data;
  const admin = getSupabaseAdmin(env);

  if (!env.SETTINGS_MASTER_KEY) {
    return json({ error: 'master_key_missing', hint: 'wrangler pages secret put SETTINGS_MASTER_KEY' }, 500);
  }

  let body;
  try { body = await request.json(); } catch { return json({ error: 'bad_request' }, 400); }
  const entries = Array.isArray(body.entries) ? body.entries : [];
  if (!entries.length) return json({ error: 'no_entries' }, 400);

  // 검증을 전부 먼저 끝낸 뒤에 쓴다 — 중간 항목이 틀려도 앞 항목만 저장되는 일이 없게
  for (const e of entries) {
    const meta = ALLOWED[e.key];
    if (!meta) return json({ error: 'unknown_key', key: e.key }, 400);
    if (e.value !== null && e.value !== '' && meta.validate && !meta.validate(String(e.value))) {
      return json({ error: 'invalid_value', key: e.key, hint: meta.label }, 400);
    }
  }

  const { data: existing } = await admin.from('integration_settings').select('key, key_version')
    .in('key', entries.map((e) => e.key));
  const version = new Map((existing || []).map((r) => [r.key, r.key_version]));
  const now = new Date().toISOString();

  const upserts = [], removals = [], applied = [];
  for (const e of entries) {
    const meta = ALLOWED[e.key];
    if (e.value === null || e.value === '') {
      removals.push(e.key);
      applied.push({ key: e.key, action: 'deleted' });
    } else if (meta.secret) {
      const { cipher, iv, hint } = await encryptSecret(String(e.value), env.SETTINGS_MASTER_KEY);
      upserts.push({
        key: e.key, is_secret: true, value_cipher: cipher, value_iv: iv, value_hint: hint, value_plain: null,
        key_version: version.has(e.key) ? version.get(e.key) + 1 : 1, updated_by: user.id, updated_at: now,
      });
      applied.push({ key: e.key, action: 'encrypted', hint });
    } else {
      upserts.push({
        key: e.key, is_secret: false, value_plain: String(e.value), value_cipher: null, value_iv: null, value_hint: null,
        key_version: version.get(e.key) ?? 1, updated_by: user.id, updated_at: now,
      });
      applied.push({ key: e.key, action: 'saved' });
    }
  }

  if (upserts.length) {
    const { error } = await admin.from('integration_settings').upsert(upserts, { onConflict: 'key' });
    if (error) return json({ error: 'save_failed', detail: error.message }, 500);
  }
  if (removals.length) {
    const { error } = await admin.from('integration_settings').delete().in('key', removals);
    if (error) return json({ error: 'save_failed', detail: error.message }, 500);
  }

  // 감사 로그에는 키 이름과 마스킹된 값만 남긴다 (평문 시크릿은 어디에도 안 남음)
  await writeAudit(env, user, {
    action: 'settings.write', targetType: 'integration_settings',
    diff: entries.map((e) => ({ key: e.key, value: e.value ? maskSecret(e.value) : null })),
    ip: request.headers.get('CF-Connecting-IP') || '',
  });
  return json({ ok: true, applied });
}
