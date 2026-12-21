// ═══════════════════════════════════════════════════════════════════════════
//  v2/src/lib/password.js   —  NEW VERSION 2.0
//  PBKDF2-SHA256(100k). v1 의 SHA-256 단일 해시 계정은 "최초 로그인 시 자동 승급"
//  경로로 흡수하므로 기존 직원 비밀번호는 하나도 리셋되지 않는다.
//
//  ★ ITER 는 100,000 을 넘길 수 없다 ★
//  Cloudflare Workers 의 WebCrypto(crypto.subtle.deriveBits) 는 PBKDF2 반복
//  횟수 상한이 100,000 이다. 원래 210,000 으로 설정돼 있어서 레거시 계정이
//  최초 로그인 시 승급되는 순간(hashPassword 호출) 마다
//  `NotSupportedError: Pbkdf2 failed: iteration counts above 100000 are not
//  supported (requested 210000)` 예외가 던져져 로그인 자체가 500 으로
//  죽었다 — 시크릿/D1 을 다 채워도 아무도 로그인할 수 없었던 원인.
//  100,000 은 이 런타임에서 받아주는 최댓값이라 그대로 상한을 쓴다.
// ═══════════════════════════════════════════════════════════════════════════

const enc = new TextEncoder();
const ITER = 100000;

const toB64 = (bytes) => btoa(String.fromCharCode(...bytes));
const fromB64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

async function pbkdf2(password, saltBytes, iterations) {
  const key = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt: saltBytes, iterations, hash: 'SHA-256' }, key, 256,
  );
  return new Uint8Array(bits);
}

export async function hashPassword(password, iterations = ITER) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const hash = await pbkdf2(password, salt, iterations);
  return { hash: toB64(hash), salt: toB64(salt), iterations };
}

export async function verifyPassword(password, hashB64, saltB64, iterations = ITER) {
  const got = await pbkdf2(password, fromB64(saltB64), iterations);
  const want = fromB64(hashB64);
  if (got.length !== want.length) return false;
  let diff = 0;
  for (let i = 0; i < got.length; i++) diff |= got[i] ^ want[i];
  return diff === 0;
}

/** v1 호환: index.html 의 hashStr() 과 동일한 SHA-256 hex */
export async function legacySha256(password) {
  const buf = await crypto.subtle.digest('SHA-256', enc.encode(password));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * 로그인 시 호출. legacy 계정이면 검증 후 PBKDF2 로 승급하고 UPDATE 문을 돌려준다.
 * @returns {{ok:boolean, upgrade?:{hash:string,salt:string,iterations:number}}}
 */
export async function verifyAndUpgrade(password, userRow) {
  if (userRow.password_hash === '!legacy') {
    const legacy = await legacySha256(password);
    // v1 은 소문자 hex 로만 저장했으므로 대소문자 정규화 후 상수시간 비교
    const stored = String(userRow.legacy_sha256 || '').toLowerCase();
    if (!stored || stored.length !== legacy.length) return { ok: false };
    let diff = 0;
    for (let i = 0; i < legacy.length; i++) diff |= legacy.charCodeAt(i) ^ stored.charCodeAt(i);
    if (diff !== 0) return { ok: false };
    return { ok: true, upgrade: await hashPassword(password) };
  }
  const ok = await verifyPassword(
    password, userRow.password_hash, userRow.password_salt, userRow.password_iter || ITER,
  );
  return { ok };
}
