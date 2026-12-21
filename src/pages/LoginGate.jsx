// ═══════════════════════════════════════════════════════════════════════════
//  v2/src/pages/LoginGate.jsx   —  NEW VERSION 2.0
//  요구사항 2번 "로그인 페이지 분리"
//    · 화면 중앙  : 직원 로그인 (상담)   — ID/PW
//    · 화면 하단  : [관리자 로그인] 버튼 — 누르면 같은 화면에서 관리자 폼으로 전환. ID/PW
//  두 폼 모두 POST /api/v2/auth/login 을 쓰고 gate 값만 다르다.
// ═══════════════════════════════════════════════════════════════════════════

import React, { useState, useRef, useEffect } from 'react';
import { login } from '../lib/api.js';

const T = {
  brand:      ['Company', 'Company'],
  sysTitle:   ['예약관리 시스템', 'Booking Management System'],
  staffTitle: ['직원 로그인 (상담)', 'Employee Login (Consultation)'],
  adminTitle: ['관리자 로그인', 'Admin Login'],
  idLabel:    ['아이디', 'USER ID'],
  pwLabel:    ['비밀번호', 'PASSWORD'],
  submit:     ['로그인', 'Login'],
  checking:   ['확인 중...', 'Checking...'],
  toAdmin:    ['🔐 관리자 로그인', '🔐 Admin Login'],
  toStaff:    ['← 직원 로그인으로 돌아가기', '← Back to employee login'],
  needBoth:   ['아이디와 비밀번호를 모두 입력해주세요', 'Please enter both ID and password'],
};

const ERRORS = {
  invalid_credentials: ['❌ 아이디 또는 비밀번호가 틀렸습니다', '❌ Incorrect ID or password'],
  not_admin:           ['❌ 관리자 계정이 아닙니다', '❌ Not an administrator account'],
  account_disabled:    ['❌ 비활성화된 계정입니다', '❌ This account is disabled'],
  too_many_attempts:   ['❌ 시도 횟수 초과 — 15분 후 다시 시도해주세요', '❌ Too many attempts — try again in 15 min'],
};

export default function LoginGate({ lang = 0, onSuccess, version = 'v2.0.0' }) {
  const [gate, setGate] = useState('staff');      // 'staff' | 'admin'
  const [id, setId] = useState('');
  const [pw, setPw] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const idRef = useRef(null);

  useEffect(() => { idRef.current?.focus(); }, [gate]);

  const isAdmin = gate === 'admin';
  const t = (k) => T[k][lang] ?? T[k][0];

  async function submit(e) {
    e?.preventDefault();
    setErr('');
    if (!id.trim() || !pw) { setErr(t('needBoth')); return; }
    setBusy(true);
    try {
      const res = await login(gate, id.trim(), pw);
      onSuccess?.(res.user, res.redirect);
    } catch (ex) {
      const key = ex.data?.error;
      setErr((ERRORS[key] || ERRORS.invalid_credentials)[lang] || (ERRORS[key] || ERRORS.invalid_credentials)[0]);
      setPw('');
    } finally {
      setBusy(false);
    }
  }

  // 게이트 전환 시 입력값을 반드시 비운다 — 직원 비번이 관리자 폼으로 넘어가지 않도록
  function switchGate(next) {
    setGate(next); setId(''); setPw(''); setErr('');
  }

  return (
    <div style={S.screen}>
      <form onSubmit={submit} style={{ ...S.card, ...(isAdmin ? S.cardAdmin : null) }}>
        <div style={S.brand}>{t('brand')}</div>
        <div style={S.sysTitle}>{t('sysTitle')}</div>

        <div style={{ ...S.title, color: isAdmin ? '#b45309' : '#0f172a' }}>
          {isAdmin ? `🔐 ${t('adminTitle')}` : t('staffTitle')}
        </div>

        <label style={S.label} htmlFor="lv-id">{t('idLabel')}</label>
        <input
          id="lv-id" ref={idRef} value={id} onChange={(e) => setId(e.target.value)}
          autoComplete="username" style={S.input} disabled={busy}
        />

        <label style={S.label} htmlFor="lv-pw">🔒 {t('pwLabel')}</label>
        <input
          id="lv-pw" type="password" value={pw} onChange={(e) => setPw(e.target.value)}
          autoComplete="current-password" style={S.input} disabled={busy}
        />

        {err && <div style={S.err} role="alert">{err}</div>}

        <button
          type="submit" disabled={busy}
          style={{ ...S.btn, background: isAdmin ? '#b45309' : '#16a34a', opacity: busy ? 0.7 : 1 }}
        >
          {busy ? t('checking') : t('submit')}
        </button>

        {/* ── 화면 하단: 관리자 로그인 진입 ─────────────────────────── */}
        <div style={S.footer}>
          {isAdmin ? (
            <button type="button" onClick={() => switchGate('staff')} style={S.linkBtn}>
              {t('toStaff')}
            </button>
          ) : (
            <button type="button" onClick={() => switchGate('admin')} style={S.adminBtn}>
              {t('toAdmin')}
            </button>
          )}
        </div>

        <div style={S.ver}>{version}</div>
      </form>
    </div>
  );
}

