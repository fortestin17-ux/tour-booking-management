// ═══════════════════════════════════════════════════════════════════════════
//  v2/functions/api/v2/quotes/compare.js   —  NEW VERSION 2.0
//  GET /api/v2/quotes/compare?country=일본&city=후쿠오카&serviceType=airport
//                            &dest=Yufuin&vehicle=7S&q=유후인
//
//  요구사항 1번 "견적 메뉴 개편":
//    기존 '견적 b' / '견적 c' 삭제 → '견적 비교' 하나로 통합.
//    클릭 즉시 기사 운행요금(엑셀 기반 DB)을 목록으로 렌더한다.
//    예)  일본 - 후쿠오카 - 공항픽업 - 유후인 - 7S / 8S
//
//  v1 은 브라우저에서 Google Sheets API 를 직접 때렸고 API 키가 index.html 에
//  하드코딩돼 있었다(누구나 소스보기로 탈취 가능). v2 는 DB 에 적재된 단가를 읽고,
//  Sheets 재동기화도 서버가 서버 보관 키로 수행한다.
// ═══════════════════════════════════════════════════════════════════════════

const json = (d, s = 200) => new Response(JSON.stringify(d), { status: s, headers: { 'Content-Type': 'application/json' } });

export async function onRequestGet({ request, data }) {
  const sb = data.sb;   // 요청자 권한 — RLS(quote.compare.view)
  const p = new URL(request.url).searchParams;

  const country     = p.get('country') || null;
  const city        = p.get('city') || null;
  const serviceType = p.get('serviceType') || null;   // airport | taxi | transfer
  const dest        = p.get('dest') || null;
  const vehicle     = p.get('vehicle') || null;
  const q           = p.get('q') || null;
  // Supabase(PostgREST) 기본 최대 행 수가 1000 이다
  const limit       = Math.min(Number(p.get('limit') || 500), 1000);
  // PostgREST or() 문법을 깨는 문자는 값에서 뺀다
  const clean = (v) => String(v).replace(/[,()*%\\"]/g, ' ').trim();

  let query = sb.from('quote_rates')
    .select(`id, country, city, service_type, route_no, dest_en, dest_kr, vehicle_class,
             price, currency, price_raw, imported_at,
             driver:quote_drivers(id, slot_index, driver_label, company, zalo, note)`)
    .limit(limit);
  if (country)     query = query.eq('country', country);
  if (city)        query = query.eq('city', city);
  if (serviceType) query = query.eq('service_type', serviceType);
  if (dest)        query = query.or(`dest_en.eq."${clean(dest)}",dest_kr.eq."${clean(dest)}"`);
  if (vehicle)     query = query.eq('vehicle_class', vehicle);
  if (q)           query = query.or(`dest_en.ilike.*${clean(q)}*,dest_kr.ilike.*${clean(q)}*`);

  const [{ data: raw, error }, { data: facets, error: facetErr }] = await Promise.all([
    query, sb.rpc('quote_facets'),   // 필터 UI 를 채울 선택지
  ]);
  if (error || facetErr) return json({ error: 'db_error', detail: (error || facetErr).message }, 500);

  // D1 시절의 평탄한 행 + 정렬(노선번호는 숫자 순)을 그대로 재현한다
  const routeNum = (r) => Number.parseInt(r.route_no || '999', 10) || 999;
  const rows = raw.map(({ driver, ...r }) => ({
    ...r,
    driver_id: driver?.id ?? null, slot_index: driver?.slot_index ?? null, driver_label: driver?.driver_label ?? null,
    company: driver?.company ?? null, zalo: driver?.zalo ?? null, note: driver?.note ?? null,
  })).sort((a, b) =>
    a.country.localeCompare(b.country) || a.city.localeCompare(b.city) || a.service_type.localeCompare(b.service_type)
    || routeNum(a) - routeNum(b) || a.dest_en.localeCompare(b.dest_en) || a.vehicle_class.localeCompare(b.vehicle_class)
    || (a.slot_index ?? 0) - (b.slot_index ?? 0));

  // ── 화면이 바로 그릴 수 있는 피벗 형태로 묶어준다 ────────────────────────
  //    한 행 = (목적지 × 차종),  열 = 기사1..기사N 의 단가 → 최저가 하이라이트
  const drivers = [];
  const seenDriver = new Set();
  const grouped = new Map();

  for (const r of rows) {
    if (r.driver_id && !seenDriver.has(r.driver_id)) {
      seenDriver.add(r.driver_id);
      drivers.push({
        id: r.driver_id, slot: r.slot_index, label: r.driver_label,
        company: r.company, zalo: r.zalo, note: r.note,
      });
    }
    const key = `${r.country}|${r.city}|${r.service_type}|${r.dest_en}|${r.vehicle_class}`;
    if (!grouped.has(key)) {
      grouped.set(key, {
        key,
        country: r.country, city: r.city, serviceType: r.service_type,
        routeNo: r.route_no, destEn: r.dest_en, destKr: r.dest_kr,
        vehicleClass: r.vehicle_class, currency: r.currency,
        prices: {},        // { [driverId]: { price, raw } }
        best: null,        // 최저가 driverId
      });
    }
    const g = grouped.get(key);
    if (r.driver_id) g.prices[r.driver_id] = { price: r.price, raw: r.price_raw };
  }

  drivers.sort((a, b) => a.slot - b.slot);
  const items = [...grouped.values()].map((g) => {
    let best = null, bestPrice = Infinity;
    for (const [did, v] of Object.entries(g.prices)) {
      if (typeof v.price === 'number' && v.price > 0 && v.price < bestPrice) { bestPrice = v.price; best = did; }
    }
    return { ...g, best, bestPrice: best ? bestPrice : null };
  });

  return json({
    ok: true,
    drivers,
    items,
    count: items.length,
    facets,
  });
}
