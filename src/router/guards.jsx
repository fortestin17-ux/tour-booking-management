// ═══════════════════════════════════════════════════════════════════════════
//  v2/src/router/guards.jsx   —  NEW VERSION 2.0
//  프론트엔드 라우팅 가드. react-router-dom v6 기준.
//  ★ 이 가드는 "화면을 감추는" 역할만 한다. 실제 차단은 서버 미들웨어가 한다.
//    (프론트 코드는 사용자가 고칠 수 있으므로 보안 경계로 삼지 않는다)
// ═══════════════════════════════════════════════════════════════════════════

import React, { createContext, useContext, useEffect, useState, useCallback } from 'react';
import { Navigate, useLocation, Outlet } from 'react-router-dom';
import { me, logout as apiLogout, setCsrfToken } from '../lib/api.js';
import { can, isMaster } from '../lib/rbac.js';

const AuthCtx = createContext(null);
export const useAuth = () => useContext(AuthCtx);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [ready, setReady] = useState(false);

  // 새로고침 시 HttpOnly 쿠키로 세션 복원 (401 이면 api() 가 refresh 를 자동 시도)
  useEffect(() => {
    let alive = true;
    me().then((d) => { if (alive) setUser(d.user); })
        .catch(() => { if (alive) setUser(null); })
        .finally(() => { if (alive) setReady(true); });
    return () => { alive = false; };
  }, []);

  const signIn = useCallback((u, csrf) => { if (csrf) setCsrfToken(csrf); setUser(u); }, []);
  const signOut = useCallback(async () => {
    try { await apiLogout(); } finally { setUser(null); setCsrfToken(null); }
  }, []);

  return (
    <AuthCtx.Provider value={{ user, ready, signIn, signOut, can: (c) => can(user, c), isMaster: isMaster(user) }}>
      {children}
    </AuthCtx.Provider>
  );
}

/** 로그인 필수 구간 */
export function RequireAuth() {
  const { user, ready } = useAuth();
  const loc = useLocation();
  if (!ready) return <Splash />;
  if (!user) return <Navigate to="/login" state={{ from: loc }} replace />;
  return <Outlet />;
}

/** 관리자 전용 구간 — '설정' 페이지가 여기 들어간다 */
export function RequireAdmin() {
  const { user, ready } = useAuth();
  if (!ready) return <Splash />;
  if (!user) return <Navigate to="/login" replace />;
  // 마스터이거나, 마스터가 개별 부여한 settings.view 를 가진 사용자만
  if (!isMaster(user) && !can(user, 'settings.view')) return <Navigate to="/app" replace />;
  return <Outlet />;
}

/** 특정 권한 코드가 필요한 구간 */
export function RequirePermission({ code, fallback = '/app' }) {
  const { user, ready } = useAuth();
  if (!ready) return <Splash />;
  if (!user) return <Navigate to="/login" replace />;
  if (!can(user, code)) return <Navigate to={fallback} replace />;
  return <Outlet />;
}

/** 이미 로그인했으면 로그인 화면을 건너뛴다 */
export function RedirectIfAuthed({ children }) {
  const { user, ready } = useAuth();
  if (!ready) return <Splash />;
  if (user) return <Navigate to={isMaster(user) ? '/admin' : '/app'} replace />;
  return children;
}

const Splash = () => (
  <div style={{ position: 'fixed', inset: 0, display: 'grid', placeItems: 'center',
                background: '#0a1628', color: '#94a3b8', fontSize: 13 }}>
    Company · 세션 확인 중…
  </div>
);
