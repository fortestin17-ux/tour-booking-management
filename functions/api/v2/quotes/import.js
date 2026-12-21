// ═══════════════════════════════════════════════════════════════════════════
//  v2/functions/api/v2/quotes/import.js   —  NEW VERSION 2.0
//  POST /api/v2/quotes/import
//    A) { source:'sheets', sheets:{ FUK:'후쿠오카', OKA:'오키나와', SAP:'삿포로' } }
//       → 서버가 보관 중인 Sheets API 키로 직접 읽어 적재 (브라우저에 키 노출 없음)
//    B) { source:'aoa', country, city, serviceType, rows:[[...],[...]] }
//       → 프론트에서 SheetJS 로 파싱한 xlsx 2차원 배열을 그대로 적재
//
//  파싱 규칙은 v1 loadAllDriverDB() 의 시트 레이아웃을 그대로 따른다:
//    · 헤더행  : B열이 'No.' 인 행
//    · 기사열  : 헤더행에서 'DRIVER' 로 시작하는 셀들의 열 인덱스
//    · +1행    : 기사별 Zalo ID
//    · +2행    : 기사별 특이사항
//    · +3행~   : B=No. / C=목적지(영문) / D=차종 / 기사열=단가
// ═══════════════════════════════════════════════════════════════════════════

import { readSetting } from '../settings/get-secret.js';

const json = (d, s = 200) => new Response(JSON.stringify(d), { status: s, headers: { 'Content-Type': 'application/json' } });

/** '¥12,000' | 12000 | '12000원' → 12000 (숫자만 추출). 실패 시 null */
function toAmount(v) {
  if (typeof v === 'number' && Number.isFinite(v)) return Math.round(v);
  const digits = String(v ?? '').replace(/[^\d]/g, '');
  return digits ? Number(digits) : null;
}

/** v1 과 동일한 시트 레이아웃 파서 */
export function parseSheetAoa(aoa) {
  const hdrIdx = aoa.findIndex((r) => r && r[1] === 'No.');
  if (hdrIdx < 0) return null;

  const hdrRow = aoa[hdrIdx];
  const driverCols = hdrRow
    .map((c, i) => (c && String(c).startsWith('DRIVER') ? i : -1))
    .filter((i) => i >= 0);

  const zaloRow = aoa[hdrIdx + 1] || [];
  const noteRow = aoa[hdrIdx + 2] || [];
  const drivers = driverCols.map((col, i) => ({
    slot: i,
    label: `기사${i + 1}`,
    col,
    zalo: String(zaloRow[col] || '').trim(),
    note: String(noteRow[col] || '').replace(/\n/g, ' ').trim(),
  }));

  const rows = [];
  let curNo = '', curDestEn = '';
  for (const row of aoa.slice(hdrIdx + 3)) {
    if (!row) continue;
    const noVal = String(row[1] || '').trim();
    const destEn = String(row[2] || '').replace(/\n/g, ' ').trim();
    const vehicle = String(row[3] || '').trim();
    if (noVal && /^\d+$/.test(noVal)) curNo = noVal;
    if (destEn) curDestEn = destEn;
    if (!vehicle || !curDestEn) continue;

    const prices = drivers.map((d) => ({ slot: d.slot, raw: String(row[d.col] ?? '').trim(), amount: toAmount(row[d.col]) }));
    if (prices.some((p) => p.amount != null)) {
      rows.push({ routeNo: curNo, destEn: curDestEn, vehicleClass: vehicle, prices });
    }
  }
  return { drivers, rows };
}

