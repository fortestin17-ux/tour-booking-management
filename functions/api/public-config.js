// functions/api/public-config.js — 브라우저용 Supabase 공개 설정 (무인증)
// /api/v2 미들웨어 밖에 둔다: JWT_SECRET 이 없어도 로그인 화면이 떠야 하기 때문.
// anon key 는 공개용 키다(보안은 RLS). service_role 키는 절대 여기서 내보내지 않는다.
export const onRequestGet = ({ env }) => new Response(JSON.stringify({
  supabaseUrl: env.SUPABASE_URL || null,
  supabaseAnonKey: env.SUPABASE_ANON_KEY || null,
  turnstileSiteKey: env.TURNSTILE_SITE_KEY || null,   // public; enables the captcha on username sign-up
}), {
  headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
});
