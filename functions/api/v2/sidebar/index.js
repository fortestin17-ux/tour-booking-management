// ═══════════════════════════════════════════════════════════════════════════
//  v2/functions/api/v2/sidebar/index.js   —  NEW VERSION 2.0
//  GET  /api/v2/sidebar   → 좌측 사이드바 구성(오버라이드/커스텀 버튼) 조회
//  POST /api/v2/sidebar   → 좌측 사이드바 구성 저장 (ADMIN 전용)
//
//  ★ GET 은 의도적으로 _middleware.js 의 ROUTE_PERMISSIONS 에 등록하지 않았다 —
//    사이드바는 STAFF 를 포함한 전 직원이 매번 렌더해야 하므로 "로그인만 되어
//    있으면 통과" 기본 규칙을 그대로 쓴다. settings.view 권한(MANAGER 이상)을
//    요구하는 /api/v2/settings 와는 별개 경로다.
//  ★ POST 은 이 파일 안에서 isMaster(user) 를 직접 확인한다 — MANAGER 도 막는다
//    (요구사항: "설정: 모든 버튼에 +/-/수정 (관리자만)").
//
//  저장은 integration_settings 테이블의 'sidebar.nav_config' 한 행(JSON 문자열).
//  새 테이블/마이그레이션 없이 기존 설정 저장소를 재사용한다.
// ═══════════════════════════════════════════════════════════════════════════

import { isMaster } from '../../../../src/lib/rbac.js';
import { getSupabaseAdmin } from '../../../../src/lib/supabaseClient.js';
import { writeAudit } from '../../../../src/lib/audit.js';

const json = (d, s = 200) => new Response(JSON.stringify(d), { status: s, headers: { 'Content-Type': 'application/json' } });

const SETTINGS_KEY = 'sidebar.nav_config';
const KNOWN_GROUPS = ['airport', 'cartour', 'taxi', 'scheduled'];
/** T[svc] 템플릿이 실제로 존재하는 서비스 코드만 새/수정 버튼에 허용한다 (은퇴한 GF/RC/GT 제외) */
const ALLOWED_SVC = ['AP', 'AS', 'TT', 'SP', 'SPR', 'TX', 'RT', 'AE'];

function emptyConfig() {
  return {
    overrides: {},
    custom: [],
    hiddenNav: { groups: [], items: [] },
    customNav: { groups: [], items: [] },
    tplCustom: { hidden: [], added: [], labels: {} },
    fieldCustoms: {},
    editLists: {},
    phrases: {},
    brand: {},
  };
}

function isLabelArray(v) {
  return Array.isArray(v) && v.length === 5 && v.every((s) => typeof s === 'string');
}

/** 저장 전 최소 형태 검증 — 잘못된 값으로 전체 사이드바가 깨지는 것을 막는다 */
function validateConfig(cfg) {
  if (!cfg || typeof cfg !== 'object') return 'config must be an object';
  if (cfg.overrides && typeof cfg.overrides !== 'object') return 'overrides must be an object';
  for (const [id, ov] of Object.entries(cfg.overrides || {})) {
    if (!ov || typeof ov !== 'object') return `overrides.${id} must be an object`;
    if ('label' in ov && ov.label != null && !isLabelArray(ov.label)) return `overrides.${id}.label must be a 5-string array`;
    if ('svc' in ov && ov.svc != null && !ALLOWED_SVC.includes(ov.svc)) return `overrides.${id}.svc invalid: ${ov.svc}`;
    if ('group' in ov && ov.group != null && !KNOWN_GROUPS.includes(ov.group)) return `overrides.${id}.group invalid: ${ov.group}`;
    if ('active' in ov && typeof ov.active !== 'boolean') return `overrides.${id}.active must be boolean`;
  }
  if (cfg.custom && !Array.isArray(cfg.custom)) return 'custom must be an array';
  for (const c of cfg.custom || []) {
    if (!c || typeof c !== 'object' || typeof c.id !== 'string' || !c.id) return 'custom entries need a string id';
    if (!KNOWN_GROUPS.includes(c.group)) return `custom.${c.id}.group invalid: ${c.group}`;
    if (!ALLOWED_SVC.includes(c.svc)) return `custom.${c.id}.svc invalid: ${c.svc}`;
    if (c.label != null && !isLabelArray(c.label)) return `custom.${c.id}.label must be a 5-string array`;
    if ('active' in c && typeof c.active !== 'boolean') return `custom.${c.id}.active must be boolean`;
  }
  if (cfg.hiddenNav && typeof cfg.hiddenNav !== 'object') return 'hiddenNav must be an object';
  if (cfg.hiddenNav) {
    if (cfg.hiddenNav.groups && !Array.isArray(cfg.hiddenNav.groups)) return 'hiddenNav.groups must be an array';
    if (cfg.hiddenNav.items && !Array.isArray(cfg.hiddenNav.items)) return 'hiddenNav.items must be an array';
  }
  if (cfg.customNav && typeof cfg.customNav !== 'object') return 'customNav must be an object';
  if (cfg.customNav) {
    if (cfg.customNav.groups && !Array.isArray(cfg.customNav.groups)) return 'customNav.groups must be an array';
    if (cfg.customNav.items && !Array.isArray(cfg.customNav.items)) return 'customNav.items must be an array';
  }
  if (cfg.tplCustom && typeof cfg.tplCustom !== 'object') return 'tplCustom must be an object';
  if (cfg.fieldCustoms && typeof cfg.fieldCustoms !== 'object') return 'fieldCustoms must be an object';
  if (cfg.editLists && typeof cfg.editLists !== 'object') return 'editLists must be an object';
  // v3.0: 텍스트 출력(검은 박스) 고정 문구의 관리자 수정본 —
  // { '<phraseKey>': { '<langIdx 0~5>': '<문구>' } }
  if (cfg.phrases != null) {
    if (typeof cfg.phrases !== 'object' || Array.isArray(cfg.phrases)) return 'phrases must be an object';
    for (const [key, row] of Object.entries(cfg.phrases)) {
      if (!row || typeof row !== 'object' || Array.isArray(row)) return `phrases.${key} must be an object`;
      for (const [li, text] of Object.entries(row)) {
        if (!/^[0-5]$/.test(li)) return `phrases.${key} has invalid language index: ${li}`;
        if (typeof text !== 'string') return `phrases.${key}.${li} must be a string`;
        if (text.length > 2000) return `phrases.${key}.${li} is too long (max 2000)`;
      }
    }
  }
  // v3.0: 브랜드(로고 data URL / 이미지 경로 + 시스템 이름)
  if (cfg.brand != null) {
    if (typeof cfg.brand !== 'object' || Array.isArray(cfg.brand)) return 'brand must be an object';
    if ('name' in cfg.brand && cfg.brand.name != null) {
      if (typeof cfg.brand.name !== 'string') return 'brand.name must be a string';
      if (cfg.brand.name.length > 120) return 'brand.name is too long (max 120)';
    }
    if ('logo' in cfg.brand && cfg.brand.logo != null) {
      if (typeof cfg.brand.logo !== 'string') return 'brand.logo must be a string';
      if (cfg.brand.logo.length > 400000) return 'brand.logo is too large (max ~400KB)';
      if (!/^(data:image\/(png|jpeg|webp|gif|svg\+xml);|https:\/\/|assets\/)/.test(cfg.brand.logo)) {
        return 'brand.logo must be a data:image URL, https URL, or assets/ path';
      }
    }
  }
  if ('version' in cfg && typeof cfg.version !== 'number') return 'version must be a number';
  return null;
}

