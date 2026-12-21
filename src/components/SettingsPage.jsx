// ═══════════════════════════════════════════════════════════════════════════
//  v2/src/components/SettingsPage.jsx   —  NEW VERSION 2.0
//  요구사항 2번(신규 '설정' 페이지) + 4번(API 연동 설정 UI) + 5번(Gemini 설정 UI)
//    탭 1  직원 계정   : 생성 / 수정 / 비활성 / 삭제
//    탭 2  권한 제어   : 사용자 × 세부기능 체크박스 매트릭스
//    탭 3  API 연동    : Endpoint URL / App API Secret  (암호화 저장)
//    탭 4  AI 자동분석 : Gemini API Key + [연결 테스트] + 상태 표시등
//  전 탭 관리자 전용. 서버 미들웨어가 settings.* 권한을 다시 검사한다.
// ═══════════════════════════════════════════════════════════════════════════

import React, { useEffect, useState, useCallback, useMemo } from 'react';
import { api } from '../lib/api.js';
import { can, isMaster } from '../lib/rbac.js';

const TABS = [
  { id: 'users',  label: '👤 직원 계정',   perm: 'settings.users.manage' },
  { id: 'perms',  label: '🔑 권한 제어',   perm: 'settings.perms.manage' },
  { id: 'api',    label: '🔌 API 연동',    perm: 'settings.api.manage' },
  { id: 'ai',     label: '🤖 AI 자동분석', perm: 'settings.api.manage' },
];

export default function SettingsPage({ user }) {
  const visible = useMemo(() => TABS.filter((t) => can(user, t.perm)), [user]);
  const [tab, setTab] = useState(visible[0]?.id);
  const [toast, setToast] = useState(null);

  const notify = useCallback((msg, kind = 'ok') => {
    setToast({ msg, kind });
    setTimeout(() => setToast(null), 3200);
  }, []);

  if (!can(user, 'settings.view') && !isMaster(user)) {
    return <div style={S.denied}>🔒 설정 페이지에 접근할 권한이 없습니다.</div>;
  }

  return (
    <div style={S.wrap}>
      <div style={S.tabBar}>
        {visible.map((t) => (
          <button key={t.id} type="button" onClick={() => setTab(t.id)}
            style={{ ...S.tab, ...(tab === t.id ? S.tabOn : null) }}>
            {t.label}
          </button>
        ))}
      </div>

      {toast && (
        <div style={{ ...S.toast, ...(toast.kind === 'err' ? S.toastErr : S.toastOk) }} role="status">
          {toast.msg}
        </div>
      )}

      <div style={S.body}>
        {tab === 'users' && <UsersTab user={user} notify={notify} />}
        {tab === 'perms' && <PermsTab user={user} notify={notify} />}
        {tab === 'api'   && <IntegrationTab notify={notify} />}
        {tab === 'ai'    && <GeminiTab notify={notify} />}
      </div>
    </div>
  );
}

