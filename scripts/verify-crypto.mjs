import assert from 'node:assert/strict';
import { signJWT, verifyJWT, sha256Hex, newRefreshToken } from '../src/lib/jwt.js';
import { hashPassword, verifyPassword, legacySha256, verifyAndUpgrade } from '../src/lib/password.js';
import { encryptSecret, decryptSecret, maskSecret, randomKeyB64 } from '../src/lib/crypto.js';
import { can, isMaster, resolvePermissions } from '../src/lib/rbac.js';

// JWT
const secret = 'test-secret-at-least-32-bytes-long-ok';
const tok = await signJWT({ sub: 'u1', role: 'STAFF', perms: ['a'] }, secret, 60);
const p = await verifyJWT(tok, secret);
assert.equal(p.sub, 'u1'); assert.deepEqual(p.perms, ['a']);
assert.equal(await verifyJWT(tok, 'wrong-secret'), null, '위조 서명 거부');
assert.equal(await verifyJWT(tok.slice(0, -3) + 'AAA', secret), null, '변조 거부');
assert.equal(await verifyJWT(await signJWT({ sub: 'x' }, secret, -10), secret), null, '만료 거부');
assert.equal(newRefreshToken().length, 43);

// Password
const { hash, salt, iterations } = await hashPassword('correct horse battery');
assert.ok(await verifyPassword('correct horse battery', hash, salt, iterations));
assert.ok(!await verifyPassword('wrong', hash, salt, iterations));

// v1 레거시 계정 검증 + 자동 승급 (실제 index.html 의 해시로 확인)
assert.equal(await legacySha256('1111'),
  '0ffe1abd1a08215353c233d6e009613e95eec4253832a761af28ff37ac5a150c');
assert.equal(await legacySha256('ys1122'),
  'bacbba2d2f2fc9b3d904e2eb5ceccf909324d2b09dee1f78878425b123385d1e');
assert.equal(await legacySha256('admin1234'),
  'ac9689e2272427085e35b9d3e3e8bed88cb3434828b43b86fc0596cad4c6e270');

const legacyRow = { password_hash: '!legacy',
  legacy_sha256: '0ffe1abd1a08215353c233d6e009613e95eec4253832a761af28ff37ac5a150c' };
const up = await verifyAndUpgrade('1111', legacyRow);
assert.equal(up.ok, true, 'v1 비밀번호 그대로 로그인 성공');
assert.ok(up.upgrade?.hash, 'PBKDF2 로 자동 승급');
assert.equal((await verifyAndUpgrade('9999', legacyRow)).ok, false);
assert.ok(await verifyPassword('1111', up.upgrade.hash, up.upgrade.salt, up.upgrade.iterations));

// 봉투암호화
const mk = randomKeyB64();
const { cipher, iv, hint } = await encryptSecret('AIzaSyD-example-test-key-0000000000000', mk);
assert.equal(await decryptSecret(cipher, iv, mk), 'AIzaSyD-example-test-key-0000000000000');
assert.equal(hint, 'AIza••••0000');
await assert.rejects(() => decryptSecret(cipher, iv, randomKeyB64()), '다른 마스터키로는 복호화 불가');
assert.equal(maskSecret('short'), '••••');

// RBAC
const admin = { role: 'ADMIN', perms: [] };
assert.ok(isMaster(admin) && can(admin, 'anything.at.all'), '마스터는 무제한');
const staff = { role: 'STAFF', perms: ['svc.airport.view'], denies: ['history.delete'] };
assert.ok(can(staff, 'svc.airport.view'));
assert.ok(!can(staff, 'settings.users.manage'));
assert.ok(!can(staff, 'history.delete'), '개별 차단이 최우선');
const r = resolvePermissions('STAFF',
  [{ role: 'STAFF', code: 'a' }, { role: 'STAFF', code: 'b' }, { role: 'MANAGER', code: 'z' }],
  [{ code: 'c', allow: 1 }, { code: 'b', allow: 0 }]);
assert.deepEqual(r.perms.sort(), ['a', 'c']);
assert.deepEqual(r.denies, ['b']);

console.log('✓ crypto/auth/rbac: 26 assertions passed');
