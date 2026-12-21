// ═══════════════════════════════════════════════════════════════════════════
//  v2/functions/api/v2/_middleware.js   —  NEW VERSION 2.0
//  Cloudflare Pages Functions 미들웨어.  /api/v2/* 에만 적용된다.
//
//  ★ 안전 주입 포인트 ★
//  기존 /api/log (functions/api/log.js) 는 이 경로 밖이라 미들웨어를 타지 않는다.
//  → 캘린더 대시보드(calendar dashboard)의 폴링/Accept 콜백은 v2.0 배포 후에도
//     인증 요구 없이 v1 그대로 동작한다. 신규 기능만 인증·RBAC 아래로 들어온다.
// ═══════════════════════════════════════════════════════════════════════════

import { can, isMaster } from '../../../src/lib/rbac.js';
import { getSupabaseForUser } from '../../../src/lib/supabaseClient.js';
import { corsFor, withCors } from '../../../src/lib/cors.js';

// CORS is added to every response in onRequest (src/lib/cors.js): same origin plus
// any origin listed in LOG_CORS_ORIGINS (optional integrations only).
export const json = (data, status = 200, extra = {}) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', ...extra },
  });

/** 인증 없이 통과시킬 경로 (로그인/헬스체크) */
//  (로그인/토큰 갱신/로그아웃은 이제 브라우저 ↔ Supabase Auth 가 직접 처리한다)
const PUBLIC_PATHS = new Set([
  '/api/v2/health',
  '/api/v2/signup',      // username-only sign-up (rate limited inside the handler)
]);

/**
 * 경로별 요구 권한.  키는 `METHOD /path` 프리픽스.
 * 여기에 없는 /api/v2/* 는 "로그인만 되어 있으면 통과".
 */
const ROUTE_PERMISSIONS = [
  ['POST   /api/v2/history',            'history.edit'],
  ['GET    /api/v2/history',            'history.view.own'],
  ['DELETE /api/v2/history',            'history.delete'],
  ['POST   /api/v2/calendar/test',      'settings.api.manage'],
  ['GET    /api/v2/quotes/compare',     'quote.compare.view'],
  ['POST   /api/v2/quotes/import',      'quote.compare.import'],
  ['POST   /api/v2/ai/parse',           'ai.parse.run'],
  ['POST   /api/v2/ai/test',            'settings.api.manage'],
  ['GET    /api/v2/settings',           'settings.view'],
  ['POST   /api/v2/settings',           'settings.api.manage'],
  ['GET    /api/v2/payment-fields',     'settings.view'],
  ['POST   /api/v2/payment-fields',     'settings.api.manage'],
  ['GET    /api/v2/users',              'settings.users.manage'],
  ['POST   /api/v2/users',              'settings.users.manage'],
  ['PATCH  /api/v2/users',              'settings.users.manage'],
  ['DELETE /api/v2/users',              'settings.users.manage'],
  ['POST   /api/v2/users/permissions',  'settings.perms.manage'],
];

function requiredPermission(method, pathname) {
  // 더 긴 경로가 먼저 매칭되도록 내림차순 확인 (users/permissions > users)
  const sorted = [...ROUTE_PERMISSIONS].sort((a, b) => b[0].length - a[0].length);
  for (const [sig, code] of sorted) {
    const [m, p] = sig.split(/\s+/);
    if (m === method && pathname.startsWith(p)) return code;
  }
  return null;
}

export async function onRequest(context) {
  const { request, env } = context;
  // Preflight: no token is sent here; only the CORS allow-list applies.
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: corsFor(request, env) });
  return withCors(request, env, await handle(context));
}

async function handle(context) {
  const { request, env, next } = context;
  const url = new URL(request.url);

  // ── 0) 헬스체크는 설정 가드 '앞에' 통과시킨다 ─────────────────
  //  /api/v2/health 는 '어떤 바인딩이 비었는지' 알려주는 것이 유일한 임무다.
  //  그런데 아래 가드가 먼저 걸리면, 진단 엔드포인트가 정작 자기가 진단해야 할
  //  오류에 막혀 500 만 내뱉는다 (= v1.119 까지 존재한 버그).
  //  health.js 는 env 불리언만 읽고 JWT/D1 을 전혀 쓰지 않으므로 건너뛰어도 안전하다.
  if (url.pathname === '/api/v2/health') return next();

  // ── 0-1) 필수 설정 검사. 빠진 것을 '모두 모아서' 한 번에 알려준다 ───
  //  SETTINGS_MASTER_KEY 는 설정 '저장'에만 필요해서 사이트 전체를 막지 않고 정보로만 내려보낸다.
  const missing = [];
  if (!env.SUPABASE_URL) missing.push('SUPABASE_URL');
  if (!env.SUPABASE_ANON_KEY) missing.push('SUPABASE_ANON_KEY');
  if (missing.length) {
    return json({
      error: 'server_misconfigured',
      detail: missing.join(', ') + ' missing',
      missing,
      masterKey: !!env.SETTINGS_MASTER_KEY,
    }, 500);
  }

  if (PUBLIC_PATHS.has(url.pathname)) return next();

  // ── 1) Supabase access token 검증 (Authorization: Bearer 전용 — 쿠키/CSRF 없음) ──
  //  getClaims 는 비대칭 서명키면 JWKS 로 로컬 검증, 레거시 HS256 이면 Auth 서버에 확인한다.
  const token = (request.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
  if (!token) return json({ error: 'unauthorized' }, 401);
  const sb = getSupabaseForUser(env, token);
  // 형식이 깨진 토큰은 error 를 돌려주지 않고 throw 한다 → 둘 다 401 로 처리
  const claims = await sb.auth.getClaims(token).catch(() => null);
  if (!claims || claims.error || !claims.data?.claims?.sub) return json({ error: 'unauthorized' }, 401);

  // ── 2) 프로필 + 유효권한을 DB 에서 매 요청 조회 (비활성/권한 회수가 즉시 반영) ──
  const { data: access, error: accessErr } = await sb.rpc('get_my_access');
  if (accessErr) return json({ error: 'profile_lookup_failed', detail: accessErr.message }, 500);
  if (!access || !access.isActive) return json({ error: 'account_disabled' }, 403);

  const user = {
    id: access.id,
    email: access.email,
    username: access.username,
    displayName: access.displayName,
    role: access.role,
    letterCode: access.letterCode,
    perms: access.perms || [],
    denies: access.denies || [],
  };

  // ── 4) 권한 판정. 마스터(ADMIN)는 무조건 통과 — 요구사항 2번 ────────────
  const need = requiredPermission(request.method.padEnd(6, ' ').trim(), url.pathname);
  if (need && !isMaster(user) && !can(user, need)) {
    return json({ error: 'forbidden', required: need }, 403);
  }

  context.data.user = user;
  context.data.sb = sb;          // 요청자 권한(RLS 적용) Supabase 클라이언트 — 핸들러는 이것만 쓴다
  context.data.json = json;
  return next();
}
