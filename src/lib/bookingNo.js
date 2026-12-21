// ═══════════════════════════════════════════════════════════════════════════
//  v2/src/lib/bookingNo.js   —  NEW VERSION 2.0
//  #Booking No 생성기.  프론트(index.html / React)와 백엔드(Pages Functions)가
//  같은 파일을 쓴다 — 두 곳이 다른 시각을 쓰면 이력 매칭이 깨지기 때문.
//
//  v1 :  "*Service ID: 0918_1634 BT"      (KST · UTC+9, 이니셜이 뒤)
//  v2 :  "#Booking No: BT60918-1634"      (VN  · UTC+7, 문자가 앞)
//  v3 :  "#Booking No: P60925_2201A"     (앞=견적인 / 뒤=확정인)
//  v3.1: "#Booking No: K60926_2151PL"    (앞=마케터 / 뒤=견적인+확정인)
//
//  v3.1 생성 규칙 = [마케터] + [연도 끝자리] + [MMDD] + '_' + [HHmm] + [견적인?] + [확정인?]
//                  └ 2026년 → '6', 09/26 → '0926', 21:51 → '2151', 견적인 P · 확정인 L → 'PL'
//                  아직 고르지 않은 담당자는 자리표시 없이 생략한다('K60926_2151').
//  화면의 진행 순서도 같다: 마케터 → ⏱ Time Stamp → 견적인 → 확정인.
//  마케터가 없는 서버 자동발번 등 예외 경로에서는 stage 표식('B'/'T')을 앞 글자로 쓴다.
//  파서(parseBookingNo)는 v3 · v2 · v1 세 형식을 모두 인식하므로 과거 이력은 그대로 조회된다.
// ═══════════════════════════════════════════════════════════════════════════

/** 베트남 표준시. 연중 서머타임이 없어 고정 +7 로 안전하다. */
export const VN_OFFSET_MINUTES = 7 * 60;
export const VN_TIME_ZONE = 'Asia/Ho_Chi_Minh';

/**
 * UTC Date → 베트남 로컬 벽시계 값. Date 객체를 +7h 시프트한 뒤 getUTC* 로 읽는
 * 방식은 실행 기기의 타임존과 무관하게 항상 같은 결과를 준다(v1 의 _kstNow 와 동일 기법).
 */
export function vnParts(date = new Date()) {
  const t = new Date(date.getTime() + VN_OFFSET_MINUTES * 60 * 1000);
  return {
    year:   t.getUTCFullYear(),
    month:  t.getUTCMonth() + 1,
    day:    t.getUTCDate(),
    hour:   t.getUTCHours(),
    minute: t.getUTCMinutes(),
    second: t.getUTCSeconds(),
  };
}

const p2 = (n) => String(n).padStart(2, '0');

/** 'YYYY-MM-DD HH:mm:ss (UTC+07:00)' — 감사 컬럼 issued_at_vn 에 그대로 저장 */
export function vnStamp(date = new Date()) {
  const v = vnParts(date);
  return `${v.year}-${p2(v.month)}-${p2(v.day)} ${p2(v.hour)}:${p2(v.minute)}:${p2(v.second)} (UTC+07:00)`;
}

/** 'YYYYMMDD' 베트남 기준 — 이력 저장 키(날짜 버킷)용 */
export const vnDateKey = (date = new Date()) => {
  const v = vnParts(date);
  return `${v.year}${p2(v.month)}${p2(v.day)}`;
};

export const BOOKING_NO_PREFIX = '#Booking No: ';
export const STAGE = Object.freeze({ QUOTED: 'B', CONFIRMED: 'T' });

