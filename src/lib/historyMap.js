// 이력 항목 ⇄ DB 행 변환 (functions/api/log.js 와 scripts/import-kv-backup.mjs 가 공유).
//
// v1 의 이력 항목(KV JSON)은 { ts, tplLabel, text, state, dateVal, nameVal, type, submitted… } 모양이고
// 프론트와 캘린더 대시보드가 그 모양을 그대로 읽는다. DB(booking_history / bookings)는
// 정규화된 열로 저장하고, 읽을 때 같은 모양으로 되돌린다 — 응답 형식은 바꾸지 않는다.
import { parseBookingNo } from './bookingNo.js';

const KST_MS = 9 * 3600e3;   // v1 클라이언트 시계는 KST — 키의 날짜와 ts 가 같은 시계에서 나온다

export const iso = (v) => { const t = v ? Date.parse(v) : NaN; return Number.isFinite(t) ? new Date(t).toISOString() : null; };

/** log_YYYYMMDD_… 키의 날짜 + 'HH:MM:SS' → ISO(UTC). 해석 못 하면 null */
export function createdAtFromKey(key, ts) {
  const m = String(key).match(/^log_(\d{4})(\d{2})(\d{2})_/);
  if (!m) return null;
  const time = /^\d{2}:\d{2}:\d{2}$/.test(ts || '') ? ts : '00:00:00';
  return iso(`${m[1]}-${m[2]}-${m[3]}T${time}+09:00`);
}

/** ISO → v1 의 ts ('HH:MM:SS', KST) */
export const tsFromCreatedAt = (createdAt) => new Date(Date.parse(createdAt) + KST_MS).toISOString().slice(11, 19);

const vnStamp = (isoStr) => {
  const d = new Date(Date.parse(isoStr) + 7 * 3600e3).toISOString();
  return `${d.slice(0, 10)} ${d.slice(11, 19)} (UTC+07:00)`;
};