const S = {
  screen: {
    position: 'fixed', inset: 0, zIndex: 9999,
    display: 'flex', alignItems: 'center', justifyContent: 'center',
    background: 'linear-gradient(135deg,#0a1628 0%,#0f2040 40%,#0a1e3d 100%)',
  },
  card: {
    background: '#fff', borderRadius: 20, padding: '40px 36px', width: 380,
    boxShadow: '0 25px 60px rgba(0,0,0,.5)', textAlign: 'center',
    display: 'flex', flexDirection: 'column',
  },
  cardAdmin: { boxShadow: '0 25px 60px rgba(180,83,9,.35)', border: '2px solid #fbbf24' },
  brand:    { fontSize: 22, fontWeight: 900, color: '#2563eb', letterSpacing: '-0.5px' },
  sysTitle: { fontSize: 11, color: '#64748b', marginBottom: 22 },
  title:    { fontSize: 15, fontWeight: 800, marginBottom: 22 },
  label:    { textAlign: 'left', fontSize: 10, fontWeight: 800, color: '#64748b', letterSpacing: '.8px', marginBottom: 6 },
  input: {
    width: '100%', padding: '13px 16px', border: '1.5px solid #e2e8f0', borderRadius: 10,
    fontSize: 14, fontFamily: 'inherit', outline: 'none', marginBottom: 14, background: '#f8fafc', color: '#0f172a',
  },
  btn: {
    width: '100%', padding: 14, color: '#fff', border: 'none', borderRadius: 10,
    fontSize: 15, fontWeight: 800, cursor: 'pointer', fontFamily: 'inherit', marginTop: 4,
  },
  err: {
    background: '#fef2f2', color: '#dc2626', border: '1px solid #fecaca',
    borderRadius: 8, padding: '9px 12px', fontSize: 12, fontWeight: 600, marginBottom: 12,
  },
  footer: { marginTop: 24, paddingTop: 18, borderTop: '1px solid #e2e8f0' },
  adminBtn: {
    display: 'inline-flex', alignItems: 'center', gap: 6, padding: '9px 18px',
    background: '#fffbeb', border: '1.5px solid #fbbf24', borderRadius: 20,
    fontSize: 12, fontWeight: 700, color: '#b45309', cursor: 'pointer', fontFamily: 'inherit',
  },
  linkBtn: {
    background: 'none', border: 'none', color: '#64748b', fontSize: 12,
    cursor: 'pointer', fontFamily: 'inherit', textDecoration: 'underline',
  },
  ver: { marginTop: 14, fontSize: 10, color: '#94a3b8' },
};
