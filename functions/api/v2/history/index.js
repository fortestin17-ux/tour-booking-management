// ═══════════════════════════════════════════════════════════════════════════
//  v2/functions/api/v2/history/index.js   —  NEW VERSION 2.0
//  이력(History) 저장/조회/삭제 컨트롤러.
//
//  저장소는 Supabase 하나다(KV 는 쓰지 않는다). 같은 이력을 /api/log 도 읽고 쓴다 —
//  kv_key(log_YYYYMMDD_HHMMSS_RAND)가 두 경로를 잇는 공통 식별자다.
// ═══════════════════════════════════════════════════════════════════════════

import { vnDateKey, parseBookingNo, makeBookingNo } from '../../../../src/lib/bookingNo.js';
import { can, isMaster } from '../../../../src/lib/rbac.js';
import { writeAudit } from '../../../../src/lib/audit.js';

const json = (d, s = 200) => new Response(JSON.stringify(d), { status: s, headers: { 'Content-Type': 'application/json' } });

/**
 * v2.0: C3 "메신저" 는 앱종류(messengerType) + 값(messenger) 단일 필드다.
 * bookings 테이블의 구 whatsapp/zalo/kakao 컬럼(빠른 조회/필터용, fields_json 이 정본)은
 * 선택된 앱종류에 맞춰 그대로 채운다 — wechat 은 대응 컬럼이 없어 채우지 않는다(fields_json 에만 남음).
 */
function deriveLegacyMessengerCols(body) {
  const type = body.messengerType || '';
  const val = body.messenger || null;
  return {
    whatsapp: type === 'whatsapp' ? val : (body.whatsapp || null),
    zalo: type === 'zalo' ? val : (body.zalo || null),
    kakao: type === 'kakao' ? val : (body.kakao || null),
  };
}

// ───────────────────────────────────────────────────────────────────────────
// POST /api/v2/history — 저장 (신규 or 업서트)
// ───────────────────────────────────────────────────────────────────────────
export async function onRequestPost({ request, env, data }) {
  const { user, sb } = data;

  let body;
  try { body = await request.json(); } catch { return json({ error: 'bad_request' }, 400); }

  // ── #Booking No 확보 ────────────────────────────────────────────────────
  // 프론트가 이미 발번했으면 그대로 신뢰하고, 없으면 서버가 베트남 시각으로 만든다.
  // (서버 발번이 정본 — 직원 PC 시계가 틀어져도 번호 체계가 흔들리지 않는다)
  let bookingNo = String(body.bookingNo || '').trim();
  let issued = null;
  if (!parseBookingNo(bookingNo)) {
    issued = makeBookingNo({
      stage: body.stage === 'T' ? 'T' : 'B',
      letters: body.letters || null,
    });
    bookingNo = issued.bookingNo;
  }
  const parsed = parseBookingNo(bookingNo);
  const core = parsed.core;

  const tplSlot = Number.isInteger(body.tplSlot) ? body.tplSlot : 0;
  const entryType = body.entryType === 'cal' ? 'cal' : body.entryType === 'approval' ? 'approval' : 'log';
  const dateKey = vnDateKey();                     // 베트남 기준 날짜 버킷 — 요구사항 3번

  // ── 이력 식별자(kv_key) — /api/log 와 같은 형식 ─────────────────────────
  let kvKey = body.kvKey || null;
  if (!kvKey) {
    const tsCompact = String(body.ts || '').replace(/:/g, '');
    kvKey = `log_${dateKey}_${tsCompact}_${Math.random().toString(36).slice(2, 6)}`;
  }

  let historyId = null;
  try {
    const must = ({ data: d, error }) => { if (error) throw error; return d; };
    const legacyContact = deriveLegacyMessengerCols(body);
    const header = {
      service_code: body.serviceCode || 'AP', nav_group: body.navGroup || 'legacy', nav_sub: body.navSub || null,
      guest_name: body.guestName || null, phone: body.phone || null,
      whatsapp: legacyContact.whatsapp,
      zalo: legacyContact.zalo,                      // v2.0: C3 메신저(zalo 선택 시)
      kakao: legacyContact.kakao, service_date: body.serviceDate || null,
      fields_json: body.fields || {}, contact_json: body.contact || {},
      vehicle_json: body.vehicle || {}, payment_json: body.payment || {},
      cal_platform: body.calPlatform || null, cal_title: body.calTitle || null,
      updated_by: user.id, updated_at: new Date().toISOString(),
    };

    // booking 헤더 upsert
    const existing = must(await sb.from('bookings').select('id').eq('booking_no', core).maybeSingle());
    let bookingId = existing?.id;
    if (!bookingId) {
      const st = issued || makeBookingNo({ at: new Date() });
      bookingId = must(await sb.from('bookings').insert({
        ...header, booking_no: core, stage: parsed.stage, issued_at_vn: st.issuedAtVn, issued_at_utc: st.issuedAtUtc,
        estimator_letter: body.estimatorLetter || null, confirmer_letter: body.confirmerLetter || null,
        status: parsed.stage === 'T' ? 'confirmed' : 'quoted', created_by: user.id,
      }).select('id').single()).id;
    } else {
      must(await sb.from('bookings').update(header).eq('id', bookingId));
    }

    // 이력 upsert — "같은 예약번호 + 같은 템플릿 슬롯 = 카드 1장" 규칙은 여기서 지킨다
    // (DB 에는 UNIQUE 가 없다: 과거 이력에 같은 조합이 여러 건 있다). 기존 카드가 있으면 가장 최근 1건의
    // 내용만 갱신하고 작성자(created_by)·kv_key 는 그대로 둔다.
    const content = {
      tpl_label: body.tplLabel || null, lang: body.lang || 'ko',
      text_output: body.text || '', state_json: body.state || {},
      edit_history_json: body.editHistory || [], updated_at: new Date().toISOString(),
    };
    const card = must(await sb.from('booking_history').select('id')
      .match({ booking_no: core, tpl_slot: tplSlot, entry_type: entryType })
      .order('created_at', { ascending: false }).limit(1).maybeSingle());
    if (card) {
      must(await sb.from('booking_history').update(content).eq('id', card.id));
      historyId = card.id;
    } else {
      historyId = must(await sb.from('booking_history').insert({
        ...content, kv_key: kvKey, booking_id: bookingId, booking_no: core, tpl_slot: tplSlot, entry_type: entryType, created_by: user.id,
      }).select('id').single()).id;
    }
  } catch (e) {
    return json({ error: 'db_error', detail: String(e.message || e) }, 500);
  }

  return json({ ok: true, bookingNo, core, kvKey, historyId, dateKey });
}

