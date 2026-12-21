// ═══════════════════════════════════════════════════════════════════════════
//  v2/src/lib/jwt.js   —  NEW VERSION 2.0
//  의존성 0 · WebCrypto 기반 HS256 JWT. Cloudflare Workers/Pages Functions 런타임에서
//  그대로 동작한다(Node 18+ 도 동일). jsonwebtoken 을 넣으면 Workers 번들이 커지고
//  Node 내장모듈에 의존하게 되므로 쓰지 않는다.
// ═══════════════════════════════════════════════════════════════════════════

const enc = new TextEncoder();
const dec = new TextDecoder();

function b64urlFromBytes(bytes) {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function bytesFromB64url(str) {
  const pad = str.length % 4 ? '='.repeat(4 - (str.length % 4)) : '';
  const bin = atob(str.replace(/-/g, '+').replace(/_/g, '/') + pad);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
const b64urlJson = (obj) => b64urlFromBytes(enc.encode(JSON.stringify(obj)));

async function hmacKey(secret) {
  return crypto.subtle.importKey(
    'raw', enc.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false, ['sign', 'verify'],
  );
}

/** 상수시간 비교 — 서명 비교에서 타이밍 누출 방지 */
function timingSafeEqual(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/**
 * @param {object} payload  sub / role / perms / gate 등
 * @param {string} secret   env.JWT_SECRET
 * @param {number} ttlSec   기본 8시간 (근무 1교대)
 */
export async function signJWT(payload, secret, ttlSec = 60 * 60 * 8) {
  const now = Math.floor(Date.now() / 1000);
  const body = { iat: now, nbf: now, exp: now + ttlSec, iss: 'booking-v2', ...payload };
  const head = b64urlJson({ alg: 'HS256', typ: 'JWT' });
  const data = `${head}.${b64urlJson(body)}`;
  const sig = await crypto.subtle.sign('HMAC', await hmacKey(secret), enc.encode(data));
  return `${data}.${b64urlFromBytes(new Uint8Array(sig))}`;
}

/**
 * @returns {Promise<object|null>} 유효하면 payload, 아니면 null (throw 하지 않음)
 */
export async function verifyJWT(token, secret) {
  if (typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [head, body, sig] = parts;
  try {
    const expected = await crypto.subtle.sign('HMAC', await hmacKey(secret), enc.encode(`${head}.${body}`));
    if (!timingSafeEqual(sig, b64urlFromBytes(new Uint8Array(expected)))) return null;
    const payload = JSON.parse(dec.decode(bytesFromB64url(body)));
    const now = Math.floor(Date.now() / 1000);
    if (typeof payload.exp === 'number' && now >= payload.exp) return null;
    if (typeof payload.nbf === 'number' && now < payload.nbf - 30) return null;
    return payload;
  } catch {
    return null;
  }
}

/** refresh token: 256bit 랜덤 + 저장은 SHA-256 해시만 */
export function newRefreshToken() {
  return b64urlFromBytes(crypto.getRandomValues(new Uint8Array(32)));
}
export async function sha256Hex(str) {
  const buf = await crypto.subtle.digest('SHA-256', enc.encode(str));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** HttpOnly 쿠키 직렬화 — 프론트 JS 가 토큰에 접근하지 못하게 한다(XSS 대비) */
export function cookie(name, value, { maxAge, path = '/', secure = true } = {}) {
  const bits = [`${name}=${value}`, `Path=${path}`, 'HttpOnly', 'SameSite=Strict'];
  if (secure) bits.push('Secure');
  if (typeof maxAge === 'number') bits.push(`Max-Age=${maxAge}`);
  return bits.join('; ');
}
export function readCookie(request, name) {
  const raw = request.headers.get('Cookie') || '';
  const hit = raw.split(/;\s*/).find((c) => c.startsWith(`${name}=`));
  return hit ? hit.slice(name.length + 1) : null;
}
