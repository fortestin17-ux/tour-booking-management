// ═══════════════════════════════════════════════════════════════════════════
//  v2/functions/api/v2/ai/test.js   —  NEW VERSION 2.0
//  POST /api/v2/ai/test   { apiKey?, model? }
//  설정 페이지의 [연결 테스트] 버튼. 저장 전 키로도 테스트할 수 있게
//  body 로 넘어온 키를 우선 쓰고, 없으면 DB 에 저장된 키로 테스트한다.
//  결과는 integration_health 에 기록되어 상태 표시등에 그대로 반영된다.
// ═══════════════════════════════════════════════════════════════════════════

import { callGemini, DEFAULT_MODEL } from '../../../../src/server/services/geminiParser.js';
import { readSetting } from '../settings/get-secret.js';
import { getSupabaseAdmin } from '../../../../src/lib/supabaseClient.js';

const json = (d, s = 200) => new Response(JSON.stringify(d), { status: s, headers: { 'Content-Type': 'application/json' } });

/** 짧고 결정적인 프로브 — 실제 파싱 경로를 그대로 태워야 의미 있는 테스트다 */
const PROBE = '일자: 12/24 (화)\n인원: 성인 2\n성함: 홍길동\n연락처: +821012345678\n잘로: gildong_zalo';

export async function onRequestPost({ request, env, data }) {
  const { user } = data;
  const db = getSupabaseAdmin(env);   // integration_health 는 서버 전용 테이블

  let body = {};
  try { body = await request.json(); } catch { /* body 없이 호출 가능 */ }

  const apiKey = body.apiKey || await readSetting(env, 'gemini.api_key');
  const model = body.model || await readSetting(env, 'gemini.model') || DEFAULT_MODEL;

  if (!apiKey) {
    await record(db, user, 'unknown', null, 'API Key 미설정');
    return json({ ok: false, status: 'unknown', message: 'Gemini API Key 가 설정되지 않았습니다' }, 412);
  }

  const started = Date.now();
  try {
    const { parsed, latencyMs, usage, model: usedModel, endpoint } = await callGemini({ apiKey, text: PROBE, model, timeoutMs: 25000 });
    const via = endpoint === 'vertex' ? 'Vertex AI' : 'Gemini API';
    const sane = parsed && typeof parsed === 'object' && parsed.fields
      && String(parsed.fields.guestName || '').includes('홍길동');

    const switched = usedModel !== model ? ` (설정 '${model}' → ${via} 에서 쓸 수 있는 '${usedModel}' 로 자동 연결)` : '';
    await record(db, user, sane ? 'ok' : 'fail', latencyMs,
      sane ? `${via} · ${usedModel} 응답 정상${switched}` : '응답 형식이 예상과 다릅니다');

    return json({
      ok: !!sane,
      status: sane ? 'ok' : 'fail',
      model: usedModel,
      latencyMs,
      usage,
      // 무엇이 돌아왔는지 눈으로 확인시켜준다 (키가 맞아도 모델명이 틀린 경우를 잡기 위해)
      sample: { guestName: parsed?.fields?.guestName, zalo: parsed?.fields?.zalo, date: parsed?.fields?.date },
      endpoint,
      message: sane ? `연결 성공 — ${via} · ${usedModel}${switched}` : '연결은 됐지만 응답 파싱에 실패했습니다',
    }, sane ? 200 : 502);
  } catch (e) {
    const latencyMs = Date.now() - started;
    // Google 이 돌려준 원문 메시지 (키 값은 포함되지 않는다)
    let googleMsg = '';
    try { googleMsg = JSON.parse(e.detail || '{}').error?.message || ''; } catch { googleMsg = String(e.detail || '').slice(0, 200); }
    const billing = /prepayment|credit|billing|payment/i.test(googleMsg);
    const badKey = /api key|API_KEY/i.test(googleMsg);
    const msg = e.status === 400 && badKey ? 'API Key 가 올바르지 않습니다 (Google AI Studio 에서 발급한 키인지 확인)'
      : e.status === 400 ? `Google 이 요청 형식을 거부했습니다 — ${googleMsg.slice(0, 160)}`
      : e.status === 401 || e.status === 403 ? '이 키로는 Gemini API 와 Vertex AI 모두 호출이 차단되어 있습니다 — Google Cloud 콘솔에서 키의 API 제한과 Vertex AI API 사용 설정을 확인하세요'
      : e.status === 404 ? `모델 '${model}' 을 찾을 수 없습니다`
      : e.status === 429 && billing ? '💳 Google AI 결제 크레딧이 소진되었습니다 — https://ai.studio/projects 에서 크레딧 충전 또는 결제 수단을 등록하면 바로 동작합니다 (코드/키는 정상)'
      : e.status === 429 ? '⏳ Google 요청 한도 초과 (429) — 잠시 후 다시 시도하거나 AI Studio 에서 한도를 확인하세요'
      : e.message === 'gemini_blocked' ? '안전필터에 차단되었습니다'
      : `연결 실패: ${e.message}`;
    await record(db, user, 'fail', latencyMs, msg);
    return json({ ok: false, status: 'fail', model, latencyMs, message: msg, detail: googleMsg || null }, 502);
  }
}

const record = (db, user, status, latencyMs, message) => db.from('integration_health').upsert({
  provider: 'gemini', status, latency_ms: latencyMs, message,
  checked_by: user.id, checked_at: new Date().toISOString(),
}, { onConflict: 'provider' });