// ───────────────────────────────────────────────────────────────────────────
// GET /api/v2/history?date=YYYYMMDD | ?bookingNo=... | ?q=검색어
// history.view.all 권한이 없으면 본인 것만 보인다.
// ───────────────────────────────────────────────────────────────────────────
export async function onRequestGet({ request, env, data }) {
  const { user } = data;
  const url = new URL(request.url);
  const date = url.searchParams.get('date');
  const bookingNo = url.searchParams.get('bookingNo');
  const q = url.searchParams.get('q');
  const limit = Math.min(Number(url.searchParams.get('limit') || 100), 500);

  const seeAll = isMaster(user) || can(user, 'history.view.all');
  // PostgREST or() 문법을 깨는 문자(, ( ) 와 와일드카드는 검색어에서 뺀다
  const clean = (v) => String(v).replace(/[,()*%\\]/g, ' ').trim();

  let query = data.sb.from('booking_history')
    .select(`id, booking_no, kv_key, tpl_slot, tpl_label, entry_type, lang,
             text_output, state_json, edit_history_json, submitted, submitted_at,
             calendar_accepted, calendar_accepted_at, created_at, updated_at,
             author:profiles!booking_history_created_by_fkey(display_name),
             booking:bookings(service_code, nav_group, nav_sub, guest_name, service_date, stage)`)
    .order('created_at', { ascending: false })
    .limit(limit);
  // RLS(history_read)가 같은 규칙을 강제하지만, 의도를 코드에도 남긴다
  if (!seeAll) query = query.eq('created_by', user.id);
  if (date && /^\d{8}$/.test(date)) {
    const start = new Date(`${date.slice(0, 4)}-${date.slice(4, 6)}-${date.slice(6, 8)}T00:00:00Z`);
    query = query.gte('created_at', start.toISOString()).lt('created_at', new Date(+start + 86400000).toISOString());
  }
  if (bookingNo) query = query.ilike('booking_no', `%${clean(bookingNo)}%`);
  if (q) {
    const term = clean(q);
    const { data: guests } = await data.sb.from('bookings').select('id').ilike('guest_name', `%${term}%`).limit(200);
    const ors = [`booking_no.ilike.*${term}*`, `text_output.ilike.*${term}*`];
    if (guests?.length) ors.push(`booking_id.in.(${guests.map((g) => g.id).join(',')})`);
    query = query.or(ors.join(','));
  }

  const { data: rows, error } = await query;
  if (error) return json({ error: 'db_error', detail: error.message }, 500);

  // D1 시절 응답 모양 그대로 (평탄화 + JSON 문자열 + 1/0 플래그)
  const items = rows.map(({ author, booking, ...h }) => ({
    ...h,
    state_json: JSON.stringify(h.state_json ?? {}),
    edit_history_json: JSON.stringify(h.edit_history_json ?? []),
    submitted: h.submitted ? 1 : 0,
    calendar_accepted: h.calendar_accepted ? 1 : 0,
    author: author?.display_name ?? null,
    service_code: booking?.service_code ?? null, nav_group: booking?.nav_group ?? null,
    nav_sub: booking?.nav_sub ?? null, guest_name: booking?.guest_name ?? null,
    service_date: booking?.service_date ?? null, stage: booking?.stage ?? null,
  }));
  return json({ ok: true, count: items.length, items });
}

// ───────────────────────────────────────────────────────────────────────────
// DELETE /api/v2/history?id=...   (history.delete 권한 필요 — 미들웨어가 확인)

// ───────────────────────────────────────────────────────────────────────────
export async function onRequestDelete({ request, env, data }) {
  const { user } = data;
  const id = new URL(request.url).searchParams.get('id');
  if (!id) return json({ error: 'id_required' }, 400);

  // 요청자 권한으로 조회 — 볼 수 없는 이력(RLS)은 404 로 끝난다
  const { data: row } = await data.sb.from('booking_history')
    .select('id, kv_key, booking_no, created_by').eq('id', id).maybeSingle();
  if (!row) return json({ error: 'not_found' }, 404);
  if (!isMaster(user) && row.created_by !== user.id && !can(user, 'history.view.all')) {
    return json({ error: 'forbidden' }, 403);
  }

  const { data: deleted, error } = await data.sb.from('booking_history').delete().eq('id', id).select('id');
  if (error) return json({ error: 'delete_failed', detail: error.message }, 500);
  if (!deleted.length) return json({ error: 'forbidden' }, 403);   // RLS(history_delete)가 막음

  await writeAudit(env, user, { action: 'history.delete', targetType: 'booking_history', targetId: id });
  return json({ ok: true });
}
