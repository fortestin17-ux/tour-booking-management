// ═══════════════════════════════════════════════════════════════════════════
//  v2/src/components/QuoteCompare.jsx   —  NEW VERSION 2.0
//  요구사항 1번 "견적 메뉴 개편": 기존 '견적 b' / '견적 c' 삭제 → '견적 비교'.
//  클릭 즉시 DB(엑셀 기반 저장 데이터)에서 기사 운행요금을 불러와 목록으로 렌더한다.
//    예)  일본 - 후쿠오카 - 공항픽업 - 유후인 - 7S / 8S
//
//  · 행 = (목적지 × 차종), 열 = 기사1..N.  최저가 셀을 자동 하이라이트한다.
//  · Google Sheets API 키가 브라우저에 없다 — 서버가 적재한 D1 을 읽을 뿐이다.
// ═══════════════════════════════════════════════════════════════════════════

import React, { useEffect, useMemo, useState, useCallback } from 'react';
import { api } from '../lib/api.js';
import { can } from '../lib/rbac.js';

const SERVICE_LABEL = {
  airport:  ['공항픽업', 'Airport Pickup', 'Đón sân bay', '机场接机', '空港送迎'],
  taxi:     ['택시투어', 'Taxi Tour', 'Tour taxi', '出租车游览', 'タクシーツアー'],
  transfer: ['택시이동', 'Transfer', 'Di chuyển', '接送', '移動'],
};

const fmtPrice = (v, currency) => {
  if (v == null) return '—';
  const sym = { JPY: '¥', KRW: '₩', VND: '₫', AUD: 'A$', USD: '$' }[currency] || '';
  return sym + Number(v).toLocaleString();
};

