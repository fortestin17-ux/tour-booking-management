// POST /api/v2/calendar/test — Settings › 📅 Calendar Dashboard Integration › Test connection.
// Sends a signed "ping" with the saved endpoint + API key. Calendar checks the signature and
// records "Last received" without adding anything to its inbox.
import { sendToCalendar } from '../../../../src/lib/calendarPush.js';

const json = (d, s = 200) => new Response(JSON.stringify(d), { status: s, headers: { 'Content-Type': 'application/json' } });

const HINT = {
  disabled: 'Integration is disabled — set Enable Integration to Enabled and save.',
  no_endpoint: 'No Endpoint URL saved.',
  no_key: 'No App API Secret saved.',
  settings_unreadable: 'The saved settings could not be read on this deployment.',
  no_key_at_calendar: 'Calendar has no active API key — create one in Calendar → Integrations.',
  bad_signature: 'Calendar rejected the signature — the saved key does not match the active key in Calendar.',
  stale_timestamp: 'Calendar rejected the time stamp — check the server clock.',
};

export async function onRequestPost({ env }) {
  const r = await sendToCalendar(env, 'ping', null, `ping|${Date.now()}`);
  const code = r.error === 'no_key' && r.status ? 'no_key_at_calendar' : r.error;
  return json({ ok: r.ok, status: r.status, error: r.ok ? null : code, hint: r.ok ? 'Calendar received the test.' : (HINT[code] || code) }, r.ok ? 200 : 502);
}