// ═══ 탭 1 — 직원 계정 ═══════════════════════════════════════════════════════
function UsersTab({ user, notify }) {
  const [data, setData] = useState(null);
  const [draft, setDraft] = useState({ username: '', displayName: '', password: '', role: 'STAFF', letterCode: '' });
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => api('/api/v2/users').then(setData).catch((e) => notify(e.message, 'err')), [notify]);
  useEffect(() => { load(); }, [load]);

  async function create(e) {
    e.preventDefault();
    setBusy(true);
    try {
      await api('/api/v2/users', { method: 'POST', body: draft });
      notify(`계정 '${draft.username}' 생성 완료 — 첫 로그인 시 비밀번호 변경이 요구됩니다`);
      setDraft({ username: '', displayName: '', password: '', role: 'STAFF', letterCode: '' });
      load();
    } catch (e) {
      notify({ username_taken: '이미 존재하는 아이디입니다',
               weak_password: '비밀번호는 8자 이상이어야 합니다',
               invalid_username: '아이디 형식이 올바르지 않습니다',
               forbidden_role_escalation: '관리자 계정은 마스터만 생성할 수 있습니다',
             }[e.data?.error] || e.message, 'err');
    } finally { setBusy(false); }
  }

  async function patch(id, body, label) {
    try { await api(`/api/v2/users?id=${id}`, { method: 'PATCH', body }); notify(`${label} 완료`); load(); }
    catch (e) {
      notify(e.data?.error === 'last_admin_protected'
        ? '마지막 관리자 계정은 비활성화/강등할 수 없습니다' : e.message, 'err');
    }
  }

  async function remove(u) {
    if (!confirm(`'${u.username}' 계정을 비활성화합니다.\n(이력의 작성자 추적을 위해 완전 삭제가 아닌 비활성화입니다)`)) return;
    try { await api(`/api/v2/users?id=${u.id}`, { method: 'DELETE' }); notify('비활성화 완료'); load(); }
    catch (e) { notify(e.data?.error === 'last_admin_protected' ? '마지막 관리자는 삭제할 수 없습니다' : e.message, 'err'); }
  }

  if (!data) return <div style={S.loading}>불러오는 중…</div>;

  return (
    <>
      <form onSubmit={create} style={S.card}>
        <h3 style={S.h3}>새 직원 계정 만들기</h3>
        <div style={S.formRow}>
          <Field label="아이디" value={draft.username}
                 onChange={(v) => setDraft({ ...draft, username: v })} placeholder="예: nguyenthi" required />
          <Field label="표시 이름" value={draft.displayName}
                 onChange={(v) => setDraft({ ...draft, displayName: v })} placeholder="응웬티" />
          <Field label="비밀번호 (8자 이상)" type="password" value={draft.password}
                 onChange={(v) => setDraft({ ...draft, password: v })} required />
          <label style={S.fieldWrap}>
            <span style={S.fieldLabel}>역할</span>
            <select value={draft.role} onChange={(e) => setDraft({ ...draft, role: e.target.value })} style={S.input}>
              <option value="STAFF">STAFF — 직원(상담)</option>
              <option value="MANAGER">MANAGER — 운영</option>
              {isMaster(user) && <option value="ADMIN">ADMIN — 마스터(무제한)</option>}
            </select>
          </label>
          <Field label="이니셜" value={draft.letterCode} maxLength={1}
                 onChange={(v) => setDraft({ ...draft, letterCode: v.toUpperCase() })} placeholder="N"
                 hint="견적인/확정인 표시 글자" />
          <button type="submit" disabled={busy} style={S.primaryBtn}>{busy ? '생성 중…' : '＋ 계정 생성'}</button>
        </div>
      </form>

      <div style={S.card}>
        <h3 style={S.h3}>계정 목록 ({data.users.length})</h3>
        <table style={S.table}>
          <thead>
            <tr>{['아이디', '표시 이름', '역할', '이니셜', '상태', '마지막 로그인', '작업'].map((h) =>
              <th key={h} style={S.th}>{h}</th>)}</tr>
          </thead>
          <tbody>
            {data.users.map((u) => (
              <tr key={u.id} style={{ opacity: u.is_active ? 1 : 0.45 }}>
                <td style={S.td}>
                  <b>{u.username}</b>
                  {u.legacy_password === 1 && <span style={S.badgeWarn} title="v1 비밀번호 — 다음 로그인 시 자동으로 강화됩니다">v1</span>}
                </td>
                <td style={S.td}>{u.display_name}</td>
                <td style={S.td}>
                  <select value={u.role} disabled={u.role === 'ADMIN' && !isMaster(user)}
                          onChange={(e) => patch(u.id, { role: e.target.value }, '역할 변경')} style={S.miniSelect}>
                    <option value="STAFF">STAFF</option>
                    <option value="MANAGER">MANAGER</option>
                    <option value="ADMIN">ADMIN</option>
                  </select>
                </td>
                <td style={S.td}><code>{u.letter_code || '—'}</code></td>
                <td style={S.td}>
                  <span style={u.is_active ? S.badgeOk : S.badgeOff}>{u.is_active ? '활성' : '비활성'}</span>
                </td>
                <td style={{ ...S.td, color: '#94a3b8', fontSize: 10 }}>{u.last_login_at || '—'}</td>
                <td style={S.td}>
                  <button type="button" style={S.miniBtn} onClick={() => {
                    const pw = prompt(`'${u.username}' 의 새 비밀번호 (8자 이상)`);
                    if (pw) patch(u.id, { password: pw }, '비밀번호 재설정');
                  }}>비번 재설정</button>
                  <button type="button" style={S.miniBtn}
                          onClick={() => patch(u.id, { isActive: !u.is_active }, u.is_active ? '비활성화' : '활성화')}>
                    {u.is_active ? '비활성화' : '활성화'}
                  </button>
                  {u.id !== user.id && <button type="button" style={S.miniBtnDanger} onClick={() => remove(u)}>삭제</button>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <p style={S.note}>
          역할·비밀번호·활성 상태를 바꾸면 해당 사용자의 기존 세션이 즉시 만료됩니다.
        </p>
      </div>
    </>
  );
}

// ═══ 탭 2 — 권한 제어 매트릭스 ═══════════════════════════════════════════════
function PermsTab({ user, notify }) {
  const [data, setData] = useState(null);
  const [target, setTarget] = useState(null);
  const [pending, setPending] = useState({});
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => api('/api/v2/users').then((d) => {
    setData(d);
    setTarget((cur) => cur || d.users.find((u) => u.role !== 'ADMIN')?.id || null);
  }).catch((e) => notify(e.message, 'err')), [notify]);
  useEffect(() => { load(); }, [load]);

  const state = useMemo(() => {
    if (!data || !target) return null;
    const u = data.users.find((x) => x.id === target);
    if (!u) return null;
    const base = new Set(data.rolePermissions.filter((r) => r.role === u.role).map((r) => r.code));
    const ov = new Map(data.overrides.filter((o) => o.user_id === target).map((o) => [o.code, o.allow]));
    return { u, base, ov };
  }, [data, target]);

  if (!data) return <div style={S.loading}>불러오는 중…</div>;

  const byCategory = data.permissions.reduce((m, p) => {
    (m[p.category] ||= []).push(p); return m;
  }, {});
  const CAT_LABEL = { sidebar: '좌측 사이드바', detail: '세부항목 탭', quote: '견적',
                      history: '이력', settings: '설정 · AI' };

  /** 표시 상태: override 가 있으면 그 값, 없으면 역할 기본값 */
  function effective(code) {
    if (code in pending) return pending[code] === null ? state.base.has(code) : pending[code];
    if (state.ov.has(code)) return state.ov.get(code) === 1;
    return state.base.has(code);
  }
  const isOverridden = (code) =>
    (code in pending ? pending[code] !== null : state.ov.has(code));

  function toggle(code) {
    const next = !effective(code);
    const roleDefault = state.base.has(code);
    // 역할 기본값과 같아지면 override 를 제거(null)해 깔끔하게 유지
    setPending((p) => ({ ...p, [code]: next === roleDefault ? null : next }));
  }

  async function save() {
    setBusy(true);
    try {
      await api('/api/v2/users/permissions', { method: 'POST', body: { userId: target, grants: pending } });
      notify('권한 저장 완료 — 해당 직원은 다음 요청부터 새 권한이 적용됩니다');
      setPending({}); load();
    } catch (e) {
      notify(e.data?.error === 'admin_has_unlimited_access'
        ? '관리자(마스터)는 항상 전 권한을 가지므로 개별 설정 대상이 아닙니다' : e.message, 'err');
    } finally { setBusy(false); }
  }

  return (
    <div style={S.card}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 12, flexWrap: 'wrap' }}>
        <h3 style={{ ...S.h3, margin: 0 }}>권한 제어</h3>
        <select value={target || ''} onChange={(e) => { setTarget(e.target.value); setPending({}); }} style={S.input}>
          {data.users.map((u) => (
            <option key={u.id} value={u.id} disabled={u.role === 'ADMIN'}>
              {u.display_name} ({u.username}) · {u.role}{u.role === 'ADMIN' ? ' — 무제한' : ''}
            </option>
          ))}
        </select>
        {Object.keys(pending).length > 0 && (
          <button type="button" onClick={save} disabled={busy} style={S.primaryBtn}>
            {busy ? '저장 중…' : `변경사항 저장 (${Object.keys(pending).length})`}
          </button>
        )}
      </div>

      {state?.u.role === 'ADMIN' ? (
        <div style={S.note}>관리자(마스터)는 전 시스템에 무제한 권한을 가지며 개별 제어 대상이 아닙니다.</div>
      ) : state ? (
        <>
          <p style={S.note}>
            체크 = 허용. 역할 기본값과 다른 항목에는 <span style={S.badgeWarn}>수정</span> 표시가 붙습니다.
            다시 눌러 기본값으로 되돌릴 수 있습니다.
          </p>
          {Object.entries(byCategory).map(([cat, list]) => (
            <fieldset key={cat} style={S.fieldset}>
              <legend style={S.legend}>{CAT_LABEL[cat] || cat}</legend>
              <div style={S.permGrid}>
                {list.map((p) => (
                  <label key={p.code} style={{ ...S.permItem, background: isOverridden(p.code) ? '#fffbeb' : 'transparent' }}>
                    <input type="checkbox" checked={effective(p.code)} onChange={() => toggle(p.code)} />
                    <span style={{ flex: 1 }}>{p.label_ko}</span>
                    {isOverridden(p.code) && <span style={S.badgeWarn}>수정</span>}
                    <code style={S.permCode}>{p.code}</code>
                  </label>
                ))}
              </div>
            </fieldset>
          ))}
        </>
      ) : null}
    </div>
  );
}

