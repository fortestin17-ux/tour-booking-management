// Booking → Calendar push, signed with the API key an administrator created in
// Calendar → Integrations and saved here in Settings → 📅 Calendar Dashboard Integration
// (integration_settings: calendar.endpoint_url / calendar.api_secret / calendar.enabled).
//
// Request (Calendar: functions/api/intake.js, checked by calendar.intake_submit):
//   X-App-Timestamp        unix seconds
//   X-App-Signature        v2=<hex HMAC-SHA256 of "<timestamp>.<raw body>">
//   X-App-Idempotency-Key  same for retries of one send
//   body                     { event, sentAt, entry }
// The key itself is never sent.

import { readSetting } from '../../functions/api/v2/settings/get-secret.js';
import { sha256Hex } from './jwt.js';

async function hmacHex(secret, message) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(message));
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** The saved Calendar settings, or { ready:false, reason } when something is missing. */
export async function calendarTarget(env) {
  const [url, secret, enabled] = await Promise.all([
    readSetting(env, 'calendar.endpoint_url'),
    readSetting(env, 'calendar.api_secret'),
    readSetting(env, 'calendar.enabled'),
  ]);
  if (enabled !== 'true') return { ready: false, reason: 'disabled' };
  if (!url) return { ready: false, reason: 'no_endpoint' };
  if (!secret) return { ready: false, reason: 'no_key' };
  return { ready: true, url, secret };
}

/**
 * Sends one event. Retries network errors and 5xx (3 attempts); a 4xx is final.
 * Returns { ok, status, error?, body? } — never throws.
 */
export async function sendToCalendar(env, event, entry, idemSeed) {
  let target;
  try { target = await calendarTarget(env); } catch (e) { return { ok: false, status: 0, error: 'settings_unreadable' }; }
  if (!target.ready) return { ok: false, status: 0, error: target.reason };

  const raw = JSON.stringify({ event, sentAt: new Date().toISOString(), ...(entry ? { entry } : {}) });
  const idem = await sha256Hex(`${event}|${idemSeed || raw}`);
  let last = { ok: false, status: 0, error: 'not_sent' };
  for (let attempt = 0; attempt < 3; attempt++) {
    if (attempt) await new Promise((r) => setTimeout(r, attempt * 1500));
    const ts = String(Math.floor(Date.now() / 1000));
    try {
      const res = await fetch(target.url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-App-Timestamp': ts,
          'X-App-Signature': `v2=${await hmacHex(target.secret, `${ts}.${raw}`)}`,
          'X-App-Idempotency-Key': idem,
          'X-App-Event': event,
        },
        body: raw,
        signal: AbortSignal.timeout(10000),
      });
      const body = await res.json().catch(() => null);
      last = { ok: res.ok && body?.ok !== false, status: res.status, error: res.ok ? body?.error : (body?.error || `HTTP ${res.status}`), body };
      if (res.status < 500) return last;
    } catch (e) {
      last = { ok: false, status: 0, error: String(e?.message || e) };
    }
  }
  return last;
}

/** A submitted history entry (KV key + entry) → Calendar. */
export function pushSubmitted(env, kvKey, entry) {
  return sendToCalendar(env, 'booking.submitted', { ...entry, _kvKey: kvKey }, `${kvKey}|${entry.submittedAt || ''}`);
}
