// Cloudflare Pages Function — /api/log
// 저장소: Supabase booking_history (+ bookings 헤더). 예전 Workers KV(SBD_LOGS)는 쓰지 않는다.
// 항목 1개 = 행 1개. kv_key 는 예전 KV 키 형식을 그대로 쓴다:
//   이력  log_YYYYMMDD_HHMMSS_RAND   (날짜 탭 = 이 접두사)
//   승인  approval_YYYYMMDD_HHMMSS_RAND   (entry_type = 'approval', 본문 전체는 state_json)
// 응답 모양은 KV 시절과 같다 — 프론트(index.html)와 캘린더 대시보드는 바뀌지 않는다.

import { getSupabaseForUser, getSupabaseAdmin } from '../../src/lib/supabaseClient.js';
import { can } from '../../src/lib/rbac.js';
import { corsFor, withCors } from '../../src/lib/cors.js';
import { pushSubmitted } from '../../src/lib/calendarPush.js';
import { rowsFromEntry, entryFromRow, patchFromBody, bookingNoOf } from '../../src/lib/historyMap.js';

const HISTORY = 'booking_history';
const BOOKINGS = 'bookings';

// ── Access control ────────────────────────────────────────────────────────────
// Every request needs a signed-in, active account (same Supabase accounts as
// /api/v2 and the Calendar dashboard): Authorization: Bearer <access token>.
// The Booking pages add it automatically (patches/v2.0-inject.js, fetch wrapper);
// the Calendar dashboard sends its own session token.
// Cross-origin calls are only allowed from the Calendar dashboard (src/lib/cors.js);
// same-origin calls need no CORS.