// ═══ 탭 3 — API 연동 (캘린더 대시보드) ══════════════════════════════════════
function IntegrationTab({ notify }) {
  const [items, setItems] = useState(null);
  const [health, setHealth] = useState([]);
  const [form, setForm] = useState({});
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => api('/api/v2/settings').then((d) => {
    setItems(d.items); setHealth(d.health);
    setForm(Object.fromEntries(d.items.filter((i) => !i.isSecret).map((i) => [i.key, i.value ?? ''])));
  }).catch((e) => notify(e.message, 'err')), [notify]);
  useEffect(() => { load(); }, [load]);

  if (!items) return <div style={S.loading}>불러오는 중…</div>;
  const get = (k) => items.find((i) => i.key === k);
  const calHealth = health.find((h) => h.provider === 'calendar');

  async function save(keys) {
    setBusy(true);
    try {
      const entries = keys
        .filter((k) => form[k] !== undefined && form[k] !== '')
        .map((k) => ({ key: k, value: form[k] }));
      if (!entries.length) { notify('변경된 값이 없습니다', 'err'); return; }
      const r = await api('/api/v2/settings', { method: 'POST', body: { entries } });
      notify(`저장 완료 — ${r.applied.map((a) => `${a.key}(${a.action})`).join(', ')}`);
      setForm((f) => ({ ...f, 'calendar.api_secret': '' }));   // 시크릿 입력칸은 즉시 비운다
      load();
    } catch (e) {
      notify(e.data?.error === 'invalid_value'
        ? 'Endpoint URL 은 https:// 공인 주소여야 합니다' : e.message, 'err');
    } finally { setBusy(false); }
  }

  return (
    <div style={S.card}>
      <h3 style={S.h3}>📅 캘린더 대시보드 연동</h3>
      <p style={S.note}>
        "이력" 항목의 <b>📅 캘린더 저장</b> 버튼이 여기에 저장된 주소로 예약 데이터를 전송합니다.
        시크릿은 AES-256-GCM 으로 암호화되어 저장되며, 저장 후에는 화면에도 API 응답에도
        원문이 다시 나타나지 않습니다.
      </p>

      <StatusPill health={calHealth} okText="최근 전송 성공" failText="최근 전송 실패" />

      <div style={S.formCol}>
        <Field
          label="Endpoint URL" value={form['calendar.endpoint_url'] ?? ''}
          onChange={(v) => setForm({ ...form, 'calendar.endpoint_url': v })}
          placeholder="https://your-calendar.example.com/api/webhook/booking"
          hint="https 공인 주소만 허용됩니다 (사설망/localhost 불가)"
        />
        <Field
          label="App API Secret" type="password" value={form['calendar.api_secret'] ?? ''}
          onChange={(v) => setForm({ ...form, 'calendar.api_secret': v })}
          placeholder={get('calendar.api_secret')?.configured ? '설정됨 — 변경하려면 새 값 입력' : '미설정'}
          hint={get('calendar.api_secret')?.hint
            ? `현재: ${get('calendar.api_secret').hint} · 요청에 X-App-Signature (HMAC-SHA256) 로 서명됩니다`
            : '요청 본문이 이 키로 HMAC-SHA256 서명됩니다'}
        />
        <label style={S.fieldWrap}>
          <span style={S.fieldLabel}>연동 사용</span>
          <select value={form['calendar.enabled'] ?? 'true'}
                  onChange={(e) => setForm({ ...form, 'calendar.enabled': e.target.value })} style={S.input}>
            <option value="true">사용</option>
            <option value="false">중지</option>
          </select>
        </label>
        <button type="button" disabled={busy} style={S.primaryBtn}
                onClick={() => save(['calendar.endpoint_url', 'calendar.api_secret', 'calendar.enabled'])}>
          {busy ? '저장 중…' : '💾 저장'}
        </button>
      </div>

      <hr style={S.hr} />

      <h3 style={S.h3}>📊 견적 비교 단가 소스</h3>
      <div style={S.formCol}>
        <Field label="Google Sheet ID" value={form['quotes.sheet_id'] ?? ''}
               onChange={(v) => setForm({ ...form, 'quotes.sheet_id': v })}
               placeholder="1C-GmutUbX7nrSHALqb5eFWE_qTR44cOGfaka5uDU528" />
        <Field label="Sheets API Key" type="password" value={form['quotes.sheet_api_key'] ?? ''}
               onChange={(v) => setForm({ ...form, 'quotes.sheet_api_key': v })}
               placeholder={get('quotes.sheet_api_key')?.configured ? '설정됨' : '미설정'}
               hint="v1 에서는 이 키가 index.html 에 평문으로 있었습니다. 이제 서버에만 보관됩니다." />
        <div style={{ display: 'flex', gap: 8 }}>
          <button type="button" disabled={busy} style={S.primaryBtn}
                  onClick={() => save(['quotes.sheet_id', 'quotes.sheet_api_key'])}>💾 저장</button>
          <button type="button" disabled={busy} style={S.secondaryBtn} onClick={async () => {
            setBusy(true);
            try {
              const r = await api('/api/v2/quotes/import', { method: 'POST', body: { source: 'sheets' } });
              notify(`동기화 완료 — ${r.results.map((x) => `${x.sheet}:${x.imported ?? 'fail'}`).join(', ')}`,
                     r.ok ? 'ok' : 'err');
            } catch (e) { notify(e.message, 'err'); } finally { setBusy(false); }
          }}>🔄 지금 재동기화</button>
        </div>
      </div>
    </div>
  );
}