// ═══════════════════════════════════════════════════════════════════════════
//  v3.0 (2026-09-26 요청) — 표기 규칙 변경
//    v2 : '#Booking No: BT60918-1634'
//    v3 : '#Booking No: P60925_2201A'
//          P    = 견적인(Estimator) 이니셜  ← 앞
//          6    = 연도 끝자리 (2026)
//          0925 = 월일 (베트남 시각)
//          2201 = 시분 (베트남 시각)
//          A    = 확정인(Confirmer) 이니셜  ← 뒤. 아직 지정 전이면 붙이지 않는다
//                 (= '#Booking No: P60925_2201')
//  파서는 v3 · v2 · v1 세 형식을 모두 인식한다 — 과거 이력이 깨지면 안 되기 때문.
// ═══════════════════════════════════════════════════════════════════════════

/**
 * @param {object}  opt
 * @param {'B'|'T'} opt.stage        'B' 견적 / 'T' 확정. 기본 'B' (마케터 이니셜이 없을 때만 쓰인다)
 * @param {Date}    opt.at           기준 시각(UTC). 기본 now
 * @param {string}  opt.marketer     마케터 이니셜 1글자 (앞)
 * @param {string}  opt.estimator    견적인 이니셜 1글자 (뒤)
 * @param {string}  opt.confirmer    확정인 이니셜 1글자 (뒤)
 * @param {string}  opt.front        opt.marketer 의 예전 이름 (v3.0 호환)
 * @param {string}  opt.back         opt.confirmer 의 예전 이름 (v3.0 호환)
 * @param {string}  opt.letters      'KPL' 처럼 한 번에 줄 때 (마케터+견적인+확정인 순서)
 * @param {boolean} opt.withPrefix   '#Booking No: ' 접두 포함. 기본 true
 * @returns {{bookingNo:string, core:string, stage:string, marketer:string, estimator:string, confirmer:string, issuedAtVn:string, issuedAtUtc:string}}
 */
export function makeBookingNo(opt = {}) {
  const {
    stage = STAGE.QUOTED,
    at = new Date(),
    letters = null,
    withPrefix = true,
  } = opt;

  const v = vnParts(at);
  const clean = (x) => String(x || '').toUpperCase().replace(/[^A-Z]/g, '').slice(0, 1);

  let marketer = clean(opt.marketer !== undefined ? opt.marketer : opt.front);
  let estimator = clean(opt.estimator);
  let confirmer = clean(opt.confirmer !== undefined ? opt.confirmer : opt.back);
  if (!marketer && letters) {
    const ls = String(letters).toUpperCase().replace(/[^A-Z]/g, '');
    marketer = ls.slice(0, 1);
    if (!estimator) estimator = ls.slice(1, 2);
    if (!confirmer) confirmer = ls.slice(2, 3);
  }
  if (!marketer) marketer = stage === STAGE.CONFIRMED ? 'T' : 'B';

  const yearDigit = String(v.year % 10);          // 2026 → '6'
  const core = `${marketer}${yearDigit}${p2(v.month)}${p2(v.day)}_${p2(v.hour)}${p2(v.minute)}${estimator}${confirmer}`;

  return {
    bookingNo: withPrefix ? BOOKING_NO_PREFIX + core : core,
    core,
    stage: confirmer ? 'T' : 'B',   // 확정인이 찍혔으면 확정 단계
    marketer,
    estimator,
    confirmer,
    // v3.0 이름 호환
    front: marketer,
    back: confirmer,
    issuedAtVn: vnStamp(at),
    issuedAtUtc: at.toISOString(),
  };
}

/** v3.1 'K60926_2151PL' · v3.0 'P60925_2201A' · v2 'BT60918-1634' 를 모두 인식 */
export const BOOKING_NO_RE = /([A-Z+])(\d)(\d{2})(\d{2})_(\d{4})([A-Z]{0,2})|([A-Z+]{1,2})(\d)(\d{2})(\d{2})-(\d{4})/;

