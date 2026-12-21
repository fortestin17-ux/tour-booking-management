#!/usr/bin/env node
// scripts/check.mjs - pre-deploy checks (npm run check)
//  1) JS syntax   2) unit verification scripts   3) Pages Functions bundle build
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const run = (cmd, args) => execFileSync(cmd, args, { stdio: 'inherit' });
const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
  e.isDirectory() ? walk(path.join(dir, e.name)) : /\.(m?js)$/.test(e.name) ? [path.join(dir, e.name)] : []);

const files = [...walk('functions'), ...walk('src/lib'), ...walk('src/server'), ...walk('scripts'), 'patches/v2.0-inject.js'];
for (const f of files) run(process.execPath, ['--check', f]);
console.log(`✓ syntax: ${files.length} files`);

for (const t of ['scripts/verify-bookingno.mjs', 'scripts/verify-parser.mjs', 'scripts/verify-crypto.mjs']) run(process.execPath, [t]);
console.log('✓ unit checks');

const html = fs.readFileSync('index.html', 'utf8');
if (!/const APP_VERSION = "v\d+\.\d+(-\d+)? \(\d\d\/\d\d\)";/.test(html)) throw new Error('APP_VERSION missing or malformed (expected "v3.5 (11/18)")');
if (!/patches\/v2\.0-inject\.js\?v=\w+"/.test(html)) throw new Error('v2.0-inject.js is loaded without a ?v= cache-bust');
console.log('✓ version tag + cache-bust');

const out = fs.mkdtempSync(path.join(os.tmpdir(), 'fnbuild-'));
try {
  run('npx', ['wrangler', 'pages', 'functions', 'build', '--outdir', out]);
  console.log('✓ Pages Functions bundle');
} finally {
  fs.rmSync(out, { recursive: true, force: true });
}
