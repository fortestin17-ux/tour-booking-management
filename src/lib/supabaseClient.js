// ═══════════════════════════════════════════════════════════════════════════
//  src/lib/supabaseClient.js   —  Supabase connection for Pages Functions (the browser uses browserClient.js)
//
//  ★ 이 저장소는 빌드 단계가 없다. 같은 bare import('@supabase/supabase-js')가
//    - Pages Functions: wrangler(esbuild)가 node_modules 에서 번들
//    - 브라우저:        index.html <head> 의 importmap 이 jsDelivr ESM 으로 연결
//    로 해석되므로 연결 로직은 이 파일 하나에만 둔다.
//
//  환경변수 (Cloudflare Pages → Settings → Variables, 로컬은 .dev.vars):
//    SUPABASE_URL               공개 — 브라우저로 내려가도 안전
//    SUPABASE_ANON_KEY          공개 — RLS 가 실제 보안 경계
//    SUPABASE_SERVICE_ROLE_KEY  비밀 — 서버 전용. 절대 브라우저로 내려보내지 않는다
// ═══════════════════════════════════════════════════════════════════════════

import { createClient } from '@supabase/supabase-js';

// 이 Supabase 프로젝트는 다른 대시보드와 공유된다 → 이 앱의 테이블/함수는 public 스키마에서
// 전부 `` 접미사로 구분한다 (예: bookings, has_perm).
const DB = { schema: 'public' };

// ── 서버 (Pages Functions) ──────────────────────────────────────────────────
const SERVER_AUTH = { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false };

/** 요청자 권한으로 동작 — RLS 가 그대로 적용된다. 일반 데이터 조회/수정은 이것만 쓴다. */
export function getSupabaseForUser(env, accessToken) {
  return createClient(env.SUPABASE_URL, env.SUPABASE_ANON_KEY, {
    db: DB,
    auth: SERVER_AUTH,
    global: { headers: { Authorization: `Bearer ${accessToken}` } },
  });
}

/** RLS 우회(service_role). 직원 계정 생성, 서버 전용 테이블(설정/로그) 등에만 사용. */
export function getSupabaseAdmin(env) {
  if (!env.SUPABASE_SERVICE_ROLE_KEY) throw new Error('SUPABASE_SERVICE_ROLE_KEY missing');
  return createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, { db: DB, auth: SERVER_AUTH });
}