// ═══ 탭 4 — Gemini AI 자동분석 ═══════════════════════════════════════════════
function GeminiTab({ notify }) {
  const [items, setItems] = useState(null);
  const [health, setHealth] = useState(null);
  const [apiKey, setApiKey] = useState('');
  const [model, setModel] = useState('gemini-2.5-flash');
  const [enabled, setEnabled] = useState('true');
  const [testing, setTesting] = useState(false);
  const [result, setResult] = useState(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => api('/api/v2/settings').then((d) => {
    setItems(d.items);
    setHealth(d.health.find((h) => h.provider === 'gemini') || null);
    setModel(d.items.find((i) => i.key === 'gemini.model')?.value || 'gemini-2.5-flash');
    setEnabled(d.items.find((i) => i.key === 'gemini.enabled')?.value ?? 'true');
  }).catch((e) => notify(e.message, 'err')), [notify]);
  useEffect(() => { load(); }, [load]);

  if (!items) return <div style={S.loading}>불러오는 중…</div>;
  const keyItem = items.find((i) => i.key === 'gemini.api_key');

  async function save() {
    setBusy(true);
    try {
      const entries = [{ key: 'gemini.model', value: model }, { key: 'gemini.enabled', value: enabled }];
      if (apiKey) entries.push({ key: 'gemini.api_key', value: apiKey });
      await api('/api/v2/settings', { method: 'POST', body: { entries } });
      notify('저장 완료'); setApiKey(''); load();
    } catch (e) { notify(e.message, 'err'); } finally { setBusy(false); }
  }

  async function test() {
    setTesting(true); setResult(null);
    try {
      // 저장 전 키로도 테스트할 수 있게 입력값이 있으면 그걸 보낸다
      const r = await api('/api/v2/ai/test', { method: 'POST', body: apiKey ? { apiKey, model } : { model } });
      setResult(r); notify(r.message, r.ok ? 'ok' : 'err');
    } catch (e) {
      setResult(e.data || { message: e.message }); notify(e.data?.message || e.message, 'err');
    } finally { setTesting(false); load(); }
  }

  return (
    <div style={S.card}>
      <h3 style={S.h3}>🤖 Gemini Enterprise 연동</h3>
      <p style={S.note}>
        직원이 아무렇게나 복사해 붙여넣은 문의 텍스트를 서버가 Gemini 로 분석해 각 입력 필드에
        자동 매핑합니다. <b>키가 없거나 호출이 실패해도</b> 규칙 기반 파서가 대신 동작하므로
        기존 자동분석 기능은 절대 멈추지 않습니다.
      </p>

      <StatusPill health={health} okText="연결 정상" failText="연결 실패" />

      <div style={S.formCol}>
        <Field
          label="Gemini API Key" type="password" value={apiKey} onChange={setApiKey}
          placeholder={keyItem?.configured ? `설정됨 (${keyItem.hint}) — 변경하려면 새 값 입력` : 'AIza…'}
          hint="암호화 저장되며 저장 후에는 어떤 응답으로도 원문이 반환되지 않습니다"
        />
        <label style={S.fieldWrap}>
          <span style={S.fieldLabel}>모델</span>
          <select value={model} onChange={(e) => setModel(e.target.value)} style={S.input}>
            <option value="gemini-2.5-flash">gemini-2.5-flash (권장 · 빠름/저렴)</option>
            <option value="gemini-2.5-pro">gemini-2.5-pro (복잡한 문의)</option>
            <option value="gemini-2.0-flash">gemini-2.0-flash</option>
          </select>
        </label>
        <label style={S.fieldWrap}>
          <span style={S.fieldLabel}>AI 자동분석 사용</span>
          <select value={enabled} onChange={(e) => setEnabled(e.target.value)} style={S.input}>
            <option value="true">사용 (AI + 규칙)</option>
            <option value="false">중지 (규칙 파서만)</option>
          </select>
        </label>

        <div style={{ display: 'flex', gap: 8 }}>
          <button type="button" onClick={save} disabled={busy} style={S.primaryBtn}>
            {busy ? '저장 중…' : '💾 저장'}
          </button>
          <button type="button" onClick={test} disabled={testing} style={S.secondaryBtn}>
            {testing ? '⏳ 테스트 중…' : '🔌 연결 테스트'}
          </button>
        </div>
      </div>

      {result && (
        <div style={{ ...S.testBox, borderColor: result.ok ? '#86efac' : '#fecaca',
                      background: result.ok ? '#f0fdf4' : '#fef2f2' }}>
          <div style={{ fontWeight: 800, marginBottom: 6 }}>
            {result.ok ? '✅ 연결 성공' : '❌ 연결 실패'}
            {result.latencyMs != null && <span style={{ fontWeight: 400, color: '#64748b' }}> · {result.latencyMs}ms</span>}
          </div>
          <div style={{ color: '#475569' }}>{result.message}</div>
          {result.sample && (
            <pre style={S.pre}>{JSON.stringify(result.sample, null, 2)}</pre>
          )}
        </div>
      )}
    </div>
  );
}

