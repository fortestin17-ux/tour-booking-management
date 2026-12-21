#!/usr/bin/env node
// One-time setup: applies migrations, configures Auth, creates the first admin,
// writes .dev.vars and (optionally) registers Cloudflare Pages secrets.
//
// Put these in .dev.vars (git-ignored):
//   SUPABASE_ACCESS_TOKEN=sbp_...        personal access token
//   SUPABASE_PROJECT_REF=abcdefghijklmn  optional when the account has one project
//   GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET   optional, enables Google sign-in
// Environment:
//   SUPER_ADMIN_EMAIL   first administrator's email (required)
//   PAGES_PROJECT       Cloudflare Pages project name (default: tour-booking-management)
//   SITE_URL            deployed URL (default: https://<PAGES_PROJECT>.pages.dev)
// Usage: node scripts/setup-supabase.mjs [--no-cloudflare]
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const VARS_FILE = path.join(ROOT, '.dev.vars');
const PAGES_PROJECT = process.env.PAGES_PROJECT || 'tour-booking-management';
const SITE_URL = (process.env.SITE_URL || `https://${PAGES_PROJECT}.pages.dev`).replace(/\/$/, '');
const REDIRECT_URLS = [`${SITE_URL}/**`, 'http://localhost:8788/**', 'http://127.0.0.1:8788/**'];
const SUPER_ADMIN = (process.env.SUPER_ADMIN_EMAIL || '').trim().toLowerCase();
const API = 'https://api.supabase.com/v1';