/** 현재 저장된 config 를 읽는다(없으면 null) */
async function readStoredConfig(env) {
  const { data: row } = await getSupabaseAdmin(env).from('integration_settings')
    .select('value_plain').eq('key', SETTINGS_KEY).maybeSingle();
  if (!row || !row.value_plain) return null;
  try { return JSON.parse(row.value_plain); } catch { return null; }
}

// ───────────────────────────────────────────────────────────────────────────
export async function onRequestGet({ env }) {
  const { data: row } = await getSupabaseAdmin(env).from('integration_settings')
    .select('value_plain').eq('key', SETTINGS_KEY).maybeSingle();
  if (!row || !row.value_plain) return json({ ok: true, config: emptyConfig() });
  try {
    return json({ ok: true, config: JSON.parse(row.value_plain) });
  } catch {
    // 저장된 값이 손상됐어도 사이드바가 깨지면 안 되므로 빈 구성으로 폴백한다
    return json({ ok: true, config: emptyConfig() });
  }
}

// ───────────────────────────────────────────────────────────────────────────
export async function onRequestPost({ request, env, data }) {
  const { user } = data;
  if (!isMaster(user)) return json({ error: 'forbidden', hint: 'ADMIN 전용 기능입니다' }, 403);

  let body;
  try { body = await request.json(); } catch { return json({ error: 'bad_request' }, 400); }
  const cfg = body.config;
  const err = validateConfig(cfg);
  if (err) return json({ error: 'invalid_config', detail: err }, 400);

  // 낙관적 동시성 제어: 두 관리자가 동시에 레이아웃을 편집해도 한쪽이 조용히
  // 덮어써지지 않도록, 저장 직전 서버의 현재 버전과 클라이언트가 불러왔던
  // 버전을 비교한다. 다르면 409 + 최신 config 를 돌려주고 저장은 하지 않는다.
  const stored = await readStoredConfig(env);
  const storedVersion = (stored && typeof stored.version === 'number') ? stored.version : 0;
  const submittedVersion = typeof cfg.version === 'number' ? cfg.version : 0;
  if (submittedVersion !== storedVersion) {
    return json({ error: 'version_conflict', config: stored || emptyConfig() }, 409);
  }
  cfg.version = storedVersion + 1;

  const value = JSON.stringify(cfg);
  const { error: saveErr } = await getSupabaseAdmin(env).from('integration_settings').upsert({
    key: SETTINGS_KEY, is_secret: false, value_plain: value, updated_by: user.id, updated_at: new Date().toISOString(),
  }, { onConflict: 'key' });
  if (saveErr) return json({ error: 'save_failed', detail: saveErr.message }, 500);
  await writeAudit(env, user, {
    action: 'sidebar.write', targetType: 'integration_settings', diff: cfg,
    ip: request.headers.get('CF-Connecting-IP') || '',
  });

  return json({ ok: true, config: cfg });
}