export const bookingNoOf = (entry) => (String(entry?.text || '').match(/#Booking No:\s*(\S+)/) || [])[1] || null;

/** 항목 → { header: bookings 열, row: booking_history 열 } (booking_id / created_by 는 호출자가 채운다) */
export function rowsFromEntry(key, o, createdAtOverride) {
  const raw = bookingNoOf(o);
  const p = raw ? parseBookingNo(raw) : null;
  const bookingNo = p?.core ?? raw ?? `unknown_${key}`;
  const stage = p?.stage === 'T' ? 'T' : 'B';
  const createdAt = createdAtOverride || createdAtFromKey(key, o.ts) || new Date().toISOString();
  const st = o.state || {};
  const f = st.fields || {};
  const mType = f.messengerType || '';

  const header = {
    booking_no: bookingNo, stage,
    service_code: st.svc || 'AP', nav_group: 'legacy', nav_sub: null,
    guest_name: f.engName || null, phone: f.phone || null,
    whatsapp: mType === 'whatsapp' ? f.messenger || null : null,
    zalo: mType === 'zalo' ? f.messenger || null : null,
    kakao: mType === 'kakao' ? f.messenger || null : null,
    service_date: f.date || null,
    fields_json: f,
    contact_json: { engName: f.engName ?? '', phone: f.phone ?? '', messengerType: mType, messenger: f.messenger ?? '' },
    vehicle_json: { carType: f.carType ?? '', driverNick: f.driverNick ?? '', driverTag: f.driverTag ?? '', driverNum: f.driverNum ?? '' },
    payment_json: Object.fromEntries(Object.entries(f).filter(([k]) => /^(pay|cur)/.test(k))),
    cal_platform: f.calPlatform || null, cal_title: st.calTitle || null,
    status: stage === 'T' ? 'confirmed' : 'quoted',
  };
  // 처음 만들 때만 쓰는 열 (이미 있는 예약의 발번 시각은 바뀌지 않는다)
  const headerInsertOnly = { issued_at_vn: vnStamp(createdAt), issued_at_utc: createdAt };

  const row = {
    booking_no: bookingNo, kv_key: key,
    tpl_slot: Number.isInteger(st.tpl) ? st.tpl : 0, tpl_label: o.tplLabel || null,
    entry_type: o.type === 'cal' || o.type === 'timestamp' ? o.type : 'log',
    lang: st.lang != null ? String(st.lang) : 'ko',
    text_output: o.text ?? '', state_json: st, edit_history_json: o.editHistory ?? [],
    submitted: !!o.submitted, submitted_at: iso(o.submittedAt),
    submitted_by_name: o.submittedBy || null, author_name: o.nameVal || null,
    edited_after_submit: !!o.editedAfterSubmit,
    calendar_accepted: !!o.calendarAccepted, calendar_accepted_at: iso(o.calendarAcceptedAt),
    calendar_accepted_by: o.calendarAcceptedBy || null, calendar_accepted_via: o.calendarAcceptedVia || null,
    calendar_accepted_as: o.calendarAcceptedAs || null,
    calendar_push_at: iso(o.calendarPushAt), calendar_push_ok: o.calendarPushOk ?? null,
    calendar_push_error: o.calendarPushError || null,
    created_at: createdAt, updated_at: iso(o.calendarAcceptedAt) || iso(o.submittedAt) || createdAt,
  };
  return { header, headerInsertOnly, row };
}

/** 부분 갱신 본문(update_log) → 바꿀 열. 모르는 키는 무시한다 */
export function patchFromBody(body) {
  const m = {
    submitted: ['submitted', (v) => !!v], submittedAt: ['submitted_at', iso], submittedBy: ['submitted_by_name', (v) => v || null],
    editedAfterSubmit: ['edited_after_submit', (v) => !!v],
    calendarAccepted: ['calendar_accepted', (v) => !!v], calendarAcceptedAt: ['calendar_accepted_at', iso],
    calendarAcceptedBy: ['calendar_accepted_by', (v) => v || null], calendarAcceptedVia: ['calendar_accepted_via', (v) => v || null],
    calendarAcceptedAs: ['calendar_accepted_as', (v) => v || null],
    calendarPushAt: ['calendar_push_at', iso], calendarPushOk: ['calendar_push_ok', (v) => (v == null ? null : !!v)],
    calendarPushError: ['calendar_push_error', (v) => v || null],
    editHistory: ['edit_history_json', (v) => v ?? []], text: ['text_output', (v) => v ?? ''], state: ['state_json', (v) => v ?? {}],
    tplLabel: ['tpl_label', (v) => v || null], nameVal: ['author_name', (v) => v || null],
  };
  const patch = {};
  for (const [k, [col, fn]] of Object.entries(m)) if (k in body) patch[col] = fn(body[k]);
  return patch;
}

/** DB 행 → v1 항목 모양 (값이 있는 키만 — KV 항목과 같은 모양) */
export function entryFromRow(r) {
  const e = {
    ts: tsFromCreatedAt(r.created_at), tplLabel: r.tpl_label ?? '', text: r.text_output ?? '', state: r.state_json ?? {},
    dateVal: r.state_json?.fields?.date ?? '', nameVal: r.author_name ?? '',
  };
  if (r.entry_type !== 'log') e.type = r.entry_type;
  if (r.kv_key) e._kvKey = r.kv_key;
  if (r.submitted) Object.assign(e, { submitted: true, submittedAt: r.submitted_at, submittedBy: r.submitted_by_name ?? undefined });
  if (r.edited_after_submit || r.submitted) e.editedAfterSubmit = !!r.edited_after_submit;
  if (r.calendar_accepted) Object.assign(e, {
    calendarAccepted: true, calendarAcceptedAt: r.calendar_accepted_at, calendarAcceptedBy: r.calendar_accepted_by,
    calendarAcceptedVia: r.calendar_accepted_via ?? undefined, calendarAcceptedAs: r.calendar_accepted_as ?? undefined,
  });
  if (r.calendar_push_at) Object.assign(e, { calendarPushAt: r.calendar_push_at, calendarPushOk: r.calendar_push_ok, calendarPushError: r.calendar_push_error });
  if (Array.isArray(r.edit_history_json) && r.edit_history_json.length) e.editHistory = r.edit_history_json;
  return e;
}