const step = (m) => console.log(`\n> ${m}`);
const ok = (m) => console.log(`  ok  ${m}`);
const die = (m) => { console.error(`\nERROR: ${m}`); process.exit(1); };
if (!/^[^@\s'"]+@[^@\s'"]+$/.test(SUPER_ADMIN)) die('Set SUPER_ADMIN_EMAIL to the first administrator\'s email address.');

function readVars() {
  if (!fs.existsSync(VARS_FILE)) return {};
  return Object.fromEntries(fs.readFileSync(VARS_FILE, 'utf8').split(/\r?\n/)
    .map((l) => l.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/)).filter(Boolean)
    .map(([, k, v]) => [k, v.replace(/^["']|["']$/g, '')]));
}
function writeVars(updates) {
  let text = fs.existsSync(VARS_FILE) ? fs.readFileSync(VARS_FILE, 'utf8') : '';
  for (const [k, v] of Object.entries(updates)) {
    const re = new RegExp(`^${k}=.*$`, 'm');
    text = re.test(text) ? text.replace(re, `${k}=${v}`) : `${text.replace(/\s*$/, '')}\n${k}=${v}\n`;
  }
  fs.writeFileSync(VARS_FILE, text.replace(/^\n/, ''), { mode: 0o600 });
}

const vars = readVars();
const token = vars.SUPABASE_ACCESS_TOKEN;
if (!token) die(`SUPABASE_ACCESS_TOKEN is missing in ${VARS_FILE}`);

async function mgmt(method, url, body) {
  const res = await fetch(API + url, {
    method,
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`${method} ${url} -> HTTP ${res.status}: ${text.slice(0, 300)}`);
  return text ? JSON.parse(text) : null;
}

step('Supabase project');
const projects = await mgmt('GET', '/projects');
const project = vars.SUPABASE_PROJECT_REF
  ? projects.find((p) => p.ref === vars.SUPABASE_PROJECT_REF || p.id === vars.SUPABASE_PROJECT_REF)
  : projects.length === 1 ? projects[0] : null;
if (!project) {
  for (const p of projects) console.log(`   - ${p.name} (ref: ${p.ref}, ${p.status})`);
  die(projects.length ? 'Set SUPABASE_PROJECT_REF in .dev.vars to one of the refs above.' : 'This account has no Supabase project.');
}
if (project.status && project.status !== 'ACTIVE_HEALTHY') die(`Project status is ${project.status}; restore it in the dashboard first.`);
const ref = project.ref;
const SUPABASE_URL = `https://${ref}.supabase.co`;
ok(`${project.name} (${ref})`);

const keys = await mgmt('GET', `/projects/${ref}/api-keys?reveal=true`);
const pick = (...tests) => { for (const t of tests) { const k = keys.find(t); if (k?.api_key) return k.api_key; } return null; };
const ANON = pick((k) => k.type === 'publishable', (k) => k.name === 'anon');
const SERVICE = pick((k) => k.type === 'secret', (k) => k.name === 'service_role');
if (!ANON || !SERVICE) die('Could not read the API keys (check the token permissions).');
ok('API keys found');

step('Database migrations');
const query = (q) => mgmt('POST', `/projects/${ref}/database/query`, { query: q });
await query(`alter database postgres set app.super_admin_email = '${SUPER_ADMIN}'`);
await query(`select set_config('app.super_admin_email', '${SUPER_ADMIN}', false)`);
const migDir = path.join(ROOT, 'supabase', 'migrations');
for (const f of fs.readdirSync(migDir).filter((f) => f.endsWith('.sql')).sort()) {
  await query(`set app.super_admin_email = '${SUPER_ADMIN}';\n` + fs.readFileSync(path.join(migDir, f), 'utf8'));
  ok(f);
}

step('Auth settings');
const hasGoogle = !!(vars.GOOGLE_CLIENT_ID && vars.GOOGLE_CLIENT_SECRET);
const authCfg = await mgmt('GET', `/projects/${ref}/config/auth`);
const current = String(authCfg.uri_allow_list || '').split(',').map((x) => x.trim()).filter(Boolean);
const added = REDIRECT_URLS.filter((u) => !current.includes(u));
await mgmt('PATCH', `/projects/${ref}/config/auth`, {
  uri_allow_list: [...current, ...added].join(','),
  ...(hasGoogle ? {
    external_google_enabled: true,
    external_google_client_id: vars.GOOGLE_CLIENT_ID,
    external_google_secret: vars.GOOGLE_CLIENT_SECRET,
  } : {}),
});
ok(`${added.length} redirect URL(s) added, ${current.length} existing kept`);
ok(hasGoogle ? 'Google sign-in enabled' : 'Google sign-in skipped (no GOOGLE_CLIENT_ID/SECRET)');

step(`First administrator ${SUPER_ADMIN}`);
const created = await fetch(`${SUPABASE_URL}/auth/v1/admin/users`, {
  method: 'POST',
  headers: { apikey: SERVICE, Authorization: `Bearer ${SERVICE}`, 'Content-Type': 'application/json' },
  body: JSON.stringify({
    email: SUPER_ADMIN, email_confirm: true,
    app_metadata: { app: { invited: true, username: 'admin', display_name: 'Administrator', role: 'ADMIN' } },
  }),
});
if (created.ok) ok('Account created; signing in with Google links to it automatically');
else {
  const t = await created.text();
  if (/already|exists|registered/i.test(t)) ok('Account already exists');
  else die(`Could not create the administrator: ${t.slice(0, 200)}`);
}
const check = await query(`select role, is_active from public.profiles where lower(email) = '${SUPER_ADMIN}'`);
if (!check?.[0] || check[0].role !== 'ADMIN' || !check[0].is_active) die(`Profile check failed: ${JSON.stringify(check)}`);
ok('public.profiles: ADMIN, active');

step('.dev.vars (local development, git-ignored)');
const MASTER = vars.SETTINGS_MASTER_KEY || Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64');
writeVars({ SUPABASE_PROJECT_REF: ref, SUPABASE_URL, SUPABASE_ANON_KEY: ANON, SUPABASE_SERVICE_ROLE_KEY: SERVICE, SETTINGS_MASTER_KEY: MASTER });
ok('SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY, SETTINGS_MASTER_KEY');

if (process.argv.includes('--no-cloudflare')) {
  step('Cloudflare secrets skipped (--no-cloudflare)');
} else {
  step(`Cloudflare Pages secrets (${PAGES_PROJECT})`);
  const tmp = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'app-')), 'secrets.json');
  fs.writeFileSync(tmp, JSON.stringify({ SUPABASE_URL, SUPABASE_ANON_KEY: ANON, SUPABASE_SERVICE_ROLE_KEY: SERVICE, SETTINGS_MASTER_KEY: MASTER }), { mode: 0o600 });
  try {
    execFileSync('npx', ['-y', 'wrangler@4', 'pages', 'secret', 'bulk', tmp, '--project-name', PAGES_PROJECT], { stdio: ['ignore', 'ignore', 'inherit'], cwd: ROOT });
    ok('secrets registered');
  } finally {
    fs.rmSync(path.dirname(tmp), { recursive: true, force: true });
  }
}
console.log(`\nDone. The next deployment of ${SITE_URL} will use Supabase.`);