// ═══ 공용 조각 ═══════════════════════════════════════════════════════════════
function StatusPill({ health, okText, failText }) {
  const status = health?.status || 'unknown';
  const map = {
    ok:      { dot: '#22c55e', bg: '#f0fdf4', bd: '#86efac', text: okText },
    fail:    { dot: '#ef4444', bg: '#fef2f2', bd: '#fecaca', text: failText },
    unknown: { dot: '#94a3b8', bg: '#f8fafc', bd: '#e2e8f0', text: '미확인 — 연결 테스트를 실행하세요' },
  }[status];
  return (
    <div style={{ ...S.pill, background: map.bg, borderColor: map.bd }}>
      <span style={{ ...S.dot, background: map.dot }} />
      <b>{map.text}</b>
      {health?.checked_at && <span style={{ color: '#94a3b8' }}>· {health.checked_at}</span>}
      {health?.message && <span style={{ color: '#64748b' }}>· {health.message}</span>}
    </div>
  );
}

function Field({ label, value, onChange, type = 'text', placeholder, hint, required, maxLength }) {
  return (
    <label style={S.fieldWrap}>
      <span style={S.fieldLabel}>{label}{required && <b style={{ color: '#dc2626' }}> *</b>}</span>
      <input type={type} value={value} maxLength={maxLength} required={required}
             onChange={(e) => onChange(e.target.value)} placeholder={placeholder} style={S.input} />
      {hint && <span style={S.hint}>{hint}</span>}
    </label>
  );
}

