// v2/scripts/verify-bookingno.mjs — #Booking No 규칙 자체검증
// v3.1 (2026-09-27): '#Booking No: K60926_2151PL' 형식
//   앞 = 마케터 / 연도 끝자리 / MMDD '_' HHmm / 뒤 = 견적인 + 확정인 (고른 만큼만)
import assert from 'node:assert/strict';
import {
  makeBookingNo, parseBookingNo, promoteToConfirmed, migrateServiceId, vnStamp, vnDateKey,
} from '../src/lib/bookingNo.js';

// 2026-09-26 14:51 UTC  ==  2026-09-26 21:51 (UTC+7, 베트남)
const at = new Date(Date.UTC(2026, 8, 26, 14, 51, 0));

// ── 요구사항 예시 그대로 ──
assert.equal(
  makeBookingNo({ at, marketer: 'K', estimator: 'P', confirmer: 'L' }).bookingNo,
  '#Booking No: K60926_2151PL',
);
assert.equal(makeBookingNo({ at, marketer: 'K' }).bookingNo, '#Booking No: K60926_2151');
assert.equal(makeBookingNo({ at, marketer: 'K', estimator: 'P' }).bookingNo, '#Booking No: K60926_2151P');
assert.equal(makeBookingNo({ at, letters: 'KPL', withPrefix: false }).core, 'K60926_2151PL');
assert.equal(makeBookingNo({ at, marketer: 'K', estimator: 'P', confirmer: 'L' }).stage, 'T');
assert.equal(makeBookingNo({ at, marketer: 'K', estimator: 'P' }).stage, 'B');

// v3.0 인자 이름(front/back)도 계속 동작 — 이전 호출부 호환
assert.equal(makeBookingNo({ at, front: 'P', back: 'A', withPrefix: false }).core, 'P60926_2151A');

// 담당자가 없는 예외 경로 — stage 표식을 앞 글자로
assert.equal(makeBookingNo({ at, withPrefix: false }).core, 'B60926_2151');
assert.equal(makeBookingNo({ at, stage: 'T', withPrefix: false }).core, 'T60926_2151');

// 날짜 경계: 2026-09-18 18:30 UTC → 베트남은 이미 09-19 01:30
const cross = new Date(Date.UTC(2026, 8, 18, 18, 30, 0));
assert.equal(makeBookingNo({ at: cross, marketer: 'Y', withPrefix: false }).core, 'Y60919_0130');
assert.equal(vnDateKey(cross), '20260919');
assert.equal(vnStamp(at), '2026-09-26 21:51:00 (UTC+07:00)');

// ── 파싱 ──
const p = parseBookingNo('#Booking No: K60926_2151PL');
assert.equal(p.core, 'K60926_2151PL');
assert.equal(p.marketer, 'K');
assert.equal(p.estimator, 'P');
assert.equal(p.confirmer, 'L');
assert.equal(p.month, 9);
assert.equal(p.day, 26);
assert.equal(p.hour, 21);
assert.equal(p.minute, 51);
assert.equal(parseBookingNo('#Booking No: K60926_2151').estimator, '');
assert.equal(parseBookingNo('#Booking No: K60926_2151').confirmer, '');
assert.equal(parseBookingNo('#Booking No: P60925_2201A').confirmer, '');   // v3.0: 뒤 한 글자는 견적인 자리
assert.equal(parseBookingNo('#Booking No: P60925_2201A').estimator, 'A');
// 레거시 v2 형식도 계속 인식 (과거 이력 조회)
assert.equal(parseBookingNo('#Booking No: BT60918-1634').core, 'BT60918-1634');
assert.equal(parseBookingNo('없는번호'), null);

// ── 확정 승격: 발번 시각은 유지하고 확정인만 붙인다 ──
assert.equal(promoteToConfirmed('#Booking No: K60926_2151P', 'L'), '#Booking No: K60926_2151PL');
assert.equal(promoteToConfirmed('#Booking No: K60926_2151PL', 'N'), '#Booking No: K60926_2151PN');

// ── v1 마이그레이션 ──
assert.equal(
  migrateServiceId('*Service ID: 0918_1634 PA', '2026-09-18T09:34:00Z'),
  '#Booking No: P60918_1634A',
);
// 연도 끝자리: 2029 → '9'
assert.equal(makeBookingNo({ at: new Date(Date.UTC(2029, 0, 2, 1, 5)), marketer: 'K', withPrefix: false }).core, 'K90102_0805');

console.log('✓ bookingNo: 27 assertions passed');