// The caller's Booking profile if the token is valid and the account is active, else null.
async function authorize(request, env) {
  const token = (request.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
  if (!token || !env.SUPABASE_URL || !env.SUPABASE_ANON_KEY) return null;
  const sb = getSupabaseForUser(env, token);
  const claims = await sb.auth.getClaims(token).catch(() => null);
  if (!claims || claims.error || !claims.data?.claims?.sub) return null;
  const { data: access, error } = await sb.rpc('get_my_access');
  if (error || !access || !access.isActive) return null;
  return access;
}

// Wraps a handler: refuses anonymous callers, then applies this request's CORS headers.
// Any uncaught exception from the handler (a failed query, bad JSON, etc.) is caught here
// too — without this, a thrown error skips withCors entirely and Cloudflare returns its own
// bare error page with no CORS headers, which browsers then report as a misleading
// "blocked by CORS policy" / "Failed to fetch" instead of showing the real error.
function withAccess(handler) {
  return async (ctx) => {
    let res;
    try {
      const user = await authorize(ctx.request, ctx.env);
      res = user
        ? await handler({ ...ctx, data: { ...(ctx.data || {}), user } })
        : new Response(JSON.stringify({ error: 'unauthorized' }), { status: 401, headers: { 'Content-Type': 'application/json' } });
    } catch (e) {
      res = json({ error: 'internal_error', detail: e && e.message ? e.message : String(e) }, 500);
    }
    return withCors(ctx.request, ctx.env, res);
  };
}

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

// 접근 판정은 위 authorize() 가 끝냈다 → 데이터 읽기/쓰기는 서버 권한(service_role)으로 한다.
// (KV 시절과 같다: 활성 계정이면 전체 이력이 보인다. 삭제만 history.delete 권한으로 막는다.)
const db = (env) => getSupabaseAdmin(env);
const must = ({ data, error }) => { if (error) throw new Error(error.message); return data; };

const DATE_RE = /^\d{8}$/;
const rand4 = () => Math.random().toString(36).slice(2, 6);
// KST(UTC+9) 기준 YYYYMMDD / HHMMSS — v1 키 형식
const kstParts = (d = new Date()) => {
  const t = new Date(d.getTime() + 9 * 3600e3).toISOString();
  return { date: t.slice(0, 10).replace(/-/g, ''), time: t.slice(11, 19).replace(/:/g, '') };
};
// LIKE 접두사 패턴 — '_' 와 '%' 를 글자 그대로 취급
const likePrefix = (p) => `${p.replace(/[\\_%]/g, '\\$&')}%`;

// 예약 헤더(bookings)를 보장하고 id 를 돌려준다. 이미 있으면 내용만 최신으로 갱신한다.
async function ensureBooking(sb, user, header, insertOnly) {
  const found = must(await sb.from(BOOKINGS).select('id').eq('booking_no', header.booking_no).maybeSingle());
  if (found) {
    must(await sb.from(BOOKINGS).update({ ...header, updated_by: user.id, updated_at: new Date().toISOString() }).eq('id', found.id));
    return found.id;
  }
  return must(await sb.from(BOOKINGS).insert({ ...header, ...insertOnly, created_by: user.id, updated_by: user.id })
    .select('id').single()).id;
}

// 이력 항목 1개 저장 → kv_key
async function saveEntry(sb, user, entry, key, { ignoreDuplicate = false } = {}) {
  const { header, headerInsertOnly, row } = rowsFromEntry(key, entry);
  const bookingId = await ensureBooking(sb, user, header, headerInsertOnly);
  const rec = { ...row, booking_id: bookingId, created_by: user.id, author_name: row.author_name || user.username || null };
  if (ignoreDuplicate) must(await sb.from(HISTORY).upsert(rec, { onConflict: 'kv_key', ignoreDuplicates: true }));
  else must(await sb.from(HISTORY).insert(rec));
  return key;
}

// Preflight: no token is sent here; only the CORS allow-list applies.
export async function onRequestOptions({ request, env }) {
  return new Response(null, { status: 204, headers: corsFor(request, env) });
}

export const onRequestGet = withAccess(handleGet);
export const onRequestPost = withAccess(handlePost);
// v3.1 (2026-09-27 요청): "이력 삭제는 관리자만, 직원은 삭제 불가".
// 프론트에서 버튼을 숨기는 것만으로는 API 를 직접 부르면 그대로 지워지므로 여기서 막는다.
// history.delete 는 ADMIN / MANAGER 에게만 부여된 권한이다 (seed_permissions.sql).
export const onRequestDelete = withAccess(({ data, ...ctx }) => {
  if (!can(data.user, 'history.delete')) {
    return json({ error: 'forbidden', hint: 'history.delete permission required' }, 403);
  }
  return handleDelete({ ...ctx, data });
});

async function handleGet({ request, env }) {
  const url = new URL(request.url);
  const action = url.searchParams.get('action');
  const date = url.searchParams.get('date') || '';
  const sb = db(env);

  // ── 승인 요청 목록 ──────────────────────────────
  if (action === 'approvals') {
    const status = url.searchParams.get('status') || ''; // 'pending' | '' (전체)
    let q = sb.from(HISTORY).select('kv_key, state_json').eq('entry_type', 'approval');
    if (status) q = q.eq('state_json->>status', status);
    const results = must(await q).map((r) => ({ ...r.state_json, _kvKey: r.kv_key }));
    results.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
    return json(results);
  }

  // ── 제출됐지만 아직 캘린더 확정 안 된 캘린더용(G.캘린더용) 항목 전체 조회 (날짜 무관) ──
  // 캘린더 대시보드(별도 프로젝트) 연동용 — Calendar Board가 3분마다 이 API로 폴링해서 미확정 건을 가져감.
  if (action === 'calendar_pending') {
    const rows = must(await sb.from('calendar_pending').select('*').order('submitted_at', { ascending: false }));
    return json(rows.map(entryFromRow));
  }

  // 날짜 목록 (최신순 YYYYMMDD)
  if (action === 'dates') {
    return json(must(await sb.rpc('log_dates')));
  }

  // 특정 날짜 항목 전체 반환 (최신순)
  if (date) {
    if (!DATE_RE.test(date)) return json({ error: 'bad date' }, 400);
    const rows = must(await sb.from(HISTORY).select('*').like('kv_key', likePrefix(`log_${date}_`))
      .order('created_at', { ascending: false }));
    return json(rows.map(entryFromRow));
  }

  return json({ error: 'date required' }, 400);
}

async function handlePost({ request, env, data, waitUntil }) {
  const { user } = data;
  const url = new URL(request.url);
  const date = url.searchParams.get('date') || '';
  const type = url.searchParams.get('type') || '';
  const action = url.searchParams.get('action') || '';
  const sb = db(env);

  // ── 승인 상태 업데이트 ──────────────────────────
  if (action === 'update_approval') {
    const kvKey = url.searchParams.get('key') || '';
    if (!kvKey) return json({ error: 'key required' }, 400);
    const body = await request.json();
    const row = must(await sb.from(HISTORY).select('id, state_json').eq('kv_key', kvKey).eq('entry_type', 'approval').maybeSingle());
    if (!row) return json({ error: 'not found' }, 404);
    const merged = { ...row.state_json, ...body, updatedAt: new Date().toISOString() };
    must(await sb.from(HISTORY).update({ state_json: merged, updated_at: merged.updatedAt }).eq('id', row.id));
    return json({ ok: true });
  }

  // ── 이력 항목 부분 업데이트 (병합 저장, key 지정) ──────
  // 용도: (1) Booking Board 내 "Submit" 버튼 → submitted/submittedAt/submittedBy 기록
  //       (2) 캘린더 대시보드(별도 프로젝트)의 Accept 콜백 → calendarAccepted/calendarAcceptedAt/calendarAcceptedBy 기록
  // 요청 예시: POST /api/log?action=update_log&key=log_20260808_090000_ab12
  //   body: { "calendarAccepted": true, "calendarAcceptedAt": "2026-08-08T09:05:00.000Z", "calendarAcceptedBy": "홍길동" }
  // 응답: { "ok": true }  |  404 { "error": "not found" } (key가 존재하지 않음)
  if (action === 'update_log') {
    const kvKey = url.searchParams.get('key') || '';
    if (!kvKey) return json({ error: 'key required' }, 400);
    const body = await request.json();
    const row = must(await sb.from(HISTORY).select('id').eq('kv_key', kvKey).maybeSingle());
    if (!row) return json({ error: 'not found' }, 404);
    const patch = patchFromBody(body);
    if (body.submitted === true && body.submittedAt) patch.submitted_by = user.id;
    must(await sb.from(HISTORY).update({ ...patch, updated_at: new Date().toISOString() }).eq('id', row.id));
    // 📤 Submit (and re-submit) → send to the Calendar dashboard right away, signed with the
    // API key from Settings. The result is kept on the entry (calendarPush*) so a failed send
    // can be seen and retried by submitting again.
    if (body.submitted === true && body.submittedAt) {
      const job = (async () => {
        const full = must(await sb.from(HISTORY).select('*').eq('id', row.id).single());
        // bookingNo lets the Calendar update the booking it already has (a resubmit gets a new kv_key).
        const entry = { ...entryFromRow(full), bookingNo: full.booking_no, resubmit: !!body.resubmit };
        const r = await pushSubmitted(env, kvKey, entry);
        if (r.error === 'disabled' || r.error === 'no_endpoint' || r.error === 'no_key') return;   // not set up: nothing to record
        must(await sb.from(HISTORY).update({
          calendar_push_at: new Date().toISOString(), calendar_push_ok: !!r.ok,
          calendar_push_error: r.ok ? null : (r.error || `HTTP ${r.status}`),
        }).eq('id', row.id));
      })().catch(() => {});
      if (waitUntil) waitUntil(job); else await job;
    }
    return json({ ok: true });
  }

  // ── 승인 요청 저장 ──────────────────────────────
  if (type === 'approval') {
    const entry = await request.json();
    const now = new Date();
    const { date: d, time: t } = kstParts(now);
    const key = `approval_${d}_${t}_${rand4()}`;
    entry.createdAt = now.toISOString();
    entry.status = entry.status || 'pending';
    must(await sb.from(HISTORY).insert({
      kv_key: key, booking_no: bookingNoOf(entry) || entry.bookingNo || key, tpl_slot: 0, tpl_label: null,
      entry_type: 'approval', text_output: '', state_json: entry, created_by: user.id,
      author_name: user.username || null, created_at: entry.createdAt, updated_at: entry.createdAt,
    }));
    return json({ ok: true, key });
  }

  // ── 상담이력 저장 ───────────────────────────────
  if (!DATE_RE.test(date)) return json({ error: 'date required' }, 400);

  const entry = await request.json();

  // 배열이면 구형 bulk 저장 (오프라인 동기화용). 이미 키가 있는 항목은 중복 저장하지 않는다.
  if (Array.isArray(entry)) {
    for (const e of entry) {
      const ts = (e.ts || '').replace(/:/g, '');
      const key = e._kvKey && /^log_\d{8}_/.test(e._kvKey) ? e._kvKey : `log_${date}_${ts}_${rand4()}`;
      await saveEntry(sb, user, e, key, { ignoreDuplicate: true });
    }
    return json({ ok: true });
  }

  // 단일 항목 저장 (신규 방식)
  const ts = (entry.ts || '').replace(/:/g, '');
  const key = `log_${date}_${ts}_${rand4()}`;
  await saveEntry(sb, user, entry, key);
  const merged = await replaceOlderCopies(sb, key, entry);
  return json({ ok: true, key, ...merged });
}

// One booking = one card per template slot. A new save of the same booking number and slot
// replaces every older copy (any date tab), whichever client path made it. If an older copy
// was already submitted, the new one keeps that status so the button reads "Resubmit" and
// the Calendar sees an update of the same booking, not a second one.
export async function replaceOlderCopies(sb, key, entry) {
  const { row } = rowsFromEntry(key, entry);
  if (!row.booking_no || row.booking_no.startsWith('unknown_') || row.entry_type === 'timestamp') return { replaced: [] };
  const older = must(await sb.from(HISTORY)
    .select('id, kv_key, created_at, author_name, edit_history_json, text_output, submitted, submitted_at, submitted_by, submitted_by_name, calendar_accepted, calendar_accepted_at, calendar_accepted_by, calendar_accepted_via, calendar_accepted_as')
    .eq('booking_no', row.booking_no).eq('tpl_slot', row.tpl_slot).in('entry_type', ['log', 'cal'])
    .like('kv_key', likePrefix('log_')).neq('kv_key', key));
  if (!older.length) return { replaced: [] };
  older.sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')));
  const latest = older[0];
  const prev = older.find((o) => o.submitted) || null;
  const edited = prev ? (prev.text_output || '') !== (row.text_output || '') : false;
  const patch = {};
  // The card keeps its original author and edit log (same rule as the client's same-day overwrite).
  const first = older[older.length - 1];
  if (first.author_name) patch.author_name = first.author_name;
  if (!(row.edit_history_json || []).length && (latest.edit_history_json || []).length) patch.edit_history_json = latest.edit_history_json;
  if (prev && !entry.submitted) {
    Object.assign(patch, {
      submitted: true, submitted_at: prev.submitted_at, submitted_by: prev.submitted_by,
      submitted_by_name: prev.submitted_by_name, edited_after_submit: edited,
      calendar_accepted: prev.calendar_accepted, calendar_accepted_at: prev.calendar_accepted_at,
      calendar_accepted_by: prev.calendar_accepted_by, calendar_accepted_via: prev.calendar_accepted_via,
      calendar_accepted_as: prev.calendar_accepted_as,
    });
  }
  if (Object.keys(patch).length) must(await sb.from(HISTORY).update(patch).eq('kv_key', key));
  must(await sb.from(HISTORY).delete().in('id', older.map((o) => o.id)));
  return {
    replaced: older.map((o) => o.kv_key),
    ...(prev ? { submitted: true, submittedAt: prev.submitted_at, submittedBy: prev.submitted_by_name, editedAfterSubmit: edited } : {}),
  };
}

async function handleDelete({ request, env }) {
  const url = new URL(request.url);
  const kvKey = url.searchParams.get('key') || '';
  const date = url.searchParams.get('date') || '';
  const all = url.searchParams.get('all') === '1';
  const sb = db(env);

  if (all) {
    must(await sb.from(HISTORY).delete().like('kv_key', likePrefix('log_')));
  } else if (kvKey) {
    must(await sb.from(HISTORY).delete().eq('kv_key', kvKey));
  } else if (date) {
    if (!DATE_RE.test(date)) return json({ error: 'bad date' }, 400);
    must(await sb.from(HISTORY).delete().like('kv_key', likePrefix(`log_${date}`)));
  } else {
    return json({ error: 'key, date, or all required' }, 400);
  }

  return json({ ok: true });
}