export default function QuoteCompare({ user, lang = 0, initial = {} }) {
  const [filters, setFilters] = useState({
    country: initial.country || '일본',
    city: initial.city || '후쿠오카',
    serviceType: initial.serviceType || 'airport',
    vehicle: initial.vehicle || '',
    q: '',
  });
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  const allowed = can(user, 'quote.compare.view');

  const load = useCallback(async (f, signal) => {
    setLoading(true); setError(null);
    try {
      const qs = new URLSearchParams(
        Object.entries(f).filter(([, v]) => v !== '' && v != null),
      ).toString();
      setData(await api(`/api/v2/quotes/compare?${qs}`, { signal }));
    } catch (e) {
      if (e.name !== 'AbortError') setError(e.message);
    } finally {
      setLoading(false);
    }
  }, []);

  // ★ 마운트 즉시 조회 — "클릭하면 바로 렌더" 요구사항
  useEffect(() => {
    if (!allowed) return;
    const ac = new AbortController();
    load(filters, ac.signal);
    return () => ac.abort();
  }, [allowed, load, filters]);

  const cities = useMemo(
    () => (data?.facets.cities || []).filter((c) => c.country === filters.country).map((c) => c.city),
    [data, filters.country],
  );

  if (!allowed) return <div style={S.empty}>🔒 견적 비교 조회 권한이 없습니다.</div>;

  const set = (k) => (e) => setFilters((f) => ({ ...f, [k]: e.target.value }));

  return (
    <div style={S.wrap}>
      {/* ── 필터 바 ─────────────────────────────────────────────── */}
      <div style={S.bar}>
        <span style={S.title}>📊 {['견적 비교', 'Quote Comparison', 'So sánh báo giá', '报价比较', '見積比較'][lang]}</span>

        <select value={filters.country} onChange={set('country')} style={S.select}>
          {(data?.facets.countries || [filters.country]).map((c) => <option key={c} value={c}>{c}</option>)}
        </select>

        <select value={filters.city} onChange={set('city')} style={S.select}>
          <option value="">{['전체 도시', 'All cities', 'Tất cả', '全部城市', '全都市'][lang]}</option>
          {cities.map((c) => <option key={c} value={c}>{c}</option>)}
        </select>

        {/* 서비스 유형 — v1 switchDbServiceType 의 3버튼을 그대로 승계 */}
        <div style={S.segment}>
          {Object.keys(SERVICE_LABEL).map((k) => (
            <button
              key={k} type="button"
              onClick={() => setFilters((f) => ({ ...f, serviceType: k }))}
              style={{
                ...S.segBtn,
                background: filters.serviceType === k ? '#7c3aed' : 'transparent',
                color: filters.serviceType === k ? '#fff' : '#7c3aed',
              }}
            >
              {SERVICE_LABEL[k][lang] || SERVICE_LABEL[k][0]}
            </button>
          ))}
        </div>

        <select value={filters.vehicle} onChange={set('vehicle')} style={S.select}>
          <option value="">{['전체 차종', 'All vehicles', 'Tất cả xe', '全部车型', '全車種'][lang]}</option>
          {(data?.facets.vehicles || []).map((v) => <option key={v} value={v}>{v}</option>)}
        </select>

        <input
          value={filters.q} onChange={set('q')} placeholder="🔍 유후인 / Yufuin"
          style={S.search}
        />

        <span style={S.count}>
          {loading ? '…' : `${data?.count ?? 0} ${['건', 'rows', 'dòng', '条', '件'][lang]}`}
        </span>
      </div>

      {/* ── 결과 표 ─────────────────────────────────────────────── */}
      {error && <div style={S.error}>불러오기 실패: {error}</div>}

      {!error && !loading && data?.count === 0 && (
        <div style={S.empty}>
          {['조건에 맞는 단가가 없습니다. 설정 &gt; 견적 단가 업로드에서 엑셀을 먼저 적재하세요.',
            'No rates match. Import the price sheet first (Settings → Rate import).',
            'Không có đơn giá phù hợp.', '没有匹配的价格数据。', '該当する単価がありません。'][lang]}
        </div>
      )}

      {data?.count > 0 && (
        <div style={S.tableWrap}>
          <table style={S.table}>
            <thead>
              <tr>
                <th style={{ ...S.th, ...S.thSticky, minWidth: 42 }}>No.</th>
                <th style={{ ...S.th, ...S.thSticky, left: 42, minWidth: 190 }}>
                  {['목적지', 'Destination', 'Điểm đến', '目的地', '目的地'][lang]}
                </th>
                <th style={{ ...S.th, minWidth: 66 }}>
                  {['차종', 'Vehicle', 'Loại xe', '车型', '車種'][lang]}
                </th>
                {data.drivers.map((d) => (
                  <th key={d.id} style={{ ...S.th, minWidth: 92 }} title={d.note || ''}>
                    <div style={{ fontWeight: 800 }}>{d.label}</div>
                    {d.zalo && <div style={S.zalo}>Zalo {d.zalo}</div>}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {data.items.map((row, i) => {
                const prevDest = data.items[i - 1]?.destEn;
                const newDest = prevDest !== row.destEn;
                return (
                  <tr key={row.key} style={newDest && i > 0 ? S.trDivider : undefined}>
                    <td style={{ ...S.td, ...S.tdSticky, color: '#94a3b8' }}>{newDest ? row.routeNo : ''}</td>
                    <td style={{ ...S.td, ...S.tdSticky, left: 42, fontWeight: newDest ? 700 : 400 }}>
                      {newDest ? (
                        <>
                          <div>{row.destKr || row.destEn}</div>
                          {row.destKr && <div style={S.destEn}>{row.destEn}</div>}
                        </>
                      ) : null}
                    </td>
                    <td style={{ ...S.td, fontWeight: 700, color: '#475569' }}>{row.vehicleClass}</td>
                    {data.drivers.map((d) => {
                      const cell = row.prices[d.id];
                      const isBest = row.best === d.id;
                      return (
                        <td
                          key={d.id}
                          style={{
                            ...S.td, textAlign: 'right', fontVariantNumeric: 'tabular-nums',
                            ...(isBest ? S.best : null),
                          }}
                          title={isBest ? ['최저가', 'Lowest', 'Thấp nhất', '最低价', '最安'][lang] : ''}
                        >
                          {cell ? fmtPrice(cell.price, row.currency) : '—'}
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {can(user, 'quote.compare.import') && (
        <div style={S.footNote}>
          {['단가 갱신은 설정 &gt; API 연동 &gt; 견적 단가 재동기화에서 실행합니다.',
            'Refresh rates from Settings → API integration → Re-sync.',
            '', '', ''][lang]}
        </div>
      )}
    </div>
  );
}

const S = {
  wrap:  { display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0, gap: 8 },
  bar:   { display: 'flex', alignItems: 'center', gap: 7, flexWrap: 'wrap', padding: '7px 9px',
           background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: 8 },
  title: { fontSize: 12, fontWeight: 800, color: '#1e293b', marginRight: 3 },
  select:{ fontSize: 11, padding: '4px 7px', border: '1px solid #cbd5e1', borderRadius: 6,
           fontFamily: 'inherit', background: '#fff' },
  segment:{ display: 'inline-flex', gap: 3, padding: 2, border: '1.5px solid #7c3aed', borderRadius: 14 },
  segBtn: { padding: '3px 10px', fontSize: 10, fontWeight: 700, border: 'none', borderRadius: 12,
            cursor: 'pointer', fontFamily: 'inherit', whiteSpace: 'nowrap' },
  search: { fontSize: 11, padding: '4px 9px', border: '1px solid #cbd5e1', borderRadius: 6,
            fontFamily: 'inherit', minWidth: 150 },
  count:  { marginLeft: 'auto', fontSize: 10, color: '#64748b', fontWeight: 700 },
  tableWrap: { flex: 1, minHeight: 0, overflow: 'auto', border: '1px solid #e2e8f0', borderRadius: 8 },
  table:  { borderCollapse: 'separate', borderSpacing: 0, width: '100%', fontSize: 11 },
  th:     { position: 'sticky', top: 0, zIndex: 2, background: '#f1f5f9', padding: '7px 8px',
            borderBottom: '1.5px solid #cbd5e1', textAlign: 'center', fontSize: 10,
            color: '#334155', whiteSpace: 'nowrap' },
  thSticky:{ left: 0, zIndex: 3 },
  td:     { padding: '5px 8px', borderBottom: '1px solid #f1f5f9', background: '#fff', whiteSpace: 'nowrap' },
  tdSticky:{ position: 'sticky', left: 0, zIndex: 1, background: '#fff' },
  trDivider:{ borderTop: '2px solid #e2e8f0' },
  destEn: { fontSize: 9, color: '#94a3b8', fontWeight: 400 },
  zalo:   { fontSize: 9, color: '#0891b2', fontWeight: 700 },
  best:   { background: '#dcfce7', color: '#15803d', fontWeight: 800 },
  empty:  { padding: '40px 0', textAlign: 'center', color: '#94a3b8', fontSize: 12 },
  error:  { padding: '10px 12px', background: '#fef2f2', color: '#dc2626',
            border: '1px solid #fecaca', borderRadius: 8, fontSize: 12 },
  footNote:{ fontSize: 10, color: '#94a3b8' },
};
