// ═══════════════════════════════════════════════════════════════════════════
//  v2/functions/api/v2/ai/parse.js   —  NEW VERSION 2.0
//  POST /api/v2/ai/parse   { raw, hintSvc? }
//  요구사항 5번: 직원이 아무렇게나 복붙한 텍스트 → 지정 입력 필드로 자동 매핑.
//
//  API 키는 서버에서만 복호화한다. 프론트는 키를 보지도, 보내지도 않는다.
// ═══════════════════════════════════════════════════════════════════════════

import { analyzeInquiry, DEFAULT_MODEL } from '../../../../src/server/services/geminiParser.js';
import { readSetting } from '../settings/get-secret.js';
import { getSupabaseAdmin } from '../../../../src/lib/supabaseClient.js';

const json = (d, s = 200) => new Response(JSON.stringify(d), { status: s, headers: { 'Content-Type': 'application/json' } });

/** 사용자당 분당 20회 — 실수로 반복 클릭해도 Gemini 청구가 폭주하지 않게 */
async function rateLimit(env, userId) {
  const since = new Date(Date.now() - 60000).toISOString();
  const { count, error } = await getSupabaseAdmin(env).from('ai_parse_log')
    .select('id', { count: 'exact', head: true }).eq('user_id', userId).gte('created_at', since);
  if (error) return true;                 // 한도 조회 실패로 직원 업무를 막지 않는다
  return (count ?? 0) < 20;
}

export async function onRequestPost({ request, env, data }) {
  const { user } = data;

  let body;
  try { body = await request.json(); } catch { return json({ error: 'bad_request' }, 400); }
  const raw = String(body.raw || '');
  if (!raw.trim()) return json({ error: 'empty_input', message: '문의 내용을 먼저 입력해주세요' }, 400);

  if (!(await rateLimit(env, user.id))) {
    return json({ error: 'rate_limited', message: '잠시 후 다시 시도해주세요 (분당 20회)' }, 429);
  }

  const [enabled, apiKey, model] = await Promise.all([
    readSetting(env, 'gemini.enabled'),
    readSetting(env, 'gemini.api_key'),
    readSetting(env, 'gemini.model'),
  ]);

  // enabled 가 'false' 로 꺼져 있으면 AI 를 건너뛰고 규칙 파서만 돈다 (기능은 계속 동작)
  const useKey = enabled === 'false' ? null : apiKey;

  const started = Date.now();
  let result;
  try {
    result = await analyzeInquiry({
      raw, apiKey: useKey, model: model || DEFAULT_MODEL, hintSvc: body.hintSvc || '',
    });
  } catch (e) {
    return json({ error: 'parse_failed', detail: String(e.message || e) }, e.status || 500);
  }

  // 실행 로그 — 원문은 개인정보라 앞부분만 보관 (프롬프트 튜닝에 필요한 최소량)
  // (ai_parse_log 는 서버 전용 테이블 → service_role)
  await getSupabaseAdmin(env).from('ai_parse_log').insert({
    user_id: user.id, model: result.model || 'rule-only', raw_input: raw.slice(0, 2000),
    parsed_json: { serviceType: result.serviceType, fields: result.fields },
    service_code: result.serviceType || null, confidence: result.confidence,
    used_fallback: !!result.usedFallback, latency_ms: Date.now() - started,
    prompt_tokens: result.usage?.promptTokens ?? null, output_tokens: result.usage?.outputTokens ?? null,
    error: result.aiError || null,
  });

  return json({
    ok: true,
    serviceType: result.serviceType,     // 'AP' | 'AS' | … | ''
    navGroup: result.navGroup,           // 'airport' | 'cartour' | 'taxi' | 'scheduled'
    navSub: result.navSub,               // '1-A' | '1-B' | '2-A' …
    fields: result.fields,               // { date, flight, dest, guestName, zalo, … } 내부 id 형태
    uiFields: result.uiFields,           // ★ v3.3 { name, date, airport, landing_time, address, passengers, luggage, memo }
    fieldSource: result.fieldSource,     // 각 필드가 rule 인지 ai 인지
    dateISO: result.dateISO,
    paxTotal: result.paxTotal,
    confidence: result.confidence,
    notes: result.notes,
    usedFallback: result.usedFallback,   // true = AI 미사용/실패, 규칙만으로 처리됨
    aiError: result.aiError || null,
    model: result.model,
    latencyMs: result.latencyMs,
  });
}