// 요청자 권한 클라이언트로 쓴다 — RLS(quote.compare.import)가 한 번 더 확인
async function persist(sb, { country, city, serviceType, currency, sourceFile, sourceSheet, parsed, userId }) {
  const must = ({ data, error }) => { if (error) throw error; return data; };
  const now = new Date().toISOString();

  const drivers = must(await sb.from('quote_drivers').upsert(
    parsed.drivers.map((d) => ({
      country, city, slot_index: d.slot, driver_label: d.label, zalo: d.zalo, note: d.note, updated_at: now,
    })),
    { onConflict: 'country,city,slot_index' },
  ).select('id, slot_index'));
  const driverIds = new Map(drivers.map((d) => [d.slot_index, d.id]));

  const rates = [];
  for (const r of parsed.rows) {
    for (const p of r.prices) {
      if (p.amount == null) continue;
      rates.push({
        country, city, service_type: serviceType, route_no: r.routeNo, dest_en: r.destEn, dest_kr: null,
        vehicle_class: r.vehicleClass, driver_id: driverIds.get(p.slot), price: p.amount, currency,
        price_raw: p.raw, source_file: sourceFile, source_sheet: sourceSheet, imported_at: now,
      });
    }
  }
  for (let i = 0; i < rates.length; i += 500) {
    must(await sb.from('quote_rates').upsert(rates.slice(i, i + 500),
      { onConflict: 'country,city,service_type,dest_en,vehicle_class,driver_id' }));
  }

  must(await sb.from('quote_imports').insert({
    filename: sourceFile || 'inline', sheet_codes: sourceSheet || '', row_count: rates.length, imported_by: userId,
  }));
  return rates.length;
}

export async function onRequestPost({ request, env, data }) {
  const { user, sb } = data;
  let b;
  try { b = await request.json(); } catch { return json({ error: 'bad_request' }, 400); }

  const serviceType = ['airport', 'taxi', 'transfer'].includes(b.serviceType) ? b.serviceType : 'airport';
  const currency = b.currency || 'JPY';

  // ── B) 프론트에서 파싱한 xlsx 배열 ────────────────────────────────────
  if (b.source === 'aoa') {
    if (!Array.isArray(b.rows)) return json({ error: 'rows_required' }, 400);
    const parsed = parseSheetAoa(b.rows);
    if (!parsed) return json({ error: 'header_not_found', hint: "B열에 'No.' 헤더가 있는 시트여야 합니다" }, 422);
    const n = await persist(sb, {
      country: b.country || '일본', city: b.city || '미지정', serviceType, currency,
      sourceFile: b.filename || 'upload.xlsx', sourceSheet: b.sheetName || '', parsed, userId: user.id,
    });
    return json({ ok: true, imported: n, drivers: parsed.drivers.length, routes: parsed.rows.length });
  }

  // ── A) 서버가 Google Sheets 를 직접 읽어 적재 ──────────────────────────
  const sheetId = await readSetting(env, 'quotes.sheet_id');
  const apiKey  = await readSetting(env, 'quotes.sheet_api_key');
  if (!sheetId || !apiKey) {
    return json({ error: 'sheets_not_configured', hint: '설정 > API 연동에서 Sheet ID / API Key 를 저장하세요' }, 412);
  }
  const sheets = b.sheets && typeof b.sheets === 'object'
    ? b.sheets
    : { FUK: '후쿠오카', OKA: '오키나와', SAP: '삿포로' };   // v1 SHEET_CITY 기본값

  const results = [];
  for (const [code, cityName] of Object.entries(sheets)) {
    const url = `https://sheets.googleapis.com/v4/spreadsheets/${sheetId}/values/${encodeURIComponent(code)}?key=${apiKey}`;
    const res = await fetch(url, { signal: AbortSignal.timeout(15000) });
    if (!res.ok) { results.push({ sheet: code, ok: false, status: res.status }); continue; }
    const parsed = parseSheetAoa((await res.json()).values || []);
    if (!parsed) { results.push({ sheet: code, ok: false, error: 'header_not_found' }); continue; }
    const n = await persist(sb, {
      country: b.country || '일본', city: cityName, serviceType, currency,
      sourceFile: sheetId, sourceSheet: code, parsed, userId: user.id,
    });
    results.push({ sheet: code, city: cityName, ok: true, imported: n });
  }
  return json({ ok: results.every((r) => r.ok), results });
}
