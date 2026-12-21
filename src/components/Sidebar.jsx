// ═══════════════════════════════════════════════════════════════════════════
//  v2/src/components/Sidebar.jsx   —  NEW VERSION 2.0
//  요구사항 1번: 좌측 사이드바 통합/개편.
//    1. 공항      → 클릭 시 1-A(픽업) / 1-B(샌딩) 하위항목 펼침
//    2. 차량투어  → 2-A(숙소) / 2-B(공항→숙소) / 2-C(숙소→공항)
//    3. 택시      → 3-A(편도) / 3-B(왕복)
//    4. 정기투어  → 하위 1개라 클릭 즉시 선택
//    (기존 8·9번 골프/렌트카는 사이드바에서 제거 — 정의는 남아 이력 복원은 계속 동작)
//
//  권한 연동: 각 그룹은 NAV_V2[].perm 을 갖고, 권한이 없으면 렌더 자체를 하지 않는다.
//  마스터(ADMIN)는 rbac.can() 이 항상 true 를 돌려주므로 전부 보인다.
//  English: Item 1 Sidebar with independent group collapse & 230px width
// ═══════════════════════════════════════════════════════════════════════════

import React, { useState, useEffect, useMemo } from 'react';
import { NAV_V2, SVC_TO_NAV, RETIRED_SERVICES } from '../config/navigation.v2.js';
import { can } from '../lib/rbac.js';

export default function Sidebar({
  user,
  lang = 0,
  activeSvc,              // 현재 선택된 v1 서비스 코드 ('AP','AS','TT',…)
  onSelectService,        // (svcCode, { group, sub }) => void
  collapsed = false,
}) {
  // 현재 선택된 서비스가 속한 그룹을 자동으로 펼친다 (이력 복원 시 위치 복구)
  // English: Independent collapse state allowing multiple groups to remain open simultaneously
  const activeNav = activeSvc ? SVC_TO_NAV[activeSvc] : null;
  const [collapsedGroups, setCollapsedGroups] = useState({});

  useEffect(() => {
    if (activeNav?.group) {
      setCollapsedGroups((prev) => ({ ...prev, [activeNav.group]: false }));
    }
  }, [activeNav?.group]);

  const groups = useMemo(() => NAV_V2.filter((g) => can(user, g.perm)), [user]);

  // 은퇴 서비스 이력을 열람 중이면 안내 배너를 띄운다 — 사이드바에 항목이 없어
  // "왜 선택이 안 되지?" 하는 혼란을 막기 위함
  // English: Display notice banner if viewing a retired service record
  const viewingRetired = activeSvc && RETIRED_SERVICES.includes(activeSvc);

  function handleGroupClick(g) {
    // 하위가 1개면 펼치지 않고 바로 선택 (4. 정기투어)
    // English: If only 1 child exists, select directly without accordion expansion
    if (g.children.length === 1) {
      const c = g.children[0];
      onSelectService?.(c.svc, { group: g.id, sub: c.id });
      setCollapsedGroups((prev) => ({ ...prev, [g.id]: false }));
      return;
    }
    // English: Toggle this group's collapse state independently
    setCollapsedGroups((prev) => ({ ...prev, [g.id]: !prev[g.id] }));
  }

  return (
    <nav style={{ ...S.wrap, width: collapsed ? 52 : 230 }} aria-label="Service navigation">
      {groups.map((g) => {
        const isCollapsed = !!collapsedGroups[g.id];
        const open = !isCollapsed;
        const groupActive = activeNav?.group === g.id;
        return (
          <div key={g.id} style={S.group}>
            <button
              type="button"
              onClick={() => handleGroupClick(g)}
              aria-expanded={g.children.length > 1 ? open : undefined}
              title={g.label[lang] || g.label[0]}
              style={{
                ...S.groupBtn,
                background: groupActive ? g.color.bg : '#fff',
                borderColor: groupActive ? g.color.bd : 'var(--bd,#e2e8f0)',
                color: g.color.c,
                justifyContent: collapsed ? 'center' : 'flex-start',
              }}
            >
              <span style={{ ...S.num, background: g.color.c }}>{g.no}</span>
              {!collapsed && (
                <>
                  <span style={S.groupLabel}>{g.label[lang] || g.label[0]}</span>
                  {g.children.length > 1 && (
                    <span style={{ ...S.caret, transform: open ? 'rotate(90deg)' : 'none' }}>›</span>
                  )}
                </>
              )}
            </button>

            {/* ── 하위 항목 ── */}
            {!collapsed && open && g.children.length > 1 && (
              <div style={S.children} role="group">
                {g.children.map((c) => {
                  const on = activeSvc === c.svc;
                  return (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => onSelectService?.(c.svc, { group: g.id, sub: c.id })}
                      aria-current={on ? 'true' : undefined}
                      style={{
                        ...S.childBtn,
                        background: on ? c.color.c : c.color.bg,
                        color: on ? '#fff' : c.color.c,
                        borderColor: on ? c.color.c : c.color.bd,
                        fontWeight: on ? 800 : 600,
                      }}
                    >
                      <span style={S.childIcon}>{c.icon}</span>
                      <span style={S.childLabel}>{c.label[lang] || c.label[0]}</span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        );
      })}

      {viewingRetired && !collapsed && (
        <div style={S.retired}>
          🔒 {['종료된 서비스 이력을 보는 중입니다 (신규 작성 불가)',
               'Viewing a retired service record (read-only)',
               'Đang xem dịch vụ đã ngưng (chỉ đọc)',
               '正在查看已停用服务的记录（只读）',
               '終了したサービスの履歴を表示中（読み取り専用）'][lang]}
        </div>
      )}
    </nav>
  );
}

const S = {
  wrap:  { display: 'flex', flexDirection: 'column', gap: 4, padding: 6, transition: 'width .15s' },
  group: { display: 'flex', flexDirection: 'column', gap: 3 },
  groupBtn: {
    display: 'flex', alignItems: 'center', gap: 7, width: '100%',
    padding: '8px 9px', border: '1.5px solid', borderRadius: 8,
    cursor: 'pointer', fontFamily: 'inherit', fontSize: 12, fontWeight: 700, textAlign: 'left',
  },
  num: {
    flex: '0 0 auto', width: 17, height: 17, borderRadius: 5, color: '#fff',
    fontSize: 10, fontWeight: 900, display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
  },
  groupLabel: { flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
  caret: { fontSize: 15, lineHeight: 1, opacity: .6, transition: 'transform .15s' },
  children: { display: 'flex', flexDirection: 'column', gap: 3, paddingLeft: 10, marginBottom: 2 },
  childBtn: {
    display: 'flex', alignItems: 'center', gap: 5, width: '100%',
    padding: '6px 8px', border: '1.5px solid', borderRadius: 6,
    cursor: 'pointer', fontFamily: 'inherit', fontSize: 11, textAlign: 'left', lineHeight: 1.25,
  },
  childIcon:  { flex: '0 0 auto', fontSize: 11 },
  childLabel: { flex: 1, minWidth: 0, wordBreak: 'keep-all' },
  retired: {
    marginTop: 8, padding: '7px 9px', background: '#fef3c7', border: '1px solid #fcd34d',
    borderRadius: 6, fontSize: 10, color: '#92400e', lineHeight: 1.4,
  },
};