export function parseBookingNo(text) {
  const src = String(text || '');
  // v3.4: 마케터를 고르지 않고(+) 발번한 번호('+60928_0941')도 그대로 인식한다.
  const m3 = src.match(/([A-Z+])(\d)(\d{2})(\d{2})_(\d{4})([A-Z]{0,2})/);
  if (m3) {
    const [, marketer, yearDigit, mm, dd, hhmm, tail] = m3;
    const estimator = (tail || '').slice(0, 1);
    const confirmer = (tail || '').slice(1, 2);
    return {
      core: `${marketer}${yearDigit}${mm}${dd}_${hhmm}${tail || ''}`,
      letters: marketer + (tail || ''),
      marketer,
      estimator,
      confirmer,
      // v3.0 이름 호환
      front: marketer,
      back: confirmer,
      stage: confirmer ? 'T' : 'B',
      yearDigit,
      month: Number(mm),
      day: Number(dd),
      hour: Number(hhmm.slice(0, 2)),
      minute: Number(hhmm.slice(2)),
    };
  }
  // ── 레거시(v2) 형식 ──
  const m2 = src.match(/([A-Z+]{1,2})(\d)(\d{2})(\d{2})-(\d{4})/);
  if (!m2) return null;
  const [, head, yearDigit, mm, dd, hhmm] = m2;
  return {
    core: `${head}${yearDigit}${mm}${dd}-${hhmm}`,
    letters: head,
    marketer: head[0],
    estimator: '',
    confirmer: head.length > 1 ? head[1] : '',
    front: head[0],
    back: head.length > 1 ? head[1] : '',
    stage: head.includes('T') && !head.includes('B') ? 'T' : head === 'BT' ? 'B' : head[0],
    yearDigit,
    month: Number(mm),
    day: Number(dd),
    hour: Number(hhmm.slice(0, 2)),
    minute: Number(hhmm.slice(2)),
  };
}

/**
 * 견적 → 확정 승격. 발번 시각은 유지하고 확정인 이니셜만 덧붙인다.
 * 시각을 다시 찍으면 "같은 건 = 같은 번호" 규칙이 깨지므로 절대 재발번하지 않는다.
 * @param {string} bookingNo
 * @param {string} [confirmerLetter] 확정인 이니셜. 없으면 'T'(확정 표식)를 쓴다.
 */
export function promoteToConfirmed(bookingNo, confirmerLetter) {
  const p = parseBookingNo(bookingNo);
  if (!p) return bookingNo;
  const back = String(confirmerLetter || p.confirmer || 'T').toUpperCase().replace(/[^A-Z]/g, '').slice(0, 1) || 'T';
  return BOOKING_NO_PREFIX +
    `${p.marketer}${p.yearDigit}${p2(p.month)}${p2(p.day)}_${p2(p.hour)}${p2(p.minute)}${p.estimator || ''}${back}`;
}

/**
 * v1 → v3.1 마이그레이션.  '*Service ID: 0918_1634 PA'  →  '#Booking No: P60918_1634A'
 * v1 에는 마케터가 없었으므로 그때의 첫 글자(견적인)를 앞자리에 그대로 두고 두번째 글자를
 * 확정인으로 본다 — 과거 번호의 글자 배치를 바꾸지 않아야 이력 매칭이 유지된다.
 * 연도 끝자리는 v1 ID 에 없으므로 이력 생성연도(createdAt)에서 가져온다.
 */
export function migrateServiceId(v1Text, createdAtIso) {
  const m = String(v1Text || '').match(/(\d{2})(\d{2})_(\d{4})(?:\s+([A-Z+]{1,2}))?/);
  if (!m) return null;
  const [, mm, dd, hhmm, letters] = m;
  const year = createdAtIso ? new Date(createdAtIso).getUTCFullYear() : vnParts().year;
  const ls = String(letters || '').toUpperCase().replace(/[^A-Z]/g, '');
  const front = ls.slice(0, 1) || 'B';
  const back = ls.slice(1, 2);
  return BOOKING_NO_PREFIX + `${front}${year % 10}${mm}${dd}_${hhmm}${back}`;
}
