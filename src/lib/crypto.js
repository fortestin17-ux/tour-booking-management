// ═══════════════════════════════════════════════════════════════════════════
//  v2/src/lib/crypto.js   —  NEW VERSION 2.0
//  API Secret / Gemini Key 봉투암호화(AES-256-GCM).
//  마스터키는 DB 에 절대 넣지 않는다 →  wrangler secret put SETTINGS_MASTER_KEY
//  (32바이트 랜덤의 base64. 회전 시 key_version 을 올리고 재암호화)
// ═══════════════════════════════════════════════════════════════════════════

const enc = new TextEncoder();
const dec = new TextDecoder();
const toB64 = (b) => btoa(String.fromCharCode(...new Uint8Array(b)));
const fromB64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

async function masterKey(rawB64) {
  if (!rawB64) throw new Error('SETTINGS_MASTER_KEY is not configured');
  const bytes = fromB64(rawB64);
  if (bytes.length !== 32) throw new Error('SETTINGS_MASTER_KEY must be 32 bytes (base64)');
  return crypto.subtle.importKey('raw', bytes, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);
}

export async function encryptSecret(plaintext, masterKeyB64, aad = 'app-v2-settings') {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await masterKey(masterKeyB64);
  const ct = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData: enc.encode(aad) }, key, enc.encode(plaintext),
  );
  return { cipher: toB64(ct), iv: toB64(iv), hint: maskSecret(plaintext) };
}

export async function decryptSecret(cipherB64, ivB64, masterKeyB64, aad = 'app-v2-settings') {
  const key = await masterKey(masterKeyB64);
  const pt = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: fromB64(ivB64), additionalData: enc.encode(aad) }, key, fromB64(cipherB64),
  );
  return dec.decode(pt);
}

/** 화면 표시용 마스킹. 'AIzaSyA-k1UcD…Dk3Q' → 'AIza••••Dk3Q' */
export function maskSecret(v) {
  const s = String(v || '');
  if (s.length <= 8) return '••••';
  return `${s.slice(0, 4)}••••${s.slice(-4)}`;
}

export const randomKeyB64 = () => toB64(crypto.getRandomValues(new Uint8Array(32)));
