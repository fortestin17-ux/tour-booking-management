// ═══════════════════════════════════════════════════════════════════════════
//  v2/src/router/AppRoutes.jsx   —  NEW VERSION 2.0
//  요구사항 2번 "초기화면 로그인 분리 라우팅"의 전체 배선.
// ═══════════════════════════════════════════════════════════════════════════

import React from 'react';
import { BrowserRouter, Routes, Route, Navigate, useNavigate } from 'react-router-dom';
import { AuthProvider, RequireAuth, RequireAdmin, RequirePermission, RedirectIfAuthed, useAuth } from './guards.jsx';
import LoginGate from '../pages/LoginGate.jsx';
import SettingsPage from '../components/SettingsPage.jsx';
import QuoteCompare from '../components/QuoteCompare.jsx';

function LoginRoute() {
  const { signIn } = useAuth();
  const nav = useNavigate();
  return (
    <LoginGate
      onSuccess={(user, redirect) => { signIn(user); nav(redirect || '/app', { replace: true }); }}
    />
  );
}

const QuoteRoute    = () => { const { user } = useAuth(); return <QuoteCompare user={user} />; };
const SettingsRoute = () => { const { user } = useAuth(); return <SettingsPage user={user} />; };

export default function AppRoutes({ BookingWorkspace }) {
  return (
    <BrowserRouter>
      <AuthProvider>
        <Routes>
          {/* 최초 진입 → 로그인 게이트 (직원 중앙 / 관리자 하단 버튼) */}
          <Route path="/login" element={<RedirectIfAuthed><LoginRoute /></RedirectIfAuthed>} />

          {/* 로그인 필수 구간 */}
          <Route element={<RequireAuth />}>
            <Route path="/app/*" element={<BookingWorkspace />} />

            <Route element={<RequirePermission code="quote.compare.view" />}>
              <Route path="/quotes/compare" element={<QuoteRoute />} />
            </Route>

            {/* 관리자 전용 — 설정 페이지 */}
            <Route element={<RequireAdmin />}>
              <Route path="/admin" element={<Navigate to="/admin/settings" replace />} />
              <Route path="/admin/settings" element={<SettingsRoute />} />
            </Route>
          </Route>

          <Route path="/" element={<Navigate to="/login" replace />} />
          <Route path="*" element={<Navigate to="/login" replace />} />
        </Routes>
      </AuthProvider>
    </BrowserRouter>
  );
}