const S = {
  wrap:  { display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0, gap: 10 },
  tabBar:{ display: 'flex', gap: 5, borderBottom: '2px solid #e2e8f0', paddingBottom: 0 },
  tab:   { padding: '9px 15px', border: 'none', background: 'transparent', cursor: 'pointer',
           fontFamily: 'inherit', fontSize: 12, fontWeight: 700, color: '#64748b',
           borderBottom: '3px solid transparent', marginBottom: -2 },
  tabOn: { color: '#2563eb', borderBottomColor: '#2563eb' },
  body:  { flex: 1, minHeight: 0, overflow: 'auto', display: 'flex', flexDirection: 'column', gap: 12 },
  card:  { background: '#fff', border: '1px solid #e2e8f0', borderRadius: 10, padding: 16 },
  h3:    { fontSize: 13, fontWeight: 800, color: '#0f172a', marginBottom: 8 },
  note:  { fontSize: 11, color: '#64748b', lineHeight: 1.6, marginBottom: 12 },
  hint:  { fontSize: 10, color: '#94a3b8', marginTop: 3, lineHeight: 1.4 },
  formRow:{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'flex-end' },
  formCol:{ display: 'flex', flexDirection: 'column', gap: 10, maxWidth: 560 },
  fieldWrap:{ display: 'flex', flexDirection: 'column', gap: 3, minWidth: 150, flex: '1 1 150px' },
  fieldLabel:{ fontSize: 10, fontWeight: 800, color: '#64748b', letterSpacing: '.4px' },
  input: { padding: '8px 10px', border: '1.5px solid #e2e8f0', borderRadius: 7,
           fontSize: 12, fontFamily: 'inherit', outline: 'none', background: '#f8fafc' },
  primaryBtn:{ padding: '9px 16px', background: '#2563eb', color: '#fff', border: 'none',
               borderRadius: 8, fontSize: 12, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit' },
  secondaryBtn:{ padding: '9px 16px', background: '#fff', color: '#2563eb', border: '1.5px solid #2563eb',
                 borderRadius: 8, fontSize: 12, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit' },
  table: { width: '100%', borderCollapse: 'collapse', fontSize: 11 },
  th:    { textAlign: 'left', padding: '7px 8px', background: '#f8fafc', borderBottom: '1.5px solid #e2e8f0',
           fontSize: 10, color: '#475569', whiteSpace: 'nowrap' },
  td:    { padding: '6px 8px', borderBottom: '1px solid #f1f5f9', verticalAlign: 'middle' },
  miniBtn:{ padding: '3px 7px', marginRight: 4, fontSize: 10, border: '1px solid #cbd5e1',
            background: '#fff', borderRadius: 5, cursor: 'pointer', fontFamily: 'inherit' },
  miniBtnDanger:{ padding: '3px 7px', fontSize: 10, border: '1px solid #fecaca', background: '#fef2f2',
                  color: '#dc2626', borderRadius: 5, cursor: 'pointer', fontFamily: 'inherit' },
  miniSelect:{ fontSize: 10, padding: '2px 5px', border: '1px solid #cbd5e1', borderRadius: 5, fontFamily: 'inherit' },
  badgeOk:  { padding: '2px 7px', background: '#dcfce7', color: '#15803d', borderRadius: 10, fontSize: 10, fontWeight: 700 },
  badgeOff: { padding: '2px 7px', background: '#f1f5f9', color: '#64748b', borderRadius: 10, fontSize: 10, fontWeight: 700 },
  badgeWarn:{ padding: '1px 6px', marginLeft: 5, background: '#fef3c7', color: '#92400e',
              borderRadius: 9, fontSize: 9, fontWeight: 800 },
  fieldset:{ border: '1px solid #e2e8f0', borderRadius: 8, padding: '8px 12px 12px', marginBottom: 10 },
  legend: { fontSize: 11, fontWeight: 800, color: '#334155', padding: '0 6px' },
  permGrid:{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill,minmax(300px,1fr))', gap: 3 },
  permItem:{ display: 'flex', alignItems: 'center', gap: 7, padding: '4px 6px',
             borderRadius: 5, fontSize: 11, cursor: 'pointer' },
  permCode:{ fontSize: 9, color: '#cbd5e1', fontFamily: 'ui-monospace,monospace' },
  pill:  { display: 'inline-flex', alignItems: 'center', gap: 7, padding: '6px 12px',
           border: '1.5px solid', borderRadius: 20, fontSize: 11, marginBottom: 12 },
  dot:   { width: 8, height: 8, borderRadius: '50%', flex: '0 0 auto' },
  testBox:{ marginTop: 12, padding: 12, border: '1.5px solid', borderRadius: 8, fontSize: 11 },
  pre:   { marginTop: 8, padding: 8, background: '#0f172a', color: '#e2e8f0', borderRadius: 6,
           fontSize: 10, overflow: 'auto' },
  toast: { padding: '9px 14px', borderRadius: 8, fontSize: 12, fontWeight: 600 },
  toastOk: { background: '#f0fdf4', color: '#15803d', border: '1px solid #86efac' },
  toastErr:{ background: '#fef2f2', color: '#dc2626', border: '1px solid #fecaca' },
  loading:{ padding: 30, textAlign: 'center', color: '#94a3b8', fontSize: 12 },
  denied: { padding: 40, textAlign: 'center', color: '#94a3b8', fontSize: 13 },
};
