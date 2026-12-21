// v2/functions/api/v2/auth/me.js — 세션 복원 (새로고침 시 프론트가 최초로 호출)
export async function onRequestGet({ data }) {
  return new Response(JSON.stringify({ ok: true, user: data.user }), {
    headers: { 'Content-Type': 'application/json' },
  });
}
