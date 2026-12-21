// v2/functions/api/v2/health.js — 무인증 헬스체크 (어떤 설정이 비었는지만 알려준다. 값은 절대 안 내보냄)
export const onRequestGet = async ({ env }) => new Response(JSON.stringify({
  ok: true,
  version: '2.0.0',
  supabaseUrl: !!env.SUPABASE_URL,
  supabaseAnonKey: !!env.SUPABASE_ANON_KEY,
  supabaseServiceRole: !!env.SUPABASE_SERVICE_ROLE_KEY,
  masterKey: !!env.SETTINGS_MASTER_KEY,
}), { headers: { 'Content-Type': 'application/json' } });
