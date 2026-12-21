/* ═══════════════════════════════════════════════════════════════════════════
 *  v2/patches/v2.0-inject.js   —  NEW VERSION 2.0
 *  기존 index.html 에 v2.0 을 주입하는 런타임 패치.  </body> 직전에서 1회 실행된다.
 *
 *  설계 원칙 — "덮어쓰지 않고 감싼다"
 *   · 원본 함수를 지우지 않는다. 항상 원본을 변수에 보관하고 래핑한다.
 *     (문제가 생기면 AppV2.rollback() 한 줄로 v1 동작으로 되돌아간다)
 *   · 데이터 정의(T, TPL_CONFIG, TPL_LABELS, CAL_IDS)는 배열 인덱스와 키가
 *     저장된 이력의 식별자이므로 순서/키를 절대 바꾸지 않는다. 값만 교체한다.
 *   · 사이드바에서 뺀 GF/RC/GT 는 T 에 그대로 남는다 → 과거 이력 복원 100% 동작.
 *
 *  English: NEW VERSION 2.0 Runtime Patch - Non-destructive wrapping architecture
 * ═══════════════════════════════════════════════════════════════════════════ */
(function () {
  'use strict';

  // 중복 주입 방지
  // English: Prevent duplicate injection
  if (window.AppV2) return;
  var V = { version: '3.2.0', originals: {} };
  window.AppV2 = V;

  function keep(name, fn) { V.originals[name] = fn; }
  var $ = function (id) { return document.getElementById(id); };

  // ═════════════════════════════════════════════════════════════════════════
  //  1. #Booking No — 베트남 표준시(UTC+7) 기준 발번
  //     v1: "*Service ID: 0918_1634 BT"  (KST)
  //     v2: "#Booking No: BT60918-1634"  (VN)
  //     English: Booking number generation based on Vietnam Standard Time (UTC+7)
  // ═════════════════════════════════════════════════════════════════════════
  var VN_OFFSET_MIN = 7 * 60;
  var BOOKING_PREFIX = '#Booking No: ';
  var DUAL_LETTER = true;      // false 로 두면 'B60918-1634' 한 글자 형식

  // ───────────────────────────────────────────────────────────────────────
  //  v3.4 (2026-09-28 요청 2번) — 타임스탬프 시간대
  //  예전에는 무조건 베트남 시간(UTC+7)으로 발번했다. 이제는 화면 우상단 언어 선택이
  //  곧 시간대 선택이다: KR=서울 / EN=호주(시드니, 미국·영국 아님) / VN=호치민 /
  //  CN=상하이 / JP=도쿄. 서머타임(호주)은 IANA 타임존으로 자동 반영된다.
  //  필요하면 V.setBookingTz(langIndex, 'Area/City') 로 언어별 시간대를 바꿔 저장할 수 있다.
  // ───────────────────────────────────────────────────────────────────────
  V.TZ_BY_LANG = ['Asia/Seoul', 'Australia/Sydney', 'Asia/Ho_Chi_Minh', 'Asia/Shanghai', 'Asia/Tokyo'];
  V.BOOKING_TZ_KEY = 'bookingTz';
  V.bookingTzList = function () {
    var saved = V.editLists && V.editLists[V.BOOKING_TZ_KEY];
    var list = (saved && Array.isArray(saved.order) && saved.order.length === 5)
      ? saved.order.slice() : V.TZ_BY_LANG.slice();
    return list;
  };
  V.bookingTz = function () {
    var L = (typeof lang === 'number' && lang >= 0 && lang <= 4) ? lang : 1;
    return V.bookingTzList()[L] || V.TZ_BY_LANG[L];
  };
  V.setBookingTz = function (langIndex, tz) {
    var list = V.bookingTzList();
    if (langIndex < 0 || langIndex > 4 || !tz) return;
    list[langIndex] = tz;
    V.editLists[V.BOOKING_TZ_KEY] = { order: list };
    V.saveEditLists();
  };

  function tzParts(date, tz) {
    var d = date || new Date();
    try {
      var parts = new Intl.DateTimeFormat('en-US', {
        timeZone: tz, hour12: false,
        year: 'numeric', month: '2-digit', day: '2-digit',
        hour: '2-digit', minute: '2-digit', second: '2-digit',
      }).formatToParts(d);
      var o = {};
      parts.forEach(function (x) { o[x.type] = x.value; });
      return {
        year: +o.year, month: +o.month, day: +o.day,
        hour: (+o.hour) % 24, minute: +o.minute, second: +o.second,
      };
    } catch (e) {
      // Intl / 타임존 DB 가 없는 환경에서는 종전 동작(베트남 UTC+7)으로 안전하게 되돌아간다.
      var t = new Date(d.getTime() + VN_OFFSET_MIN * 60000);
      return {
        year: t.getUTCFullYear(), month: t.getUTCMonth() + 1, day: t.getUTCDate(),
        hour: t.getUTCHours(), minute: t.getUTCMinutes(), second: t.getUTCSeconds(),
      };
    }
  }
  function tzOffsetLabel(date, tz) {
    try {
      var parts = new Intl.DateTimeFormat('en-US', { timeZone: tz, timeZoneName: 'longOffset' })
        .formatToParts(date || new Date());
      for (var i = 0; i < parts.length; i++) {
        if (parts[i].type === 'timeZoneName') {
          return parts[i].value.replace('GMT', 'UTC') || 'UTC';
        }
      }
    } catch (e) {}
    return 'UTC+07:00';
  }

  function vnParts(date) { return tzParts(date, V.bookingTz()); }
  function p2(n) { return String(n).padStart(2, '0'); }

  V.tzParts = tzParts;
  V.vnParts = vnParts;
  V.vnDateKey = function (d) { var v = vnParts(d); return '' + v.year + p2(v.month) + p2(v.day); };
  V.vnStamp = function (d) {
    var v = vnParts(d);
    return v.year + '-' + p2(v.month) + '-' + p2(v.day) + ' ' +
           p2(v.hour) + ':' + p2(v.minute) + ':' + p2(v.second) +
           ' (' + tzOffsetLabel(d, V.bookingTz()) + ')';
  };

  /**
   * v3.1 (2026-09-27 요청) — #Booking No 에 마케터 추가
   *   v3.0: '#Booking No: P60926_2151L'   (P 견적인 · L 확정인)
   *   v3.1: '#Booking No: K60926_2151PL'  (K 마케터 · P 견적인 · L 확정인)
   *          K    = 마케터(Marketer) 이니셜  ← 앞
   *          6    = 연도 끝자리(2026) · 0926 = 월일 · 2151 = 시분 (베트남 시각)
   *          P    = 견적인(Estimator) · L = 확정인(Confirmer)  ← 뒤, 고른 만큼만 붙는다
   *   화면 순서도 같다: 마케터 → ⏱ Time Stamp → 견적인 → 확정인.
   *   아직 아무도 안 골랐으면 '#Booking No: K60926_2151'.
   * English: Booking No = [marketer][yearDigit][MMDD]_[HHmm][estimator?][confirmer?]
   */
  V.makeBookingNo = function (dateObj, letters) {
    var v = vnParts(dateObj);
    var lb = (letters && typeof letters === 'object') ? letters : V.splitLetters(letters);
    var front = lb.front || 'B';
    var tail = (lb.mid || '') + (lb.back || '');
    return BOOKING_PREFIX + front + (v.year % 10) + p2(v.month) + p2(v.day) +
           '_' + p2(v.hour) + p2(v.minute) + tail;
  };

  /** 'KPL' / 'K' 같은 문자열을 {front, mid, back} 으로 분해 — 이력 복원 등 예외 경로용 */
  V.splitLetters = function (letters) {
    var s = (letters || '').toString().toUpperCase().replace(/\+/g, '');
    return { front: s.charAt(0) || 'B', mid: s.charAt(1) || '', back: s.charAt(2) || '' };
  };

  // ══════════════════════════════════════════════════════════════════════
  //  문자 블록 = [마케터][견적인][확정인]
  //  · 마케터는 타임스탬프를 찍기 전에 고르게 되어 있다(_syncTsBtn 이 버튼을 잠금) —
  //    그래도 이력 복원 등 예외 경로를 위해 비어 있으면 'B' 로 둬서 파서가 깨지지 않게 한다.
  //  · 견적인/확정인은 아직 안 골랐으면 자리표시 문자를 넣지 않고 아예 비워 둔다.
  // ══════════════════════════════════════════════════════════════════════
  V.letterBlock = function () {
    var one = function (v) { return (typeof v === 'string' && v && v !== '+') ? v.toUpperCase() : ''; };
    var mark = one(typeof _markL !== 'undefined' ? _markL : '');
    var front = one(typeof _frontL !== 'undefined' ? _frontL : '');
    var back = one(typeof _backL !== 'undefined' ? _backL : '');

    // v3.4 요청 1번: 마케터를 고르지 않고(+) 바로 타임스탬프로 넘어갈 수 있다.
    // 그 경우 앞자리는 'B' 같은 임의 글자가 아니라 "+" 로 비워 둔 채 발번하고,
    // 나중에 마케터를 고르면 selectPersonLetter 래퍼가 그 자리만 글자로 바꾼다.
    return { front: mark || '+', mid: front, back: back };
  };

  // ★ 원본 _makeServiceId 를 교체한다. 나머지 발번 흐름(regenServiceId /
  //   setServiceIdNow / _syncTsBtn / 잠금)은 그대로 살아 있고 문자열만 새 형식이 된다.
  // English: Replace _makeServiceId with makeBookingNo while preserving locking & sync
  if (typeof window._makeServiceId === 'function') keep('_makeServiceId', window._makeServiceId);
  window._makeServiceId = function (dateObj) {
    // v3.1: 마케터가 앞, 견적인+확정인이 뒤 — 기존 피커 기능은 그대로 유지한다.
    var letters = V.letterBlock();
    return V.makeBookingNo(dateObj || new Date(), letters);
  };

  // 이니셜을 고른/지운 뒤 ID 문자열을 갱신하던 v1 로직은 "끝 두 글자 치환"이라
  // 새 형식에서는 앞 두 글자를 바꿔야 한다. 두 함수만 감싸서 재발번한다.
  // English: Wrap person suffix selection to replace prefix letters in new Booking No format
  ['selectPersonLetter', 'clearPersonSuffix'].forEach(function (name) {
    if (typeof window[name] !== 'function') return;
    keep(name, window[name]);
    window[name] = function (letter) {
      var el = $('taskId');
      var had = el && V.RE_BOOKING.test(el.textContent || '');
      V.originals[name].apply(this, arguments);
      if (had && el) {
        // 발번 시각은 유지하고 문자 블록만 교체 (재발번 금지 — 이력 매칭이 깨진다)
        var m = (el.textContent || '').match(V.RE_BOOKING);
        // 발번 후 견적인/확정인을 바꿔도 같은 규칙을 쓴다.
        // 확정인만 지우면 'TN' → 'TO' 로 바뀜다(발번 시각은 그대로 유지).
        var letters = V.letterBlock() || { front: '+', mid: '', back: '' };
        if (m) {
          // 발번 시각(연도끝자리+MMDD_HHmm)은 유지하고 앞/뒤 이니셜만 교체한다.
          var core = m[0].match(/(\d)(\d{4})_(\d{4})/);
          var tailLetters = (letters.mid || '') + (letters.back || '');
          if (core) {
            el.textContent = BOOKING_PREFIX + letters.front + core[1] + core[2] + '_' + core[3] + tailLetters;
          } else {
            var tail = m[0].replace(/^[A-Z+]{1,2}/, '');
            el.textContent = BOOKING_PREFIX + letters.front + tail + tailLetters;
          }
          if (typeof updatePreview === 'function') updatePreview();
        }
      } else if (el && /\+/.test(el.textContent || '')) {
        // 아직 발번 전(플레이스홀더) — v1 의 "끝 두 글자 치환" 로직이 '++++++_++++ P+' 처럼
        // 꼬리를 붙여놓으므로 깨끗한 플레이스홀더로 되돌린다.
        el.textContent = BOOKING_PREFIX + '++++++_++++';
      }
    };
  });

  V.RE_BOOKING = /[A-Z+]\d{5}_\d{4}[A-Z]{0,2}|[A-Z+]{1,2}\d{5}-\d{4}|\d{4}_\d{4}/;

  // 로그인 전 표시되는 플레이스홀더 문구도 새 형식으로
  // English: Update initial placeholder text before login
  document.addEventListener('DOMContentLoaded', function () {
    var el = $('taskId');
    if (el && /Service ID/.test(el.textContent || '')) {
      el.textContent = BOOKING_PREFIX + '++++++_++++';
    }
  });

  // ═════════════════════════════════════════════════════════════════════════
  //  2. 좌측 사이드바 — 1.공항 / 2.차량투어 / 3.택시 / 4.정기투어
  //     (8.골프 · 9.렌트카 제거,  10.시드니공항+동부 → 4.정기투어 로 개명)
  //     English: Sidebar Redesign — 4 Card Groups, Pill Badges (1-A~4-B),
  //     Standardized 230px width, and independent multi-group toggling
  // ═════════════════════════════════════════════════════════════════════════
  V.NAV = [
    {
      id: 'airport', no: '1', icon: '✈️', title: 'Airport',
      label: ['공항', 'Airport', 'Sân bay', '机场', '空港'],
      children: [
        { id: '1-A', svc: 'AP', badge: '1-A', icon: '🛬',
          label: ['픽업', 'Pickup', 'Đón (SB→KS)', '接机', '送迎'],
          color: '#1d6bf3', border: '#3b82f6', bg: '#eff6ff' },
        { id: '1-B', svc: 'AS', badge: '1-B', icon: '🛫',
          label: ['샌딩', 'Drop-off', 'Tiễn (KS→SB)', '送机', '送迎'],
          color: '#0891b2', border: '#06b6d4', bg: '#ecfeff' },
      ]
    },
    {
      id: 'cartour', no: '2', icon: '🚗', title: 'Car Tour',
      label: ['차량투어', 'Car Tour', 'Tour xe', '包车游览', '車両ツアー'],
      children: [
        { id: '2-A', svc: 'TT', badge: '2-A', icon: '🏨',
          label: ['숙소', 'Accommodation', 'Khách sạn', '酒店', '宿泊先'],
          color: '#16a34a', border: '#22c55e', bg: '#f0fdf4' },
        { id: '2-B', svc: 'SP', badge: '2-B', icon: '✈️🏨',
          label: ['공항 ➔ 숙소', 'Airport ➔ Accommodation', 'Sân bay ➔ Khách sạn', '机场 ➔ 酒店', '空港 ➔ 宿'],
          color: '#4338ca', border: '#6366f1', bg: '#eef2ff' },
        { id: '2-C', svc: 'SPR', badge: '2-C', icon: '🏨✈️',
          label: ['숙소 ➔ 공항', 'Accommodation ➔ Airport', 'Khách sạn ➔ Sân bay', '酒店 ➔ 机场', '宿 ➔ 空港'],
          color: '#9333ea', border: '#c026d3', bg: '#faf5ff' },
      ]
    },
    {
      id: 'taxi', no: '3', icon: '🚕', title: 'Taxi',
      label: ['택시', 'Taxi', 'Taxi', '出租车', 'タクシー'],
      children: [
        { id: '3-A', svc: 'TX', badge: '3-A', icon: '➡️',
          label: ['편도', 'One-way', 'Một chiều', '单程', '片道'],
          color: '#ea580c', border: '#f97316', bg: '#fff7ed' },
        { id: '3-B', svc: 'RT', badge: '3-B', icon: '🔁',
          label: ['왕복', 'Round-trip', 'Khứ hồi', '往返', '往復'],
          color: '#dc2626', border: '#ef4444', bg: '#fef2f2' },
      ]
    },
    {
      id: 'scheduled', no: '4', icon: '🗓️', title: 'Schedule Tour',
      label: ['정기투어', 'Schedule Tour', 'Tour định kỳ', '定期游览', '定期ツアー'],
      children: [
        { id: '4-A', svc: 'AE', badge: '4-A', icon: '🗓️',
          label: ['정기투어', 'Schedule Tour', 'Tour định kỳ', '定期游览', '定期ツアー'],
          color: '#334155', border: '#cbd5e1', bg: '#ffffff' },
        { id: '4-B', svc: 'AE', badge: '4-B', icon: '🗺️',
          label: ['시드니 · 포트스티븐스\n템플릿', 'Sydney · Port Stephens\nTemplate', 'Mẫu Sydney · Port Stephens', '悉尼·史蒂芬斯港模板', 'シドニー・ポートスティーブンス'],
          color: '#334155', border: '#cbd5e1', bg: '#ffffff' },
      ]
    },
  ];

  // Reverse index: Service Code -> { group, sub }
  V.SVC_TO_NAV = {};
  V.NAV.forEach(function (g) {
    g.children.forEach(function (c) {
      if (!V.SVC_TO_NAV[c.svc]) {
        V.SVC_TO_NAV[c.svc] = { group: g.id, sub: c.id };
      }
    });
  });

  // English: Independent collapse state for each group (allows multiple groups to remain open simultaneously)
  V.collapsedGroups = {};
  V.activeNavSub = null;

  // English: Hidden built-in groups/items (soft-delete). Kept OUT of V.NAV mutation and
  // OUT of V.SVC_TO_NAV rebuilds so old booking history still resolves its group/sub —
  // buildGrid() simply skips rendering anything listed here. Custom (isCustom) groups/items
  // keep using the older hard-delete path (removeCustomGroup/removeCustomSidebarItem) since
  // they were never referenced by V.SVC_TO_NAV history in the first place.
  V.hiddenNav = { groups: [], items: [] };
  V.loadHiddenNav = function () {
    try {
      var saved = JSON.parse(localStorage.getItem('app_v2_hidden_nav') || '{}');
      V.hiddenNav = { groups: saved.groups || [], items: saved.items || [] };
    } catch (e) { V.hiddenNav = { groups: [], items: [] }; }
  };
  V.saveHiddenNav = function () {
    try { localStorage.setItem('app_v2_hidden_nav', JSON.stringify(V.hiddenNav)); } catch (e) {}
    if (V.markCustomizationDirty && !V._applyingRemoteCustomizations) V.markCustomizationDirty();
  };

  // English: Sidebar "edit mode" — the (+)/(−) controls for a service group's sidebar
  // items AND that group's services' booking-detail checklist fields/sections stay hidden
  // by default and only appear once the admin clicks THAT group's pencil toggle. Scoped
  // per group (keyed by group id) so turning on editing for e.g. Airport never exposes
  // edit controls on Car Tour, Taxi, or Schedule Tour. Session-only (not persisted).
  V.sidebarEditMode = {};
  V.toggleSidebarEditMode = function (groupId) {
    if (!V.isMasterAdmin || !V.isMasterAdmin()) return;
    if (!groupId) return;
    var wasOn = !!V.sidebarEditMode[groupId];
    V.sidebarEditMode[groupId] = !wasOn;
    if (V.buildGrid) V.buildGrid();
    if (V.decorateChecklistFields) V.decorateChecklistFields();
    if (V.initTplBtnBar) V.initTplBtnBar();
    // "Done editing" (turning the pencil off) is when the admin considers this
    // group's changes finished — auto-save right here instead of relying on them
    // to separately notice and click the floating "Save Layout" button.
    if (wasOn && V._layoutDirty && typeof V.saveLayout === 'function') V.saveLayout();
  };
  // English: Resolve which sidebar NAV group a given svc code currently belongs to —
  // shared by canEditSvc() and the per-group scoping of the Messenger/Payment-Status
  // option lists below. Resolves from whichever sidebar item is actually selected
  // first — svc codes like 'TX' can be reused by more than one group (e.g. a custom
  // group's own Taxi item built from the "Taxi (one-way)" template), and
  // V.SVC_TO_NAV only remembers the FIRST group that ever registered a given code.
  // Resolving purely from svc would treat every group sharing that code as one and
  // the same. Falls back to the SVC_TO_NAV singleton only when there's no matching
  // active selection.
  V.resolveNavGroupId = function (svc) {
    var groupId = null;
    if (V.activeNavSub && V.NAV) {
      V.NAV.some(function (g) {
        var hit = (g.children || []).some(function (c) { return c.id === V.activeNavSub; });
        if (hit) groupId = g.id;
        return hit;
      });
    }
    if (!groupId) {
      groupId = (V.SVC_TO_NAV && svc && V.SVC_TO_NAV[svc]) ? V.SVC_TO_NAV[svc].group : null;
    }
    return groupId;
  };
  // English: Shared "is this service's group currently in edit mode" check — used by
  // decorateChecklistFields, the Driver/Guest template button bar, and the Messenger /
  // Payment Status option-list editors, so they all follow the exact same per-group
  // toggle as the sidebar instead of each re-deriving their own admin check.
  V.canEditSvc = function (svc) {
    if (!V.isMasterAdmin || !V.isMasterAdmin()) return false;
    var groupId = V.resolveNavGroupId(svc);
    return !!(groupId && V.sidebarEditMode[groupId]);
  };

  // \u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550
  //  Admin-renamed text in the selected language.
  //  Renames (field labels, section titles, sidebar buttons, dropdown options,
  //  template tabs, role terms) used to be saved as one string that every
  //  language showed \u2014 e.g. "H\u1ECD T\u00EAn" typed in Vietnamese appeared on the Korean
  //  screen. They are now stored per language ([ko, en, vi, zh, ja]; only the
  //  language the admin typed in is filled). V.lt() picks the selected
  //  language's text; a missing language is machine-translated from the typed
  //  text (cached in localStorage), and until that arrives the built-in label
  //  of the selected language is shown, never another language.
  //  Old single-string renames go through the same path.
  // \u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550
  V.LANG_CODES = ['ko', 'en', 'vi', 'zh-CN', 'ja'];
  V.curLang = function () { return (typeof lang === 'number' && lang >= 0 && lang <= 4) ? lang : 1; };
  var RE_HANGUL = /[\uAC00-\uD7AF\u3130-\u318F]/;
  var RE_KANA = /[\u3040-\u30FF]/;
  var RE_HAN = /[\u4E00-\u9FFF]/;
  var RE_VI = /[\u0103\u00E2\u0111\u00EA\u00F4\u01A1\u01B0\u0102\u00C2\u0110\u00CA\u00D4\u01A0\u01AF\u1EA0-\u1EF9]|[\u00E0\u00E1\u00E8\u00E9\u00EC\u00ED\u00F2\u00F3\u00F9\u00FA\u00FD\u00E3\u00F5\u0129\u0169]/;
  /** 0 ko \u00B7 1 en \u00B7 2 vi \u00B7 3 zh \u00B7 4 ja \u00B7 -1 language-neutral (codes, numbers, symbols) */
  V.detectLang = function (s) {
    s = String(s == null ? '' : s);
    if (RE_HANGUL.test(s)) return 0;
    if (RE_KANA.test(s)) return 4;
    if (RE_HAN.test(s)) return 3;
    if (RE_VI.test(s)) return 2;
    var letters = s.replace(/[^A-Za-z]/g, '');
    if (letters.length < 2) return -1;
    if (letters.length <= 6 && !/[a-z]{2}/.test(s)) return -1;   // JPY, VND, TT1, A/B \u2026
    return 1;
  };
  function uniqText(arr) {
    var out = [];
    (arr || []).forEach(function (v) { if (v && typeof v === 'string' && out.indexOf(v) === -1) out.push(v); });
    return out;
  }
  // Platform / brand names shown as-is in every language.
  V.KEEP_AS_IS = ['스스S', '스스T', '스스R', '시드톡', '번개톡', '에이톡'];
  /** True when an array holds real per-language text (not one string copied into every slot). */
  V.isPerLang = function (v) { return Array.isArray(v) && uniqText(v).length > 1; };

  V.TR_CACHE_KEY = 'app_v2_tr_cache';
  V._tr = (function () { try { return JSON.parse(localStorage.getItem(V.TR_CACHE_KEY) || '{}') || {}; } catch (e) { return {}; } })();
  V._trState = {};   // key -> 'queued' | 'failed'
  V._trQueue = [];
  V._trActive = 0;
  var trKey = function (text, L) { return L + '|' + text; };
  var saveTrCache = function () {
    try {
      var keys = Object.keys(V._tr);
      if (keys.length > 3000) keys.slice(0, keys.length - 3000).forEach(function (k) { delete V._tr[k]; });
      localStorage.setItem(V.TR_CACHE_KEY, JSON.stringify(V._tr));
    } catch (e) {}
  };
  V._trPump = function () {
    while (V._trActive < 3 && V._trQueue.length) {
      (function (job) {
        V._trActive++;
        var text = job[0], L = job[1], k = trKey(text, L);
        var url = 'https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=' +
          encodeURIComponent(V.LANG_CODES[L] || 'en') + '&dt=t&q=' + encodeURIComponent(text);
        fetch(url).then(function (r) { if (!r.ok) throw new Error('http ' + r.status); return r.json(); })
          .then(function (d) {
            var out = (d && d[0] || []).map(function (c) { return c && c[0] ? c[0] : ''; }).join('').trim();
            if (!out) throw new Error('empty');
            V._tr[k] = out;
            delete V._trState[k];
            saveTrCache();
            V.scheduleRelocalize();
          })
          .catch(function () { V._trState[k] = 'failed'; })
          .then(function () { V._trActive--; V._trPump(); });
      })(V._trQueue.shift());
    }
  };
  /** Cached translation of text into language L, or null (and a request is queued). */
  V.trGet = function (text, L, noFetch) {
    var k = trKey(text, L);
    if (V._tr[k] != null) return V._tr[k];
    if (!noFetch && !V._trState[k]) { V._trState[k] = 'queued'; V._trQueue.push([text, L]); V._trPump(); }
    return null;
  };

  /**
   * Text of an admin-customisable label in language L (default: selected language).
   * val: string (old single rename) | [ko,en,vi,zh,ja] | null.  fallback: built-in [5] or string.
   */
  V.lt = function (val, L, fallback) {
    if (typeof L !== 'number' || L < 0 || L > 4) L = V.curLang();
    var fb = Array.isArray(fallback) ? (fallback[L] || '') : (fallback || '');
    var src;
    if (Array.isArray(val)) {
      if (V.isPerLang(val)) {
        if (val[L]) return val[L];
        src = val[1] || val[0] || uniqText(val)[0];
      } else {
        src = uniqText(val)[0];
      }
    } else if (val != null && val !== '') {
      src = String(val);
    }
    if (!src) return fb;
    if (V.KEEP_AS_IS.indexOf(src) !== -1) return src;
    var d = V.detectLang(src);
    if (d === -1 || d === L) return src;
    var tr = V.trGet(src, L, L !== V.curLang());
    if (tr) return tr;
    return fb || src;
  };
  /** All five languages of a label, for code that keeps [ko,en,vi,zh,ja] arrays (T[svc].fields \u2026). */
  V.lt5 = function (val, fallback) {
    return [0, 1, 2, 3, 4].map(function (L) { return V.lt(val, L, fallback); });
  };
  /**
   * New stored value after an admin typed `text` while language L is selected.
   * Other languages keep only text an admin typed for them earlier; empty ones are
   * translated automatically from what was typed.
   */
  V.mlSet = function (prev, L, text) {
    if (typeof L !== 'number' || L < 0 || L > 4) L = V.curLang();
    var arr = ['', '', '', '', ''];
    if (V.isPerLang(prev)) prev.forEach(function (v, i) { if (i < 5 && v) arr[i] = v; });
    else if (Array.isArray(prev) || typeof prev === 'string') {
      var one = Array.isArray(prev) ? uniqText(prev)[0] : prev;
      var dl = V.detectLang(one);
      if (one && dl >= 0 && dl !== L && dl <= 4) arr[dl] = one;   // keep an old rename only in its own language
    }
    arr[L] = text;
    // Warm the cache for the three main languages so switching language shows them at once.
    [0, 1, 2].forEach(function (l) { if (!arr[l]) V.trGet(text, l); });
    return arr;
  };

  /** Everything v2 draws itself that must follow a language switch. */
  V.onLangChanged = function () {
    var L = V.curLang();
    try { document.documentElement.lang = V.LANG_CODES[L] || 'en'; } catch (e) {}
    try { V.mountSettingsFab(); } catch (e) {}
    try { V.applyNavLabelOverrides(); } catch (e) {}
    try { if (typeof curSvc !== 'undefined' && curSvc) { V.syncServiceFields(curSvc); if (typeof renderChecklist === 'function') renderChecklist(); } } catch (e) {}
    try { V.initTplBtnBar(); } catch (e) {}
    try { V.refreshRoleUi(); } catch (e) {}
    try { if ($('lv2-settings-overlay')) V.openSettingsPanel(); } catch (e) {}
    try { if (V.dtp && V.dtp.isOpen()) V.dtp.close(); } catch (e) {}
    try { V.relabelDateFields(); } catch (e) {}
    try { V.mdSyncBtn(); } catch (e) {}
    try { if (typeof updatePreview === 'function') updatePreview(); } catch (e) {}
  };

  V._relocTimer = null;
  V.scheduleRelocalize = function () {
    if (V._relocTimer) return;
    V._relocTimer = setTimeout(function () {
      V._relocTimer = null;
      V.relocalize();
    }, 250);
  };
  /** Re-render everything that shows customisable labels (after a translation arrives). */
  V.relocalize = function () {
    var active = document.activeElement;
    if (active && /INPUT|TEXTAREA|SELECT/.test(active.tagName) && active.closest && active.closest('#checklistArea, #fieldsContainer, .lv2-cdd-panel')) {
      V.scheduleRelocalize();   // don't rebuild the form under the cursor
      return;
    }
    try { V.applyNavLabelOverrides(); } catch (e) {}
    try { if (typeof curSvc !== 'undefined' && curSvc) V.syncServiceFields(curSvc); } catch (e) {}
    try { V.buildGrid(); } catch (e) {}
    try { V.initTplBtnBar(); } catch (e) {}
    try { if (typeof curSvc !== 'undefined' && curSvc && typeof renderChecklist === 'function') renderChecklist(); } catch (e) {}
    try { if (V.refreshRoleUi) V.refreshRoleUi(); } catch (e) {}
    try { if (typeof updatePreview === 'function') updatePreview(); } catch (e) {}
  };

  V.dateWeekdays = [
    ['\uC77C', '\uC6D4', '\uD654', '\uC218', '\uBAA9', '\uAE08', '\uD1A0'],
    ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'],
    ['CN', 'Th\u1EE9 Hai', 'Th\u1EE9 Ba', 'Th\u1EE9 T\u01B0', 'Th\u1EE9 N\u0103m', 'Th\u1EE9 S\u00E1u', 'Th\u1EE9 B\u1EA3y'],
    ['\u5468\u65E5', '\u5468\u4E00', '\u5468\u4E8C', '\u5468\u4E09', '\u5468\u56DB', '\u5468\u4E94', '\u5468\u516D'],
    ['\u65E5', '\u6708', '\u706B', '\u6C34', '\u6728', '\u91D1', '\u571F'],
  ];
  V.parseDateText = function (value) {
    var s = String(value || '').trim();
    var m = s.match(/(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/);
    if (m) return { y: +m[1], mo: +m[2], d: +m[3] };
    m = s.match(/(\d{1,2})[/.](\d{1,2})(?:[/.](\d{2,4}))?/);
    if (!m) return null;
    var a = +m[1], b = +m[2], y = m[3] ? +m[3] : new Date().getFullYear();
    if (y < 100) y += 2000;
    if (a > 12 && b <= 12) return { y: y, mo: b, d: a };
    // 19.11.26 (15): 화면의 날짜 형식은 DD/MM/YYYY (요일). 일·월이 모두 12 이하일 때 예전엔 MM/DD 로 읽어
    // "03/11/2025" → 2025-03-11 처럼 날짜가 뒤바뀌었다 (다음 Day 가 전날보다 이른 날짜로 바뀌던 원인).
    // 요일이 붙어 있으면 요일이 맞는 쪽으로, 연도까지 적힌 형식이면 DD/MM 으로 읽는다. 연도 없는 "11/27" 은 그대로 MM/DD.
    if (a <= 12 && b <= 12 && a !== b) {
      var wd = (s.slice(m.index + m[0].length).match(/^\s*\(([^)]+)\)/) || [])[1];
      if (wd) {
        wd = wd.trim().toLowerCase();
        var hit = function (mo, d) {
          var dt = new Date(y, mo - 1, d), k = dt.getDay();
          return V.dateWeekdays.some(function (row) { return String(row[k] || '').toLowerCase() === wd; });
        };
        var dm = hit(b, a), md = hit(a, b);
        if (dm && !md) return { y: y, mo: b, d: a };
        if (md && !dm) return { y: y, mo: a, d: b };
      }
      if (m[3] && m[3].length === 4) return { y: y, mo: b, d: a };
    }
    return { y: y, mo: a, d: b };
  };
  V.isoDate = function (parts) {
    if (!parts) return '';
    return String(parts.y).padStart(4, '0') + '-' + String(parts.mo).padStart(2, '0') + '-' + String(parts.d).padStart(2, '0');
  };
  V.formatDateForLang = function (iso) {
    var p = V.parseDateText(iso);
    if (!p) return iso || '';
    var dt = new Date(p.y, p.mo - 1, p.d);
    if (dt.getFullYear() !== p.y || dt.getMonth() !== p.mo - 1 || dt.getDate() !== p.d) return iso || '';
    var L = (typeof lang === 'number' && lang >= 0 && lang <= 4) ? lang : 1;
    var dow = (V.dateWeekdays[L] || V.dateWeekdays[1])[dt.getDay()];
    return String(p.d).padStart(2, '0') + '/' + String(p.mo).padStart(2, '0') + '/' + String(p.y).padStart(4, '0') + ' (' + dow + ')';
  };
  V.dateTimeTail = function (value) {
    var s = String(value || '').trim();
    var m = s.match(/(?:\d{4}[-/.]\d{1,2}[-/.]\d{1,2}|\d{1,2}[/.]\d{1,2}(?:[/.]\d{2,4})?)(?:\s*\([^)]+\))?\s*(.*)$/);
    return m && m[1] ? ' ' + m[1].trim() : '';
  };
  // ═════════════════════════════════════════════════════════════════════════
  //  Date + time picker in the selected language.
  //  The browser's own <input type="date"> popup always uses the OS language
  //  (Korean on the office PCs) whatever the app language is, and has no time.
  //  V.dtp is drawn by the app: month names, weekdays, buttons and AM/PM follow
  //  the language picked in the header, and hours/minutes are picked by click.
  // ═════════════════════════════════════════════════════════════════════════
  var DTP_TXT = {
    wd: [['일', '월', '화', '수', '목', '금', '토'], ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'],
         ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'], ['日', '一', '二', '三', '四', '五', '六'], ['日', '月', '火', '水', '木', '金', '土']],
    ampm: [['오전', '오후'], ['AM', 'PM'], ['SA', 'CH'], ['上午', '下午'], ['午前', '午後']],
    clear: ['삭제', 'Clear', 'Xóa', '清除', 'クリア'],
    today: ['오늘', 'Today', 'Hôm nay', '今天', '今日'],
    done: ['확인', 'Done', 'Xong', '确定', '完了'],
    noTime: ['시간 없음', 'No time', 'Không giờ', '不设时间', '時間なし'],
    hour: ['시', 'Hour', 'Giờ', '时', '時'],
    min: ['분', 'Min', 'Phút', '分', '分'],
    prev: ['이전 달', 'Previous month', 'Tháng trước', '上个月', '前月'],
    next: ['다음 달', 'Next month', 'Tháng sau', '下个月', '翌月'],
    pick: ['날짜·시간 선택', 'Pick date & time', 'Chọn ngày & giờ', '选择日期和时间', '日付・時間を選択'],
    pickDate: ['날짜 선택', 'Pick date', 'Chọn ngày', '选择日期', '日付を選択'],
    past: ['지난 날짜는 입력할 수 없습니다 — {n}(어제, 시차 고려)부터 입력 가능합니다', 'Past dates can\'t be entered — only {n} (yesterday, for time differences) or later', 'Không thể nhập ngày đã qua — chỉ từ {n} (hôm qua, do chênh lệch múi giờ) trở đi', '不能输入过去的日期 — 仅可输入 {n}（昨天，考虑时差）及之后', '過去の日付は入力できません — {n}（昨日・時差考慮）以降のみ入力できます'],
  };
  /** 18.11.26 (17): 예약 날짜로 고를 수 있는 가장 이른 날 = 어제 (시차 때문에 하루 전날까지 허용) */
  V.minBookDate = function () {
    var n = new Date(); n.setDate(n.getDate() - 1);
    return V.isoDate({ y: n.getFullYear(), mo: n.getMonth() + 1, d: n.getDate() });
  };
  var dtx = function (k) { var L = V.curLang(); return DTP_TXT[k][L] || DTP_TXT[k][1]; };
  V.monthTitle = function (y, m0) {
    var L = V.curLang();
    if (L === 0) return y + '년 ' + (m0 + 1) + '월';
    if (L === 2) return 'Tháng ' + (m0 + 1) + ', ' + y;
    if (L === 3) return y + '年' + (m0 + 1) + '月';
    if (L === 4) return y + '年' + (m0 + 1) + '月';
    try { return new Intl.DateTimeFormat('en', { month: 'long', year: 'numeric' }).format(new Date(y, m0, 1)); }
    catch (e) { return (m0 + 1) + '/' + y; }
  };
  /** "11:00am" / "6:30 PM" / "18:30" in a value → { h:0-23, mi } */
  V.parseTimeText = function (s) {
    var m = String(s || '').match(/(\d{1,2}):(\d{2})\s*(am|pm|AM|PM|오전|오후|SA|CH)?/);
    if (!m) return null;
    var h = +m[1], mi = +m[2], ap = (m[3] || '').toLowerCase();
    if (h > 23 || mi > 59) return null;
    if ((ap === 'pm' || ap === '오후' || ap === 'ch') && h < 12) h += 12;
    if ((ap === 'am' || ap === '오전' || ap === 'sa') && h === 12) h = 0;
    return { h: h, mi: mi };
  };
  // 18.11.26 (12): 시간 선택은 24시간제 목록 (00~23)
  // 19.11.26 (15): 고른 시간은 AM / PM 이 자동으로 붙어 표시된다
  // 18.11.26 (17): 시간 숫자는 시스템 전체 24시간제 + AM/PM (08:00 → 08:00 AM, 03:00 PM → 15:00 PM)
  V.formatTime = function (t) {
    var h = +t.h || 0;
    return String(h).padStart(2, '0') + ':' + String(+t.mi || 0).padStart(2, '0') + (h < 12 ? ' AM' : ' PM');
  };
  /** 시간 칸 값이 "시간 하나"(또는 투어 시작~종료)뿐이면 24시간제 + AM/PM 으로 맞춘 값을, 아니면 null */
  V.normTimeText = function (id, v) {
    var s = String(v || '');
    if (!s.trim()) return null;
    var one = /^\s*\d{1,2}:\d{2}\s*(?:am|pm|AM|PM|Am|Pm|오전|오후|SA|CH|sa|ch)?\s*$/;
    var out = null;
    if (V.TIME_FIELDS.indexOf(id) !== -1) {
      if (one.test(s)) { var t = V.parseTimeText(s); if (t) out = V.formatTime(t); }
    } else if (V.TOUR_TIME_FIELDS && V.TOUR_TIME_FIELDS.indexOf(id) !== -1) {
      var core = s.replace(/\([^)]*\)\s*$/, '').trim();
      var r = V.parseTourRange(core);
      if (r && /^\s*\d{1,2}:\d{2}[^~\-–]*(?:-|~|–|to|부터)\s*\d{1,2}:\d{2}\s*(?:am|pm|AM|PM|오전|오후)?\s*$/.test(core)) out = V.fmtTourRange(r.a, r.b);
    } else if (id === 'pickupDT' || id === 'returnDT') {
      var tail = V.dateTimeTail(s).trim();
      if (tail && one.test(tail)) { var t2 = V.parseTimeText(tail); if (t2) out = s.slice(0, s.lastIndexOf(tail)) + V.formatTime(t2); }
    }
    return out != null && out !== s ? out : null;
  };
  V.normTimeFields = function () {
    var ids = V.TIME_FIELDS.concat(V.TOUR_TIME_FIELDS || [], ['pickupDT', 'returnDT']);
    ids.forEach(function (id) {
      var el = $('f_' + id); if (!el || el === document.activeElement || el.tagName === 'SELECT') return;
      var n = V.normTimeText(id, el.value); if (n != null) el.value = n;
    });
  };

  V.dtp = (function () {
    var pop = null, st = null;
    function css() {
      if ($('lv2-dtp-css')) return;
      var c = document.createElement('style');
      c.id = 'lv2-dtp-css';
      c.textContent =
        '.lv2-dtp{position:fixed;z-index:4000;background:#fff;border:1px solid #cbd5e1;border-radius:10px;box-shadow:0 12px 32px rgba(15,23,42,.25);display:flex;gap:10px;padding:10px;font-family:inherit;color:#0f172a;max-width:calc(100vw - 16px);box-sizing:border-box}' +
        '.lv2-dtp-cal{width:238px;flex:0 0 auto}' +
        '.lv2-dtp-hd{display:flex;align-items:center;justify-content:space-between;margin-bottom:6px}' +
        '.lv2-dtp-ttl{font-size:13px;font-weight:800}' +
        '.lv2-dtp-nav{border:none;background:#f1f5f9;border-radius:6px;width:28px;height:26px;cursor:pointer;font-size:14px;color:#334155}' +
        '.lv2-dtp-nav:hover{background:#e2e8f0}' +
        '.lv2-dtp-grid{display:grid;grid-template-columns:repeat(7,1fr);gap:2px}' +
        '.lv2-dtp-wd{font-size:10px;font-weight:800;color:#64748b;text-align:center;padding:3px 0}' +
        '.lv2-dtp-d{border:none;background:none;border-radius:6px;height:28px;font-size:12px;cursor:pointer;color:#0f172a;font-family:inherit}' +
        '.lv2-dtp-d:hover{background:#eff6ff}' +
        '.lv2-dtp-d.out{color:#cbd5e1}' +
        '.lv2-dtp-d.today{box-shadow:inset 0 0 0 1.5px #93c5fd}' +
        '.lv2-dtp-d.off,.lv2-dtp-d.off:hover{color:#d1d5db;background:none;cursor:not-allowed;text-decoration:line-through}' +
        '.lv2-dtp-d.sel{background:#2563eb;color:#fff;font-weight:800}' +
        '.lv2-dtp-ft{display:flex;justify-content:space-between;margin-top:8px;gap:6px}' +
        '.lv2-dtp-lnk{border:none;background:none;color:#2563eb;font-size:12px;font-weight:700;cursor:pointer;padding:4px 6px;font-family:inherit}' +
        '.lv2-dtp-ok{border:none;background:#2563eb;color:#fff;font-size:12px;font-weight:800;cursor:pointer;padding:5px 12px;border-radius:6px;font-family:inherit}' +
        '.lv2-dtp-time{display:flex;flex-direction:column;border-left:1px solid #e2e8f0;padding-left:10px}' +
        '.lv2-dtp-cols{display:flex;gap:4px;flex:1;min-height:0}' +
        '.lv2-dtp-col{display:flex;flex-direction:column;gap:2px;overflow-y:auto;height:224px;width:46px;scrollbar-width:thin}' +
        '.lv2-dtp-colh{font-size:10px;font-weight:800;color:#64748b;text-align:center;margin-bottom:4px;width:46px}' +
        '.lv2-dtp-t{border:none;background:none;border-radius:6px;min-height:28px;font-size:12px;cursor:pointer;font-family:inherit;color:#0f172a;flex:0 0 auto}' +
        '.lv2-dtp-t:hover{background:#eff6ff}' +
        '.lv2-dtp-t.sel{background:#2563eb;color:#fff;font-weight:800}' +
        '.lv2-dtp-notime{margin-top:6px;border:1px solid #e2e8f0;background:#f8fafc;border-radius:6px;font-size:11px;padding:4px;cursor:pointer;color:#475569;font-family:inherit}' +
        '.lv2-dtp-notime.sel{background:#e2e8f0;font-weight:800}' +
        '.lv2-dtp-btn{flex:0 0 28px;width:28px;height:24px;border:1.5px solid #93c5fd;border-radius:6px;background:#eff6ff;color:#1d4ed8;cursor:pointer;font-size:13px;line-height:1;font-family:inherit;padding:0}' +
        '@media (max-width:520px){.lv2-dtp{flex-direction:column}.lv2-dtp-time{border-left:none;border-top:1px solid #e2e8f0;padding:8px 0 0}.lv2-dtp-col{height:120px}}';
      document.head.appendChild(c);
    }
    function close() {
      if (pop) pop.remove();
      pop = null; st = null;
      document.removeEventListener('mousedown', onDoc, true);
      document.removeEventListener('keydown', onKey, true);
      window.removeEventListener('resize', close);
    }
    function onDoc(e) { if (pop && !pop.contains(e.target) && e.target !== st.anchor) close(); }
    function onKey(e) { if (e.key === 'Escape') { e.preventDefault(); close(); } }
    function emit() {
      if (!st || !st.date) return;
      st.onPick({ iso: V.isoDate(st.date), time: st.withTime ? st.time : null });
    }
    function render() {
      var L = V.curLang();
      var y = st.view.y, m0 = st.view.m0;
      var first = new Date(y, m0, 1).getDay();
      var t = new Date(), tIso = V.isoDate({ y: t.getFullYear(), mo: t.getMonth() + 1, d: t.getDate() });
      var selIso = st.date ? V.isoDate(st.date) : '';
      // 19.11.26 (15): 고를 수 있는 가장 이른 날짜 (여러 날짜: 전날) — 그보다 이른 날은 흐리게, 누를 수 없음
      var minIso = st.min || '';
      var cells = '';
      DTP_TXT.wd[L].forEach(function (w) { cells += '<div class="lv2-dtp-wd">' + w + '</div>'; });
      for (var i = 0; i < 42; i++) {
        var d = new Date(y, m0, 1 - first + i);
        var iso = V.isoDate({ y: d.getFullYear(), mo: d.getMonth() + 1, d: d.getDate() });
        var off = minIso && iso < minIso;
        cells += '<button type="button" class="lv2-dtp-d' + (d.getMonth() !== m0 ? ' out' : '') + (iso === tIso ? ' today' : '') +
          (iso === selIso ? ' sel' : '') + (off ? ' off' : '') + '" data-iso="' + iso + '"' + (off ? ' disabled' : '') + '>' + d.getDate() + '</button>';
      }
      var html = '<div class="lv2-dtp-cal">' +
        '<div class="lv2-dtp-hd"><button type="button" class="lv2-dtp-nav" data-nav="-1" title="' + dtx('prev') + '">‹</button>' +
        '<span class="lv2-dtp-ttl">' + V.monthTitle(y, m0) + '</span>' +
        '<button type="button" class="lv2-dtp-nav" data-nav="1" title="' + dtx('next') + '">›</button></div>' +
        '<div class="lv2-dtp-grid">' + cells + '</div>' +
        '<div class="lv2-dtp-ft"><button type="button" class="lv2-dtp-lnk" data-act="clear">' + dtx('clear') + '</button>' +
        '<button type="button" class="lv2-dtp-lnk" data-act="today">' + dtx('today') + '</button>' +
        '<button type="button" class="lv2-dtp-ok" data-act="done">' + dtx('done') + '</button></div></div>';
      if (st.timeCols) {
        var tm = st.time || { h: 9, mi: 0 };
        var hOn = st.time ? tm.h : -1, miOn = st.time ? tm.mi : -1;
        var hours = '', mins = '';
        for (var h = 0; h < 24; h++) hours += '<button type="button" class="lv2-dtp-t' + (h === hOn ? ' sel' : '') + '" data-h="' + h + '">' + String(h).padStart(2, '0') + '</button>';
        for (var mi = 0; mi < 60; mi++) mins += '<button type="button" class="lv2-dtp-t' + (mi === miOn ? ' sel' : '') + '" data-mi="' + mi + '">' + String(mi).padStart(2, '0') + '</button>';
        html += '<div class="lv2-dtp-time"><div style="display:flex;gap:4px"><div class="lv2-dtp-colh">' + dtx('hour') + '</div><div class="lv2-dtp-colh">' + dtx('min') + '</div></div>' +
          '<div class="lv2-dtp-cols"><div class="lv2-dtp-col" data-col="h">' + hours + '</div><div class="lv2-dtp-col" data-col="mi">' + mins + '</div></div>' +
          (st.timeOptional ? '<button type="button" class="lv2-dtp-notime' + (st.time ? '' : ' sel') + '" data-act="notime">' + dtx('noTime') + '</button>' : '') +
          '</div>';
      }
      pop.innerHTML = html;
      Array.prototype.forEach.call(pop.querySelectorAll('.lv2-dtp-col'), function (col) {
        var sel = col.querySelector('.sel');
        if (sel) col.scrollTop = sel.offsetTop - col.offsetTop - 60;
      });
    }
    function place() {
      var r = st.anchor.getBoundingClientRect();
      var w = pop.offsetWidth, h = pop.offsetHeight;
      var left = Math.min(Math.max(8, r.right - w), window.innerWidth - w - 8);
      var top = r.bottom + 6;
      if (top + h > window.innerHeight - 8) top = Math.max(8, r.top - h - 6);
      pop.style.left = Math.max(8, left) + 'px';
      pop.style.top = top + 'px';
    }
    function onClick(e) {
      var b = e.target.closest('button');
      if (!b || !st) return;
      e.preventDefault();
      if (b.dataset.nav) {
        var m = st.view.m0 + (+b.dataset.nav);
        st.view = { y: st.view.y + Math.floor(m / 12), m0: ((m % 12) + 12) % 12 };
        render(); return;
      }
      if (b.dataset.iso) {
        if (st.min && b.dataset.iso < st.min) return;
        st.date = V.parseDateText(b.dataset.iso);
        emit();
        if (!st.timeCols) { close(); return; }
        render(); return;
      }
      var act = b.dataset.act;
      if (act === 'clear') { st.onClear(); close(); return; }
      if (act === 'today') {
        var t = new Date();
        st.date = { y: t.getFullYear(), mo: t.getMonth() + 1, d: t.getDate() };
        if (st.min && V.isoDate(st.date) < st.min) st.date = V.parseDateText(st.min);
        st.view = { y: st.date.y, m0: st.date.mo - 1 };
        emit();
        if (!st.timeCols) { close(); return; }
        render(); return;
      }
      if (act === 'done') { emit(); close(); return; }
      if (act === 'notime') { st.time = null; st.withTime = false; emit(); render(); return; }
      var tm = st.time ? { h: st.time.h, mi: st.time.mi } : { h: 9, mi: 0 };
      if (b.dataset.h) tm.h = +b.dataset.h;
      if (b.dataset.mi) tm.mi = +b.dataset.mi;
      if (b.dataset.ap) tm.h = (tm.h % 12) + (b.dataset.ap === '1' ? 12 : 0);
      if (b.dataset.h || b.dataset.mi || b.dataset.ap) {
        st.time = tm; st.withTime = true;
        if (!st.date) { var n = new Date(); st.date = { y: n.getFullYear(), mo: n.getMonth() + 1, d: n.getDate() }; }
        emit(); render();
      }
    }
    /**
     * opts: anchor (element to sit under), value { date:{y,mo,d}|null, time:{h,mi}|null },
     *       time: 'none' | 'optional' | 'required', onPick({iso, time}), onClear()
     */
    function open(opts) {
      if (pop && st && st.anchor === opts.anchor) { close(); return; }
      close();
      css();
      var v = opts.value || {};
      var minIso0 = opts.min || '';
      if (opts.noPast) { var yb = V.minBookDate(); if (!minIso0 || yb > minIso0) minIso0 = yb; }
      var minP = minIso0 ? V.parseDateText(minIso0) : null;
      // 지금 값이 가장 이른 날짜보다 앞이면 달력은 그 날짜(전날)가 있는 달부터 연다
      var base = (v.date && !(minP && V.isoDate(v.date) < V.isoDate(minP)) ? v.date : null) || minP || (function () { var n = new Date(); return { y: n.getFullYear(), mo: n.getMonth() + 1, d: n.getDate() }; })();
      st = {
        anchor: opts.anchor, date: v.date || null, time: v.time || null, min: minP ? V.isoDate(minP) : '',
        withTime: !!v.time, timeCols: opts.time && opts.time !== 'none', timeOptional: opts.time === 'optional',
        view: { y: base.y, m0: base.mo - 1 },
        onPick: opts.onPick || function () {}, onClear: opts.onClear || function () {},
      };
      pop = document.createElement('div');
      pop.className = 'lv2-dtp';
      pop.setAttribute('role', 'dialog');
      pop.addEventListener('mousedown', function (e) { e.preventDefault(); });
      pop.addEventListener('click', onClick);
      document.body.appendChild(pop);
      render();
      place();
      document.addEventListener('mousedown', onDoc, true);
      document.addEventListener('keydown', onKey, true);
      window.addEventListener('resize', close);
    }
    return { open: open, close: close, css: css, isOpen: function () { return !!pop; } };
  })();

  // Booking date fields. f_date keeps an optional time; pickup/return date-time fields
  // always carry one. Value format stays "DD/MM/YYYY (weekday) h:mmam" so the preview,
  // AI parser and booking number code read it exactly as before.
  // 18.11.26 (12): 날짜와 시간은 따로 — 날짜 칸(f_date)은 날짜만, 시간은 각 시간 칸의 🕒 로.
  V.DATE_FIELDS = { f_date: 'none', f_pickupDT: 'optional', f_returnDT: 'optional' };
  V.formatDateValue = function (iso, timeText) {
    return V.formatDateForLang(iso) + (timeText ? ' ' + timeText : '');
  };
  V.relabelDateField = function (el) {
    var p = V.parseDateText(el.value);
    if (!p) return false;
    var next = V.formatDateForLang(V.isoDate(p)) + V.dateTimeTail(el.value);
    if (next === el.value) return false;
    el.value = next;
    return true;
  };
  V.installDatePickers = function () {
    V.dtp.css();
    Object.keys(V.DATE_FIELDS).forEach(function (id) {
      var el = $(id);
      if (!el || el.dataset.lv2DatePicker === '1' || el.tagName === 'SELECT') return;
      el.dataset.lv2DatePicker = '1';
      var wrap = el.parentElement;
      if (!wrap) return;
      wrap.style.display = 'flex';
      wrap.style.alignItems = 'center';
      wrap.style.gap = '4px';
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'lv2-dtp-btn';
      if (V.DATE_FIELDS[id] === 'none') btn.dataset.dateOnly = '1';
      btn.title = btn.dataset.dateOnly ? dtx('pickDate') : dtx('pick');
      btn.textContent = '📅';
      var apply = function (r) {
        var tail = V.dateTimeTail(el.value).trim();
        var timeText = r.time ? V.formatTime(r.time) : (r.time === null && tail && V.parseTimeText(tail) ? '' : tail);
        el.value = V.formatDateValue(r.iso, timeText);
        el.classList.remove('missing');
        el.dispatchEvent(new Event('input', { bubbles: true }));
        if (typeof updatePreview === 'function') updatePreview();
      };
      btn.addEventListener('click', function () {
        btn.title = btn.dataset.dateOnly ? dtx('pickDate') : dtx('pick');
        var p = V.parseDateText(el.value);
        var tm = V.parseTimeText(V.dateTimeTail(el.value));
        V.dtp.open({
          anchor: btn, value: { date: p, time: tm }, time: V.DATE_FIELDS[id], noPast: true,
          min: (function () { try { var s2 = V.mdbActive() && V.mdbGet(); return s2 && (id === 'f_date' || id === 'f_pickupDT') ? V.mdbMinDate(s2, s2.cur) : ''; } catch (e) { return ''; } })(),
          onPick: apply,
          onClear: function () {
            el.value = '';
            el.dispatchEvent(new Event('input', { bubbles: true }));
            if (typeof updatePreview === 'function') updatePreview();
          },
        });
      });
      el.addEventListener('blur', function () {
        if (V.relabelDateField(el) && typeof updatePreview === 'function') updatePreview();
      });
      el.style.flex = '1 1 auto';
      el.style.minWidth = '0';
      wrap.appendChild(btn);
    });
    V.installCalDatePicker();
    V.mdInstall();
  };
  /** 18.11.26 (17): 시간 칸을 직접 쓰고 벗어나면 바로 24시간제 + AM/PM 으로 (03:00 PM → 15:00 PM) */
  V.installTimeNorm = function () {
    if (V._timeNormOn) return; V._timeNormOn = true;
    document.addEventListener('focusout', function (e) {
      var t = e.target; if (!t || !t.id || t.id.indexOf('f_') !== 0) return;
      var n = V.normTimeText(t.id.slice(2), t.value); if (n == null) return;
      t.value = n;
      t.dispatchEvent(new Event('input', { bubbles: true }));
      try { if (typeof updatePreview === 'function') updatePreview(); } catch (er) {}
    }, true);
  };
  V.installNoPastDates = function () {
    if (V._noPastOn) return; V._noPastOn = true;
    var isDate = function (t) { return t && (t.id === 'f_date' || t.id === 'f_pickupDT' || t.id === 'f_returnDT'); };
    document.addEventListener('focusin', function (e) { if (isDate(e.target)) e.target._v0 = e.target.value; }, true);
    document.addEventListener('focusout', function (e) {
      var t = e.target; if (!isDate(t)) return;
      var v0 = t._v0;
      setTimeout(function () {
        try {
          if (t.value === v0) return;                      // 손대지 않은 값(이력 복원 등)은 그대로
          var p = V.parseDateText(t.value), mn = V.minBookDate();
          if (!p || V.isoDate(p) >= mn) return;
          t.value = '';
          t.dispatchEvent(new Event('input', { bubbles: true }));
          try { toast(dtx('past').replace('{n}', V.formatDateForLang(mn)), 'warn'); } catch (er) {}
          if (typeof updatePreview === 'function') updatePreview();
        } catch (er) {}
      }, 0);
    }, true);
  };
  /** Weekday inside date values follows the selected language, e.g. "(Thứ Bảy)" → "(토)". */
  V.relabelDateFields = function () {
    var changed = false;
    Object.keys(V.DATE_FIELDS).forEach(function (id) {
      var el = $(id);
      if (el && el.tagName !== 'SELECT' && V.relabelDateField(el)) changed = true;
    });
    var b = document.querySelectorAll('.lv2-dtp-btn');
    Array.prototype.forEach.call(b, function (x) { x.title = x.dataset.dateOnly ? dtx('pickDate') : dtx('pick'); });
    V.syncCalDateProxy();
    return changed;
  };

  // Left calendar panel date (#calDate, a native date input read by viewCalendar()):
  // hidden behind a text box showing the date in the selected language + the same picker.
  V.syncCalDateProxy = function () {
    var src = $('calDate'), proxy = $('lv2-calDate-proxy');
    if (!src || !proxy) return;
    proxy.value = src.value ? V.formatDateForLang(src.value) : '';
    proxy.placeholder = dtx('pickDate');
  };
  V.installCalDatePicker = function () {
    var src = $('calDate');
    if (!src || $('lv2-calDate-proxy')) { V.syncCalDateProxy(); return; }
    var row = document.createElement('div');
    row.style.cssText = 'display:flex;gap:4px;align-items:center';
    var proxy = document.createElement('input');
    proxy.type = 'text';
    proxy.id = 'lv2-calDate-proxy';
    proxy.readOnly = true;
    proxy.style.cssText = src.style.cssText + ';flex:1 1 auto;min-width:0;cursor:pointer;background:#fff';
    var btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'lv2-dtp-btn';
    btn.dataset.dateOnly = '1';
    btn.textContent = '📅';
    btn.title = dtx('pickDate');
    var openIt = function () {
      V.dtp.open({
        anchor: btn, value: { date: V.parseDateText(src.value) }, time: 'none',
        onPick: function (r) {
          src.value = r.iso;
          V.syncCalDateProxy();
          src.dispatchEvent(new Event('change', { bubbles: true }));
        },
        onClear: function () { src.value = ''; V.syncCalDateProxy(); },
      });
    };
    btn.addEventListener('click', openIt);
    proxy.addEventListener('click', openIt);
    src.style.display = 'none';
    src.parentNode.insertBefore(row, src);
    row.appendChild(proxy);
    row.appendChild(btn);
    V.syncCalDateProxy();
  };

  // ═════════════════════════════════════════════════════════════════════════
  //  Multi-day schedule — one booking repeated over several dates.
  //  The agent fills the form once (base values) and marks only the days that
  //  differ. The confirmation text then collapses by itself:
  //    every day identical  → one block, date range (or a date list)
  //    1-2 items differ     → one block + "※" notes for the days that differ
  //    3+ items differ      → one block per group of identical days
  //  Kept in a hidden field (f_multiDay) so it is saved, restored and sent on
  //  with the rest of the booking.
  // ═════════════════════════════════════════════════════════════════════════
  V.MD_ID = 'multiDay';
  V.MD_MAX_INLINE = 2;                       // more differing items than this → split blocks
  V.MD_SEP = '==========================';
  var MD = {
    btn:    ['여러 날짜', 'Several dates', 'Nhiều ngày', '多个日期', '複数日'],
    title:  ['📆 여러 날짜로 반복', '📆 Repeat over several dates', '📆 Lặp lại nhiều ngày', '📆 重复多个日期', '📆 複数日で繰り返し'],
    hint:   ['기본값은 아래 입력칸 그대로 쓰고, 다른 날만 체크해서 바꾸세요. 확정서 형식은 자동으로 정해집니다.',
             'The form you filled in is the base. Tick only the days that differ. The confirmation format is decided automatically.',
             'Các ô bạn đã nhập là mặc định. Chỉ tick những ngày khác biệt. Định dạng xác nhận được chọn tự động.',
             '已填写的内容为默认值，只勾选不同的日期。确认书格式将自动决定。',
             '入力済みの内容が基本値です。異なる日だけチェックしてください。確定書の形式は自動で決まります。'],
    from:   ['시작', 'From', 'Từ', '开始', '開始'],
    to:     ['종료', 'To', 'Đến', '结束', '終了'],
    diff:   ['이 날만 다르게', 'This day differs', 'Ngày này khác', '此日不同', 'この日だけ変更'],
    skip:   ['제외', 'Skip', 'Bỏ', '排除', '除外'],
    off:    ['사용 안 함', 'Turn off', 'Tắt', '不使用', '使用しない'],
    save:   ['저장', 'Save', 'Lưu', '保存', '保存'],
    cancel: ['취소', 'Cancel', 'Hủy', '取消', 'キャンセル'],
    onlyP:  ['{d}만 — ', '{d} only — ', 'Chỉ {d} — ', '仅 {d} — ', '{d}のみ — '],
    days:   ['일', 'days', 'ngày', '天', '日間'],
    none:   ['날짜를 먼저 정하세요', 'Set the dates first', 'Hãy đặt ngày trước', '请先设置日期', 'まず日付を設定してください'],
    on:     ['여러 날짜 ({n}일)', 'Several dates ({n})', 'Nhiều ngày ({n})', '多个日期 ({n})', '複数日 ({n})'],
  };
  var mdx = function (k) { return MD[k][V.curLang()] || MD[k][1]; };

  V.mdDateFieldId = function () { return $('f_date') ? 'date' : ($('f_pickupDT') ? 'pickupDT' : null); };
  V.mdVal = function (id) { var el = $('f_' + id); return el ? String(el.value || '').trim() : ''; };
  V.mdLabel = function (id) {
    var L = V.curLang();
    try { if (typeof FIELD_SHORT_LABELS !== 'undefined' && FIELD_SHORT_LABELS[id]) return V.lt(FIELD_SHORT_LABELS[id], L); } catch (e) {}
    try {
      var f = (T[curSvc].fields || []).filter(function (x) { return x[0] === id; })[0];
      if (f) return V.lt(f[1], L);
    } catch (e) {}
    return id;
  };
  /** Fields a single day may override: the service's own fields (minus date/referral) + vehicle. */
  V.mdFields = function () {
    var out = [], seen = {}, skip = [V.mdDateFieldId(), 'source', 'memo'];
    try {
      (T[curSvc].fields || []).forEach(function (f) {
        if (skip.indexOf(f[0]) !== -1 || seen[f[0]]) return;
        seen[f[0]] = 1; out.push({ id: f[0], label: V.lt(f[1], V.curLang()) });
      });
    } catch (e) {}
    ['carType', 'pax', 'luggage'].forEach(function (id) {
      if (!seen[id] && $('f_' + id)) { seen[id] = 1; out.push({ id: id, label: V.mdLabel(id) }); }
    });
    return out;
  };

  V._mdCache = null;
  V.mdGet = function () {
    var el = $('f_' + V.MD_ID);
    if (el && el.value) { try { V._mdCache = JSON.parse(el.value); } catch (e) {} }
    return V._mdCache;
  };
  V.mdSet = function (o) {
    V._mdCache = o && o.enabled ? o : null;
    var el = $('f_' + V.MD_ID);
    if (el) el.value = V._mdCache ? JSON.stringify(V._mdCache) : '';
    V.mdSyncBtn();
    if (typeof updatePreview === 'function') updatePreview();
  };
  V.mdClear = function () { V._mdCache = null; var el = $('f_' + V.MD_ID); if (el) el.value = ''; V.mdSyncBtn(); };

  V.mdDates = function (o) {
    if (!o || !o.start) return [];
    var a = V.parseDateText(o.start), b = V.parseDateText(o.end || o.start);
    if (!a || !b) return [];
    var cur = new Date(a.y, a.mo - 1, a.d), end = new Date(b.y, b.mo - 1, b.d);
    if (end < cur) return [];
    var out = [], skip = o.skip || [], guard = 0;
    while (cur <= end && guard++ < 400) {
      var iso = V.isoDate({ y: cur.getFullYear(), mo: cur.getMonth() + 1, d: cur.getDate() });
      if (skip.indexOf(iso) === -1) out.push(iso);
      cur.setDate(cur.getDate() + 1);
    }
    return out;
  };
  /** Overrides that really differ from what is in the form right now. */
  V.mdClean = function (o) {
    var ovr = (o && o.overrides) || {}, out = {};
    Object.keys(ovr).forEach(function (d) {
      var v = {}, any = false;
      Object.keys(ovr[d]).forEach(function (k) {
        var val = String(ovr[d][k] == null ? '' : ovr[d][k]).trim();
        if (val && val !== V.mdVal(k)) { v[k] = val; any = true; }
      });
      if (any) out[d] = v;
    });
    return out;
  };
  V.mdDiffKeys = function (o) {
    var ovr = V.mdClean(o), keys = [];
    Object.keys(ovr).forEach(function (d) {
      Object.keys(ovr[d]).forEach(function (k) { if (keys.indexOf(k) === -1) keys.push(k); });
    });
    return keys;
  };
  /** Days with identical content, in date order. */
  V.mdGroups = function (o) {
    var ovr = V.mdClean(o), map = {}, order = [];
    V.mdDates(o).forEach(function (d) {
      var v = ovr[d] || {};
      var sig = Object.keys(v).sort().map(function (k) { return k + '=' + v[k]; }).join('|');
      if (!map[sig]) { map[sig] = { dates: [], vals: v }; order.push(sig); }
      map[sig].dates.push(d);
    });
    return order.map(function (k) { return map[k]; });
  };

  V.mdShort = function (iso) {
    var p = V.parseDateText(iso);
    if (!p) return iso;
    var dt = new Date(p.y, p.mo - 1, p.d);
    var dow = (V.dateWeekdays[V.curLang()] || V.dateWeekdays[1])[dt.getDay()];
    return p2(p.d) + '/' + p2(p.mo) + ' (' + dow + ')';
  };
  V.mdFmtDates = function (dates) {
    if (!dates.length) return '';
    if (dates.length === 1) return V.formatDateForLang(dates[0]);
    var tail = ' · ' + dates.length + (V.curLang() === 1 || V.curLang() === 2 ? ' ' : '') + mdx('days');
    var consec = dates.every(function (d, i) {
      if (!i) return true;
      var q = V.parseDateText(dates[i - 1]);
      var prev = new Date(q.y, q.mo - 1, q.d); prev.setDate(prev.getDate() + 1);
      return V.isoDate({ y: prev.getFullYear(), mo: prev.getMonth() + 1, d: prev.getDate() }) === d;
    });
    if (consec) return V.formatDateForLang(dates[0]) + ' ~ ' + V.formatDateForLang(dates[dates.length - 1]) + tail;
    return dates.map(function (d) { return V.formatDateForLang(d); }).join(', ') + tail;
  };

  var MD_LINE = /^(\s*(?:\d+|M|[A-Z]+\d*)\.\s*)(.*)$/;
  V.mdWithValues = function (vals, fn) {
    var saved = {};
    Object.keys(vals).forEach(function (k) { var el = $('f_' + k); if (el) { saved[k] = el.value; el.value = vals[k]; } });
    try { return fn(); }
    finally { Object.keys(saved).forEach(function (k) { var el = $('f_' + k); if (el) el.value = saved[k]; }); }
  };
  V.mdRewriteDate = function (txt, dates) {
    var id = V.mdDateFieldId(); if (!id) return txt;
    var cur = V.mdVal(id); if (!cur) return txt;
    var want = V.mdFmtDates(dates), done = false;
    return txt.split('\n').map(function (ln) {
      if (done) return ln;
      var m = ln.match(MD_LINE);
      if (m && m[2].trim() === cur) { done = true; return m[1] + want; }
      return ln;
    }).join('\n');
  };
  V.mdAnnotate = function (txt, o) {
    var ovr = V.mdClean(o), lines = txt.split('\n'), footers = [], inline = {};
    Object.keys(ovr).sort().forEach(function (d) {
      var v = ovr[d], ks = Object.keys(v);
      if (ks.length >= 2) {
        footers.push('   ※ ' + mdx('onlyP').replace('{d}', V.mdShort(d)) + ks.map(function (k) {
          return V.mdLabel(k) + ' ' + v[k];
        }).join(' / '));
      } else {
        (inline[ks[0]] = inline[ks[0]] || []).push(V.mdShort(d) + ' → ' + v[ks[0]]);
      }
    });
    Object.keys(inline).forEach(function (k) {
      var base = V.mdVal(k); if (!base) return;
      for (var i = 0; i < lines.length; i++) {
        var m = lines[i].match(MD_LINE);
        if (m && m[2].trim() === base) { lines[i] += '   ※ ' + inline[k].join(' / '); break; }
      }
    });
    if (footers.length) {
      var last = -1;
      for (var j = 0; j < lines.length; j++) if (/^\s*(?:\d+|M)\./.test(lines[j])) last = j;
      if (last < 0) last = lines.length - 1;
      lines.splice.apply(lines, [last + 1, 0].concat(footers));
    }
    return lines.join('\n');
  };
  /** The whole rule set: one text for the whole repeat, in the shortest readable form. */
  V.mdBuild = function (gen) {
    return gen();   // 18.11.26 (12): "Repeat over several dates" 기능 삭제 — Multi-Date Master Booking 으로 대체
    var o = V.mdGet();
    if (!o || !o.enabled) return gen();
    var dates = V.mdDates(o);
    if (dates.length < 2) return gen();
    var groups = V.mdGroups(o), keys = V.mdDiffKeys(o);
    if (groups.length > 1 && keys.length > V.MD_MAX_INLINE) {
      return groups.map(function (g) {
        return V.mdWithValues(g.vals, function () { return V.mdRewriteDate(gen(), g.dates); });
      }).join('\n' + V.MD_SEP + '\n');
    }
    var txt = V.mdRewriteDate(gen(), dates);
    return groups.length > 1 ? V.mdAnnotate(txt, o) : txt;
  };

  // ── panel ────────────────────────────────────────────────────────────────
  V.mdSyncBtn = function () {
    var b = $('lv2-md-btn'); if (!b) return;
    var o = V.mdGet(), n = o && o.enabled ? V.mdDates(o).length : 0;
    b.textContent = '📆';
    b.title = n > 1 ? mdx('on').replace('{n}', n) : mdx('btn');
    b.style.background = n > 1 ? '#2563eb' : '#eff6ff';
    b.style.color = n > 1 ? '#fff' : '#1d4ed8';
  };
  V.mdRenderDays = function () {
    var host = $('lv2-md-days'); if (!host) return;
    var d = V._mdDraft, all = V.mdDates({ start: d.start, end: d.end, skip: [] });
    if (!all.length) { host.innerHTML = '<div style="color:#94a3b8;font-size:11px;padding:10px">' + esc(mdx('none')) + '</div>'; return; }
    var flds = V.mdFields();
    host.innerHTML = all.map(function (iso) {
      var inc = (d.skip || []).indexOf(iso) === -1;
      var ov = (d.overrides || {})[iso] || {};
      var open = Object.keys(ov).length > 0;
      return '<div class="lv2-md-row" data-d="' + iso + '" style="border-top:1px solid #f1f5f9;padding:5px 2px">' +
        '<div style="display:flex;align-items:center;gap:8px">' +
          '<label style="display:flex;align-items:center;gap:5px;font-size:12px;font-weight:700;flex:1;cursor:pointer">' +
            '<input type="checkbox" class="lv2-md-inc"' + (inc ? ' checked' : '') + '>' + esc(V.mdShort(iso)) +
            (inc ? '' : ' <span style="color:#94a3b8;font-weight:600">(' + esc(mdx('skip')) + ')</span>') +
          '</label>' +
          '<button type="button" class="lv2-md-diff" style="border:1px solid ' + (open ? '#2563eb' : '#cbd5e1') + ';background:' + (open ? '#eff6ff' : '#fff') + ';color:' + (open ? '#1d4ed8' : '#64748b') + ';border-radius:5px;font-size:10px;font-weight:700;padding:3px 8px;cursor:pointer;font-family:inherit">' + esc(mdx('diff')) + '</button>' +
        '</div>' +
        '<div class="lv2-md-ovr" style="display:' + (open ? 'grid' : 'none') + ';grid-template-columns:1fr 1fr;gap:4px;margin:5px 0 3px 22px">' +
          flds.map(function (f) {
            return '<label style="font-size:10px;color:#64748b;display:flex;flex-direction:column;gap:2px">' + esc(f.label) +
              '<input data-f="' + esc(f.id) + '" value="' + esc(ov[f.id] || '') + '" placeholder="' + esc(V.mdVal(f.id)) +
              '" style="padding:4px 6px;border:1px solid #e2e8f0;border-radius:5px;font-size:11px;font-family:inherit"></label>';
          }).join('') +
        '</div></div>';
    }).join('');
  };
  V.mdReadDays = function () {
    var d = V._mdDraft, skip = [], ovr = {};
    Array.prototype.forEach.call(document.querySelectorAll('.lv2-md-row'), function (row) {
      var iso = row.getAttribute('data-d');
      if (!row.querySelector('.lv2-md-inc').checked) { skip.push(iso); return; }
      var v = {};
      Array.prototype.forEach.call(row.querySelectorAll('.lv2-md-ovr input'), function (i) {
        var val = String(i.value || '').trim();
        if (val && val !== V.mdVal(i.getAttribute('data-f'))) v[i.getAttribute('data-f')] = val;
      });
      if (Object.keys(v).length) ovr[iso] = v;
    });
    d.skip = skip; d.overrides = ovr;
  };
  V.mdOpen = function () {
    if ($('lv2-md-ov')) { $('lv2-md-ov').remove(); return; }
    var cur = V.mdGet(), id = V.mdDateFieldId();
    var fromField = id ? V.parseDateText(V.mdVal(id)) : null;
    var base = fromField ? V.isoDate(fromField) : V.isoDate((function () { var n = new Date(); return { y: n.getFullYear(), mo: n.getMonth() + 1, d: n.getDate() }; })());
    V._mdDraft = cur ? JSON.parse(JSON.stringify(cur)) : { enabled: true, start: base, end: base, skip: [], overrides: {} };
    if (!V._mdDraft.start) V._mdDraft.start = base;
    if (!V._mdDraft.end) V._mdDraft.end = V._mdDraft.start;
    var ov = document.createElement('div');
    ov.id = 'lv2-md-ov';
    ov.style.cssText = 'position:fixed;inset:0;z-index:3500;background:rgba(15,23,42,.5);display:flex;align-items:center;justify-content:center;padding:18px';
    var dIn = function (which) {
      return '<div style="flex:1"><label style="font-size:10px;font-weight:800;color:#64748b;display:block;margin-bottom:3px">' + esc(mdx(which === 'start' ? 'from' : 'to')) + '</label>' +
        '<div style="display:flex;gap:4px"><input id="lv2-md-' + which + '" readonly value="' + esc(V.formatDateForLang(V._mdDraft[which])) + '" style="flex:1;min-width:0;padding:6px 8px;border:1px solid #cbd5e1;border-radius:6px;font-size:12px;font-family:inherit;cursor:pointer;background:#fff">' +
        '<button type="button" class="lv2-dtp-btn" data-pick="' + which + '">📅</button></div></div>';
    };
    ov.innerHTML = '<div style="background:#fff;border-radius:12px;width:100%;max-width:620px;max-height:86vh;display:flex;flex-direction:column;overflow:hidden;box-shadow:0 22px 50px rgba(0,0,0,.35)">' +
      '<div style="padding:13px 16px;border-bottom:1px solid #e2e8f0"><div style="font-size:14px;font-weight:900;color:#0f172a">' + esc(mdx('title')) + '</div>' +
      '<div style="font-size:11px;color:#64748b;margin-top:4px;line-height:1.5">' + esc(mdx('hint')) + '</div></div>' +
      '<div style="padding:12px 16px;display:flex;gap:10px;border-bottom:1px solid #e2e8f0">' + dIn('start') + dIn('end') + '</div>' +
      '<div id="lv2-md-days" style="flex:1;overflow:auto;padding:4px 16px 10px"></div>' +
      '<div style="padding:11px 16px;border-top:1px solid #e2e8f0;display:flex;gap:8px;justify-content:flex-end">' +
        '<button type="button" id="lv2-md-off" style="margin-right:auto;border:1px solid #fecaca;background:#fff;color:#dc2626;border-radius:7px;font-size:11px;font-weight:700;padding:7px 13px;cursor:pointer;font-family:inherit">' + esc(mdx('off')) + '</button>' +
        '<button type="button" id="lv2-md-cancel" style="border:1px solid #cbd5e1;background:#fff;color:#475569;border-radius:7px;font-size:11px;font-weight:700;padding:7px 13px;cursor:pointer;font-family:inherit">' + esc(mdx('cancel')) + '</button>' +
        '<button type="button" id="lv2-md-save" style="border:none;background:#2563eb;color:#fff;border-radius:7px;font-size:11px;font-weight:800;padding:7px 16px;cursor:pointer;font-family:inherit">' + esc(mdx('save')) + '</button>' +
      '</div></div>';
    document.body.appendChild(ov);
    V.dtp.css();
    V.mdRenderDays();
    var close = function () { ov.remove(); };
    ov.addEventListener('click', function (e) { if (e.target === ov) close(); });
    ov.addEventListener('click', function (e) {
      var b = e.target.closest('button'); if (!b) return;
      if (b.dataset.pick) {
        var w = b.dataset.pick;
        V.dtp.open({
          anchor: b, value: { date: V.parseDateText(V._mdDraft[w]) }, time: 'none',
          onPick: function (r) {
            V.mdReadDays();
            V._mdDraft[w] = r.iso;
            if (w === 'start' && V.parseDateText(V._mdDraft.end) && r.iso > V._mdDraft.end) V._mdDraft.end = r.iso;
            if (w === 'end' && r.iso < V._mdDraft.start) V._mdDraft.start = r.iso;
            $('lv2-md-start').value = V.formatDateForLang(V._mdDraft.start);
            $('lv2-md-end').value = V.formatDateForLang(V._mdDraft.end);
            V.mdRenderDays();
          },
          onClear: function () {},
        });
        return;
      }
      if (b.classList.contains('lv2-md-diff')) {
        var box = b.closest('.lv2-md-row').querySelector('.lv2-md-ovr');
        var open = box.style.display === 'none';
        box.style.display = open ? 'grid' : 'none';
        b.style.border = '1px solid ' + (open ? '#2563eb' : '#cbd5e1');
        b.style.background = open ? '#eff6ff' : '#fff';
        b.style.color = open ? '#1d4ed8' : '#64748b';
        return;
      }
      if (b.id === 'lv2-md-off') { V.mdSet(null); close(); return; }
      if (b.id === 'lv2-md-cancel') { close(); return; }
      if (b.id === 'lv2-md-save') {
        V.mdReadDays();
        var d = V._mdDraft;
        d.enabled = V.mdDates(d).length > 1;
        V.mdSet(d.enabled ? d : null);
        var fid = V.mdDateFieldId(), el = fid ? $('f_' + fid) : null;
        if (el && d.enabled) {
          el.value = V.formatDateValue(d.start, V.dateTimeTail(el.value).trim());
          el.dispatchEvent(new Event('input', { bubbles: true }));
        }
        close();
        if (typeof updatePreview === 'function') updatePreview();
        return;
      }
    });
    ov.addEventListener('click', function (e) {
      if (e.target.classList && e.target.classList.contains('lv2-md-inc')) {
        V.mdReadDays(); V.mdRenderDays();
      }
    });
  };
  V.mdInstall = function () {
    var old = $('lv2-md-btn'); if (old) old.remove();   // 18.11.26 (12): 기능 삭제
    return;
    var id = V.mdDateFieldId(); if (!id) return;
    var el = $('f_' + id); if (!el) return;
    var wrap = el.parentElement; if (!wrap) return;
    if (!$('f_' + V.MD_ID)) {
      var h = document.createElement('input');
      h.type = 'hidden'; h.id = 'f_' + V.MD_ID;
      wrap.appendChild(h);
    }
    var hid = $('f_' + V.MD_ID);
    if (hid && !hid.value && V._mdCache) hid.value = JSON.stringify(V._mdCache);
    if (!$('lv2-md-btn')) {
      var b = document.createElement('button');
      b.type = 'button'; b.id = 'lv2-md-btn'; b.className = 'lv2-dtp-btn';
      b.addEventListener('click', V.mdOpen);
      wrap.appendChild(b);
    }
    V.mdSyncBtn();
  };

  // ═════════════════════════════════════════════════════════════════════════
  //  Admin-editable OPTION LISTS — e.g. the C3 Messenger app dropdown
  //  (WhatsApp/Kakao/WeChat/Zalo) and the Payment Status dropdown
  //  (Paid/Verifying/Pending). Same (+)/(edit)/(−) pattern as everything else,
  //  gated by V.canEditSvc(curSvc) — i.e. the current service's own group
  //  edit toggle, since these fields live in Contact Info / Payment Info
  //  which already follow that same rule.
  //  Persisted separately from the built-in defaults (below) so existing
  //  bookings that reference a built-in key (e.g. "whatsapp") keep resolving
  //  even after an admin edits or removes it from the picker going forward —
  //  edited/removed keys just fall back to showing the raw key, same
  //  graceful-degradation already used for MESSENGER_APPS lookups.
  // ═════════════════════════════════════════════════════════════════════════
  V.EDIT_LISTS_KEY = 'app_v2_edit_lists';
  V.editLists = {};
  V.loadEditLists = function () {
    try { V.editLists = JSON.parse(localStorage.getItem(V.EDIT_LISTS_KEY) || '{}') || {}; }
    catch (e) { V.editLists = {}; }
  };
  V.saveEditLists = function () {
    try { localStorage.setItem(V.EDIT_LISTS_KEY, JSON.stringify(V.editLists)); } catch (e) {}
    if (V.markCustomizationDirty && !V._applyingRemoteCustomizations) V.markCustomizationDirty();
  };
  V.loadEditLists();

  /** Returns { order:[key,...], labels:{key:[5-lang]} }, seeded from the built-in
   *  defaults until an admin has actually customized this list. */
  V.getEditList = function (listKey, defaultOrder, defaultLabels) {
    var saved = V.editLists[listKey];
    if (saved && saved.order && saved.order.length) return saved;
    return { order: defaultOrder.slice(), labels: JSON.parse(JSON.stringify(defaultLabels)) };
  };
  // Note: add/edit/remove for these lists happens INLINE inside the dropdown panel
  // itself (V.cddAddConfirm / V.cddEditConfirm / V.cddDeleteConfirm, further below),
  // not via a separate modal — kept close to V.decorateCustomDropdown.

  /**
   * English: Handle group header click:
   * - If group has only 1 child -> Select service directly
   * - If group has multiple children -> Toggle this group's collapsed state independently
   */
  V.handleGroupClick = function (groupId) {
    var group = V.NAV.filter(function (g) { return g.id === groupId; })[0];
    if (!group) return;

    if (!group.isCustom && group.children && group.children.length === 1) {
      var singleChild = group.children[0];
      V.selectSubItem(group.id, singleChild.id, singleChild.svc);
      return;
    }

    V.collapsedGroups[groupId] = !V.collapsedGroups[groupId];

    if (!V.collapsedGroups[groupId] && group.children && group.children.length > 0) {
      var activeChild = group.children.filter(function (c) { return c.id === V.activeNavSub; })[0];
      if (!activeChild) {
        var firstChild = group.children[0];
        V.selectSubItem(group.id, firstChild.id, firstChild.svc);
        return;
      }
    }
    V.buildGrid();
  };

  V.toggleGroup = function (id) {
    V.handleGroupClick(id);
  };

  /**
   * English: Select sub-item and notify core application
   */
  V.selectSubItem = function (groupId, subId, svc) {
    // 18.11.26 (12): 여러 날짜 묶음에서는 Day 마다 정한 서비스만 — 다른 항목은 왼쪽 일정표에서 바꾼다
    if (V.mdbActive && V.mdbActive()) {
      var _st = V.mdbGet(), _d = _st && _st.days[_st.cur];
      var _badge = null;
      try { V.NAV.forEach(function (g) { (g.children || []).forEach(function (c) { if (c.id === subId) _badge = c.badge; }); }); } catch (e) {}
      if (_d && (svc !== _d.svc || (_badge && _badge !== _d.code))) {
        try { toast(V.mdbLockMsg(_st.cur, _d), 'warn'); } catch (e) {}
        return;
      }
    }
    V.activeNavSub = subId;
    V.collapsedGroups[groupId] = false;
    if (V.CDD_STATE) {
      Object.keys(V.CDD_STATE).forEach(function (id) {
        var st = V.CDD_STATE[id];
        if (st && st.open) {
          st.open = false; st.editingKey = null; st.confirmDelKey = null;
          var p = $('lv2_cdd_panel_' + id);
          if (p) p.style.display = 'none';
        }
      });
    }
    if (V.syncServiceFields) V.syncServiceFields(svc);
    if (typeof selectSvc === 'function') {
      try {
        selectSvc(svc);
      } catch (err) {
        console.warn('[AppV2] selectSvc error:', err);
      }
    }
    if (V.updateActiveBadge) V.updateActiveBadge();
    V.buildGrid();
    setTimeout(function () {
      if (V.decorateChecklistFields) V.decorateChecklistFields();
      if (V.updateActiveBadge) V.updateActiveBadge();
    }, 15);
  };

  /**
   * English: Render sidebar grid with independent group toggling and 230px standardized width
   */
  V.buildGrid = function () {
    var g = $('svcGrid');
    if (!g) return;
    if (V.deduplicateNav) V.deduplicateNav();
    var L = (typeof lang === 'number' && lang >= 0 && lang <= 4) ? lang : 1;
    var isAdminUser = (V.isMasterAdmin && V.isMasterAdmin());
    var cur = (typeof curSvc !== 'undefined') ? curSvc : null;

    if (cur && V.SVC_TO_NAV[cur]) {
      var navInfo = V.SVC_TO_NAV[cur];
      // ★ 버그 수정: 이 줄이 매 buildGrid() 마다(=클릭할 때마다) 무조건 실행되면
      // 현재 선택된 서비스가 속한 그룹은 접기(collapse) 클릭을 해도 바로 다음
      // 렌더에서 강제로 다시 펼쳐져 "두 번째 클릭이 안 먹는" 것처럼 보인다.
      // activeNavSub 를 이번에 새로 정하는 경우에만(=그룹이 막 활성화된 순간에만)
      // 펼쳐주고, 그 이후의 수동 접기/펼치기 토글은 건드리지 않는다.
      // English: BUGFIX — only force-open a group the first time it becomes
      // active, not on every render, so manual collapse-toggling keeps working.
      if (!V.activeNavSub) {
        V.activeNavSub = navInfo.sub;
        V.collapsedGroups[navInfo.group] = false;
      }
    }

    // Inject sidebar CSS dynamically
    var styleEl = $('lv2-sidebar-css');
    if (!styleEl) {
      styleEl = document.createElement('style');
      styleEl.id = 'lv2-sidebar-css';
      document.head.appendChild(styleEl);
    }
    styleEl.textContent =
      ':root { --bside: 280px !important; --bside-collapsed: 132px !important; }' +
      '#bSidebar, aside.bside { width: 280px !important; min-width: 280px !important; padding: 14px 10px 10px !important; transition: width 0.28s cubic-bezier(0.4, 0, 0.2, 1) !important; }' +
      '#bSidebar.collapsed, aside.bside.collapsed, .bside.collapsed { width: 132px !important; min-width: 132px !important; padding: 14px 6px 10px !important; }' +
      '.bside-svc { background: #ffffff !important; padding: 10px 8px !important; border-radius: 12px !important; overflow-y: auto !important; width: 100% !important; box-sizing: border-box !important; }' +
      '#bSidebar.collapsed .bside-svc, aside.bside.collapsed .bside-svc, .bside.collapsed .bside-svc { padding: 8px 4px !important; border-radius: 10px !important; }' +
      '#bsideSvcHdr { display: none !important; }' +
      '#svcGrid { display: flex !important; flex-direction: column !important; gap: 4px !important; width: 100% !important; }' +
      '.lv2-group-hdr { display: flex !important; flex-direction: row !important; align-items: center !important; gap: 6px !important; padding: 10px 8px 6px 8px !important; cursor: pointer !important; user-select: none !important; border-radius: 8px !important; transition: background 0.15s ease !important; }' +
      '.lv2-group-hdr:hover { background: #f8fafc !important; }' +
      '#bSidebar.collapsed .lv2-group-hdr, aside.bside.collapsed .lv2-group-hdr, .bside.collapsed .lv2-group-hdr { display: flex !important; flex-direction: row !important; align-items: center !important; justify-content: center !important; gap: 5px !important; padding: 6px 4px !important; margin: 8px 2px 4px 2px !important; border-radius: 8px !important; background: #f1f5f9 !important; border: 1px solid #e2e8f0 !important; cursor: pointer !important; }' +
      '.lv2-group-icon { font-size: 17px !important; line-height: 1 !important; display: inline-flex !important; align-items: center !important; justify-content: center !important; flex-shrink: 0 !important; }' +
      '#bSidebar.collapsed .lv2-group-icon, aside.bside.collapsed .lv2-group-icon, .bside.collapsed .lv2-group-icon { font-size: 14px !important; line-height: 1 !important; margin: 0 !important; }' +
      '.lv2-group-num { display: none !important; }' +
      '.lv2-group-title { font-size: 14.5px !important; font-weight: 800 !important; color: #0f172a !important; flex: 1 1 auto !important; min-width: 0 !important; letter-spacing: -0.2px !important; text-align: left !important; white-space: nowrap !important; overflow: hidden !important; text-overflow: ellipsis !important; }' +
      '#bSidebar.collapsed .lv2-group-title, aside.bside.collapsed .lv2-group-title, .bside.collapsed .lv2-group-title { display: inline-block !important; font-size: 11px !important; font-weight: 800 !important; color: #1e293b !important; white-space: nowrap !important; overflow: hidden !important; text-overflow: ellipsis !important; max-width: 85px !important; line-height: 1.2 !important; }' +
      '.lv2-group-caret { font-size: 8px !important; color: #64748b !important; margin-left: auto !important; }' +
      '#bSidebar.collapsed .lv2-group-caret, aside.bside.collapsed .lv2-group-caret, .bside.collapsed .lv2-group-caret { display: none !important; }' +
      '.lv2-nav-card { position: relative !important; display: flex !important; flex-direction: row !important; align-items: center !important; justify-content: flex-start !important; text-align: left !important; gap: 10px !important; padding: 8px 10px !important; border-radius: 12px !important; border-width: 2px !important; border-style: solid !important; box-sizing: border-box !important; width: 100% !important; min-height: 42px !important; cursor: pointer !important; transition: all 0.15s ease !important; text-decoration: none !important; }' +
      '#bSidebar.collapsed .lv2-nav-card, aside.bside.collapsed .lv2-nav-card, .bside.collapsed .lv2-nav-card { justify-content: center !important; text-align: center !important; gap: 0 !important; padding: 5px 2px !important; min-height: 32px !important; border-radius: 8px !important; margin-bottom: 2px !important; }' +
      '.lv2-nav-card:hover { transform: translateY(-1px) !important; box-shadow: 0 3px 8px rgba(0, 0, 0, 0.08) !important; }' +
      '.lv2-nav-badge { display: inline-flex !important; align-items: center !important; justify-content: center !important; padding: 3.5px 8.5px !important; border-radius: 14px !important; color: #ffffff !important; font-size: 12px !important; font-weight: 900 !important; letter-spacing: -0.2px !important; flex-shrink: 0 !important; line-height: 1.2 !important; }' +
      '#bSidebar.collapsed .lv2-nav-badge, aside.bside.collapsed .lv2-nav-badge, .bside.collapsed .lv2-nav-badge { padding: 3px 6px !important; font-size: 11px !important; border-radius: 8px !important; margin: 0 auto !important; }' +
      '.lv2-nav-label { font-size: 13.5px !important; font-weight: 800 !important; line-height: 1.25 !important; flex: 1 !important; text-align: left !important; word-break: keep-all !important; white-space: normal !important; }' +
      '#bSidebar.collapsed .lv2-nav-label, aside.bside.collapsed .lv2-nav-label, .bside.collapsed .lv2-nav-label { display: none !important; }' +
      '.lv2-add-svc-btn { margin: 10px 0 6px !important; padding: 9px 12px !important; border: 1.5px dashed #3b82f6 !important; border-radius: 10px !important; background: #eff6ff !important; color: #1d4ed8 !important; font-size: 12px !important; font-weight: 700 !important; cursor: pointer !important; display: flex !important; align-items: center !important; justify-content: center !important; gap: 6px !important; transition: all 0.15s ease !important; text-align: center !important; }' +
      '.lv2-add-svc-btn:hover { background: #dbeafe !important; border-color: #2563eb !important; transform: translateY(-1px) !important; }' +
      '#bSidebar.collapsed .lv2-add-svc-btn, aside.bside.collapsed .lv2-add-svc-btn, .bside.collapsed .lv2-add-svc-btn { font-size: 16px !important; padding: 6px 0 !important; margin-top: 6px !important; }' +
      '.lv2-group-edit-toggle { display: inline-flex !important; align-items: center !important; justify-content: center !important; width: 18px !important; height: 18px !important; min-width: 18px !important; border-radius: 4px !important; background: transparent !important; margin-left: auto !important; padding: 0 !important; cursor: pointer !important; font-size: 11px !important; line-height: 1 !important; flex-shrink: 0 !important; opacity: 0.55 !important; transition: all 0.15s ease !important; }' +
      '.lv2-group-edit-toggle:hover { background: #eff6ff !important; opacity: 1 !important; transform: scale(1.12) !important; }' +
      '.lv2-group-edit-toggle.on { opacity: 1 !important; background: #fffbeb !important; }' +
      '.lv2-group-edit-toggle.on:hover { background: #fef3c7 !important; }' +
      '#bSidebar.collapsed .lv2-group-edit-toggle, aside.bside.collapsed .lv2-group-edit-toggle, .bside.collapsed .lv2-group-edit-toggle { display: none !important; }' +
      '.lv2-add-item-btn { padding: 7px 10px !important; border: 1px dashed #94a3b8 !important; border-radius: 8px !important; background: #f8fafc !important; color: #475569 !important; font-size: 11.5px !important; font-weight: 700 !important; cursor: pointer !important; display: flex !important; align-items: center !important; justify-content: center !important; gap: 5px !important; transition: all 0.15s ease !important; margin-top: 4px !important; white-space: nowrap !important; overflow: hidden !important; text-overflow: ellipsis !important; }' +
      '.lv2-add-item-btn:hover { border-color: #2563eb !important; color: #1d4ed8 !important; background: #eff6ff !important; }' +
      '.lv2-custom-card-del { display: inline-flex !important; align-items: center !important; justify-content: center !important; width: 18px !important; height: 18px !important; min-width: 18px !important; border-radius: 4px !important; background: transparent !important; margin-left: auto !important; padding: 0 !important; cursor: pointer !important; transition: all 0.15s ease !important; flex-shrink: 0 !important; position: relative !important; font-size: 0 !important; line-height: 0 !important; color: transparent !important; box-sizing: border-box !important; }' +
      '.lv2-custom-card-del::after { content: "" !important; display: block !important; width: 8px !important; height: 2px !important; background: #ef4444 !important; border-radius: 1px !important; }' +
      '.lv2-custom-card-del:hover { background: #fee2e2 !important; }' +
      '.lv2-custom-card-del:hover::after { background: #dc2626 !important; }' +
      '.lv2-nav-edit-btn { display: inline-flex !important; align-items: center !important; justify-content: center !important; width: 18px !important; height: 18px !important; min-width: 18px !important; border-radius: 4px !important; background: #f1f5f9 !important; color: #334155 !important; margin-left: auto !important; padding: 0 !important; cursor: pointer !important; font-size: 12px !important; line-height: 1 !important; flex-shrink: 0 !important; opacity: 1 !important; transition: all 0.15s ease !important; }' +
      '.lv2-nav-edit-btn:hover { background: #dbeafe !important; color: #1d4ed8 !important; transform: scale(1.12) !important; }' +
      '#bSidebar.collapsed .lv2-nav-edit-btn, aside.bside.collapsed .lv2-nav-edit-btn, .bside.collapsed .lv2-nav-edit-btn { display: none !important; }' +
      '#bSidebar.collapsed .lv2-custom-card-del, aside.bside.collapsed .lv2-custom-card-del, .bside.collapsed .lv2-custom-card-del { display: none !important; }' +
      '#bSidebar.collapsed .lv2-add-item-btn, aside.bside.collapsed .lv2-add-item-btn, .bside.collapsed .lv2-add-item-btn { display: none !important; }' +
      '.cf-lbl { flex: 0 0 142px !important; min-width: 0 !important; display: flex !important; align-items: center !important; }' +
      // v3.3: 편집 모드에서 ▲▼ / (++) / (−) 가 함께 붙으면 라벨 칸이 좁아지므로 살짝 넓히고 줄바꿈을 허용한다
      '.cf-lbl:has(.lv2-field-move-btn) { flex: 0 0 176px !important; flex-wrap: wrap !important; row-gap: 2px !important; column-gap: 2px !important; }' +
      '.flbl-editable { cursor: pointer !important; transition: color 0.15s ease !important; border-bottom: 1.5px dashed #93c5fd !important; padding-bottom: 1px !important; }' +
      '.flbl-editable:hover { color: #2563eb !important; border-bottom-color: #2563eb !important; }' +
      // .fn is a fixed circular badge — the dashed-underline affordance above (meant for
      // text labels) would distort the circle, so it gets its own hover style instead.
      '.fn.flbl-editable { border-bottom: none !important; padding-bottom: 0 !important; }' +
      '.fn.flbl-editable:hover { color: #fff !important; box-shadow: 0 0 0 2px #2563eb !important; }' +
      '.lv2-field-del-btn { display: inline-flex !important; align-items: center !important; justify-content: center !important; width: 16px !important; height: 16px !important; min-width: 16px !important; border-radius: 50% !important; background: #fee2e2 !important; border: 1px solid #fca5a5 !important; cursor: pointer !important; margin-left: auto !important; padding: 0 !important; transition: all 0.15s ease !important; vertical-align: middle !important; flex-shrink: 0 !important; position: relative !important; font-size: 0 !important; line-height: 0 !important; color: transparent !important; box-sizing: border-box !important; }' +
      '.lv2-field-del-btn::after { content: "" !important; display: block !important; width: 7px !important; height: 1.5px !important; background: #dc2626 !important; border-radius: 1px !important; }' +
      '.lv2-field-del-btn:hover { background: #dc2626 !important; border-color: #dc2626 !important; transform: scale(1.15) !important; }' +
      '.lv2-field-del-btn:hover::after { background: #ffffff !important; }' +
      '.lv2-cdiv-add-btn { font-size: 10px !important; padding: 2px 9px !important; border-radius: 10px !important; border: 1px dashed #3b82f6 !important; background: #eff6ff !important; color: #1d4ed8 !important; cursor: pointer !important; font-family: inherit !important; flex-shrink: 0 !important; font-weight: 700 !important; transition: all 0.15s ease !important; display: inline-flex !important; align-items: center !important; justify-content: center !important; line-height: 1.2 !important; }' +
      '.lv2-cdiv-add-btn:hover { border-color: #2563eb !important; color: #ffffff !important; background: #2563eb !important; }' +
      '.lv2-cdiv-del-btn { width: 22px !important; height: 18px !important; min-width: 22px !important; padding: 0 !important; border-radius: 9px !important; border: 1px solid #fca5a5 !important; background: #fee2e2 !important; cursor: pointer !important; flex-shrink: 0 !important; transition: all 0.15s ease !important; display: inline-flex !important; align-items: center !important; justify-content: center !important; box-sizing: border-box !important; vertical-align: middle !important; position: relative !important; font-size: 0 !important; line-height: 0 !important; color: transparent !important; }' +
      '.lv2-cdiv-del-btn::after { content: "" !important; display: block !important; width: 8px !important; height: 2px !important; background: #dc2626 !important; border-radius: 1px !important; }' +
      '.lv2-cdiv-del-btn:hover { background: #dc2626 !important; border-color: #dc2626 !important; transform: scale(1.08) !important; }' +
      '.lv2-cdiv-del-btn:hover::after { background: #ffffff !important; }' +
      '.lv2-add-section-btn { width: 100% !important; margin: 14px 0 10px !important; padding: 8px 14px !important; border: 1.5px dashed #3b82f6 !important; border-radius: 10px !important; background: #eff6ff !important; color: #1d4ed8 !important; font-size: 11px !important; font-weight: 700 !important; cursor: pointer !important; display: flex !important; align-items: center !important; justify-content: center !important; gap: 6px !important; transition: all 0.15s ease !important; text-align: center !important; font-family: inherit !important; box-sizing: border-box !important; }' +
      '.lv2-add-section-btn:hover { background: #dbeafe !important; border-color: #2563eb !important; transform: translateY(-1px) !important; }' +
      '.lv2-opt-add-btn { display: inline-flex !important; align-items: center !important; justify-content: center !important; width: 18px !important; height: 18px !important; min-width: 18px !important; border-radius: 4px !important; background: #eff6ff !important; color: #1d4ed8 !important; border: 1px solid #93c5fd !important; cursor: pointer !important; font-size: 13px !important; font-weight: 800 !important; line-height: 1 !important; flex-shrink: 0 !important; padding: 0 !important; transition: all 0.15s ease !important; }' +
      '.lv2-opt-add-btn:hover { background: #dbeafe !important; border-color: #2563eb !important; }' +
      // v3.3: 필드행 ▲▼(순서 이동) · (++)(검은 박스 추가문구) 버튼
      '.lv2-field-move-btn { display: inline-flex !important; align-items: center !important; justify-content: center !important; width: 14px !important; height: 14px !important; min-width: 14px !important; border-radius: 3px !important; background: #f1f5f9 !important; border: 1px solid #cbd5e1 !important; color: #475569 !important; cursor: pointer !important; padding: 0 !important; font-size: 8px !important; line-height: 1 !important; flex-shrink: 0 !important; font-family: inherit !important; transition: all 0.15s ease !important; }' +
      '.lv2-field-move-btn:hover { background: #2563eb !important; border-color: #2563eb !important; color: #ffffff !important; }' +
      '.lv2-field-extra-btn { display: inline-flex !important; align-items: center !important; justify-content: center !important; height: 14px !important; padding: 0 3px !important; border-radius: 3px !important; background: #f5f3ff !important; border: 1px solid #ddd6fe !important; color: #7c3aed !important; cursor: pointer !important; font-size: 8.5px !important; font-weight: 900 !important; line-height: 1 !important; flex-shrink: 0 !important; font-family: inherit !important; transition: all 0.15s ease !important; }' +
      '.lv2-field-extra-btn.on { background: #7c3aed !important; border-color: #7c3aed !important; color: #ffffff !important; }' +
      '.lv2-field-extra-btn:hover { border-color: #7c3aed !important; }' +
      '.lv2-cdd-trigger.lv2-opt-off { opacity: 0.35 !important; color: #94a3b8 !important; border-bottom-style: dotted !important; }' +
      '.lv2-phrase-tag { display: inline-block !important; padding: 1px 6px !important; margin-right: 5px !important; border-radius: 8px !important; background: #eff6ff !important; border: 1px solid #bfdbfe !important; color: #1d4ed8 !important; font-size: 9.5px !important; font-weight: 800 !important; vertical-align: middle !important; }' +
      '.lv2-cdd-trigger { display: inline-flex !important; align-items: center !important; gap: 3px !important; border: none !important; border-bottom: 1px dashed #cbd5e1 !important; background: transparent !important; font-size: 10px !important; color: #64748b !important; padding: 0 4px !important; outline: none !important; cursor: pointer !important; flex-shrink: 0 !important; font-family: inherit !important; max-width: 130px !important; }' +
      '.lv2-cdd-trigger:hover { color: #1d4ed8 !important; border-bottom-color: #2563eb !important; }' +
      '.lv2-cdd-lbl { overflow: hidden !important; text-overflow: ellipsis !important; white-space: nowrap !important; }' +
      '.lv2-cdd-arrow { font-size: 8px !important; opacity: 0.7 !important; flex-shrink: 0 !important; }' +
      '.lv2-cdd-panel { position: fixed !important; z-index: 9999 !important; background: #fff !important; border: 1px solid #e2e8f0 !important; border-radius: 8px !important; box-shadow: 0 10px 28px rgba(0,0,0,.18) !important; max-height: 280px; overflow-y: auto !important; overflow-x: hidden !important; box-sizing: border-box !important; }' +
      '.lv2-cdd-panel::-webkit-scrollbar { width: 5px !important; }' +
      '.lv2-cdd-panel::-webkit-scrollbar-track { background: #f1f5f9 !important; border-radius: 4px !important; }' +
      '.lv2-cdd-panel::-webkit-scrollbar-thumb { background: #cbd5e1 !important; border-radius: 4px !important; }' +
      '.lv2-cdd-panel::-webkit-scrollbar-thumb:hover { background: #94a3b8 !important; }' +
      '.lv2-cdd-btn { padding: 6px 12px !important; border: 1px solid #cbd5e1 !important; border-radius: 6px !important; background: #f8fafc !important; color: #334155 !important; font-size: 11px !important; font-weight: 700 !important; cursor: pointer !important; font-family: inherit !important; }' +
      '.lv2-cdd-btn.danger { background: #dc2626 !important; border-color: #dc2626 !important; color: #fff !important; }' +
      '';

    var hiddenNav = V.hiddenNav || { groups: [], items: [] };
    var html = V.NAV.map(function (grp) {
      if (hiddenNav.groups.indexOf(grp.id) !== -1) return '';
      var isCustGrp = grp.isCustom || (parseInt(grp.no, 10) >= 5);
      if (isCustGrp && (!grp.children || grp.children.length === 0)) return '';
      var isCollapsed = !!V.collapsedGroups[grp.id];
      var visKids = (grp.children || []).filter(function (c) { return hiddenNav.items.indexOf(c.id) === -1; });
      var showCaret = isCustGrp ? (visKids.length > 0) : (visKids.length > 1);
      // Non-custom groups that only ever had 1 child keep the original "click header
      // to auto-select" behavior (see handleGroupClick's shortcut) with no kids list
      // rendered below it. Once a group has ever had >1 children, hiding siblings down
      // to 1 visible item should still show it as a normal list entry, not collapse away.
      var renderKids = isCustGrp ? (visKids.length > 0) : (visKids.length > 0 && grp.children.length > 1);
      var grpTitle = (V.getLocalizedGroupTitle ? V.getLocalizedGroupTitle(grp, L) : (grp.label[L] || grp.label[0] || grp.title));
      var delGroupFn = isCustGrp ? 'removeCustomGroup' : 'hideNavGroup';
      var grpIcon = grp.icon || (grp.no === '1' ? '✈️' : (grp.no === '2' ? '🚗' : (grp.no === '3' ? '🚕' : (grp.no === '4' ? '🗓️' : '📁'))));
      // Per-group edit mode — clicking this group's own pencil only reveals (+)/(−) for
      // THIS group's items (and this group's services' booking-detail checklist), leaving
      // every other group untouched.
      var groupEdit = isAdminUser && !!V.sidebarEditMode[grp.id];
      var editToggleTitle = groupEdit
        ? ['편집 끝내기', 'Done editing', 'Xong chỉnh sửa', '完成编辑', '編集終了'][L]
        : ['이 그룹 편집', 'Edit this group', 'Chỉnh sửa nhóm này', '编辑此组', 'このグループを編集'][L];

      var head =
        '<div class="lv2-group-hdr" title="' + esc(grpTitle) + '" onclick="AppV2.handleGroupClick(\'' + grp.id + '\')">' +
          '<span class="lv2-group-icon">' + grpIcon + '</span>' +
          '<span class="lv2-group-title">' + grpTitle + '</span>' +
          (showCaret ? '<span class="lv2-group-caret" style="transform:' + (isCollapsed ? 'rotate(-90deg)' : 'rotate(0deg)') + ';transition:transform .15s ease">▼</span>' : '') +
          (isAdminUser ? '<span class="lv2-group-edit-toggle' + (groupEdit ? ' on' : '') + '" onclick="event.stopPropagation();AppV2.toggleSidebarEditMode(\'' + grp.id + '\')" title="' + editToggleTitle + '">✏️</span>' : '') +
          (groupEdit ? '<span class="lv2-nav-edit-btn" onclick="event.stopPropagation();AppV2.editNavGroupLabel(\'' + grp.id + '\')" title="' + ['이름 수정', 'Edit label', 'Sửa nhãn', '编辑名称', '名前を編集'][L] + '">✎</span>' : '') +
          (groupEdit && !grp.noDelete ? '<span class="lv2-custom-card-del" onclick="event.stopPropagation();AppV2.' + delGroupFn + '(\'' + grp.id + '\')" title="' + ['이 서비스 그룹 삭제', 'Delete this service group', 'Xóa nhóm dịch vụ này', '删除此服务组', 'このサービスグループを削除'][L] + '"></span>' : '') +
        '</div>';

      var nextSubBadge = grp.no + '-' + String.fromCharCode(65 + (grp.children ? grp.children.length : 0));
      var addItemBtn = (groupEdit && !isCollapsed) ?
        '<div class="lv2-add-item-btn" onclick="event.stopPropagation();AppV2.openAddItemToGroupModal(\'' + grp.id + '\')" title="' + ['그룹 ' + grp.no + '에 항목 추가', 'Add item to Group ' + grp.no, 'Thêm mục vào nhóm ' + grp.no, '添加项目至组 ' + grp.no, 'グループ ' + grp.no + ' に項目追加'][L] + '">' +
          '<span>＋</span> ' + ['항목 추가 (' + nextSubBadge + ')', 'Add Item (' + nextSubBadge + ')', 'Thêm mục (' + nextSubBadge + ')', '添加项目 (' + nextSubBadge + ')', '項目追加 (' + nextSubBadge + ')'][L] +
        '</div>' : '';

      var kids = (!isCollapsed && renderKids) ? '<div style="display:flex;flex-direction:column;gap:6px;margin-bottom:8px">' +
        visKids.map(function (c) {
          var on = (cur === c.svc && (V.activeNavSub ? V.activeNavSub === c.id : true));
          // 18.11.26 (12): 선택한 항목은 서비스 색으로 꽉 채워 한눈에 보이게
          var activeBorder = on ? 'background:' + c.color + ';border-color:' + c.color + ';box-shadow:0 0 0 3px ' + c.border + '66, 0 6px 14px rgba(0,0,0,0.22);transform:scale(1.02);' : 'box-shadow:0 1px 2px rgba(0,0,0,0.04);';
          var mdbLock = !on && V.mdbActive && V.mdbActive();
          var rawLabel = (V.getLocalizedItemLabel ? V.getLocalizedItemLabel(c, L) : (c.label[L] || c.label[0]));
          var labelText = rawLabel.replace(/\n/g, '<br>');
          var fullTooltip = c.badge + ': ' + rawLabel.replace(/\n/g, ' ');
          var isCustItem = c.isCustom || (c.id && c.id.indexOf('custom-') === 0);
          var delItemFn = isCustItem ? 'removeCustomSidebarItem' : 'hideNavItem';

          return '<div class="lv2-nav-card' + (on ? ' lv2-nav-on' : '') + (mdbLock ? ' lv2-nav-lock' : '') + '" id="sb_' + c.id + '" title="' + esc(fullTooltip) + '" onclick="AppV2.selectSubItem(\'' + grp.id + '\',\'' + c.id + '\',\'' + c.svc + '\')" ' +
            'style="--lv2c:' + c.color + ';border-color:' + c.border + ';background:' + c.bg + ';' + activeBorder + '">' +
              '<span class="lv2-nav-badge" style="background:' + c.color + '">' +
                c.badge +
              '</span>' +
              '<span class="lv2-nav-label" style="color:' + (on ? '#fff' : c.color) + '">' +
                labelText +
              '</span>' +
              (on ? '<span class="lv2-nav-chk">✔</span>' : '') +
              (groupEdit && !c.noDelete ? '<span class="lv2-custom-card-del" onclick="event.stopPropagation();AppV2.' + delItemFn + '(\'' + c.id + '\')" title="' + ['이 항목 삭제', 'Delete this item', 'Xóa mục này', '删除此项', 'この項目を削除'][L] + '"></span>' : '') +
            '</div>';
        }).join('') + addItemBtn + '</div>' : (addItemBtn ? '<div style="margin-bottom:8px">' + addItemBtn + '</div>' : '');

      return head + kids;
    }).join('');

    // 사이드바에서 뺀 서비스의 과거 이력을 보고 있으면 안내를 띄운다
    // English: Notice banner when inspecting retired services (GF, RC, GT)
    var retired = ['GF', 'RC', 'GT'];
    if (cur && retired.indexOf(cur) >= 0) {
      html += '<div style="margin-top:8px;padding:7px 9px;background:#fef3c7;border:1px solid #fcd34d;' +
        'border-radius:6px;font-size:10px;color:#92400e;line-height:1.4">🔒 ' +
        ['종료된 서비스의 이력을 보는 중입니다 (신규 작성 불가)',
         'Viewing a retired service record (read-only)',
         'Đang xem dịch vụ đã ngưng (chỉ đọc)',
         '正在查看已停用服务的记录（只读）',
         '終了したサービスの履歴を表示中（読み取り専用）'][L] + '</div>';
    }
    // + Add New Service Group Button (Master Admin only) — creates a brand-new group, so
    // it isn't scoped to any single group's edit toggle; stays available to admin directly.
    if (isAdminUser) {
      var nextNo = (V.getNextGroupNo ? V.getNextGroupNo() : 5);
      var addBtnLabel = ['＋ 새 서비스 그룹 추가 (' + nextNo + ')', '＋ Add Service Group (' + nextNo + ')', '＋ Thêm nhóm dịch vụ mới (' + nextNo + ')', '＋ 添加新服务组 (' + nextNo + ')', '＋ 新規サービスグループ追加 (' + nextNo + ')'][L];
      var addBtnTitle = ['새 서비스 그룹 생성 (5, 6, 7...)', 'Create new service group (5, 6, 7...)', 'Tạo nhóm dịch vụ mới (5, 6, 7...)', '创建新服务组 (5, 6, 7...)', '新規サービスグループ作成 (5, 6, 7...)'][L];
      html += '<div class="lv2-add-svc-btn" onclick="AppV2.openAddNewGroupModal()" title="' + addBtnTitle + '">' +
        addBtnLabel +
      '</div>';
    }

    g.innerHTML = html;
    // innerHTML 교체가 버튼을 지우므로 매 렌더마다 다시 붙인다
    try { V.mdbAddSidebarBtn(); } catch (e) {}
  };

  V.clickGroup = function (id) {
    V.handleGroupClick(id);
  };

  V.selectSub = function (svc) {
    if (typeof selectSvc === 'function') selectSvc(svc); // ← v1 원본 로직 그대로 호출
    V.buildGrid();
  };

  // ═════════════════════════════════════════════════════════════════════════
  //  3. 세부항목 탭 — 1.기사(1-A/1-B/1-C) · 2.손님(2-A/2-B),  견적B/C 제거
  //     ★ textTpl 인덱스는 그대로 (1,4,6 / 2,5 / 7). 저장된 이력 식별자이기 때문.
  //     English: Detail Tabs: 1.Driver (1-A/1-B/1-C) · 2.Guest (2-A/2-B)
  // ═════════════════════════════════════════════════════════════════════════
  V.DETAIL = [
    { no: '1', kind: 'driver', color: '#2563eb', bgOff: '#eff6ff', bdOff: '#93c5fd', fgOff: '#1e40af',
      label: ['1. 기사', '1. Driver', '1. Tài xế', '1. 司机', '1. ドライバー'],
      children: [
        { id: '1-A', tpl: 1, label: ['1-A 견적요청', '1-A Request Quote', '1-A Y/c báo giá', '1-A 请求报价', '1-A 見積依頼'] },
        { id: '1-B', tpl: 4, label: ['1-B 견적발송', '1-B Send Quote', '1-B Gửi báo giá', '1-B 发送报价', '1-B 見積送付'] },
        { id: '1-C', tpl: 6, label: ['1-C 기사확정', '1-C Driver Confirm', '1-C XN tài xế', '1-C 司机确认', '1-C ドライバー確定'] },
      ] },
    { no: '2', kind: 'guest', color: '#16a34a', bgOff: '#f0fdf4', bdOff: '#86efac', fgOff: '#166534',
      label: ['2. 손님', '2. Guest', '2. Khách', '2. 客户', '2. お客様'],
      children: [
        { id: '2-A', tpl: 2, label: ['2-A 견적안내', '2-A Quote Info', '2-A Báo giá cho khách', '2-A 报价说明', '2-A 見積案内'] },
        { id: '2-B', tpl: 5, label: ['2-B 손님확정', '2-B Guest Confirm', '2-B XN của khách', '2-B 客户确认', '2-B お客様確定'] },
      ] },
  ];
  V.HIDDEN_TPLS = [3, 8, 9];

  V.initTplBtnBar = function () {
    var bar = $('tplBtnBar');
    if (!bar) return;
    var L = (typeof lang === 'number') ? lang : 0;
    var cur = (typeof textTpl === 'number') ? textTpl : 0;
    var isAdminUser = (V.isMasterAdmin && V.isMasterAdmin());
    var tplCustom = V.tplCustom || { hidden: [], added: [], labels: {} };

    var cols = V.DETAIL.map(function (grp) {
      // Each category (1. Driver / 2. Guest) has its OWN pencil toggle — editing Driver's
      // buttons never exposes Guest's, and vice versa.
      var isMaster = isAdminUser && !!V.tplEditMode[grp.no];
      var pencilTitle = isMaster
        ? ['편집 끝내기', 'Done editing', 'Xong chỉnh sửa', '完成编辑', '編集終了'][L]
        : ['이 그룹 편집', 'Edit this group', 'Chỉnh sửa nhóm này', '编辑此组', 'このグループを編集'][L];
      var head = '<div style="display:flex;align-items:center;gap:5px;padding:3px 5px;margin-bottom:3px;' +
        'border-bottom:2px solid ' + grp.color + '">' +
        '<span style="width:15px;height:15px;border-radius:4px;background:' + grp.color +
        ';color:#fff;font-size:9px;font-weight:900;display:inline-flex;align-items:center;justify-content:center">' +
        grp.no + '</span><span style="font-size:11px;font-weight:800;color:' + grp.color + '">' +
        (grp.label[L] || grp.label[0]).replace(/^\d\.\s*/, '') + '</span>' +
        (isAdminUser ? '<span class="lv2-group-edit-toggle' + (isMaster ? ' on' : '') + '" style="margin-left:auto" ' +
          'onclick="event.stopPropagation();AppV2.toggleTplEditMode(\'' + grp.no + '\')" title="' + pencilTitle + '">✏️</span>' : '') +
        '</div>';

      var visChildren = grp.children.filter(function (c) { return tplCustom.hidden.indexOf(c.id) === -1; })
        .concat((tplCustom.added || []).filter(function (c) { return String(c.groupNo) === String(grp.no); }));

      var btns = visChildren.map(function (c) {
        var on = cur === c.tpl;
        var lbl = V.lt(tplCustom.labels[c.id] || c.label, L, V.isPerLang(c.label) ? c.label : null) || c.label[0];
        var mainBtn = '<button onclick="AppV2.selectTab(' + c.tpl + ')" ondblclick="event.stopPropagation();AppV2.inlineEditTplChildLabel(this,\'' + c.id + '\')" ' +
          'title="' + esc(['더블클릭하여 이름 수정', 'Double-click to edit label', 'Nhấp đúp để sửa nhãn', '双击编辑名称', 'ダブルクリックで名前を編集'][L]) + '" style="font-size:11px;padding:4px 6px;' +
          'border:1.5px solid ' + (on ? grp.color : grp.bdOff) + ';border-radius:5px;cursor:pointer;flex:1;min-width:0;' +
          'background:' + (on ? grp.color : grp.bgOff) + ';color:' + (on ? '#fff' : grp.fgOff) + ';' +
          'font-weight:' + (on ? 800 : 600) + ';line-height:1.25;text-align:left;font-family:inherit;' +
          'opacity:' + (on ? 1 : 0.55) + ';transition:opacity .15s">' + esc(lbl) + '</button>';
        if (!isMaster) return mainBtn;
        return '<div style="display:flex;align-items:stretch;gap:2px;width:100%">' + mainBtn +
          '<span class="lv2-nav-edit-btn" onclick="event.stopPropagation();AppV2.inlineEditTplChildLabel(this.previousElementSibling,\'' + c.id + '\')" title="' +
            esc(['이름 수정', 'Edit label', 'Sửa nhãn', '编辑名称', '名前を編集'][L]) + '">✏️</span>' +
          '<span class="lv2-custom-card-del" onclick="event.stopPropagation();AppV2.removeTplChild(\'' + c.id + '\')" title="' +
            esc(['이 버튼 삭제', 'Delete this button', 'Xóa nút này', '删除此按钮', 'このボタンを削除'][L]) + '"></span>' +
        '</div>';
      }).join('');

      // Wrapped in the same flex row shape as the buttons above (main + edit + minus) so the
      // clickable Add button lines up to the same width as just the label button, not the
      // full row width that includes the ✏️/− icon columns.
      var addBtn = isMaster ? '<div style="display:flex;align-items:stretch;gap:2px;width:100%;margin-top:2px">' +
        '<button type="button" onclick="AppV2.openAddTplModal(\'' + grp.no + '\')" style="' +
          'flex:1;min-width:0;font-size:10px;padding:4px 6px;border:1px dashed #94a3b8;border-radius:5px;background:#f8fafc;' +
          'color:#475569;cursor:pointer;font-family:inherit;font-weight:700">' +
          esc(['＋ 버튼 추가', '＋ Add Button', '＋ Thêm nút', '＋ 添加按钮', '＋ ボタン追加'][L]) + '</button>' +
        '<span style="width:18px;flex-shrink:0"></span>' +
        '<span style="width:18px;flex-shrink:0"></span>' +
      '</div>' : '';

      return '<div style="display:flex;flex-direction:column;gap:3px;flex:1">' + head + btns + addBtn + '</div>';
    }).join('');

    // 숨긴 탭(견적B/C 등)의 과거 이력을 복원한 상태면 그 탭 버튼만 임시로 되살린다.
    // (그러지 않으면 이력을 열었는데 어떤 탭도 선택돼 보이지 않아 직원이 혼란스럽다)
    var legacy = '';
    if (V.HIDDEN_TPLS.indexOf(cur) >= 0) {
      var name = (typeof TPL_LABELS !== 'undefined' && TPL_LABELS[cur]) || ('T' + cur);
      if (typeof _tplLabelDisplay === 'function') name = _tplLabelDisplay(name);
      legacy = '<div style="margin-top:5px;padding:5px 8px;background:#fef3c7;border:1px solid #fcd34d;' +
        'border-radius:6px;font-size:10px;color:#92400e">📄 ' +
        ['과거 이력 (' + name + ') — 읽기 전용 표시',
         'Legacy record (' + name + ') — read-only',
         'Bản ghi cũ (' + name + ')', '历史记录 (' + name + ')', '過去の履歴 (' + name + ')'][L] + '</div>';
    }

    bar.innerHTML = '<div style="display:flex;gap:6px;align-items:stretch;width:100%">' + cols + '</div>' + legacy;

    // G.캘린더용 버튼(textTpl 7)은 v1 원본 렌더를 그대로 쓴다 — 위치·동작 변경 없음
    var calWrap = $('calTplBtnWrap');
    if (calWrap) {
      var on7 = cur === 7;
      calWrap.innerHTML = '<button onclick="AppV2.selectTab(7)" style="font-size:13px;padding:5px 14px;' +
        'border:2.5px solid ' + (on7 ? '#d97706' : '#f59e0b') + ';border-radius:8px;cursor:pointer;background:' +
        (on7 ? 'linear-gradient(135deg,#f59e0b,#d97706)' : 'linear-gradient(135deg,#fbbf24,#f59e0b)') +
        ';color:#fff;font-weight:900;white-space:nowrap;font-family:inherit;opacity:' + (on7 ? 1 : 0.45) + '">📅 G. ' +
        ['캘린더용', 'For Calendar', 'Dùng cho lịch', '日历用', 'カレンダー用'][L] + '</button>';
    }
  };

  V.selectTab = function (i) {
    if (typeof selectTextTpl === 'function') selectTextTpl(i); // ← v1 원본 로직 그대로
  };

  // ═════════════════════════════════════════════════════════════════════════
  //  3-c. 세부항목 탭 버튼 커스터마이즈 — 각 버튼 수정(✏️)/삭제(−), 그룹별 추가(＋).
  //     버튼이 가리키는 tpl 번호(텍스트 생성 로직)는 고정 자산이라 새로 만들 수
  //     없다 — "추가"는 V.HIDDEN_TPLS 에 있는 기존 템플릿(견적B/D2배정리뷰/견적C
  //     등)을 다시 노출하는 것뿐이다. 삭제된 버튼의 tpl 은 V.HIDDEN_TPLS 로 되돌아가
  //     이력 복원 시 read-only 배너 처리가 계속 정확히 동작한다 — 사이드바 항목
  //     숨김(hideNavItem)과 동일한 "화면에서만 숨김, 이력은 그대로" 원칙.
  //     English: Per-button edit/remove + per-group add for the detail tabs.
  //     "Add" only re-surfaces an existing hidden template (can't invent a new
  //     tpl number — the text-generation logic behind it is fixed). Removing a
  //     button pushes its tpl back into V.HIDDEN_TPLS so legacy history for it
  //     still renders with the read-only banner, matching the sidebar's
  //     hide-only-from-view / never-break-history convention.
  // ═════════════════════════════════════════════════════════════════════════
  V.TPL_CUSTOM_KEY = 'app_v2_tpl_custom';
  V.tplCustom = { hidden: [], added: [], labels: {} };
  // Per-category (1. Driver / 2. Guest) edit-mode toggle for the template button bar —
  // session-only, mirrors the sidebar's per-group pencil pattern.
  V.tplEditMode = {};
  V.toggleTplEditMode = function (groupNo) {
    if (!V.isMasterAdmin || !V.isMasterAdmin()) return;
    if (!groupNo) return;
    var wasOn = !!V.tplEditMode[groupNo];
    V.tplEditMode[groupNo] = !wasOn;
    if (V.initTplBtnBar) V.initTplBtnBar();
    if (wasOn && V._layoutDirty && typeof V.saveLayout === 'function') V.saveLayout();
  };
  V.loadTplCustom = function () {
    try {
      var s = JSON.parse(localStorage.getItem(V.TPL_CUSTOM_KEY) || '{}');
      V.tplCustom = { hidden: s.hidden || [], added: s.added || [], labels: s.labels || {} };
    } catch (e) { V.tplCustom = { hidden: [], added: [], labels: {} }; }
  };
  V.saveTplCustom = function () {
    try { localStorage.setItem(V.TPL_CUSTOM_KEY, JSON.stringify(V.tplCustom)); } catch (e) {}
    if (V.markCustomizationDirty && !V._applyingRemoteCustomizations) V.markCustomizationDirty();
  };

  V.findTplChild = function (childId) {
    var found = null;
    V.DETAIL.forEach(function (g) {
      g.children.forEach(function (c) { if (c.id === childId) found = { child: c, groupNo: g.no, custom: false }; });
    });
    if (!found) {
      (V.tplCustom.added || []).forEach(function (c) { if (c.id === childId) found = { child: c, groupNo: c.groupNo, custom: true }; });
    }
    return found;
  };

  // True if some OTHER visible button (built-in, not hidden) or custom-added button still
  // triggers this same tpl number — used before re-flagging a tpl as "legacy-only" on delete,
  // since two buttons are now allowed to share one tpl (see openAddTplModal).
  V.tplStillReferenced = function (tpl, excludeChildId) {
    var found = false;
    V.DETAIL.forEach(function (g) {
      g.children.forEach(function (c) {
        if (c.id !== excludeChildId && c.tpl === tpl && V.tplCustom.hidden.indexOf(c.id) === -1) found = true;
      });
    });
    (V.tplCustom.added || []).forEach(function (c) {
      if (c.id !== excludeChildId && c.tpl === tpl) found = true;
    });
    return found;
  };

  // Inline edit — same in-place pattern as "Airport Pickup Fields" (V.inlineEditFieldLabel /
  // V.inlineEditSectionTitle): the button's own text turns into an <input> right where it
  // is, instead of a separate popup modal.
  V.inlineEditTplChildLabel = function (btnEl, childId) {
    if (!V.isMasterAdmin()) return;
    if (!btnEl || btnEl.querySelector('input')) return;
    var f = V.findTplChild(childId);
    if (!f) return;
    var L = (typeof lang === 'number' && lang >= 0 && lang <= 4) ? lang : 1;
    var currentText = btnEl.textContent.trim();
    var origHtml = btnEl.innerHTML;

    var input = document.createElement('input');
    input.type = 'text';
    input.value = currentText;
    input.style.cssText = 'font-size:11px;padding:2px 4px;border:1.5px solid #2563eb;border-radius:4px;font-family:inherit;width:100%;max-width:100%;outline:none;background:#fff;color:#0f172a;box-sizing:border-box;';
    input.onclick = function (e) { e.stopPropagation(); };
    input.ondblclick = function (e) { e.stopPropagation(); };

    btnEl.innerHTML = '';
    btnEl.appendChild(input);
    input.focus();
    input.select();

    var committed = false;
    function commit() {
      if (committed) return;
      committed = true;
      var newText = input.value.trim();
      if (!newText || newText === currentText) {
        btnEl.innerHTML = origHtml;
        return;
      }
      V.tplCustom.labels[childId] = V.mlSet(V.tplCustom.labels[childId], L, newText);
      V.saveTplCustom();
      V.initTplBtnBar();
      if (typeof toast === 'function') {
        toast(['이름 변경 완료: ', 'Renamed to: ', 'Đã đổi tên: ', '已更名为: ', '名前変更完了: '][L] + newText, 'ok');
      }
    }

    input.onblur = commit;
    input.onkeydown = function (e) {
      if (e.key === 'Enter') {
        e.preventDefault();
        input.blur();
      } else if (e.key === 'Escape') {
        committed = true;
        btnEl.innerHTML = origHtml;
      }
    };
  };

  V.removeTplChild = function (childId) {
    if (!V.isMasterAdmin()) return;
    var f = V.findTplChild(childId);
    if (!f) return;
    var L = (typeof lang === 'number' && lang >= 0 && lang <= 4) ? lang : 1;
    var displayLabel = V.lt(V.tplCustom.labels[childId] || f.child.label, L, V.isPerLang(f.child.label) ? f.child.label : null) || f.child.label[0];
    var tag = displayLabel;
    V.showConfirmModal({
      icon: '🗑️',
      title: ['버튼 삭제 ' + tag, 'Delete ' + tag + ' button', 'Xóa nút ' + tag, '删除按钮 ' + tag, tag + ' ボタンを削除'][L],
      message: ['버튼만 사라지며, 이 양식으로 이미 저장된 과거 이력은 그대로 조회할 수 있습니다.', 'This only removes the button — past records already saved with this template can still be viewed normally.', 'Chỉ ẩn nút — các bản ghi cũ đã lưu với mẫu này vẫn xem được bình thường.', '仅隐藏按钮 — 使用此模板已保存的历史记录仍可正常查看。', 'ボタンのみ削除され、このテンプレートで保存済みの過去の記録は引き続き閲覧できます。'][L],
      confirmText: ['버튼 삭제', 'Delete Button', 'Xóa nút', '删除按钮', 'ボタン削除'][L],
      confirmColor: '#dc2626',
      cancelText: ['취소', 'Cancel', 'Hủy', '取消', 'キャンセル'][L],
      onConfirm: function () {
        if (f.custom) {
          V.tplCustom.added = (V.tplCustom.added || []).filter(function (c) { return c.id !== childId; });
        } else if (V.tplCustom.hidden.indexOf(childId) === -1) {
          V.tplCustom.hidden.push(childId);
        }
        delete V.tplCustom.labels[childId];
        // Multiple buttons can share one tpl now (see openAddTplModal) — only re-flag it as
        // "legacy-only" if no other visible button still reaches it.
        if (!V.tplStillReferenced(f.child.tpl, childId) && V.HIDDEN_TPLS.indexOf(f.child.tpl) === -1) {
          V.HIDDEN_TPLS.push(f.child.tpl);
        }
        V.saveTplCustom();
        V.initTplBtnBar();
        if (typeof toast === 'function') {
          toast(['버튼이 삭제되었습니다: ', 'Button deleted: ', 'Đã xóa nút: ', '按钮已删除: ', 'ボタンが削除されました: '][L] + displayLabel, 'ok');
        }
      }
    });
  };

  // All numbered templates (1-9) are offered every time — a tpl number is just "which
  // text-generation logic this button triggers" and multiple buttons are free to share
  // one (e.g. two differently-named shortcuts that both produce the Quote text). So this
  // never runs out of options; the admin always types their own name for the new button.
  V.openAddTplModal = function (groupNo) {
    if (!V.isMasterAdmin()) return;
    var L = (typeof lang === 'number' && lang >= 0 && lang <= 4) ? lang : 1;
    var old = document.getElementById('lv2-tpladd-modal');
    if (old) old.remove();

    var tplOptions = [1, 2, 3, 4, 5, 6, 7, 8, 9].map(function (t) {
      var nm = (typeof TPL_LABELS !== 'undefined' && TPL_LABELS[t] && typeof TPL_LABEL_I18N !== 'undefined' && TPL_LABEL_I18N[TPL_LABELS[t]])
        ? TPL_LABEL_I18N[TPL_LABELS[t]][L] : ('T' + t);
      return { t: t, nm: nm };
    });

    var modal = document.createElement('div');
    modal.id = 'lv2-tpladd-modal';
    modal.style.cssText = 'position:fixed;inset:0;z-index:99999;background:rgba(15,23,42,.65);backdrop-filter:blur(3px);' +
      'display:flex;align-items:center;justify-content:center;padding:16px';
    modal.innerHTML =
      '<div style="background:#fff;border-radius:14px;width:100%;max-width:360px;padding:20px 18px;box-shadow:0 25px 60px rgba(0,0,0,.45);font-family:inherit">' +
        '<h4 style="font-size:14px;font-weight:900;color:#0f172a;margin-bottom:14px">' +
          esc(['버튼 추가', 'Add Button', 'Thêm nút', '添加按钮', 'ボタン追加'][L]) + '</h4>' +
        '<div style="margin-bottom:12px">' +
          '<label style="display:block;font-size:11px;font-weight:700;color:#334155;margin-bottom:4px">' +
            esc(['버튼 이름', 'Button Name', 'Tên nút', '按钮名称', 'ボタン名'][L]) + '</label>' +
          '<input id="lv2-tpladd-name" placeholder="' + esc(['예: 새 버튼', 'e.g. New Button', 'vd: Nút mới', '例：新按钮', '例：新しいボタン'][L]) + '" ' +
            'style="width:100%;box-sizing:border-box;padding:9px 12px;border:1.5px solid #cbd5e1;border-radius:8px;font-size:12px;outline:none">' +
        '</div>' +
        '<div style="margin-bottom:18px">' +
          '<label style="display:block;font-size:11px;font-weight:700;color:#334155;margin-bottom:4px">' +
            esc(['이 버튼이 생성할 양식', 'Text it should generate', 'Mẫu văn bản sẽ tạo', '生成的文本模板', 'このボタンが生成するテキスト'][L]) + '</label>' +
          '<select id="lv2-tpladd-tpl" style="width:100%;box-sizing:border-box;padding:9px 12px;border:1.5px solid #cbd5e1;border-radius:8px;font-size:12px">' +
            tplOptions.map(function (o) { return '<option value="' + o.t + '">' + esc(o.nm) + '</option>'; }).join('') +
          '</select>' +
        '</div>' +
        '<div style="display:flex;gap:10px;justify-content:flex-end">' +
          '<button type="button" id="lv2-tpladd-cancel" style="padding:8px 16px;border:1px solid #cbd5e1;background:#f8fafc;color:#475569;border-radius:8px;font-size:12px;font-weight:700;cursor:pointer;font-family:inherit">' +
            esc(['취소', 'Cancel', 'Hủy', '取消', 'キャンセル'][L]) + '</button>' +
          '<button type="button" id="lv2-tpladd-submit" style="padding:8px 20px;border:none;background:#2563eb;color:#fff;font-weight:700;border-radius:8px;font-size:12px;cursor:pointer;font-family:inherit">' +
            esc(['추가', 'Add', 'Thêm', '添加', '追加'][L]) + '</button>' +
        '</div>' +
      '</div>';
    document.body.appendChild(modal);

    var close = function () { modal.remove(); };
    modal.onclick = function (e) { if (e.target === modal) close(); };
    document.getElementById('lv2-tpladd-cancel').onclick = close;

    var inpName = document.getElementById('lv2-tpladd-name');
    var selTpl = document.getElementById('lv2-tpladd-tpl');
    var nameByTpl = {};
    tplOptions.forEach(function (o) { nameByTpl[o.t] = o.nm; });

    // Pre-fill with the picked template's suggested name and keep it in sync while the
    // admin hasn't typed anything of their own — this is what lets the fix below tell
    // "just accepted the suggestion" apart from "typed a real custom name".
    inpName.value = nameByTpl[selTpl.value] || '';
    inpName.setAttribute('data-dirty', '0');
    inpName.oninput = function () { inpName.setAttribute('data-dirty', '1'); };
    selTpl.onchange = function () {
      if (inpName.getAttribute('data-dirty') === '0') inpName.value = nameByTpl[selTpl.value] || '';
    };
    inpName.focus();
    inpName.select();

    var submit = function () {
      var name = inpName.value.trim();
      if (!name) {
        inpName.focus();
        inpName.style.borderColor = '#dc2626';
        return;
      }
      var tpl = parseInt(selTpl.value, 10);
      // Untouched suggestion (still exactly the auto-generated name for the chosen
      // template) → store the real 5-language label so this button keeps translating
      // when the language is switched, same as a built-in button. Only an actually
      // customized name gets frozen as a fixed string (see the language-switch bug fix).
      var useCustom = inpName.getAttribute('data-dirty') === '1' && name !== nameByTpl[tpl];
      close();
      V.addTplChild(groupNo, tpl, useCustom ? name : null);
    };
    document.getElementById('lv2-tpladd-submit').onclick = submit;
    inpName.onkeydown = function (e) {
      if (e.key === 'Enter') submit();
      else if (e.key === 'Escape') close();
    };
  };

  V.addTplChild = function (groupNo, tpl, customName) {
    var L = (typeof lang === 'number' && lang >= 0 && lang <= 4) ? lang : 1;
    var nm = customName
      ? V.mlSet(null, L, customName)
      : ((typeof TPL_LABELS !== 'undefined' && TPL_LABELS[tpl] && typeof TPL_LABEL_I18N !== 'undefined' && TPL_LABEL_I18N[TPL_LABELS[tpl]])
        ? TPL_LABEL_I18N[TPL_LABELS[tpl]] : ['T' + tpl, 'T' + tpl, 'T' + tpl, 'T' + tpl, 'T' + tpl]);
    var id = 'tplcustom-' + tpl + '-' + Date.now();
    V.tplCustom.added = V.tplCustom.added || [];
    V.tplCustom.added.push({ id: id, groupNo: groupNo, tpl: tpl, label: nm.slice() });
    // This tpl is now reachable through a real button again, so it's no longer "legacy-only".
    V.HIDDEN_TPLS = (V.HIDDEN_TPLS || []).filter(function (t) { return t !== tpl; });
    V.saveTplCustom();
    V.initTplBtnBar();
    if (typeof toast === 'function') {
      toast(['버튼이 추가되었습니다: ', 'Button added: ', 'Đã thêm nút: ', '按钮已添加: ', 'ボタンが追加されました: '][L] + V.lt(nm, L), 'ok');
    }
  };

  // ═════════════════════════════════════════════════════════════════════════
  //  4. C3 [메신저] — 왓츠앱/위챗/카톡/잘로 4개를 앱종류(select)+값(input) 1개로 통합.
  //     index.html 의 EXTRA_FIELDS 는 'messenger' 항목 하나만 가진다(직접 수정). C4/C5 없음.
  //     English: C3 [Messenger] — WhatsApp/WeChat/Kakao/Zalo consolidated into one
  //     app-type + value field directly in index.html's EXTRA_FIELDS. No more C4/C5.
  // ═════════════════════════════════════════════════════════════════════════

  /** 이력 복원 시 구 whatsapp/zalo/kakao/wechat 값 중 하나를 새 messenger 칸으로 옮겨준다 */
  /** English: Migrate legacy per-app contact values to the consolidated messenger field on restore */
  V.migrateContactOnRestore = function (state) {
    if (!state) return;
    if (state.messenger) return; // 이미 신규 필드로 저장된 이력이면 손대지 않는다
    var order = ['whatsapp', 'zalo', 'kakao', 'wechat'];
    for (var i = 0; i < order.length; i++) {
      var app = order[i];
      if (state[app]) {
        state.messenger = state[app];
        state.messengerType = app;
        break;
      }
    }
  };

  // ═════════════════════════════════════════════════════════════════════════
  //  5. '4. 정기투어' 상세 템플릿 — T.AE 의 필드 정의를 지정 포맷으로 교체
  //     ★ T.AE 키 자체와 code:'SAE', cal 값은 유지 → 과거 AE 이력 복원 정상 동작
  //     English: Scheduled Tour service name and template patches
  // ═════════════════════════════════════════════════════════════════════════
  V.patchScheduledTour = function () {
    if (typeof SVC_NAMES !== 'undefined' && SVC_NAMES) {
      SVC_NAMES['AE'] = ['정기투어', 'Scheduled Tour', 'Tour định kỳ', '定期游览', '定期ツアー'];
    }
  };

  // ═════════════════════════════════════════════════════════════════════════
  //  6. AI 자동분석 — 클라이언트 직접 호출을 서버 경유로 전환
  //     v1 은 window.cowork.askClaude() 를 브라우저에서 직접 호출했다.
  //     v2 는 /api/v2/ai/parse 로 보내 서버가 Gemini 를 호출한다(키 노출 없음).
  //     ★ 서버가 없거나 실패하면 v1 경로로 자동 폴백 → 기존 기능이 죽지 않는다.
  //     English: Server-side Gemini AI parsing bridge with fallback to original client parser
  // ═════════════════════════════════════════════════════════════════════════
  V.aiParse = function (raw, hintSvc) {
    return V.authHeaders().then(function (headers) {
      return fetch('/api/v2/ai/parse', {
        method: 'POST',
        headers: headers,
        body: JSON.stringify({ raw: raw, hintSvc: hintSvc || '' }),
      });
    }).then(function (r) {
      if (!r.ok) throw new Error('ai_http_' + r.status);
      return r.json();
    });
  };

  // v1 이 쓰던 window.cowork.askClaude 를 서버 경유로 갈아끼운다.
  // 반환 형식(JSON 문자열)을 v1 이 기대하는 그대로 맞춰주므로 doAnalyze() 는 무수정.
  if (!window.cowork) window.cowork = {};
  keep('askClaude', window.cowork.askClaude);
  window.cowork.askClaude = function (prompt, attachments) {
    // v1 프롬프트에서 원문만 추출 (""" ... """ 사이)
    var m = String(prompt || '').match(/"""([\s\S]*?)"""/);
    var raw = m ? m[1] : String(prompt || '');
    return V.aiParse(raw, (typeof curSvc !== 'undefined' ? curSvc : '')).then(function (res) {
      // v1 doAnalyze() 는 {"serviceType":"","fields":{...}} 형태의 문자열을 기대한다
      var fields = Object.assign({}, res.fields);
      // v2.0: 서버가 아직 구 whatsapp/zalo/kakao/wechat 개별키로 응답해도 새 messenger 필드로 승계
      if (!fields.messenger) {
        var mOrder = ['whatsapp', 'zalo', 'kakao', 'wechat'];
        for (var mi = 0; mi < mOrder.length; mi++) {
          if (fields[mOrder[mi]]) { fields.messenger = fields[mOrder[mi]]; fields.messengerType = mOrder[mi]; break; }
        }
      }
      // v3.3: 서버가 주는 UI 키 뷰(name/landing_time/address/passengers …)를 그대로 넘긴다.
      // doAnalyze() 는 이 키로만 바인딩하므로 배열 순서 추측이 끼어들 여지가 없다.
      // 구버전 서버(uiFields 없음)와도 호환되도록 없으면 내부 id 에서 만들어 준다.
      var uiFields = res.uiFields || {
        name: fields.guestName || '',
        date: fields.date || '',
        airport: fields.airport || '',
        landing_time: fields.flight || '',
        address: fields.dest || '',
        passengers: fields.pax || '',
        luggage: fields.luggage || '',
        memo: fields.memo || '',
      };
      return JSON.stringify({
        serviceType: res.serviceType || '',
        fields: fields,
        uiFields: uiFields,
        confidence: typeof res.confidence === 'number' ? res.confidence : null,
        usedFallback: !!res.usedFallback,
        notes: res.notes || '',
      });
    }).catch(function (e) {
      // 서버 경로 실패 → v1 원본이 있으면 그대로 폴백
      if (typeof V.originals.askClaude === 'function') return V.originals.askClaude(prompt, attachments);
      throw e;
    });
  };

  // ═════════════════════════════════════════════════════════════════════════
  //  8. 로그인 화면 분리 (요구사항 2) — Supabase Auth
  //     직원 폼 / 관리자 폼 모두 Supabase(이메일 또는 아이디 + 비밀번호)로 로그인하고,
  //     Google OAuth 와 비밀번호 재설정을 함께 제공한다. 권한/역할은 public.profiles 와
  //     get_my_access() 가 정본이며, /api/v2/* 는 Authorization: Bearer 로 호출한다.
  //     English: Login Screen Split backed by Supabase Auth (password + Google + recovery)
  // ═════════════════════════════════════════════════════════════════════════
  V.v2User = null;

  // ── Supabase Auth ─────────────────────────────────────────────────────────
  //  연결은 src/lib/supabaseClient.js 한 곳에서만 만든다. 이 파일은 classic script 라
  //  동적 import() 로 불러온다(index.html <head> 의 importmap 이 CDN 으로 연결).
  //  세션은 localStorage('app-auth')에 저장되고 supabase-js 가 자동 갱신한다 —
  //  예전 Secure 쿠키처럼 http://LAN-IP 에서 버려지지 않는다.
  V.sb = function () {
    return import('/src/lib/browserClient.js').then(function (m) { return m.getSupabase(); });
  };

  // 예전 CSRF 이중제출 토큰 — Bearer 인증으로 바뀌어 쓰지 않는다(기존 호출부 호환용).
  V.csrf = function () { return ''; };

  /** 현재 access token. 만료가 임박하면 getSession() 이 갱신한 토큰을 돌려준다. */
  V.sbToken = function () {
    return V.sb().then(function (sb) { return sb.auth.getSession(); })
      .then(function (r) { return (r.data && r.data.session && r.data.session.access_token) || null; })
      .catch(function () { return null; });
  };

  // /api/log requires a signed-in account. The v1 code calls it with plain fetch()
  // (index.html, _LOG_API), so add the current session token to those calls here
  // instead of editing every call site. Other requests pass through untouched.
  (function wrapLogFetch() {
    if (window.__lvLogFetchWrapped || typeof window.fetch !== 'function') return;
    window.__lvLogFetchWrapped = true;
    var nativeFetch = window.fetch.bind(window);
    window.fetch = function (input, init) {
      var url = typeof input === 'string' ? input : (input && input.url) || '';
      var path = url.indexOf(location.origin) === 0 ? url.slice(location.origin.length) : url;
      if (path.indexOf('/api/log') !== 0) return nativeFetch(input, init);
      return V.sbToken().then(function (t) {
        var opts = Object.assign({}, init || {});
        var h = new Headers(opts.headers || (typeof input !== 'string' && input.headers) || {});
        if (t && !h.has('Authorization')) h.set('Authorization', 'Bearer ' + t);
        opts.headers = h;
        return nativeFetch(input, opts);
      });
    };
  })();

  V.authHeaders = function (extra) {
    return V.sbToken().then(function (t) {
      var h = Object.assign({ 'Content-Type': 'application/json' }, extra || {});
      if (t) h.Authorization = 'Bearer ' + t;
      return h;
    });
  };

  /** 프로필 + 유효권한(public.get_my_access) → 예전 로그인 응답과 같은 {ok, user} 모양 */
  V.loadAccess = function () {
    return V.sb().then(function (sb) { return sb.rpc('get_my_access'); }).then(function (r) {
      if (r.error || !r.data) return null;
      V.v2User = r.data;
      if (V.syncLayoutFromServer) V.syncLayoutFromServer();
      return { ok: true, user: r.data };
    });
  };

  // 세션 복원 / 401 재시도용. single-flight — 동시에 여러 번 불려도 한 번만 돈다.
  V._refreshing = null;
  V.v2Refresh = function (force) {
    if (V._refreshing) return V._refreshing;
    V._refreshing = V.sb().then(function (sb) {
      return (force ? sb.auth.refreshSession() : sb.auth.getSession()).then(function (r) {
        return (r.data && r.data.session) ? V.loadAccess() : null;
      });
    })
      .catch(function () { return null; })
      .then(function (d) { V._refreshing = null; return d; });
    return V._refreshing;
  };

  // 실패 사유 — 설정 패널 오류 UI(serverNotReadyBox)와 로그인 폼이 함께 읽는다.
  V.v2AuthError = null;

  /** 아이디(eric) 또는 이메일 + 비밀번호로 로그인. 실패 시 null + V.v2AuthError */
  V.sbSignIn = function (login, password) {
    V.v2AuthError = null;
    login = String(login || '').trim();
    if (!login || !password) return Promise.resolve(null);
    var fail = function (status, code) { V.v2AuthError = { status: status, data: { error: code } }; return null; };
    return V.sb().then(function (sb) {
      var lookup = login.indexOf('@') > -1
        ? Promise.resolve({ data: login })
        : sb.rpc('login_email', { p_login: login });
      return lookup.then(function (r) {
        if (!r || !r.data) return fail(401, 'invalid_credentials');
        return sb.auth.signInWithPassword({ email: r.data, password: password }).then(function (res) {
          if (res.error) {
            return res.error.status === 429 ? fail(429, 'too_many_attempts') : fail(401, 'invalid_credentials');
          }
          return V.loadAccess().then(function (d) {
            if (d && d.user.isActive) return d;
            // 활성 프로필이 없다 → 접근 요청을 남기고 로그아웃
            return Promise.resolve(sb.rpc('request_access')).catch(function () {})
              .then(function () { return sb.auth.signOut(); })
              .then(function () { return fail(403, 'account_disabled'); });
          });
        });
      });
    }).catch(function () { return fail(0, 'network'); });
  };

  /** 로그인 화면으로 복귀 (세션 없음 / 다른 탭에서 로그아웃 / 비활성 계정) */
  V.showLoginScreen = function () {
    V.v2User = null;
    sessionStorage.removeItem('sbd_auth');
    try { localStorage.removeItem('sbd_auth'); } catch (e) {}
    document.documentElement.classList.remove('is-authenticated');
    var ls = $('loginScreen'), as = $('appScreen');
    if (as) as.style.display = 'none';
    if (ls) ls.style.display = 'flex';
    setTimeout(function () { try { V.fitLoginCard(); } catch (e) {} }, 0);
  };

  /**
   * v2 로그인이 성공했을 때 v1 화면을 "로그인된 상태" 로 전환한다.
   * index.html 의 doLogin 성공 분기와 동일한 순서를 따른다.
   */
  V.enterAppAsV2User = function (d) {
    var u = (d && d.user) || {};
    var name = u.username || u.displayName || '';
    if (!name) return false;

    sessionStorage.setItem('sbd_auth', name);
    try { localStorage.setItem('sbd_auth', name); } catch (e) {}
    document.documentElement.classList.add('is-authenticated');

    var err = $('loginErr');
    if (err) { err.style.display = 'none'; err.textContent = ''; }

    var ls = $('loginScreen'), as = $('appScreen');
    if (ls) ls.style.display = 'none';
    if (as) { as.style.display = 'flex'; as.style.flexDirection = 'row'; }

    if (typeof initApp === 'function') initApp();
    V.refreshSettingsVisibility();
    V.mountSettingsFab();
    try { V.mountPhraseEditBtn(); } catch (e) {}
    return true;
  };

  // 설정 패널의 "여기서 바로 재인증" 폼이 부르는 이름 — Supabase 로그인으로 연결만 바꾼다.
  V.bridgeV2Session = function (username, password) {
    return V.sbSignIn(username, password).then(function (d) {
      if (d) V.refreshSettingsVisibility();
      return d;
    });
  };

  /**
   * 로그인 화면 분리 구성 (Setup Login Screen Split)
   * - 직원 로그인(상담) 서브타이틀 삽입
   * - 하단 관리자 섹션에 👤 ADMIN ID 입력 필드 추가
   * English: Insert employee consultation subtitle and Admin ID/PW login gate
   */
  V.setupLoginSplit = function () {
    var mgrBtn = $('mgrToggleBtn'), mgrBtnTxt = $('mgrToggleBtnTxt'), mgrSection = $('mgrSection');
    var mgrPwLbl = $('mgrPwLbl'), loginTitle = $('loginTitleTxt');
    if (!mgrBtn || !mgrSection || !mgrPwLbl) return; // 마크업이 다르면 조용히 스킵(안전)

    // 중앙 폼 — "직원 로그인 (상담)" 서브타이틀 (1회만 삽입)
    // English: Insert subtitle for employee consultation login if not already present in static HTML
    if (loginTitle && !$('loginStaffSub') && !$('lv2-staff-subtitle')) {
      var sub = document.createElement('div');
      sub.id = 'lv2-staff-subtitle';
      sub.style.cssText = 'font-size:12px;font-weight:700;color:#0f172a;margin:3px 0 16px;text-align:center';
      sub.textContent = '직원 로그인 (상담) · Employee Login (Consultation)';
      loginTitle.insertAdjacentElement('afterend', sub);
    }

    // 하단 토글 버튼 — "Start as Manager" → "관리자 로그인"
    // English: Update toggle button text to Admin Login
    if (mgrBtnTxt && !mgrBtnTxt.textContent.includes('Admin')) {
      mgrBtnTxt.textContent = '관리자 로그인 · Admin Login';
    }

    // 관리자 섹션 헤더 (1회만 삽입)
    // English: Insert header for Admin Login section if not already present
    if (!$('mgrSectionTitle') && !$('lv2-admin-subtitle')) {
      var t = document.createElement('div');
      t.id = 'lv2-admin-subtitle';
      t.style.cssText = 'font-size:12px;font-weight:800;color:#b45309;margin-bottom:10px;text-align:center';
      t.textContent = '🔐 관리자 로그인 · Admin Login';
      mgrSection.insertBefore(t, mgrSection.firstChild);
    }

    // 관리자 ID 입력칸 — 요구사항 "둘 다 ID/PW 방식" (1회만 삽입, 비밀번호 라벨 바로 앞)
    // English: Insert Admin ID input field before Password input if not already present
    if (!$('mgrId')) {
      mgrPwLbl.insertAdjacentHTML('beforebegin',
        '<label class="login-label" id="mgrIdLbl">👤 ADMIN ID</label>' +
        '<input class="login-inp" id="mgrId" type="text" placeholder="관리자 아이디" autocomplete="username" style="margin-bottom:14px">');
      var idEl = $('mgrId');
      if (idEl) {
        idEl.addEventListener('keydown', function (e) {
          if (e.key === 'Enter') { var p = $('mgrPw'); if (p) p.focus(); }
        });
      }
    }
  };

  // ── 로그인 폼 → Supabase Auth ───────────────────────────────────────────
  //  v1 doLogin / doManagerLogin 은 index.html 안의 하드코딩 해시(USERS /
  //  ADMIN_ACCOUNTS / MANAGER_ACCOUNTS)를 브라우저에서 비교했다 — 더 이상 쓰지 않는다.
  //  두 폼 모두 Supabase 로 로그인하고, 관리자 폼은 역할(ADMIN/MANAGER)만 추가로 본다.
  var LOGIN_MSG = {
    empty:     ['아이디와 비밀번호를 모두 입력해주세요', 'Please enter both ID and password', 'Vui lòng nhập cả ID và mật khẩu', '请输入账号和密码', 'IDとパスワードの両方を入力してください'],
    checking:  ['확인 중...', 'Checking...', 'Đang kiểm tra...', '验证中...', '確認中...'],
    invalid:   ['❌ 아이디 또는 비밀번호가 틀렸습니다', '❌ Incorrect ID or password', '❌ Sai ID hoặc mật khẩu', '❌ ID或密码错误', '❌ IDまたはパスワードが誤り'],
    locked:    ['⏳ 시도가 너무 많습니다. 잠시 후 다시 시도하세요', '⏳ Too many attempts. Please wait and try again', '⏳ Quá nhiều lần thử. Vui lòng thử lại sau', '⏳ 尝试过多，请稍后再试', '⏳ 試行が多すぎます。しばらくしてから再試行してください'],
    disabled:  ['🚫 승인 대기 중이거나 비활성화된 계정입니다. 관리자에게 활성화를 요청하세요', '🚫 This account is pending approval or deactivated. Ask an admin to activate it', '🚫 Tài khoản đang chờ duyệt hoặc đã bị vô hiệu hóa. Hãy liên hệ quản trị viên', '🚫 账户待审批或已停用，请联系管理员激活', '🚫 アカウントは承認待ちまたは無効です。管理者に有効化を依頼してください'],
    network:   ['⚠ 서버에 연결할 수 없습니다. 잠시 후 다시 시도하세요', '⚠ Cannot reach the server. Please try again', '⚠ Không thể kết nối máy chủ. Vui lòng thử lại', '⚠ 无法连接服务器，请重试', '⚠ サーバーに接続できません。再試行してください'],
    notAdmin:  ['❌ 관리자 계정이 아닙니다', '❌ Not an admin account', '❌ Không phải tài khoản quản trị', '❌ 不是管理员账户', '❌ 管理者アカウントではありません'],
    adminOnly: ['❌ 관리자 전용 페이지입니다', '❌ Admin-only page', '❌ Trang chỉ dành cho quản trị viên', '❌ 仅限管理员页面', '❌ 管理者専用ページです'],
  };
  function _L() { return (typeof lang === 'number') ? lang : 0; }

  V.loginMsg = function (key, rawText) {
    var err = $('loginErr');
    if (!err) return;
    var text = rawText || (key ? LOGIN_MSG[key][_L()] : '');
    err.style.display = text ? 'block' : 'none';
    err.textContent = text;
  };

  V.authErrKey = function () {
    var c = (V.v2AuthError && V.v2AuthError.data && V.v2AuthError.data.error) || '';
    return { too_many_attempts: 'locked', account_disabled: 'disabled', network: 'network' }[c] || 'invalid';
  };

  /** gate: 'staff'(중앙 폼) | 'admin'(하단 관리자 폼) */
  V.sbLoginFromForm = function (idElId, pwElId, btnId, gate) {
    var id = (($(idElId) || {}).value || '').trim();
    var pw = ($(pwElId) || {}).value || '';
    var btn = $(btnId);
    var adminOnlyDomain = (typeof _IS_ADMIN_ONLY_DOMAIN !== 'undefined') && _IS_ADMIN_ONLY_DOMAIN;
    if (!id || !pw) { V.loginMsg('empty'); return Promise.resolve(); }
    if (adminOnlyDomain && gate === 'staff') { V.loginMsg('adminOnly'); return Promise.resolve(); }

    var label = btn ? btn.textContent : '';
    if (btn) { btn.disabled = true; btn.textContent = LOGIN_MSG.checking[_L()]; }
    return V.sbSignIn(id, pw).then(function (d) {
      if (!d) { V.loginMsg(V.authErrKey()); return; }
      var role = d.user.role;
      var allowed = gate === 'staff' || role === 'ADMIN' || (role === 'MANAGER' && !adminOnlyDomain);
      if (!allowed) {
        return V.sb().then(function (sb) { return sb.auth.signOut(); })
          .then(function () { V.v2User = null; V.loginMsg('notAdmin'); });
      }
      V.loginMsg(null);
      V.enterAppAsV2User(d);
    }).then(function () {
      if (btn) { btn.disabled = false; btn.textContent = label; }
      var p = $(pwElId); if (p) p.value = '';
    });
  };

  if (typeof window.doLogin === 'function') keep('doLogin', window.doLogin);
  window.doLogin = function () { return V.sbLoginFromForm('loginId', 'loginPw', 'loginBtn', 'staff'); };

  if (typeof window.doManagerLogin === 'function') keep('doManagerLogin', window.doManagerLogin);
  window.doManagerLogin = function () { return V.sbLoginFromForm('mgrId', 'mgrPw', 'mgrBtn', 'admin'); };

  // 로그아웃: Supabase 세션을 먼저 폐기한 뒤 v1 화면 정리는 원본 그대로.
  //  (v1 원본은 마지막에 없는 #gcalBtn 을 건드려 throw 할 수 있어 순서가 중요하다)
  if (typeof window.doLogoutConfirmed === 'function') {
    keep('doLogoutConfirmed', window.doLogoutConfirmed);
    window.doLogoutConfirmed = function () {
      V.v2User = null;
      V.sb().then(function (sb) { return sb.auth.signOut(); }).catch(function () {});
      return V.originals.doLogoutConfirmed.apply(this, arguments);
    };
  }

  // ══════════════════════════════════════════════════════════════════════
  //  "NEW VERSION 2.0" 버전 표시 — 화면 좌상단 고정
  //  예전에는 설정 모달 헤더 안에만 있어서 모달을 열어야만 보였다.
  //  항상 보이도록 position:fixed 로 좌상단에 고정한다.
  //  ★ pointer-events:none — 배지 아래의 버튼/메뉴 클릭을 가로막지 않는다.
  //  ★ z-index 3100 — 설정 모달(3000) 위에 서서 모달을 열어도 가려지지 않는다.
  // ══════════════════════════════════════════════════════════════════════
  V.VERSION_LABEL = 'NEW VERSION ' + (((typeof APP_VERSION === 'string' && APP_VERSION.match(/\d+\.\d+/)) || [''])[0]);

  V.mountVersionBadge = function () {
    // Disabled to prevent floating badge overlapping the sidebar brand
    var old = $('lv2-version-badge');
    if (old && old.parentNode) old.parentNode.removeChild(old);
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', function () { V.mountVersionBadge(); });
  } else {
    V.mountVersionBadge();
  }

  // ── 새로고침 세션 복원 ────────────────────────────────────────
  //  index.html 의 auto-login 은 localStorage 의 sbd_auth(이름 문자열)만 보고 화면을 연다.
  //  이제 화면을 열어둘지는 Supabase 세션이 결정한다: 세션이 없거나 비활성 계정이면
  //  로그인 화면으로 되돌리고, 있으면 sbd_auth 를 프로필의 username 으로 맞춘다.
  //  (Google OAuth / 비밀번호 재설정 링크로 돌아온 경우도 supabase-js 가 URL 의 ?code 를
  //   세션으로 교환한 뒤 여기로 들어온다.)
  // ★ Cloudflare Rocket Loader 등으로 이 파일이 "load" 이후에 실행될 수 있어
  //   readyState 를 먼저 확인한다(아래 if 문).
  // Return from the "link my recovery email" mail: capture the one-time code NOW (supabase-js
  // may clear it from the URL first) and finish after the normal session restore below.
  var _lvLink = (function () {
    var pend = 0;
    try { pend = Number(localStorage.getItem('lv_link_pending')) || 0; } catch (e) {}
    if (!pend || Date.now() - pend > 30 * 60 * 1000) return null;       // no request started here in the last 30 min
    var q = new URLSearchParams(location.search), h = new URLSearchParams(location.hash.replace(/^#/, ''));
    var code = q.get('code'), err = h.get('error_description') || q.get('error_description') || h.get('error_code');
    if (!code && !err) return null;
    try { localStorage.removeItem('lv_link_pending'); } catch (e) {}
    if (err && location.hash) history.replaceState(history.state, '', location.pathname + location.search);
    return { code: code, err: err };
  })();

  function _v2RefreshOnLoad() {
    var qs = new URLSearchParams(location.search);
    var oauthErr = qs.get('error_description');
    var recovery = qs.get('lv_recovery') === '1';
    if (oauthErr || recovery || _lvLink) {
      ['error', 'error_code', 'error_description', 'lv_recovery', 'code'].forEach(function (k) { qs.delete(k); });
      var q = qs.toString();
      history.replaceState(history.state, '', location.pathname + (q ? '?' + q : '') + location.hash);
    }

    V.v2Refresh().then(function (d) {
      if (!d || !d.user || !d.user.isActive) {
        V.showLoginScreen();
        if (_lvLink) { _lvLink = null; setTimeout(function () { V.loginMsg(null, ACCT_TXT.signInFirst[_L()]); }, 300); return; }
        if (oauthErr) {
          V.loginMsg(null, '❌ ' + oauthErr);
        } else if (d && d.user) {
          V.fileAccessRequestAndSignOut();
          V.loginMsg('disabled');
        } else {
          // 세션은 있는데 프로필이 없다 (Google 첫 로그인 / 가입 후 메일 확인) → 요청 남기고 안내
          V.fileAccessRequestAndSignOut().then(function (had) { if (had) V.loginMsg(null, SIGNUP_TXT.noAccess[_L()]); });
        }
        return;
      }
      if (recovery) V.showSetPasswordModal();
      if (_lvLink) { var ll = _lvLink; _lvLink = null; setTimeout(function () { V._finishEmailLink(ll); }, 800); }

      var as = $('appScreen');
      var shown = !!(as && as.style.display && as.style.display !== 'none');
      var saved = (sessionStorage.getItem('sbd_auth') || '').toLowerCase();
      if (!shown) {
        V.enterAppAsV2User(d);
      } else if (saved === String(d.user.username).toLowerCase()) {
        V.refreshSettingsVisibility();
        V.mountSettingsFab();
        try { V.mountPhraseEditBtn(); } catch (e) {}
      } else {
        // v1 이 다른 이름으로 이미 initApp() 을 돌렸다 — 이름을 맞추고 한 번만 다시 연다.
        sessionStorage.setItem('sbd_auth', d.user.username);
        try { localStorage.setItem('sbd_auth', d.user.username); } catch (e) {}
        location.reload();
      }
    });
  }
  if (document.readyState === 'complete') {
    _v2RefreshOnLoad();
  } else {
    window.addEventListener('load', _v2RefreshOnLoad);
  }

  // 다른 탭에서 로그아웃 → 이 탭도 로그인 화면으로. 재설정 링크 → 새 비밀번호 입력.
  // (콜백 안에서 Supabase API 를 await 하면 교착될 수 있어 DOM 작업만 한다.)
  V.sb().then(function (sb) {
    sb.auth.onAuthStateChange(function (event) {
      if (event === 'SIGNED_OUT') V.showLoginScreen();
      if (event === 'PASSWORD_RECOVERY') setTimeout(V.showSetPasswordModal, 0);
    });
  }).catch(function () {});

  // ── Google 로그인 / 비밀번호 찾기 / 새 비밀번호 설정 ────────────────────
  var AUTH_TXT = {
    google:     ['Google로 계속하기', 'Continue with Google', 'Tiếp tục với Google', '使用 Google 继续', 'Googleで続行'],
    forgot:     ['비밀번호를 잊으셨나요?', 'Forgot password?', 'Quên mật khẩu?', '忘记密码？', 'パスワードをお忘れですか？'],
    forgotT:    ['비밀번호 재설정', 'Reset password', 'Đặt lại mật khẩu', '重置密码', 'パスワード再設定'],
    forgotM:    ['가입한 이메일 또는 아이디를 입력하면 재설정 링크를 보내드립니다.', 'Enter your email or ID and we will send a reset link.', 'Nhập email hoặc ID để nhận liên kết đặt lại.', '输入邮箱或账号，我们将发送重置链接。', 'メールまたはIDを入力すると再設定リンクを送信します。'],
    forgotSent: ['등록된 계정이면 재설정 메일을 보냈습니다. 메일함을 확인하세요.', 'If the account exists, a reset email has been sent.', 'Nếu tài khoản tồn tại, email đặt lại đã được gửi.', '如果账户存在，重置邮件已发送。', 'アカウントが存在する場合、再設定メールを送信しました。'],
    newPwT:     ['새 비밀번호 설정', 'Set a new password', 'Đặt mật khẩu mới', '设置新密码', '新しいパスワードを設定'],
    newPwM:     ['8자 이상 입력하세요.', 'At least 8 characters.', 'Tối thiểu 8 ký tự.', '至少 8 个字符。', '8文字以上で入力してください。'],
    newPwOk:    ['비밀번호가 변경되었습니다', 'Password updated', 'Đã đổi mật khẩu', '密码已更新', 'パスワードを変更しました'],
  };
  // Supabase → Authentication → URL Configuration 의 Redirect URLs 에 이 주소가 등록돼 있어야 한다.
  function _returnUrl(extra) { return location.origin + location.pathname + (extra || ''); }

  V.signInWithGoogle = function () {
    V.loginMsg(null);
    V.sb().then(function (sb) {
      return sb.auth.signInWithOAuth({
        provider: 'google',
        options: { redirectTo: _returnUrl(), queryParams: { prompt: 'select_account' } },
      });
    }).then(function (r) {
      if (r && r.error) V.loginMsg(null, '❌ ' + r.error.message);
    }).catch(function () { V.loginMsg('network'); });
  };

  V.showForgotPasswordModal = function () {
    var L = _L();
    V.showPromptModal({
      icon: '🔑', title: AUTH_TXT.forgotT[L], message: AUTH_TXT.forgotM[L],
      type: 'text', placeholder: 'email@example.com',
      value: (($('loginId') || {}).value || '').trim(),
      onConfirm: function (val) {
        var login = String(val || '').trim();
        if (!login) return;
        V.sb().then(function (sb) {
          var lookup = login.indexOf('@') > -1 ? Promise.resolve({ data: login }) : sb.rpc('login_email', { p_login: login });
          return lookup.then(function (r) {
            if (!r || !r.data) return null;   // 없는 계정도 같은 안내 — 계정 존재 여부를 노출하지 않는다
            if (/@users\.noemail\.invalid$/i.test(r.data)) return { noEmail: true };   // username-only account
            return sb.auth.resetPasswordForEmail(r.data, { redirectTo: _returnUrl('?lv_recovery=1') });
          });
        }).then(function (res) {
          if (res && res.noEmail) V.showModalToast(SIGNUP_TXT.noEmailPw[L], true);
          else if (res && res.error && res.error.status === 429) V.showModalToast(LOGIN_MSG.locked[L], true);
          else V.showModalToast(AUTH_TXT.forgotSent[L], false);
        }).catch(function () { V.showModalToast(LOGIN_MSG.network[L], true); });
      },
    });
  };

  V.showSetPasswordModal = function () {
    if ($('lv2-prompt-modal')) return;
    var L = _L();
    V.showPromptModal({
      icon: '🔒', title: AUTH_TXT.newPwT[L], message: AUTH_TXT.newPwM[L],
      type: 'password', minLength: 8,
      onConfirm: function (pw) {
        V.sb().then(function (sb) { return sb.auth.updateUser({ password: pw }); }).then(function (r) {
          if (r.error) { V.showModalToast(r.error.message, true); V.showSetPasswordModal(); return; }
          V.showModalToast(AUTH_TXT.newPwOk[L], false);
        }).catch(function () { V.showModalToast(LOGIN_MSG.network[L], true); });
      },
    });
  };

  // ── My account: link a recovery email (option 2) ─────────────────────────
  //  A username-only account has a hidden stand-in email, so it cannot reset its password by mail.
  //  Here the person links a real address. Supabase's own mailer sends a verification link to it
  //  (through a throw-away client, so this session is untouched); opening the link in this browser
  //  returns to the site with ?code=… (remembered via localStorage lv_link_pending), and POST /api/v2/account/email moves the address onto the account.
  //  Strings below are model-written: native review needed (ko/vi/zh/ja).
  var ACCT_TXT = {
    btn:      ['👤 내 계정', '👤 My account', '👤 Tài khoản', '👤 我的账号', '👤 マイアカウント'],
    title:    ['내 계정', 'My account', 'Tài khoản của tôi', '我的账号', 'マイアカウント'],
    username: ['아이디', 'Username', 'Tên đăng nhập', '用户名', 'ユーザー名'],
    recEmail: ['복구 이메일', 'Recovery email', 'Email khôi phục', '恢复邮箱', '復旧用メール'],
    none:     ['등록된 이메일이 없습니다. 비밀번호를 잊으면 관리자에게 문의해야 합니다.', 'No email linked. If you forget your password you must ask an administrator.', 'Chưa liên kết email. Nếu quên mật khẩu, bạn phải nhờ quản trị viên.', '未绑定邮箱。忘记密码时只能联系管理员。', 'メールが未登録です。パスワードを忘れた場合は管理者に連絡が必要です。'],
    linked:   ['이 이메일로 비밀번호를 재설정할 수 있습니다.', 'You can reset your password by email.', 'Bạn có thể đặt lại mật khẩu qua email.', '可通过该邮箱重置密码。', 'このメールでパスワードを再設定できます。'],
    send:     ['인증 링크 보내기', 'Send verification link', 'Gửi liên kết xác minh', '发送验证链接', '確認リンクを送信'],
    sent:     ['인증 링크를 보냈습니다. 이 브라우저에서 메일의 링크를 열어주세요.', 'Verification link sent. Open the link in the email in this same browser.', 'Đã gửi liên kết xác minh. Hãy mở liên kết trong email ngay trên trình duyệt này.', '验证链接已发送，请在此浏览器中打开邮件里的链接。', '確認リンクを送信しました。このブラウザでメールのリンクを開いてください。'],
    badEmail: ['올바른 이메일을 입력해주세요', 'Please enter a valid email', 'Vui lòng nhập email hợp lệ', '请输入有效的邮箱', '有効なメールを入力してください'],
    rate:     ['메일을 너무 자주 보냈습니다. 잠시 후 다시 시도하세요.', 'Too many emails sent. Please try again later.', 'Đã gửi quá nhiều email. Vui lòng thử lại sau.', '发送邮件过于频繁，请稍后再试。', 'メールの送信が多すぎます。しばらくしてからお試しください。'],
    fail:     ['메일을 보낼 수 없습니다', 'Could not send the email', 'Không thể gửi email', '无法发送邮件', 'メールを送信できませんでした'],
    done:     ['복구 이메일이 연결되었습니다', 'Recovery email linked', 'Đã liên kết email khôi phục', '恢复邮箱已绑定', '復旧用メールを登録しました'],
    inUse:    ['이미 다른 계정에서 사용 중인 이메일입니다', 'That email already belongs to another account', 'Email này đã thuộc về tài khoản khác', '该邮箱已属于其他账号', 'そのメールは既に別のアカウントで使われています'],
    badLink:  ['링크가 만료되었거나 이 브라우저에서 시작한 요청이 아닙니다. 다시 시도하세요.', 'The link expired or was not started in this browser. Please try again.', 'Liên kết đã hết hạn hoặc không được bắt đầu từ trình duyệt này. Hãy thử lại.', '链接已过期，或不是在此浏览器中发起的。请重试。', 'リンクの期限切れ、またはこのブラウザで開始したものではありません。もう一度お試しください。'],
    close:    ['닫기', 'Close', 'Đóng', '关闭', '閉じる'],
    signInFirst: ['먼저 로그인한 뒤 메일의 링크를 다시 열어주세요.', 'Sign in first, then open the link in the email again.', 'Hãy đăng nhập trước, rồi mở lại liên kết trong email.', '请先登录，然后再次打开邮件中的链接。', '先にログインしてから、メールのリンクをもう一度開いてください。'],
  };
  var STANDIN_RE = /@users\.noemail\.invalid$/i;

  /** Separate Supabase client for the verification mail: own storage key, so the signed-in session is untouched. */
  function _verifyClient() {
    return Promise.all([
      fetch('/api/public-config', { cache: 'no-store' }).then(function (r) { return r.json(); }),
      import('@supabase/supabase-js'),
    ]).then(function (a) {
      return a[1].createClient(a[0].supabaseUrl, a[0].supabaseAnonKey, {
        auth: { persistSession: true, autoRefreshToken: false, detectSessionInUrl: false, flowType: 'pkce', storageKey: 'app-verify' },
      });
    });
  }

  V.showAccountModal = function () {
    var L = _L(), me = V.v2User || {}, email = me.email || '', standIn = STANDIN_RE.test(email);
    var old = $('lv2-acct-modal'); if (old) old.remove();
    var m = document.createElement('div');
    m.id = 'lv2-acct-modal';
    m.style.cssText = 'position:fixed;inset:0;z-index:5000;background:rgba(15,23,42,.65);display:flex;align-items:center;justify-content:center;padding:16px';
    m.innerHTML =
      '<div role="dialog" aria-modal="true" aria-labelledby="lv2-acct-ttl" style="background:#fff;border-radius:14px;width:100%;max-width:420px;padding:22px 20px;box-shadow:0 25px 60px rgba(0,0,0,.45);text-align:left">' +
        '<h4 id="lv2-acct-ttl" style="font-size:15px;font-weight:900;color:#0f172a;margin:0 0 12px">' + esc(ACCT_TXT.title[L]) + '</h4>' +
        '<div style="font-size:12px;color:#475569;margin-bottom:4px">' + esc(ACCT_TXT.username[L]) + ': <b style="color:#0f172a">' + esc(me.username || '') + '</b></div>' +
        '<div style="font-size:12px;color:#475569;margin-bottom:10px">' + esc(ACCT_TXT.recEmail[L]) + ': <b style="color:#0f172a">' + (standIn ? '—' : esc(email)) + '</b></div>' +
        '<p style="font-size:11px;color:#64748b;line-height:1.5;margin:0 0 10px">' + esc(standIn ? ACCT_TXT.none[L] : ACCT_TXT.linked[L]) + '</p>' +
        (standIn
          ? '<label for="lv2-acct-email" style="position:absolute;left:-9999px">' + esc(ACCT_TXT.recEmail[L]) + '</label>' +
            '<input id="lv2-acct-email" type="email" autocomplete="email" placeholder="email@example.com" style="width:100%;box-sizing:border-box;padding:10px 12px;border:1.5px solid #cbd5e1;border-radius:8px;font-size:13px;font-family:inherit">' +
            '<button id="lv2-acct-send" type="button" style="margin-top:10px;padding:9px 16px;background:#2563eb;color:#fff;border:none;border-radius:8px;font-size:12px;font-weight:700;cursor:pointer;font-family:inherit">' + esc(ACCT_TXT.send[L]) + '</button>'
          : '') +
        '<div id="lv2-acct-msg" role="status" style="font-size:11px;min-height:16px;margin:10px 0 0"></div>' +
        '<div style="display:flex;justify-content:flex-end;margin-top:12px"><button id="lv2-acct-close" type="button" style="padding:9px 16px;background:#f1f5f9;color:#475569;border:1px solid #cbd5e1;border-radius:8px;font-size:12px;font-weight:700;cursor:pointer;font-family:inherit">' + esc(ACCT_TXT.close[L]) + '</button></div>' +
      '</div>';
    document.body.appendChild(m);
    var msg = function (t, ok) { var e = $('lv2-acct-msg'); e.style.color = ok ? '#15803d' : '#dc2626'; e.textContent = t; };
    $('lv2-acct-close').onclick = function () { m.remove(); };
    m.onclick = function (e) { if (e.target === m) m.remove(); };
    m.addEventListener('keydown', function (e) { if (e.key === 'Escape') m.remove(); });
    if (!standIn) return;
    $('lv2-acct-email').focus();
    $('lv2-acct-send').onclick = function () {
      var em = ($('lv2-acct-email').value || '').trim().toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(em) || STANDIN_RE.test(em)) { msg(ACCT_TXT.badEmail[L]); return; }
      var btn = $('lv2-acct-send'); btn.disabled = true; msg('');
      _verifyClient().then(function (vc) {
        return vc.auth.signInWithOtp({ email: em, options: { shouldCreateUser: true, emailRedirectTo: _returnUrl() } });
      }).then(function (r) {
        if (r.error) throw r.error;
        try { localStorage.setItem('lv_link_pending', String(Date.now())); } catch (e) {}
        msg(ACCT_TXT.sent[L], true);
      }).catch(function (e) {
        msg(e && (e.status === 429 || /rate|seconds/i.test(e.message || '')) ? ACCT_TXT.rate[L] : ACCT_TXT.fail[L]);
        btn.disabled = false;
      });
    };
  };

  /** Back from the verification mail (signed in on this browser): swap the stand-in email for the verified one. */
  V._finishEmailLink = function (ll) {
    var L = _L();
    if (!ll || !ll.code || ll.err) { V.showModalToast(ACCT_TXT.badLink[L], true); return; }
    _verifyClient().then(function (vc) {
      return vc.auth.exchangeCodeForSession(ll.code).then(function (r) {
        if (r.error || !r.data || !r.data.session) throw new Error('bad_link');
        var tok = r.data.session.access_token;
        return v2fetch('/api/v2/account/email', { method: 'POST', body: { verifyToken: tok } })
          .then(function () { return vc.auth.signOut({ scope: 'local' }).catch(function () {}); });
      });
    }).then(function () {
      return V.v2Refresh(true);
    }).then(function () {
      V.showModalToast(ACCT_TXT.done[L], false);
      V.showAccountModal();
    }).catch(function (e) {
      var inUse = e && e.data && e.data.error === 'email_in_use';
      V.showModalToast(inUse ? ACCT_TXT.inUse[L] : ACCT_TXT.badLink[L], true);
    });
  };

  // ── 로그인 화면: 탭(로그인 / 계정 만들기) + 가입 ─────────────────────────
  //  가입은 접근 권한을 주지 않는다: Supabase Auth 계정만 생기고(트리거 handle_new_user 은
  //  초대받지 않은 사용자를 무시한다), 관리자가 볼 "접근 요청" 한 줄만 남긴 뒤 로그아웃한다.
  //  승인 = 설정 → 직원 계정에서 같은 이메일로 계정 추가.
  var SIGNUP_TXT = {
    signin:    ['로그인', 'Sign in', 'Đăng nhập', '登录', 'ログイン'],
    create:    ['계정 만들기', 'Create account', 'Tạo tài khoản', '创建账号', 'アカウント作成'],
    fullName:  ['이름', 'Full name', 'Họ và tên', '姓名', '氏名'],
    email:     ['이메일', 'Email', 'Email', '邮箱', 'メールアドレス'],
    password:  ['비밀번호 (6자 이상)', 'Password (min 6 characters)', 'Mật khẩu (tối thiểu 6 ký tự)', '密码（至少6位）', 'パスワード（6文字以上）'],
    pwShort:   ['비밀번호는 6자 이상이어야 합니다', 'Password must be at least 6 characters', 'Mật khẩu phải có ít nhất 6 ký tự', '密码至少6位', 'パスワードは6文字以上にしてください'],
    needAll:   ['이름, 이메일, 비밀번호를 모두 입력해주세요', 'Please enter your name, email and password', 'Vui lòng nhập họ tên, email và mật khẩu', '请输入姓名、邮箱和密码', '氏名・メール・パスワードをすべて入力してください'],
    google:    ['Google로 계속하기', 'Continue with Google', 'Tiếp tục với Google', '使用 Google 继续', 'Googleで続行'],
    // Email OR username sign-up. Strings below are model-written: need native review (ko/vi/zh/ja).
    emailOrUser: ['이메일 또는 아이디', 'Email or username', 'Email hoặc tên đăng nhập', '邮箱或用户名', 'メールまたはユーザー名'],
    needAll2:  ['이름, 이메일(또는 아이디), 비밀번호를 모두 입력해주세요', 'Please enter your name, email or username, and password', 'Vui lòng nhập họ tên, email hoặc tên đăng nhập và mật khẩu', '请输入姓名、邮箱或用户名和密码', '氏名・メールまたはユーザー名・パスワードをすべて入力してください'],
    badUser:   ['아이디는 2~32자이며 @를 포함할 수 없습니다', 'Username must be 2 to 32 characters and cannot contain @', 'Tên đăng nhập dài 2 đến 32 ký tự và không chứa @', '用户名需为2到32个字符，且不能包含 @', 'ユーザー名は2〜32文字で、@は使えません'],
    userTaken: ['이미 사용 중인 아이디입니다', 'That username is already taken', 'Tên đăng nhập này đã được sử dụng', '该用户名已被使用', 'そのユーザー名は既に使われています'],
    tooMany:   ['시도 횟수가 너무 많습니다. 잠시 후 다시 시도하세요', 'Too many attempts. Please try again later', 'Quá nhiều lần thử. Vui lòng thử lại sau', '尝试次数过多，请稍后再试', '試行回数が多すぎます。しばらくしてからやり直してください'],
    captcha:   ['보안 확인을 완료해주세요', 'Please complete the security check', 'Vui lòng hoàn tất bước xác minh bảo mật', '请完成安全验证', 'セキュリティ確認を完了してください'],
    noEmailPw: ['이 계정에는 이메일이 없어 메일로 비밀번호를 재설정할 수 없습니다. 관리자에게 비밀번호 재설정(또는 이메일 등록)을 요청하세요.', 'This account has no email, so a reset email cannot be sent. Ask an administrator to reset your password or add an email.', 'Tài khoản này không có email nên không thể gửi email đặt lại. Hãy nhờ quản trị viên đặt lại mật khẩu hoặc thêm email.', '该账号没有邮箱，无法通过邮件重置密码。请联系管理员重置密码或添加邮箱。', 'このアカウントにはメールがないため、再設定メールを送れません。管理者にパスワード再設定またはメール登録を依頼してください。'],
    failed:   ['계정을 만들 수 없습니다', 'Could not create the account.', 'Không thể tạo tài khoản.', '无法创建账号', 'アカウントを作成できませんでした'],
    registered:['이미 가입된 이메일입니다. 로그인해 주세요.', 'This email already has an account. Sign in instead.', 'Email này đã có tài khoản. Hãy đăng nhập.', '该邮箱已有账号，请直接登录。', 'このメールは登録済みです。ログインしてください。'],
    pending:   ['계정이 만들어졌습니다. 관리자가 승인해야 로그인할 수 있습니다.', 'Account created. An administrator must approve your access before you can sign in.', 'Đã tạo tài khoản. Quản trị viên cần phê duyệt trước khi bạn đăng nhập.', '账号已创建，需管理员批准后才能登录。', 'アカウントを作成しました。管理者の承認後にログインできます。'],
    confirm:   ['메일함에서 확인 링크를 눌러주세요. 그 후 관리자가 승인해야 합니다.', 'Check your email and click the confirmation link. After that an administrator must approve your access.', 'Hãy kiểm tra email và bấm liên kết xác nhận. Sau đó quản trị viên cần phê duyệt.', '请查收邮件并点击确认链接，之后需管理员批准。', 'メールの確認リンクをクリックしてください。その後、管理者の承認が必要です。'],
    noAccess:  ['이 계정은 아직 승인되지 않았습니다. 접근 요청을 관리자에게 보냈습니다.', 'This account has no access yet. An access request was sent to the administrators.', 'Tài khoản này chưa có quyền truy cập. Đã gửi yêu cầu tới quản trị viên.', '该账号尚无访问权限，已向管理员发送申请。', 'このアカウントにはまだアクセス権がありません。管理者に申請を送りました。'],
  };

  V.signupMsg = function (text, ok) {
    var m = $('signupMsg'); if (!m) return;
    m.className = 'login-err' + (ok ? ' login-ok' : '');
    m.style.display = text ? 'block' : 'none';
    m.textContent = text || '';
  };

  V.setLoginTab = function (signup) {
    var lf = $('loginForm'), sf = $('signupForm');
    if (lf) lf.style.display = signup ? 'none' : '';
    if (sf) sf.style.display = signup ? '' : 'none';
    [['tabSignin', !signup], ['tabSignup', signup]].forEach(function (p) {
      var b = $(p[0]); if (!b) return;
      b.classList.toggle('active', p[1]);
      b.setAttribute('aria-selected', p[1] ? 'true' : 'false');
    });
    V.loginMsg(null);
    V.signupMsg(null);
    try { V.fitLoginCard(); } catch (e) {}
  };

  /** 활성 프로필이 없는 계정: 접근 요청을 남기고 로그아웃. 세션이 있었으면 true. */
  V.fileAccessRequestAndSignOut = function () {
    return V.sb().then(function (sb) {
      return sb.auth.getSession().then(function (r) {
        if (!r.data || !r.data.session) return false;
        return Promise.resolve(sb.rpc('request_access')).catch(function () {})
          .then(function () { return sb.auth.signOut(); }).then(function () { return true; });
      });
    }).catch(function () { return false; });
  };

  V.signUp = function (name, email, password) {
    return V.sb().then(function (sb) {
      return sb.auth.signUp({
        email: email, password: password,
        options: { data: { full_name: name }, emailRedirectTo: _returnUrl() },
      }).then(function (res) {
        var err = res.error, data = res.data || {};
        if (err) {
          var e = new Error(err.message);
          e.status = err.status;
          if (/registered|exists/i.test(err.message)) e.code = 'email_registered';
          throw e;
        }
        // Supabase hides duplicates by returning a user with no identities.
        if (data.user && Array.isArray(data.user.identities) && !data.user.identities.length) {
          var d = new Error('User already registered'); d.code = 'email_registered'; throw d;
        }
        if (!data.session) return 'confirm';
        return Promise.resolve(sb.rpc('request_access')).catch(function () {})
          .then(function () { return sb.auth.signOut(); }).then(function () { return 'pending'; });
      });
    });
  };

  // Username-only sign-up. /api/v2/signup makes the account with a hidden stand-in email and returns
  // it; we sign in once with it, file the access request, and sign out (same as the email path).
  var API_BASE = '';   // same origin; the Calendar/Accommodation copies set this to Booking's URL
  V.signUpUsername = function (name, username, password) {
    return fetch(API_BASE + '/api/v2/signup', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: name, username: username, password: password, turnstileToken: V._tsToken || undefined }),
    }).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (d) {
        if (!r.ok || !d.email) { var e = new Error(d.error || ('HTTP ' + r.status)); e.code = d.error; e.status = r.status; throw e; }
        return d.email;
      });
    }).then(function (standIn) {
      return V.sb().then(function (sb) {
        return sb.auth.signInWithPassword({ email: standIn, password: password }).then(function (res) {
          if (res.error) throw new Error(res.error.message);
          return Promise.resolve(sb.rpc('request_access')).catch(function () {})
            .then(function () { return sb.auth.signOut(); }).then(function () { return 'pending'; });
        });
      });
    });
  };

  // Cloudflare Turnstile (optional): shown only for the username path, only when the server
  // advertises a site key in /api/public-config (turnstileSiteKey).
  function _mountTurnstile() {
    if (V._tsMounted !== undefined) return;
    V._tsMounted = false;
    fetch('/api/public-config', { cache: 'no-store' }).then(function (r) { return r.json(); }).then(function (c) {
      var key = c && c.turnstileSiteKey; if (!key || !$('signupCaptcha')) return;
      V._tsKey = key;
      var sc = document.createElement('script');
      sc.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
      sc.async = true; sc.onload = function () { V._tsMounted = true; _syncCaptcha(); };
      document.head.appendChild(sc);
    }).catch(function () {});
  }
  function _syncCaptcha() {
    var box = $('signupCaptcha'), inp = $('signupEmail');
    if (!box || !inp || !V._tsKey || !V._tsMounted || !window.turnstile) return;
    var isUser = !!(inp.value || '').trim() && (inp.value || '').indexOf('@') === -1;
    box.style.display = isUser ? '' : 'none';
    if (isUser && V._tsWidget == null) {
      V._tsWidget = window.turnstile.render(box, {
        sitekey: V._tsKey,
        callback: function (t) { V._tsToken = t; },
        'expired-callback': function () { V._tsToken = null; },
      });
    }
  }

  function _submitSignup(e) {
    e.preventDefault();
    var L = _L(), btn = $('signupBtn');
    var name = ($('signupName').value || '').trim();
    var id = ($('signupEmail').value || '').trim();
    var pw = $('signupPassword').value || '';
    V.signupMsg(null);
    if (name.length < 2 || !id || !pw) { V.signupMsg(SIGNUP_TXT.needAll2[L]); return; }
    var isEmail = id.indexOf('@') > -1;
    if (isEmail) {
      id = id.toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(id)) { V.signupMsg(SIGNUP_TXT.needAll[L]); return; }
    } else if (id.length < 2 || id.length > 32) { V.signupMsg(SIGNUP_TXT.badUser[L]); return; }
    if (pw.length < 6) { V.signupMsg(SIGNUP_TXT.pwShort[L]); return; }
    if (!isEmail && V._tsKey && !V._tsToken) { V.signupMsg(SIGNUP_TXT.captcha[L]); return; }
    btn.disabled = true;
    (isEmail ? V.signUp(name, id, pw) : V.signUpUsername(name, id, pw)).then(function (r) {
      V.signupMsg(SIGNUP_TXT[r === 'confirm' ? 'confirm' : 'pending'][L], true);
      $('signupForm').reset(); _syncCaptcha();
    }).catch(function (err) {
      var c = err && err.code, k = null;
      if (c === 'email_registered') k = 'registered';
      else if (c === 'username_taken') k = 'userTaken';
      else if (c === 'invalid_username' || c === 'invalid_name') k = 'badUser';
      else if (c === 'weak_password') k = 'pwShort';
      else if (c === 'too_many_attempts' || (err && err.status === 429)) k = 'tooMany';
      else if (c === 'captcha_failed') k = 'captcha';
      V.signupMsg(SIGNUP_TXT[k || 'failed'][L]);
      if (window.turnstile && V._tsWidget != null) { try { window.turnstile.reset(V._tsWidget); } catch (x) {} V._tsToken = null; }
    }).then(function () { btn.disabled = false; });
  }

  // Login card proportion: on a desktop screen the card is about 28% of the window width and always
  // fits inside the window height (92%), like the reference design. It scales as a whole (CSS zoom),
  // never below 0.6 and never above 1. On phone widths (< 700px) the card keeps its normal size.
  V.fitLoginCard = function () {
    var card = document.querySelector('#loginScreen .login-card');
    if (!card || !card.offsetParent) return;
    card.style.zoom = '1';
    var w = card.offsetWidth, h = card.offsetHeight, s = 1;
    if (window.innerWidth >= 700 && w && h) {
      s = Math.min(1, (0.28 * window.innerWidth) / w, (0.92 * window.innerHeight) / h);
      s = Math.max(0.6, Math.round(s * 1000) / 1000);
    }
    card.style.zoom = s === 1 ? '' : String(s);
  };
  window.addEventListener('resize', function () { try { V.fitLoginCard(); } catch (e) {} });

  /** 로그인 카드 문구(5개 언어) + 이벤트 연결. 여러 번 불러도 안전 (언어 전환 시 재호출). */
  V.mountAuthExtras = function () {
    var L = _L();
    var set = function (id, t) { var el = $(id); if (el && el.textContent !== t) el.textContent = t; };
    var ph = function (id, t) { var el = $(id); if (el) el.setAttribute('placeholder', t); };
    set('tabSignin', SIGNUP_TXT.signin[L]);
    set('tabSignup', SIGNUP_TXT.create[L]);
    set('signupBtn', SIGNUP_TXT.create[L]);
    set('signupNameLbl', SIGNUP_TXT.fullName[L]);   ph('signupName', SIGNUP_TXT.fullName[L]);
    set('signupEmailLbl', SIGNUP_TXT.emailOrUser[L]); ph('signupEmail', SIGNUP_TXT.emailOrUser[L]);
    set('signupPwLbl', SIGNUP_TXT.password[L]);     ph('signupPassword', SIGNUP_TXT.password[L]);
    set('googleSignupTxt', SIGNUP_TXT.google[L]);
    set('lv2-google-txt', AUTH_TXT.google[L]);
    set('lv2-forgot-link', AUTH_TXT.forgot[L]);
    try { V.fitLoginCard(); } catch (e) {}
    if (!$('lv2-google-btn') || V._authBound) return;
    V._authBound = true;
    $('lv2-google-btn').onclick = V.signInWithGoogle;
    $('googleSignupBtn').onclick = V.signInWithGoogle;
    $('lv2-forgot-link').onclick = function (e) { e.preventDefault(); V.showForgotPasswordModal(); };
    $('tabSignin').onclick = function () { V.setLoginTab(false); };
    $('tabSignup').onclick = function () { V.setLoginTab(true); };
    $('signupForm').addEventListener('submit', _submitSignup);
    $('signupEmail').addEventListener('input', _syncCaptcha);
    _mountTurnstile();
  };

  if (typeof window.cycleLang === 'function') {
    keep('cycleLang', window.cycleLang);
    window.cycleLang = function () {
      var ret = V.originals.cycleLang.apply(this, arguments);
      try { V.mountAuthExtras(); } catch (e) {}
      return ret;
    };
  }

  // ═════════════════════════════════════════════════════════════════════════
  //  9. 관리자 "설정" 패널 (요구사항 2 신규 페이지 + 4·5 API/AI 설정 UI)
  //     v1 에는 "설정" 개념 자체가 없어(사이드바에 시스템 메뉴 없음) 완전 신규다.
  //     화면 우하단 플로팅 버튼(관리자 세션에서만 표시) → 모달.
  //     모든 데이터는 이미 만들어둔 /api/v2/* 컨트롤러를 그대로 호출한다.
  //     ★ D1/KV/시크릿이 아직 없으면 각 탭이 "서버 설정이 필요합니다" 를 보여줄
  //       뿐 페이지 자체는 깨지지 않는다 — 프로비저닝 후 새로고침 없이도(다음 fetch
  //       부터) 정상 동작한다.
  //     English: Admin Settings Panel with full 5-language dynamic localization (KO, EN, VI, ZH, JA)
  // ═════════════════════════════════════════════════════════════════════════
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  // English: Non-blocking custom modal toast notifications
  V.showModalToast = function (msg, isErr) {
    var old = $('lv2-modal-toast');
    if (old) old.remove();
    var t = document.createElement('div');
    t.id = 'lv2-modal-toast';
    t.style.cssText = 'position:fixed;top:24px;left:50%;transform:translateX(-50%);z-index:6000;' +
      'padding:10px 20px;border-radius:8px;font-size:12px;font-weight:700;box-shadow:0 10px 25px rgba(0,0,0,.25);' +
      'display:flex;align-items:center;gap:8px;background:' + (isErr ? '#fef2f2' : '#f0fdf4') +
      ';color:' + (isErr ? '#dc2626' : '#15803d') + ';border:1.5px solid ' + (isErr ? '#fecaca' : '#86efac') +
      ';animation:lv2FadeIn .2s ease';
    t.innerHTML = (isErr ? '❌ ' : '✅ ') + esc(msg);
    document.body.appendChild(t);
    setTimeout(function () { if (t.parentNode) t.remove(); }, 3200);
  };


  // English: Custom alert modal dialog replacing native alert()
  V.showAlertModal = function (opts) {
    var old = $('lv2-alert-modal');
    if (old) old.remove();
    var L = (typeof lang === 'number' && lang >= 0 && lang <= 4) ? lang : 1;
    var defaultConfirm = ['확인', 'OK', 'Đồng ý', '确认', '確認'][L] || 'OK';

    var msg = typeof opts === 'string' ? opts : (opts && opts.message ? opts.message : '');
    var title = (opts && typeof opts === 'object' && opts.title) ? opts.title : '';
    var icon = (opts && typeof opts === 'object' && opts.icon) ? opts.icon : 'ℹ️';

    var modal = document.createElement('div');
    modal.id = 'lv2-alert-modal';
    modal.style.cssText = 'position:fixed;inset:0;z-index:99999;background:rgba(15,23,42,.65);' +
      'display:flex;align-items:center;justify-content:center;padding:16px;backdrop-filter:blur(3px);';
    modal.innerHTML =
      '<div style="background:#fff;border-radius:14px;width:100%;max-width:380px;padding:24px 22px;' +
      'box-shadow:0 25px 60px rgba(0,0,0,.45);text-align:center;font-family:inherit">' +
        '<div style="font-size:36px;margin-bottom:10px">' + icon + '</div>' +
        (title ? '<h4 style="font-size:15px;font-weight:900;color:#0f172a;margin-bottom:8px">' + esc(title) + '</h4>' : '') +
        '<p style="font-size:13px;color:#475569;line-height:1.6;margin-bottom:20px;white-space:pre-line">' + esc(msg) + '</p>' +
        '<div style="display:flex;justify-content:center">' +
          '<button id="lv2-am-ok" style="min-width:110px;padding:10px 24px;background:#2563eb;color:#fff;border:none;border-radius:8px;font-size:13px;font-weight:700;cursor:pointer;font-family:inherit">' +
            esc(defaultConfirm) + '</button>' +
        '</div>' +
      '</div>';
    document.body.appendChild(modal);
    var close = function () {
      modal.remove();
      document.removeEventListener('keydown', onKey);
      if (opts && typeof opts.onClose === 'function') opts.onClose();
    };
    var btn = $('lv2-am-ok');
    if (btn) btn.onclick = close;
    modal.onclick = function (e) { if (e.target === modal) close(); };
    var onKey = function (e) {
      if (e.key === 'Escape' || e.key === 'Enter') {
        e.preventDefault();
        close();
      }
    };
    document.addEventListener('keydown', onKey);
  };

  // English: Globally intercept window.alert to always open custom UI modal
  window.alert = function (msg) {
    try {
      V.showAlertModal(msg);
    } catch (e) {
      console.log('[Alert]', msg);
    }
  };

  // English: Custom confirm modal dialog replacing native confirm()
  V.showConfirmModal = function (opts) {
    var old = $('lv2-confirm-modal');
    if (old) old.remove();
    var L = (typeof lang === 'number') ? lang : 0;
    var defaultConfirm = ['확인', 'Confirm', 'Xác nhận', '确认', '確認'][L] || 'OK';
    var defaultCancel = ['취소', 'Cancel', 'Hủy', '取消', 'キャンセル'][L] || 'Cancel';

    var modal = document.createElement('div');
    modal.id = 'lv2-confirm-modal';
    modal.style.cssText = 'position:fixed;inset:0;z-index:99999;background:rgba(15,23,42,.65);backdrop-filter:blur(3px);' +
      'display:flex;align-items:center;justify-content:center;padding:16px';
    modal.innerHTML =
      '<div style="background:#fff;border-radius:14px;width:100%;max-width:400px;padding:24px 22px;' +
      'box-shadow:0 25px 60px rgba(0,0,0,.45);text-align:center">' +
        '<div style="font-size:36px;margin-bottom:10px">' + (opts.icon || '⚠️') + '</div>' +
        '<h4 style="font-size:15px;font-weight:900;color:#0f172a;margin-bottom:8px">' + esc(opts.title || defaultConfirm) + '</h4>' +
        '<p style="font-size:12px;color:#64748b;line-height:1.6;margin-bottom:20px;white-space:pre-line">' + esc(opts.message || '') + '</p>' +
        '<div style="display:flex;gap:10px;justify-content:center">' +
          '<button id="lv2-cm-cancel" style="flex:1;padding:10px 16px;background:#f1f5f9;color:#475569;border:1px solid #cbd5e1;border-radius:8px;font-size:12px;font-weight:700;cursor:pointer;font-family:inherit">' +
            esc(opts.cancelText || defaultCancel) + '</button>' +
          '<button id="lv2-cm-confirm" style="flex:1;padding:10px 18px;background:' + (opts.confirmColor || '#dc2626') + ';color:#fff;border:none;border-radius:8px;font-size:12px;font-weight:700;cursor:pointer;font-family:inherit">' +
            esc(opts.confirmText || defaultConfirm) + '</button>' +
        '</div>' +
      '</div>';
    document.body.appendChild(modal);
    var closed = false;
    var close = function () {
      if (closed) return;
      closed = true;
      modal.remove();
      if (typeof opts.onCancel === 'function') opts.onCancel();
    };
    $('lv2-cm-cancel').onclick = close;
    modal.onclick = function (e) { if (e.target === modal) close(); };
    $('lv2-cm-confirm').onclick = function () {
      closed = true; // onConfirm already handles the outcome — onCancel must not also fire
      modal.remove();
      if (typeof opts.onConfirm === 'function') opts.onConfirm();
    };
  };

  // English: Custom prompt modal dialog replacing native prompt()
  V.showPromptModal = function (opts) {
    var old = $('lv2-prompt-modal');
    if (old) old.remove();
    var L = (typeof lang === 'number') ? lang : 0;
    var defaultConfirm = ['확인', 'Confirm', 'Xác nhận', '确认', '確認'][L] || 'OK';
    var defaultCancel = ['취소', 'Cancel', 'Hủy', '取消', 'キャンセル'][L] || 'Cancel';
    var defaultMinErr = ['⚠️ 최소 ' + (opts.minLength || 1) + '자 이상 입력해주세요',
      '⚠️ Please enter at least ' + (opts.minLength || 1) + ' characters',
      '⚠️ Vui lòng nhập tối thiểu ' + (opts.minLength || 1) + ' ký tự',
      '⚠️ 请至少输入 ' + (opts.minLength || 1) + ' 个字符',
      '⚠️ ' + (opts.minLength || 1) + '文字以上入力してください'][L] || ('Min ' + (opts.minLength || 1) + ' chars');

    var modal = document.createElement('div');
    modal.id = 'lv2-prompt-modal';
    modal.style.cssText = 'position:fixed;inset:0;z-index:5000;background:rgba(15,23,42,.65);' +
      'display:flex;align-items:center;justify-content:center;padding:16px';
    modal.innerHTML =
      '<div style="background:#fff;border-radius:14px;width:100%;max-width:400px;padding:22px 20px;' +
      'box-shadow:0 25px 60px rgba(0,0,0,.45);text-align:left">' +
        '<div style="display:flex;align-items:center;gap:8px;margin-bottom:12px">' +
          '<span style="font-size:22px">' + (opts.icon || '🔑') + '</span>' +
          '<h4 style="font-size:15px;font-weight:900;color:#0f172a;margin:0">' + esc(opts.title || '') + '</h4>' +
        '</div>' +
        (opts.message ? '<p style="font-size:11px;color:#64748b;line-height:1.5;margin-bottom:12px">' + esc(opts.message) + '</p>' : '') +
        '<input id="lv2-pm-input" type="' + (opts.type || 'text') + '" placeholder="' + esc(opts.placeholder || '') + '" value="' + esc(opts.value || '') + '" ' +
          'style="width:100%;box-sizing:border-box;padding:10px 12px;border:1.5px solid #cbd5e1;border-radius:8px;font-size:13px;outline:none;font-family:inherit">' +
        '<div id="lv2-pm-err" style="color:#dc2626;font-size:11px;min-height:16px;margin:5px 0 14px"></div>' +
        '<div style="display:flex;gap:10px;justify-content:flex-end">' +
          '<button id="lv2-pm-cancel" style="padding:9px 16px;background:#f1f5f9;color:#475569;border:1px solid #cbd5e1;border-radius:8px;font-size:12px;font-weight:700;cursor:pointer;font-family:inherit">' + esc(opts.cancelText || defaultCancel) + '</button>' +
          '<button id="lv2-pm-confirm" style="padding:9px 18px;background:#2563eb;color:#fff;border:none;border-radius:8px;font-size:12px;font-weight:700;cursor:pointer;font-family:inherit">' +
            esc(opts.confirmText || defaultConfirm) + '</button>' +
        '</div>' +
      '</div>';
    document.body.appendChild(modal);
    var inp = $('lv2-pm-input');
    inp.focus();
    inp.select();
    var close = function () { modal.remove(); };
    $('lv2-pm-cancel').onclick = close;
    modal.onclick = function (e) { if (e.target === modal) close(); };
    var submit = function () {
      var val = inp.value;
      if (opts.minLength && val.length < opts.minLength) {
        $('lv2-pm-err').textContent = defaultMinErr;
        inp.focus();
        return;
      }
      close();
      if (typeof opts.onConfirm === 'function') opts.onConfirm(val);
    };
    $('lv2-pm-confirm').onclick = submit;
    inp.onkeydown = function (e) { if (e.key === 'Enter') submit(); if (e.key === 'Escape') close(); };
  };

  function v2fetch(path, opts) {
    opts = opts || {};
    return V.authHeaders(opts.headers).then(function (headers) {
      return fetch(path, {
        method: opts.method || 'GET',
        headers: headers,
        body: opts.body ? JSON.stringify(opts.body) : undefined,
      });
    }).then(function (r) {
      return r.text().then(function (t) {
        var d = {}; try { d = t ? JSON.parse(t) : {}; } catch (e) { d = { raw: t }; }
        if (!r.ok) {
          // access token 이 조용히 만료/폐기된 경우 — Supabase refresh token 으로
          // 단 한 번만 강제 갱신 후 재시도한다. 재시도도 실패해야 진짜 만료로 보고한다.
          if (r.status === 401 && !opts._retried) {
            return V.v2Refresh(true).then(function (rd) {
              if (!rd || !rd.ok) {
                var err = new Error(d.error || ('HTTP ' + r.status));
                err.status = r.status; err.data = d; throw err;
              }
              var next = {}; for (var k in opts) next[k] = opts[k]; next._retried = true;
              return v2fetch(path, next);
            });
          }
          var err = new Error(d.error || ('HTTP ' + r.status)); err.status = r.status; err.data = d; throw err;
        }
        return d;
      });
    });
  }

  // ══════════════════════════════════════════════════════════════════
  //  설정 패널 오류 표시
  //  예전에는 401/403 을 전부 "권한 없음 또는 세션 만료" 한 줄로 묶어버렸다.
  //  실제 원인은 5가지나 되고 대응 방법이 제각각 다르므로 구분해서 보여준다.
  //  ★ 그리고 인증 문제면 막힌 메시지만 띄우지 않고 그 자리에서 비밀번호를 다시 받아
  //     세션을 복구한다 — 로그아웃 없이 한 번에 해결된다.
  // ══════════════════════════════════════════════════════════════════
  function warnBox(html) {
    return '<div style="padding:14px;background:#fffbeb;border:1px solid #fcd34d;border-radius:8px;' +
      'font-size:12px;color:#92400e;line-height:1.6">' + html + '</div>';
  }
  function errBox(html) {
    return '<div style="padding:14px;background:#fef2f2;border:1px solid #fecaca;border-radius:8px;' +
      'font-size:12px;color:#dc2626;line-height:1.6">' + html + '</div>';
  }

  /** 비밀번호 재입력 폼 — 세션을 그 자리에서 다시 연다 */
  function reauthForm(L) {
    var who = (V.v2User && V.v2User.username) || sessionStorage.getItem('sbd_auth') || '';
    return '<div style="margin-top:12px;padding:12px;background:#fff;border:1px solid #e2e8f0;border-radius:8px">' +
      '<div style="font-size:11px;font-weight:800;color:#0f172a;margin-bottom:8px">' +
        ['🔑 여기서 바로 재인증', '🔑 Re-authenticate here',
         '🔑 Xác thực lại', '🔑 在此重新验证', '🔑 ここで再認証'][L] +
      '</div>' +
      '<div style="display:flex;gap:6px;flex-wrap:wrap">' +
        '<input id="lv2-reauth-id" type="text" value="' + esc(who) + '" placeholder="ID" ' +
          'style="flex:1;min-width:110px;padding:8px 10px;border:1.5px solid #cbd5e1;border-radius:7px;font-size:12px;font-family:inherit">' +
        '<input id="lv2-reauth-pw" type="password" placeholder="' +
          ['비밀번호', 'Password', 'Mật khẩu', '密码', 'パスワード'][L] + '" ' +
          'style="flex:1;min-width:110px;padding:8px 10px;border:1.5px solid #cbd5e1;border-radius:7px;font-size:12px;font-family:inherit">' +
        '<button id="lv2-reauth-btn" type="button" ' +
          'style="padding:8px 14px;background:#2563eb;color:#fff;border:none;border-radius:7px;' +
          'font-size:12px;font-weight:800;cursor:pointer;font-family:inherit;white-space:nowrap">' +
          ['확인', 'Sign in', 'Đăng nhập', '登录', 'ログイン'][L] + '</button>' +
      '</div>' +
      '<div id="lv2-reauth-msg" style="font-size:11px;color:#dc2626;min-height:15px;margin-top:6px"></div>' +
    '</div>';
  }

  function serverNotReadyBox(e) {
    var L = (typeof lang === 'number') ? lang : 0;
    var st = e && e.status;
    var code = (e && e.data && e.data.error) || '';

    // ① 서버 미구성 (D1/시크릿 없음)
    if (st === 500 && code === 'server_misconfigured') {
      var _miss = (e.data.missing && e.data.missing.length) ? e.data.missing.slice() : [];
      if (e.data.masterKey === false) _miss.push('SETTINGS_MASTER_KEY');
      var _missHtml = _miss.length
        ? '<div style="margin-top:10px;padding:8px 10px;background:#fef3c7;border-radius:6px;' +
            'font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:11px;color:#78350f;word-break:break-all">' +
            ['빠진 항목: ', 'Missing: ', 'Thiếu: ', '缺少: ', '不足: '][L] + esc(_miss.join(', ')) + '</div>'
        : '';
      return warnBox(
        ['⚠ 서버가 아직 설정되지 않았습니다.<br>Cloudflare Pages 환경변수에 Supabase 연결값(SUPABASE_URL / SUPABASE_ANON_KEY)을 먼저 등록해주세요.',
         '⚠ Server is not yet configured.<br>Please add the Supabase connection (SUPABASE_URL / SUPABASE_ANON_KEY) to the Cloudflare Pages environment variables.',
         '⚠ Máy chủ chưa được cấu hình.<br>Vui lòng thêm SUPABASE_URL / SUPABASE_ANON_KEY vào biến môi trường Cloudflare Pages.',
         '⚠ 服务器尚未配置。<br>请先在 Cloudflare Pages 环境变量中添加 SUPABASE_URL / SUPABASE_ANON_KEY。',
         '⚠ サーバーがまだ設定されていません。<br>Cloudflare Pages の環境変数に SUPABASE_URL / SUPABASE_ANON_KEY を登録してください。'][L] + _missHtml);
    }

    // ② 로그인 시도 과다 — 15분 자동 해제. 재입력해도 소용없으므로 폼을 띄우지 않는다.
    var lockedOut = (st === 429) || (V.v2AuthError && V.v2AuthError.status === 429);
    if (lockedOut) {
      var secs = (e && e.data && e.data.retryAfterSec) ||
                 (V.v2AuthError && V.v2AuthError.data && V.v2AuthError.data.retryAfterSec) || 900;
      var mins = Math.max(1, Math.ceil(secs / 60));
      return warnBox(
        ['⏳ 로그인 시도가 너무 많아 일시적으로 차단됐습니다.<br>약 <b>' + mins + '분</b> 후에 자동으로 풀립니다. (비밀번호 오류 8회 누적 시 차단)',
         '⏳ Too many login attempts — temporarily locked.<br>It unlocks automatically in about <b>' + mins + ' minute(s)</b>.',
         '⏳ Quá nhiều lần đăng nhập — tạm khóa.<br>Tự mở sau khoảng <b>' + mins + ' phút</b>.',
         '⏳ 登录尝试过多 — 已暂时锁定。<br>约 <b>' + mins + ' 分钟</b>后自动解锁。',
         '⏳ ログイン試行が多すぎます — 一時的にロック。<br>約 <b>' + mins + '分</b>後に自動解除されます。'][L]);
    }

    // ③ 계정 비활성화
    if (st === 403 && code === 'account_disabled') {
      return errBox(['🚫 이 계정은 비활성화되었습니다. 관리자에게 문의하세요.',
                     '🚫 This account has been deactivated. Please contact an administrator.',
                     '🚫 Tài khoản này đã bị vô hiệu hóa. Vui lòng liên hệ quản trị viên.',
                     '🚫 此账户已被停用。请联系管理员。', '🚫 このアカウントは無効化されています。管理者にお問い合わせください。'][L]);
    }

    // ④ 권한 부족 — 세션은 멀정하다. 재로그인해도 안 되므로 폼을 띄우지 않는다.
    if (st === 403 && code === 'forbidden') {
      var need = (e.data && e.data.required) ? e.data.required : '';
      return errBox(
        ['🔒 이 기능을 사용할 권한이 없습니다. 세션은 정상입니다.',
         '🔒 Your account lacks permission for this. Your session is fine.',
         '🔒 Tài khoản không có quyền cho mục này. Phiên đăng nhập vẫn bình thường.',
         '🔒 您的账户没有此权限。会话仍然有效。', '🔒 この機能への権限がありません。セッションは正常です。'][L] +
        (need ? '<div style="margin-top:8px;font-family:ui-monospace,Menlo,monospace;font-size:11px;opacity:.85">' +
                 ['필요 권한: ', 'Required: ', 'Cần quyền: ', '所需权限: ', '必要権限: '][L] + esc(need) + '</div>' : ''));
    }

    // ⑤ 인증 끝남/없음 — 여기서 바로 복구할 수 있게 폼을 띄운다.
    if (st === 401 || st === 403) {
      var why = ['세션이 만료되었거나 설정 전용 로그인이 아직 연결되지 않았습니다.',
                 'Your session expired, or the settings login was never established.',
                 'Phiên đã hết hạn, hoặc chưa đăng nhập vào trang cài đặt.',
                 '会话已过期，或尚未登录设置页面。', 'セッションが切れているか、設定用ログインがまだ行われていません。'][L];
      return warnBox('🔐 ' + why + reauthForm(L));
    }

    return errBox(['오류: ', 'Error: ', 'Lỗi: ', '错误: ', 'エラー: '][L] + esc(e && e.message));
  }

  /** 오류 박스를 그리고 재인증 버튼을 배선한다 (innerHTML 만으로는 핸들러가 안 붙는다) */
  V.showSettingsError = function (body, e) {
    if (!body) return;
    body.innerHTML = serverNotReadyBox(e);
    var btn = $('lv2-reauth-btn');
    if (!btn) return;
    var L = (typeof lang === 'number') ? lang : 0;

    var submit = function () {
      var id = ($('lv2-reauth-id') || {}).value || '';
      var pw = ($('lv2-reauth-pw') || {}).value || '';
      var msg = $('lv2-reauth-msg');
      if (!id.trim() || !pw) {
        if (msg) msg.textContent = ['ID 와 비밀번호를 모두 입력하세요', 'Enter both ID and password',
                                    'Nhập ID và mật khẩu', '请输入ID和密码', 'IDとパスワードを入力'][L];
        return;
      }
      btn.disabled = true;
      btn.textContent = ['확인 중…', 'Signing in…', 'Đang xử lý…', '验证中…', '確認中…'][L];
      if (msg) msg.textContent = '';

      // 관리자 게이트로 먼저 시도하고, not_admin 이면 직원 게이트로 다시 시도한다.
      V.bridgeV2Session(id.trim(), pw, 'admin').then(function (d) {
        if (d && d.ok) return d;
        var er = V.v2AuthError;
        if (er && er.status === 403 && er.data && er.data.error === 'not_admin') {
          return V.bridgeV2Session(id.trim(), pw, 'staff');
        }
        return d;
      }).then(function (d) {
        btn.disabled = false;
        btn.textContent = ['확인', 'Sign in', 'Đăng nhập', '登录', 'ログイン'][L];
        if (d && d.ok) {
          V.mountSettingsFab();
          try { V.mountPhraseEditBtn(); } catch (e) {}
          V.renderSettingsBody();     // 성공 → 원래 보려던 탭을 다시 그린다
          return;
        }
        var er2 = V.v2AuthError || {};
        var m2 = $('lv2-reauth-msg');
        if (m2) {
          if (er2.status === 429) {
            var mm = Math.max(1, Math.ceil(((er2.data && er2.data.retryAfterSec) || 900) / 60));
            m2.textContent = ['시도가 너무 많습니다. 약 ' + mm + '분 후 다시 시도하세요.',
                              'Too many attempts. Try again in about ' + mm + ' min.',
                              'Quá nhiều lần thử. Thử lại sau ' + mm + ' phút.',
                              '尝试过多，请 ' + mm + ' 分钟后重试。',
                              '試行が多すぎます。約' + mm + '分後に。'][L];
          } else if (er2.data && er2.data.error === 'account_disabled') {
            // 비밀번호는 맞았지만 계정이 꺼져 있다 — 서버가 이제 이걸 구분해 내려준다.
            m2.textContent = ['🚫 비밀번호는 맞지만 이 계정은 비활성 상태입니다. 다른 관리자가 활성화해야 합니다.',
                              '🚫 Password is correct, but this account is deactivated. Another admin must re-activate it.',
                              '🚫 Mật khẩu đúng nhưng tài khoản đã bị vô hiệu hóa. Cần quản trị viên khác kích hoạt lại.',
                              '🚫 密码正确，但此账户已停用。需由其他管理员重新启用。',
                              '🚫 パスワードは正しいですが、このアカウントは無効です。他の管理者が有効化する必要があります。'][L];
          } else {
            m2.textContent = ['❌ 아이디 또는 비밀번호가 틀렸습니다', '❌ Incorrect ID or password',
                              '❌ Sai ID hoặc mật khẩu', '❌ ID或密码错误', '❌ IDまたはパスワードが誤り'][L];
          }
        }
      });
    };

    btn.onclick = submit;
    var pwEl = $('lv2-reauth-pw');
    if (pwEl) pwEl.onkeydown = function (ev) { if (ev.key === 'Enter') submit(); };
  };

  /**
   * v3.1: 서버가 내려준 유효권한(get_my_access) 기준 판정 — index.html 의 _hasPerm() 이 쓴다.
   * ADMIN 은 언제나 통과, 개별 차단(denies)이 최우선. 서버(_middleware / api/log)가 최종 게이트다.
   * English: permission check against the server-provided effective permissions.
   */
  V.canDo = function (code) {
    var u = V.v2User;
    if (!u) return false;
    if (u.role === 'ADMIN') return true;
    if (Array.isArray(u.denies) && u.denies.indexOf(code) !== -1) return false;
    return Array.isArray(u.perms) && u.perms.indexOf(code) !== -1;
  };

  V.isAdminSession = function () {
    var name = sessionStorage.getItem('sbd_auth');
    if (!name) return false;
    if (V.v2User) return V.v2User.role === 'ADMIN' || V.v2User.role === 'MANAGER';
    if (typeof _isMgrOrAdmin === 'function') return _isMgrOrAdmin(name);
    if (typeof ADMIN_ACCOUNTS !== 'undefined' && ADMIN_ACCOUNTS.some(function (a) { return a.name === name; })) return true;
    if (typeof MANAGER_ACCOUNTS !== 'undefined' && MANAGER_ACCOUNTS.some(function (a) { return a.name === name; })) return true;
    return (name === 'ys' || name === 'eric' || name === 'luna');
  };

  V.mountSettingsFab = function () {
    var L = (typeof lang === 'number') ? lang : 0;
    // 1. Floating Action Button (FAB) in bottom right
    if (!$('lv2-settings-fab')) {
      var btn = document.createElement('button');
      btn.id = 'lv2-settings-fab';
      btn.type = 'button';
      btn.title = ['설정 (관리자 전용)', 'Settings (Admin only)', 'Cài đặt (Chỉ dành cho quản trị)', '设置 (仅限管理员)', '設定 (管理者専用)'][L] || 'Settings (Admin only)';
      btn.textContent = '⚙️';
      btn.style.cssText = 'position:fixed;right:20px;bottom:20px;z-index:2000;width:48px;height:48px;' +
        'border-radius:50%;border:none;background:#2563eb;color:#fff;font-size:20px;cursor:pointer;' +
        'box-shadow:0 6px 20px rgba(37,99,235,.45);display:none;align-items:center;justify-content:center;transition:all .2s ease';
      btn.onmouseenter = function () { btn.style.transform = 'scale(1.08)'; };
      btn.onmouseleave = function () { btn.style.transform = 'none'; };
      btn.onclick = V.openSettingsPanel;
      document.body.appendChild(btn);
    }
    // 2. Top Header Settings Button
    var logoutBtn = $('logoutBtn');
    if (logoutBtn && !$('lv2-settings-hdr-btn')) {
      var hBtn = document.createElement('button');
      hBtn.id = 'lv2-settings-hdr-btn';
      hBtn.className = 'tgl';
      hBtn.type = 'button';
      hBtn.textContent = V.settingsHdrBtnText(L);
      hBtn.style.cssText = 'margin-left:4px;font-size:11px;font-weight:700;background:#2563eb;color:#fff;border:none;border-radius:5px;padding:4px 10px;cursor:pointer;display:none';
      hBtn.onclick = V.openSettingsPanel;
      logoutBtn.parentNode.insertBefore(hBtn, logoutBtn);
    }
    // 3. "My account" button (every role): link a recovery email
    if (logoutBtn && !$('lv2-account-hdr-btn')) {
      var aBtn = document.createElement('button');
      aBtn.id = 'lv2-account-hdr-btn';
      aBtn.className = 'tgl';
      aBtn.type = 'button';
      aBtn.style.cssText = 'margin-left:4px;font-size:11px;font-weight:700;border-radius:5px;padding:4px 10px;cursor:pointer';
      aBtn.onclick = V.showAccountModal;
      logoutBtn.parentNode.insertBefore(aBtn, logoutBtn);
    }
    var acct = $('lv2-account-hdr-btn'); if (acct) acct.textContent = ACCT_TXT.btn[L] || ACCT_TXT.btn[1];
    V.refreshSettingsVisibility();
  };

  /** 헤더 ⚙️ 버튼 문구 — 역할대로 Admin/Manager 를 정확히 표시한다 */
  V.settingsHdrBtnText = function (L) {
    var isAdm = (V.isMasterAdmin && V.isMasterAdmin());
    return isAdm
      ? (['⚙️ 설정 (관리자)', '⚙️ Settings (Admin)', '⚙️ Cài đặt (Quản trị)', '⚙️ 设置 (管理员)', '⚙️ 設定 (管理者)'][L] || '⚙️ Settings (Admin)')
      : (['⚙️ 설정 (매니저)', '⚙️ Settings (Manager)', '⚙️ Cài đặt (Quản lý)', '⚙️ 设置 (经理)', '⚙️ 設定 (マネージャー)'][L] || '⚙️ Settings (Manager)');
  };

  V.refreshSettingsVisibility = function () {
    var isAdm = V.isAdminSession();
    var L = (typeof lang === 'number') ? lang : 0;
    var fab = $('lv2-settings-fab');
    if (fab) {
      fab.style.display = isAdm ? 'flex' : 'none';
      fab.title = ['설정', 'Settings', 'Cài đặt', '设置', '設定'][L] || 'Settings';
    }
    var hBtn = $('lv2-settings-hdr-btn');
    if (hBtn) {
      hBtn.style.display = isAdm ? 'inline-block' : 'none';
      hBtn.textContent = V.settingsHdrBtnText(L);
    }
  };

  var SETTINGS_TABS = [
    // 요구사항(수정): 탭 자체는 매니저에게도 항상 보인다 — 다만 직원 계정 탭은 역할
    // 선택을 STAFF 로 제한하고(아래 _renderUsersTab), 권한 제어/API/AI 탭은
    // adminOnly:true 라 매니저가 클릭하면 내용 대신 "권한 없음" 메시지를 보여준다
    // (V.renderSettingsBody 참고) — 탭을 숨기지 않고 항상 노출한 채로 접근을 막는다.
    // English: Tabs always stay visible to manager too. Staff Accounts restricts role
    // selection to STAFF only; Permissions/API/AI are adminOnly:true — clicking them
    // shows an access-denied message instead of hiding the tab entirely.
    { id: 'users', label: ['👤 직원 계정', '👤 Staff Accounts', '👤 Tài khoản nhân viên', '👤 员工账号', '👤 スタッフアカウント'] },
    { id: 'perms', label: ['🔑 권한 제어', '🔑 Permissions Matrix', '🔑 Phân quyền', '🔑 权限控制', '🔑 権限管理'], adminOnly: true },
    { id: 'api', label: ['🔌 API 연동', '🔌 API Connections', '🔌 Liên kết API', '🔌 API 连接', '🔌 API 連携'], adminOnly: true },
    { id: 'ai', label: ['🤖 AI 자동분석', '🤖 AI Analysis', '🤖 Phân tích AI', '🤖 AI 自动分析', '🤖 AI 自動分析'], adminOnly: true },
    // v3.0: 텍스트 출력(검은 박스)의 고정 문구를 관리자가 직접 수정하는 탭
    { id: 'phrases', label: ['📝 출력 문구', '📝 Text Phrases', '📝 Câu chữ đầu ra', '📝 输出文案', '📝 出力文言'], adminOnly: true },
    // v3.0: 로고 이미지 + 시스템 이름 (로그인 화면/사이드바 공통)
    { id: 'brand', label: ['🏷 브랜드', '🏷 Brand', '🏷 Thương hiệu', '🏷 品牌', '🏷 ブランド'], adminOnly: true },
    // Login festival theme: preview only (the sign-in screen always follows the festival calendar, Auto)
    { id: 'login', label: ['🎆 로그인 테마', '🎆 Login theme', '🎆 Giao diện đăng nhập', '🎆 登录主题', '🎆 ログインテーマ'], adminOnly: true },
  ];
  V._settingsTab = 'users';
  V._settingsCache = null; // /api/v2/users 응답 캐시 (users/perms 탭 공유)

  V.updateTabBar = function () {
    var bar = $('lv2-settings-tabbar');
    if (!bar) return;
    var L = (typeof lang === 'number') ? lang : 0;
    bar.innerHTML = SETTINGS_TABS.map(function (t) {
      var on = (V._settingsTab === t.id);
      var text = t.label[L] || t.label[0];
      return '<button data-tab="' + t.id + '" style="padding:9px 16px;border:none;background:transparent;cursor:pointer;' +
        'font-family:inherit;font-size:12px;font-weight:' + (on ? '800' : '600') + ';color:' + (on ? '#2563eb' : '#64748b') +
        ';border-bottom:3px solid ' + (on ? '#2563eb' : 'transparent') + ';margin-bottom:-2px;transition:all .15s ease">' + text + '</button>';
    }).join('');
    Array.prototype.forEach.call(bar.children, function (b) {
      b.onclick = function () {
        V._settingsTab = b.getAttribute('data-tab');
        V.updateTabBar();
        V.renderSettingsBody();
      };
    });
  };

  V.settingsModalTitle = function (L) {
    var isAdm = (V.isMasterAdmin && V.isMasterAdmin());
    return isAdm
      ? (['⚙️ 설정 · 관리자', '⚙️ Settings · Admin', '⚙️ Cài đặt · Quản trị', '⚙️ 设置 · 管理员', '⚙️ 設定 · 管理者'][L] || '⚙️ Settings · Admin')
      : (['⚙️ 설정 · 매니저', '⚙️ Settings · Manager', '⚙️ Cài đặt · Quản lý', '⚙️ 设置 · 经理', '⚙️ 設定 · マネージャー'][L] || '⚙️ Settings · Manager');
  };

  V.openSettingsPanel = function () {
    var L = (typeof lang === 'number') ? lang : 0;
    var modalTitle = V.settingsModalTitle(L);

    if ($('lv2-settings-overlay')) {
      var tEl = $('lv2-settings-title-txt');
      if (tEl) tEl.textContent = modalTitle;
      V.updateTabBar();
      V.renderSettingsBody();
      return;
    }
    var ov = document.createElement('div');
    ov.id = 'lv2-settings-overlay';
    ov.style.cssText = 'position:fixed;inset:0;z-index:3000;background:rgba(15,23,42,.55);' +
      'display:flex;align-items:center;justify-content:center;padding:20px';
    ov.innerHTML =
      '<div style="background:#fff;border-radius:14px;width:100%;max-width:920px;max-height:88vh;' +
      'display:flex;flex-direction:column;overflow:hidden;box-shadow:0 25px 60px rgba(0,0,0,.4)">' +
        '<div style="display:flex;align-items:center;gap:8px;padding:14px 18px;border-bottom:1px solid #e2e8f0">' +
          '<span style="font-size:14px;font-weight:900;color:#0f172a;flex:1"><span id="lv2-settings-title-txt">' + modalTitle + '</span></span>' +
          '<button id="lv2-settings-close" style="border:none;background:#f1f5f9;width:28px;height:28px;border-radius:50%;cursor:pointer;font-size:14px">✕</button>' +
        '</div>' +
        '<div id="lv2-settings-tabbar" style="display:flex;gap:4px;padding:10px 18px 0;border-bottom:2px solid #e2e8f0"></div>' +
        '<div id="lv2-settings-body" style="flex:1;overflow:auto;padding:16px 18px"></div>' +
      '</div>';
    document.body.appendChild(ov);
    ov.addEventListener('click', function (e) { if (e.target === ov) ov.remove(); });
    $('lv2-settings-close').onclick = function () { ov.remove(); };

    V.updateTabBar();
    V.renderSettingsBody();
  };

  V.renderSettingsBody = function () {
    var body = $('lv2-settings-body');
    if (!body) return;
    var L = (typeof lang === 'number') ? lang : 0;
    body.innerHTML = '<div style="text-align:center;color:#94a3b8;font-size:12px;padding:30px">' +
      ['불러오는 중…', 'Loading…', 'Đang tải…', '加载中…', '読み込み中…'][L] + '</div>';
    var tabDef = SETTINGS_TABS.filter(function (t) { return t.id === V._settingsTab; })[0];
    // 요구사항: 탭 버튼은 매니저에게도 항상 보인다 — 클릭했을 때 내용 대신
    // "권한 없음" 메시지를 보여주는 방식으로 접근을 막는다(탭 자체를 숨기지 않음).
    // 실제 저장/조회 권한은 서버(각 /api/v2/* 미들웨어의 settings.*.manage 체크)가
    // 최종 판정한다 — 이건 UX 상의 안내일 뿐이다.
    // English: The tab stays visible to managers; clicking it shows an access-denied
    // message instead of the real content. The server middleware remains the real gate.
    if (tabDef && tabDef.adminOnly && !V.isMasterAdmin()) {
      body.innerHTML = '<div style="padding:14px;background:#fef2f2;border:1px solid #fecaca;border-radius:8px;font-size:12px;color:#dc2626">🔒 ' +
        ['관리자만 접근할 수 있습니다', 'Admin access only', 'Chỉ quản trị viên', '仅限管理员', '管理者のみアクセス可能'][L] + '</div>';
      return;
    }
    if (V._settingsTab === 'users') return V._renderUsersTab(body);
    if (V._settingsTab === 'perms') return V._renderPermsTab(body);
    if (V._settingsTab === 'api') return V._renderApiTab(body);
    if (V._settingsTab === 'ai') return V._renderAiTab(body);
    if (V._settingsTab === 'phrases') return V._renderPhrasesTab(body);
    if (V._settingsTab === 'brand') return V._renderBrandTab(body);
    if (V._settingsTab === 'login') return V._renderLoginThemeTab(body);
  };

  // ── Access requests card (above "Create New Staff Account") ───────────────
  var AR_TXT = {
    title:   ['접근 요청', 'Access requests', 'Yêu cầu truy cập', '访问申请', 'アクセス申請'],
    hint:    ['“계정 만들기”로 가입했거나 승인 전 로그인한 사람입니다. 이메일 요청은 승인하면 아래 양식이 채워지고(기존 비밀번호 유지), 아이디 가입은 바로 STAFF로 승인됩니다.', 'People who used “Create account” or signed in before approval. Approving an email request fills the form below (an existing account keeps its password); a username sign-up is approved at once as STAFF.', 'Người đã dùng “Tạo tài khoản” hoặc đăng nhập khi chưa được duyệt. Duyệt yêu cầu email sẽ điền sẵn biểu mẫu bên dưới (tài khoản cũ giữ mật khẩu); đăng ký bằng tên đăng nhập được duyệt ngay với vai trò STAFF.', '通过“创建账号”注册或在批准前登录的人。批准邮箱申请会填写下方表单（已有账号保留原密码）；用户名注册会直接批准为 STAFF。', '「アカウント作成」で登録した人、または承認前にログインした人です。メール申請は承認すると下のフォームが入力され（既存パスワードは維持）、ユーザー名登録はSTAFFとしてすぐ承認されます。'],
    approve: ['승인', 'Approve', 'Duyệt', '批准', '承認'],
    dismiss: ['삭제', 'Dismiss', 'Bỏ qua', '忽略', '無視'],
    approved: ['승인되었습니다 (역할: STAFF). 필요하면 역할을 바꾸세요', 'Approved as STAFF. Change the role below if needed', 'Đã duyệt với vai trò STAFF. Đổi vai trò bên dưới nếu cần', '已批准为 STAFF，如需可在下方修改角色', 'STAFFとして承認しました。必要なら下で役割を変更してください'],
    userBadge: ['아이디 가입', 'Username sign-up', 'Đăng ký bằng tên đăng nhập', '用户名注册', 'ユーザー名登録'],
    failed:  ['요청 처리 실패', 'Request failed', 'Thao tác thất bại', '操作失败', '処理に失敗しました'],
    prefilled: ['아래 양식을 확인하고 역할을 고른 뒤 “계정 생성”을 누르세요', 'Check the form below, pick a role and press “Create account”', 'Kiểm tra biểu mẫu bên dưới, chọn vai trò rồi bấm “Tạo tài khoản”', '请核对下方表单，选择角色后点击“创建账号”', '下のフォームを確認し、役割を選んで「アカウント作成」を押してください'],
  };

  V._loadAccessRequests = function (body) {
    var box = $('lv2-ar-box'); if (!box) return;
    var L = (typeof lang === 'number') ? lang : 0;
    V.sb().then(function (sb) {
      return sb.rpc('list_access_requests').then(function (r) {
        if (r.error || !r.data || !r.data.length) { box.innerHTML = ''; return; }
        var rows = r.data.map(function (q) {
          return '<tr><td style="padding:7px 8px;border-bottom:1px solid #fde68a"><b>' + esc(q.full_name || '—') + '</b></td>' +
            '<td style="padding:7px 8px;border-bottom:1px solid #fde68a">' + (q.email ? esc(q.email) : '<b>' + esc(q.username || '') + '</b> <span style="font-size:9px;color:#92400e">(' + AR_TXT.userBadge[L] + ')</span>') + '</td>' +
            '<td style="padding:7px 8px;border-bottom:1px solid #fde68a;color:#92400e;font-size:10px">' + esc(String(q.requested_at || '').slice(0, 16).replace('T', ' ')) + '</td>' +
            '<td style="padding:7px 8px;border-bottom:1px solid #fde68a;white-space:nowrap">' +
              '<button type="button" data-ar-ok="' + esc(q.user_id) + '" data-ar-uonly="' + (q.email ? '' : '1') + '" data-ar-email="' + esc(q.email || '') + '" data-ar-name="' + esc(q.full_name || '') + '" style="padding:3px 9px;margin-right:4px;font-size:10px;font-weight:700;border:none;background:#2e7d32;color:#fff;border-radius:5px;cursor:pointer">' + AR_TXT.approve[L] + '</button>' +
              '<button type="button" data-ar-no="' + esc(q.user_id) + '" style="padding:3px 9px;font-size:10px;border:1px solid #cbd5e1;background:#fff;border-radius:5px;cursor:pointer">' + AR_TXT.dismiss[L] + '</button>' +
            '</td></tr>';
        }).join('');
        box.innerHTML =
          '<div style="background:#fffbeb;border:1px solid #fcd34d;border-radius:10px;padding:14px 16px;margin-bottom:16px">' +
            '<h3 style="font-size:13px;font-weight:800;color:#92400e;margin-bottom:4px">🔔 ' + AR_TXT.title[L] + ' (' + r.data.length + ')</h3>' +
            '<p style="font-size:11px;color:#78350f;margin-bottom:10px">' + AR_TXT.hint[L] + '</p>' +
            '<table style="width:100%;border-collapse:collapse;font-size:11px"><tbody>' + rows + '</tbody></table>' +
          '</div>';
        Array.prototype.forEach.call(box.querySelectorAll('button[data-ar-ok]'), function (b) {
          b.onclick = function () {
            // Username-only request: the account exists already, so approve by account id (no email/password typed).
            if (b.getAttribute('data-ar-uonly') === '1') {
              b.disabled = true;
              v2fetch('/api/v2/users', { method: 'POST', body: { requestUserId: b.getAttribute('data-ar-ok'), role: 'STAFF' } }).then(function () {
                V.showModalToast(AR_TXT.approved[L], false); V._renderUsersTab(body);
              }).catch(function (e) { b.disabled = false; V.showModalToast(AR_TXT.failed[L] + ': ' + e.message, true); });
              return;
            }
            var em = b.getAttribute('data-ar-email'), nm = b.getAttribute('data-ar-name');
            var local = em.split('@')[0].replace(/[^\w가-힣.\-]/g, '').slice(0, 32);
            if ($('lv2-nu-email')) $('lv2-nu-email').value = em;
            if ($('lv2-nu-username')) $('lv2-nu-username').value = local;
            if ($('lv2-nu-name')) $('lv2-nu-name').value = nm;
            // 이미 가입된 계정은 비밀번호를 유지하므로 서버 검증(8자↑)만 통과하는 임의값을 넣는다
            if ($('lv2-nu-pw')) $('lv2-nu-pw').value = 'x' + Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2);
            if ($('lv2-nu-letter')) $('lv2-nu-letter').value = (nm || local || 'X').charAt(0).toUpperCase();
            var f = $('lv2-nu-email'); if (f && f.scrollIntoView) f.scrollIntoView({ block: 'center' });
            V.showModalToast(AR_TXT.prefilled[L], false);
          };
        });
        Array.prototype.forEach.call(box.querySelectorAll('button[data-ar-no]'), function (b) {
          b.onclick = function () {
            sb.rpc('dismiss_access_request', { p_user: b.getAttribute('data-ar-no') }).then(function (x) {
              if (x.error) V.showModalToast(AR_TXT.failed[L], true); else V._loadAccessRequests(body);
            });
          };
        });
      });
    }).catch(function () { box.innerHTML = ''; });
  };

  // ── Tab 1: Staff Account Management (+ / - / Edit Role / Reset PW / Toggle Active) ──
  // English: Staff account management CRUD operations with password reset and role management
  V._renderUsersTab = function (body) {
    var L = (typeof lang === 'number') ? lang : 0;
    var isAdm = (V.isMasterAdmin && V.isMasterAdmin());
    v2fetch('/api/v2/users').then(function (d) {
      V._settingsCache = d;
      var curUser = sessionStorage.getItem('sbd_auth') || '';

      // 요구사항: 매니저가 보는 계정 목록에는 ADMIN(마스터) 계정을 아예 숨긴다
      // (관리자가 몇 명이고 누구인지도 매니저에게 노출하지 않는다).
      // English: Hide ADMIN accounts from the list entirely for a manager viewer.
      var visibleUsers = isAdm ? d.users : d.users.filter(function (u) { return u.role !== 'ADMIN'; });

      var rows = visibleUsers.map(function (u) {
        var isSelf = (u.username.toLowerCase() === curUser.toLowerCase());
        // 매니저는 다른 매니저 계정을 삭제할 수 없다 — STAFF 만 삭제 대상.
        // English: A manager can only delete STAFF accounts, never another MANAGER.
        var canDelete = isAdm || u.role === 'STAFF';
        return '<tr style="opacity:' + (u.is_active ? '1' : '0.6') + '">' +
          '<td style="padding:8px 8px;border-bottom:1px solid #f1f5f9"><b>' + esc(u.username) + '</b>' +
            (u.legacy_password === 1 ? ' <span style="padding:1px 5px;background:#fef3c7;color:#92400e;border-radius:6px;font-size:9px;font-weight:800" title="v1 password">v1</span>' : '') +
          '</td>' +
          '<td style="padding:8px 8px;border-bottom:1px solid #f1f5f9">' + esc(u.display_name) + '</td>' +
          '<td style="padding:8px 8px;border-bottom:1px solid #f1f5f9;font-size:11px;word-break:break-all">' +
            (/@users\.noemail\.invalid$/i.test(u.email || '') || !u.email
              ? '<span style="color:#94a3b8">' + ['이메일 없음', 'No email', 'Chưa có email', '无邮箱', 'メールなし'][L] + '</span>'
              : esc(u.email)) +
          '</td>' +
          '<td style="padding:8px 8px;border-bottom:1px solid #f1f5f9">' +
            // 요구사항: 매니저는 역할을 바꿀 수 없다(조회만) — STAFF 만 지정 가능한 건
            // "새 계정 만들기" 쪽이고, 기존 계정의 역할 변경 자체는 관리자 전용이다.
            // English: Manager can only view roles here, not change them — role
            // assignment (STAFF-only) is restricted in the "create account" form below.
            '<select data-role-id="' + u.id + '"' + (isAdm ? '' : ' disabled') + ' style="font-size:11px;padding:3px 6px;border:1px solid #cbd5e1;border-radius:5px;font-family:inherit' + (isAdm ? '' : ';opacity:.6;cursor:not-allowed') + '">' +
              '<option value="STAFF"' + (u.role === 'STAFF' ? ' selected' : '') + '>STAFF</option>' +
              '<option value="MANAGER"' + (u.role === 'MANAGER' ? ' selected' : '') + '>MANAGER</option>' +
              '<option value="ADMIN"' + (u.role === 'ADMIN' ? ' selected' : '') + '>ADMIN</option>' +
            '</select>' +
          '</td>' +
          '<td style="padding:8px 8px;border-bottom:1px solid #f1f5f9"><code style="background:#f1f5f9;padding:2px 5px;border-radius:4px">' + esc(u.letter_code || '—') + '</code></td>' +
          '<td style="padding:8px 8px;border-bottom:1px solid #f1f5f9">' +
            (u.is_active
              ? '<span style="padding:2px 7px;background:#dcfce7;color:#15803d;border-radius:10px;font-size:10px;font-weight:700">' + ['활성', 'Active', 'Hoạt động', '启用', '有効'][L] + '</span>'
              : '<span style="padding:2px 7px;background:#f1f5f9;color:#64748b;border-radius:10px;font-size:10px;font-weight:700">' + ['비활성', 'Inactive', 'Vô hiệu', '禁用', '無効'][L] + '</span>') +
          '</td>' +
          '<td style="padding:8px 8px;border-bottom:1px solid #f1f5f9;color:#94a3b8;font-size:10px">' + esc(u.last_login_at || '—') + '</td>' +
          '<td style="padding:8px 8px;border-bottom:1px solid #f1f5f9;white-space:nowrap">' +
            '<button type="button" data-pw-id="' + u.id + '" data-uname="' + esc(u.username) + '" style="padding:3px 7px;margin-right:4px;font-size:10px;border:1px solid #cbd5e1;background:#fff;border-radius:5px;cursor:pointer;font-family:inherit">' + ['비번 재설정', 'Reset PW', 'Đổi MK', '重置密码', 'PW再設定'][L] + '</button>' +
            '<button type="button" data-edit-id="' + u.id + '" style="padding:3px 7px;margin-right:4px;font-size:10px;border:1px solid #cbd5e1;background:#fff;border-radius:5px;cursor:pointer;font-family:inherit">' + ['수정', 'Edit', 'Sửa', '编辑', '編集'][L] + '</button>' +
            (/@users\.noemail\.invalid$/i.test(u.email || '') ? '<button type="button" data-email-id="' + u.id + '" data-uname="' + esc(u.username) + '" style="padding:3px 7px;margin-right:4px;font-size:10px;border:1px solid #cbd5e1;background:#fff;border-radius:5px;cursor:pointer;font-family:inherit">' + ['＋ 이메일', '+ Email', '+ Email', '+ 邮箱', '＋ メール'][L] + '</button>' : '') +
            '<button type="button" data-toggle-id="' + u.id + '" data-active="' + (u.is_active ? '1' : '0') + '" style="padding:3px 7px;margin-right:4px;font-size:10px;border:1px solid #cbd5e1;background:#fff;border-radius:5px;cursor:pointer;font-family:inherit">' +
              (u.is_active ? ['비활성화', 'Deactivate', 'Vô hiệu hóa', '禁用', '無効化'][L] : ['활성화', 'Activate', 'Kích hoạt', '启用', '有効化'][L]) +
            '</button>' +
            (!isSelf && canDelete ? '<button type="button" data-del-id="' + u.id + '" data-uname="' + esc(u.username) + '" style="padding:3px 7px;font-size:10px;border:1px solid #fecaca;background:#fef2f2;color:#dc2626;border-radius:5px;cursor:pointer;font-family:inherit">' + ['삭제', 'Delete', 'Xóa', '删除', '削除'][L] + '</button>' : '') +
          '</td>' +
        '</tr>';
      }).join('');

      body.innerHTML =
        '<div id="lv2-ar-box"></div>' +
        '<div style="background:#fff;border:1px solid #e2e8f0;border-radius:10px;padding:14px 16px;margin-bottom:16px">' +
          '<h3 style="font-size:13px;font-weight:800;color:#0f172a;margin-bottom:6px">' + ['새 직원 계정 만들기 (+)', 'Create New Staff Account (+)', 'Tạo tài khoản nhân viên mới (+)', '创建新员工账号 (+)', '新しいスタッフアカウントの作成 (+)'][L] + '</h3>' +
          '<p style="font-size:11px;color:#64748b;margin-bottom:12px">' + ['직원 또는 관리자 계정을 새로 생성합니다 (초기 비밀번호는 8자 이상).', 'Create a new staff or manager account (initial password must be at least 8 characters).', 'Tạo mới tài khoản nhân viên hoặc quản lý (mật khẩu ban đầu từ 8 ký tự trở lên).', '创建新员工或管理员账号（初始密码至少8位）。', 'スタッフまたは管理者アカウントを新規作成します（初期パスワードは8文字以上）。'][L] + '</p>' +
          '<div id="lv2-user-create" style="display:flex;gap:10px;flex-wrap:wrap;align-items:flex-end">' +
            '<div style="flex:1.4;min-width:150px"><label style="font-size:10px;font-weight:800;color:#64748b;display:block;margin-bottom:3px">' + ['이메일 * (로그인·비밀번호 재설정용)', 'Email * (login & password reset)', 'Email * (đăng nhập & đặt lại mật khẩu)', '邮箱 *（登录和重置密码）', 'メール *（ログイン・パスワード再設定）'][L] + '</label>' +
            '<input id="lv2-nu-email" type="email" placeholder="staff@example.com" style="width:100%;box-sizing:border-box;padding:7px 9px;border:1.5px solid #e2e8f0;border-radius:6px;font-size:11px"></div>' +
            '<div style="flex:1;min-width:110px"><label style="font-size:10px;font-weight:800;color:#64748b;display:block;margin-bottom:3px">' + ['아이디 *', 'Username *', 'Tên đăng nhập *', '用户名 *', 'ユーザーID *'][L] + '</label>' +
            '<input id="lv2-nu-username" placeholder="' + ['예: nguyenthi', 'e.g. nguyenthi', 'vd: nguyenthi', '例：nguyenthi', '例：nguyenthi'][L] + '" style="width:100%;box-sizing:border-box;padding:7px 9px;border:1.5px solid #e2e8f0;border-radius:6px;font-size:11px"></div>' +
            '<div style="flex:1;min-width:110px"><label style="font-size:10px;font-weight:800;color:#64748b;display:block;margin-bottom:3px">' + ['표시 이름', 'Display Name', 'Tên hiển thị', '显示名称', '表示名'][L] + '</label>' +
            '<input id="lv2-nu-name" placeholder="' + ['예: 응웬티', 'e.g. Nguyen Thi', 'vd: Nguyễn Thị', '例：Nguyen Thi', '例：Nguyen Thi'][L] + '" style="width:100%;box-sizing:border-box;padding:7px 9px;border:1.5px solid #e2e8f0;border-radius:6px;font-size:11px"></div>' +
            '<div style="flex:1;min-width:120px"><label style="font-size:10px;font-weight:800;color:#64748b;display:block;margin-bottom:3px">' + ['비밀번호 (8자 이상) *', 'Password (min 8 chars) *', 'Mật khẩu (từ 8 ký tự) *', '密码 (至少8位) *', 'パスワード (8文字以上) *'][L] + '</label>' +
            '<input id="lv2-nu-pw" type="password" placeholder="••••••••" style="width:100%;box-sizing:border-box;padding:7px 9px;border:1.5px solid #e2e8f0;border-radius:6px;font-size:11px"></div>' +
            '<div style="width:110px"><label style="font-size:10px;font-weight:800;color:#64748b;display:block;margin-bottom:3px">' + ['역할', 'Role', 'Vai trò', '角色', '役割'][L] + '</label>' +
            // 요구사항: 매니저가 새 계정을 만들 때는 STAFF 역할만 선택 가능하다(서버도
            // 동일하게 강제 — functions/api/v2/users/index.js 참고). ADMIN 만 전체 선택 가능.
            // English: A manager creating a new account can only choose STAFF (also
            // enforced server-side); only ADMIN sees the full role picker.
            '<select id="lv2-nu-role" style="width:100%;box-sizing:border-box;padding:7px 9px;border:1.5px solid #e2e8f0;border-radius:6px;font-size:11px">' +
              '<option value="STAFF">' + ['STAFF (직원)', 'STAFF (Employee)', 'STAFF (Nhân viên)', 'STAFF (员工)', 'STAFF (スタッフ)'][L] + '</option>' +
              (isAdm ? '<option value="MANAGER">' + ['MANAGER (운영)', 'MANAGER (Operations)', 'MANAGER (Quản lý)', 'MANAGER (运营)', 'MANAGER (運営)'][L] + '</option>' : '') +
              (isAdm ? '<option value="ADMIN">' + ['ADMIN (마스터)', 'ADMIN (Master)', 'ADMIN (Quản trị viên)', 'ADMIN (管理员)', 'ADMIN (マスター)'][L] + '</option>' : '') +
            '</select></div>' +
            '<div style="width:70px"><label style="font-size:10px;font-weight:800;color:#64748b;display:block;margin-bottom:3px">' + ['이니셜', 'Initial', 'Ký tự viết tắt', '缩写', 'イニシャル'][L] + '</label>' +
            '<input id="lv2-nu-letter" maxlength="1" placeholder="N" style="width:100%;box-sizing:border-box;padding:7px 9px;border:1.5px solid #e2e8f0;border-radius:6px;font-size:11px;text-transform:uppercase"></div>' +
            '<button id="lv2-nu-submit" type="button" style="padding:8px 16px;background:#2563eb;color:#fff;border:none;border-radius:7px;font-size:11px;font-weight:700;cursor:pointer">' + ['＋ 계정 생성', '＋ Create Account', '＋ Tạo tài khoản', '＋ 创建账号', '＋ アカウント作成'][L] + '</button>' +
          '</div>' +
          '<div id="lv2-nu-msg" style="margin-top:8px;font-size:11px"></div>' +
        '</div>' +

        '<div style="background:#fff;border:1px solid #e2e8f0;border-radius:10px;padding:14px 16px">' +
          '<h3 style="font-size:13px;font-weight:800;color:#0f172a;margin-bottom:8px">' + ['계정 목록', 'Account List', 'Danh sách tài khoản', '账号列表', 'アカウント一覧'][L] + ' (' + visibleUsers.length + ')</h3>' +
          '<div style="overflow:auto;max-height:300px;border:1px solid #e2e8f0;border-radius:8px">' +
            '<table style="width:100%;border-collapse:collapse;font-size:11px">' +
              '<thead><tr style="background:#f8fafc;color:#475569">' +
                '<th style="text-align:left;padding:7px 8px;border-bottom:1.5px solid #e2e8f0">' + ['아이디', 'Username', 'Tên đăng nhập', '用户名', 'ユーザーID'][L] + '</th>' +
                '<th style="text-align:left;padding:7px 8px;border-bottom:1.5px solid #e2e8f0">' + ['표시 이름', 'Display Name', 'Tên hiển thị', '显示名称', '表示名'][L] + '</th>' +
                '<th style="text-align:left;padding:7px 8px;border-bottom:1.5px solid #e2e8f0">' + ['이메일', 'Email', 'Email', '邮箱', 'メール'][L] + '</th>' +
                '<th style="text-align:left;padding:7px 8px;border-bottom:1.5px solid #e2e8f0">' + ['역할', 'Role', 'Vai trò', '角色', '役割'][L] + '</th>' +
                '<th style="text-align:left;padding:7px 8px;border-bottom:1.5px solid #e2e8f0">' + ['이니셜', 'Initial', 'Viết tắt', '缩写', 'イニシャル'][L] + '</th>' +
                '<th style="text-align:left;padding:7px 8px;border-bottom:1.5px solid #e2e8f0">' + ['상태', 'Status', 'Trạng thái', '状态', '状態'][L] + '</th>' +
                '<th style="text-align:left;padding:7px 8px;border-bottom:1.5px solid #e2e8f0">' + ['마지막 로그인', 'Last Login', 'Đăng nhập lần cuối', '最后登录', '最終ログイン'][L] + '</th>' +
                '<th style="text-align:left;padding:7px 8px;border-bottom:1.5px solid #e2e8f0">' + ['작업', 'Actions', 'Thao tác', '操作', '操作'][L] + '</th>' +
              '</tr></thead>' +
              '<tbody>' + rows + '</tbody>' +
            '</table>' +
          '</div>' +
          '<p style="font-size:11px;color:#94a3b8;margin-top:8px">' + ['역할·비밀번호·활성 상태를 변경하면 해당 사용자의 기존 세션이 즉시 갱신/만료됩니다.', 'Changing role, password, or status immediately updates or invalidates active sessions.', 'Thay đổi vai trò, mật khẩu hoặc trạng thái sẽ cập nhật/hết hạn phiên đăng nhập ngay lập tức.', '修改角色、密码或状态将立即更新或使该用户的现有会话失效。', '役割・パスワード・ステータスを変更すると、該当ユーザーの既存セッションが即座に更新/失効します。'][L] + '</p>' +
        '</div>';

      // Access requests (people who used "Create account" / signed in without a profile)
      V._loadAccessRequests(body);

      // Create new user (+)
      $('lv2-nu-submit').onclick = function () {
        var msg = $('lv2-nu-msg');
        var em = $('lv2-nu-email').value.trim();
        var u = $('lv2-nu-username').value.trim();
        var p = $('lv2-nu-pw').value;
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(em)) {
          msg.style.color = '#dc2626';
          msg.textContent = ['올바른 이메일을 입력해주세요', 'Please enter a valid email', 'Vui lòng nhập email hợp lệ', '请输入有效的邮箱', '有効なメールアドレスを入力してください'][L];
          return;
        }
        if (!u) {
          msg.style.color = '#dc2626';
          msg.textContent = ['아이디를 입력해주세요', 'Please enter a username', 'Vui lòng nhập tên đăng nhập', '请输入用户名', 'ユーザーIDを入力してください'][L];
          return;
        }
        if (p.length < 8) {
          msg.style.color = '#dc2626';
          msg.textContent = ['비밀번호는 8자 이상이어야 합니다', 'Password must be at least 8 characters', 'Mật khẩu phải từ 8 ký tự trở lên', '密码至少8位', 'パスワードは8文字以上である必要があります'][L];
          return;
        }

        var letterCode = ($('lv2-nu-letter').value.trim() || '').toUpperCase().slice(0, 2);
        v2fetch('/api/v2/users', { method: 'POST', body: {
          email: em,
          username: u,
          displayName: $('lv2-nu-name').value.trim() || u,
          password: p,
          role: $('lv2-nu-role').value,
          letterCode: letterCode,
        } }).then(function () {
          V.showModalToast(['계정이 생성되었습니다', 'Account created successfully', 'Đã tạo tài khoản thành công', '账号创建成功', 'アカウントを作成しました'][L]);
          // The new account's Initial doubles as its Quoter/Confirmer picker letter —
          // add it there too so a new hire shows up in that list immediately instead of
          // requiring a second, separate trip to edit the picker by hand.
          if (letterCode) {
            // v3.4: 이니셜 목록이 마케터/견적인/확정인 각각으로 나뉘었으므로 세 목록에 모두 넣는다.
            var _added = false;
            V.ROLE_POSITIONS.forEach(function (rp) {
              var letters = V.getQuoterLetters(rp);
              if (letters.indexOf(letterCode) === -1) {
                letters.push(letterCode);
                V.saveQuoterLetters(letters, rp);
                _added = true;
              }
            });
            if (_added) {
              V.renderPersonPicker();
              if (typeof V.saveLayout === 'function') V.saveLayout();
            }
          }
          V._renderUsersTab(body);
        }).catch(function (e) {
          V.showModalToast(['계정 생성 실패: ', 'Account creation failed: ', 'Tạo tài khoản thất bại: ', '创建账号失败: ', 'アカウント作成失敗: '][L] + e.message, true);
        });
      };

      // Edit Role
      Array.prototype.forEach.call(body.querySelectorAll('select[data-role-id]'), function (sel) {
        sel.onchange = function () {
          var id = sel.getAttribute('data-role-id');
          v2fetch('/api/v2/users?id=' + id, { method: 'PATCH', body: { role: sel.value } })
            .then(function () {
              V.showModalToast(['역할이 변경되었습니다', 'Role updated successfully', 'Đã thay đổi vai trò', '角色已修改', '役割を変更しました'][L]);
              V._renderUsersTab(body);
            })
            .catch(function (e) {
              V.showModalToast(['역할 변경 실패: ', 'Role update failed: ', 'Đổi vai trò thất bại: ', '角色修改失败: ', '役割変更失敗: '][L] + e.message, true);
              V._renderUsersTab(body);
            });
        };
      });

      // Reset Password
      Array.prototype.forEach.call(body.querySelectorAll('button[data-pw-id]'), function (btn) {
        btn.onclick = function () {
          var id = btn.getAttribute('data-pw-id');
          var uname = btn.getAttribute('data-uname');
          V.showPromptModal({
            icon: '🔑',
            title: ['비밀번호 재설정', 'Reset Password', 'Đặt lại mật khẩu', '重置密码', 'パスワード再設定'][L],
            message: ["'" + uname + "' 계정의 새 비밀번호를 입력해주세요 (최소 8자):", "Enter new password for '" + uname + "' (min 8 chars):", "Nhập mật khẩu mới cho tài khoản '" + uname + "' (tối thiểu 8 ký tự):", "请输入账号 '" + uname + "' 的新密码（至少8位）：", "'" + uname + "' アカウントの新しいパスワードを入力してください（8文字以上）："][L],
            placeholder: ['새 비밀번호 (8자 이상)', 'New password (min 8 chars)', 'Mật khẩu mới (từ 8 ký tự)', '新密码（至少8位）', '新しいパスワード（8文字以上）'][L],
            type: 'password',
            minLength: 8,
            confirmText: ['변경하기', 'Update', 'Cập nhật', '修改', '変更する'][L],
            onConfirm: function (npw) {
              v2fetch('/api/v2/users?id=' + id, { method: 'PATCH', body: { password: npw } })
                .then(function () {
                  V.showModalToast(["'" + uname + "' 계정의 비밀번호가 변경되었습니다", "Password for '" + uname + "' has been updated", "Mật khẩu cho '" + uname + "' đã được thay đổi", "账号 '" + uname + "' 密码修改成功", "'" + uname + "' のパスワードが変更されました"][L]);
                  V._renderUsersTab(body);
                })
                .catch(function (e) {
                  V.showModalToast(['비밀번호 변경 실패: ', 'Password change failed: ', 'Đổi mật khẩu thất bại: ', '修改密码失败: ', 'パスワード変更失敗: '][L] + e.message, true);
                });
            }
          });
        };
      });

      // Edit account: display name, initial, language, email (username stays fixed: it identifies authors in History)
      Array.prototype.forEach.call(body.querySelectorAll('button[data-edit-id]'), function (btn) {
        btn.onclick = function () {
          var id = btn.getAttribute('data-edit-id');
          var u = (V._settingsCache && V._settingsCache.users || []).filter(function (x) { return x.id === id; })[0];
          if (!u) return;
          var T = {
            title: ['계정 수정', 'Edit account', 'Sửa tài khoản', '编辑账号', 'アカウント編集'],
            name: ['표시 이름', 'Display name', 'Tên hiển thị', '显示名称', '表示名'],
            letter: ['이니셜', 'Initial', 'Viết tắt', '缩写', 'イニシャル'],
            lang: ['언어', 'Language', 'Ngôn ngữ', '语言', '言語'],
            email: ['이메일', 'Email', 'Email', '邮箱', 'メール'],
            note: ['아이디는 변경할 수 없습니다 (이력의 작성자 표시에 쓰입니다).', 'The username cannot be changed (it identifies authors in History).', 'Không thể đổi tên đăng nhập (dùng để xác định người ghi trong Lịch sử).', '用户名无法修改（用于历史记录中的作者标识）。', 'ユーザー名は変更できません（履歴の作成者表示に使われます）。'],
            emailNote: ['이메일을 바꾸면 로그인 이메일도 바뀝니다 (같은 계정을 쓰는 다른 시스템에도 적용). 본인 소유를 확인한 주소만 입력하세요.', 'Changing the email changes the sign-in email everywhere this account is used (other systems too). Enter only an address you have confirmed is theirs.', 'Đổi email sẽ đổi email đăng nhập ở mọi nơi dùng tài khoản này (cả hệ thống khác). Chỉ nhập địa chỉ đã xác nhận là của họ.', '修改邮箱会更改该账号在所有系统中的登录邮箱。请只填写已确认归其所有的地址。', 'メールを変更すると、このアカウントを使う全システムのログインメールが変わります。本人のものと確認した住所のみ入力してください。'],
            noEmailYet: ['이메일 없음', 'No email', 'Chưa có email', '无邮箱', 'メールなし'],
            save: ['저장', 'Save', 'Lưu', '保存', '保存'],
            cancel: ['취소', 'Cancel', 'Hủy', '取消', 'キャンセル'],
            saved: ['저장되었습니다', 'Saved', 'Đã lưu', '已保存', '保存しました'],
            nothing: ['변경된 내용이 없습니다', 'Nothing changed', 'Không có thay đổi', '没有更改', '変更はありません'],
            taken: ['이미 사용 중인 이메일입니다', 'That email is already in use', 'Email này đã được sử dụng', '该邮箱已被使用', 'そのメールは既に使われています'],
            invalid: ['이메일 형식이 올바르지 않습니다', 'Invalid email', 'Email không hợp lệ', '邮箱格式不正确', 'メール形式が正しくありません'],
          };
          var standIn = /@users\.noemail\.invalid$/i.test(u.email || '');
          var langs = [['ko', '한국어'], ['en', 'English'], ['vi', 'Tiếng Việt'], ['zh', '中文'], ['ja', '日本語']];
          var inp = 'width:100%;box-sizing:border-box;padding:8px 10px;border:1.5px solid #cbd5e1;border-radius:7px;font-size:12px;font-family:inherit';
          var lbl = 'display:block;font-size:11px;font-weight:700;color:#475569;margin:10px 0 3px';
          var old = $('lv2-edit-modal'); if (old) old.remove();
          var m = document.createElement('div');
          m.id = 'lv2-edit-modal';
          m.style.cssText = 'position:fixed;inset:0;z-index:5000;background:rgba(15,23,42,.65);display:flex;align-items:center;justify-content:center;padding:16px';
          m.innerHTML =
            '<div role="dialog" aria-modal="true" aria-labelledby="lv2-ed-ttl" style="background:#fff;border-radius:14px;width:100%;max-width:440px;max-height:92vh;overflow:auto;padding:22px 20px;box-shadow:0 25px 60px rgba(0,0,0,.45);text-align:left">' +
              '<h4 id="lv2-ed-ttl" style="font-size:15px;font-weight:900;color:#0f172a;margin:0 0 4px">' + esc(T.title[L]) + ': ' + esc(u.username) + '</h4>' +
              '<p style="font-size:10px;color:#94a3b8;margin:0 0 4px">' + esc(T.note[L]) + '</p>' +
              '<label for="lv2-ed-name" style="' + lbl + '">' + esc(T.name[L]) + '</label><input id="lv2-ed-name" style="' + inp + '" value="' + esc(u.display_name || '') + '">' +
              '<label for="lv2-ed-letter" style="' + lbl + '">' + esc(T.letter[L]) + '</label><input id="lv2-ed-letter" maxlength="1" style="' + inp + ';text-transform:uppercase;width:80px" value="' + esc(u.letter_code || '') + '">' +
              '<label for="lv2-ed-lang" style="' + lbl + '">' + esc(T.lang[L]) + '</label><select id="lv2-ed-lang" style="' + inp + '">' +
                langs.map(function (x) { return '<option value="' + x[0] + '"' + ((u.locale || 'ko') === x[0] ? ' selected' : '') + '>' + x[1] + '</option>'; }).join('') + '</select>' +
              '<label for="lv2-ed-email" style="' + lbl + '">' + esc(T.email[L]) + '</label><input id="lv2-ed-email" type="email" style="' + inp + '" placeholder="' + esc(standIn ? T.noEmailYet[L] : '') + '" value="' + (standIn ? '' : esc(u.email || '')) + '">' +
              '<p style="font-size:10px;color:#b45309;margin:4px 0 0">' + esc(T.emailNote[L]) + '</p>' +
              '<div id="lv2-ed-msg" role="status" style="font-size:11px;color:#dc2626;min-height:16px;margin:10px 0 0"></div>' +
              '<div style="display:flex;gap:10px;justify-content:flex-end;margin-top:8px">' +
                '<button id="lv2-ed-cancel" type="button" style="padding:9px 16px;background:#f1f5f9;color:#475569;border:1px solid #cbd5e1;border-radius:8px;font-size:12px;font-weight:700;cursor:pointer;font-family:inherit">' + esc(T.cancel[L]) + '</button>' +
                '<button id="lv2-ed-save" type="button" style="padding:9px 18px;background:#2563eb;color:#fff;border:none;border-radius:8px;font-size:12px;font-weight:700;cursor:pointer;font-family:inherit">' + esc(T.save[L]) + '</button>' +
              '</div>' +
            '</div>';
          document.body.appendChild(m);
          $('lv2-ed-name').focus();
          var close = function () { m.remove(); };
          $('lv2-ed-cancel').onclick = close;
          m.onclick = function (e) { if (e.target === m) close(); };
          m.addEventListener('keydown', function (e) { if (e.key === 'Escape') close(); });
          $('lv2-ed-save').onclick = function () {
            var patch = {}, nm = $('lv2-ed-name').value.trim(), lt = $('lv2-ed-letter').value.trim().toUpperCase(),
                lg = $('lv2-ed-lang').value, em = $('lv2-ed-email').value.trim().toLowerCase();
            if (nm && nm !== (u.display_name || '')) patch.displayName = nm;
            if (lt && lt !== (u.letter_code || '')) patch.letterCode = lt;
            if (lg !== (u.locale || 'ko')) patch.locale = lg;
            if (em && em !== String(u.email || '').toLowerCase()) patch.email = em;
            if (!Object.keys(patch).length) { $('lv2-ed-msg').textContent = T.nothing[L]; return; }
            $('lv2-ed-save').disabled = true; $('lv2-ed-msg').textContent = '';
            v2fetch('/api/v2/users?id=' + id, { method: 'PATCH', body: patch }).then(function () {
              close(); V.showModalToast(T.saved[L], false); V._renderUsersTab(body);
            }).catch(function (e) {
              $('lv2-ed-save').disabled = false;
              $('lv2-ed-msg').textContent = e.message === 'email_taken' ? T.taken[L] : e.message === 'invalid_email' ? T.invalid[L] : e.message;
            });
          };
        };
      });

      // Option 1: admin attaches a real email to a username-only account
      Array.prototype.forEach.call(body.querySelectorAll('button[data-email-id]'), function (btn) {
        btn.onclick = function () {
          var id = btn.getAttribute('data-email-id'), uname = btn.getAttribute('data-uname');
          V.showPromptModal({
            icon: '✉️',
            title: ['이메일 등록', 'Add email', 'Thêm email', '添加邮箱', 'メール登録'][L],
            message: ["'" + uname + "' 계정에 등록할 실제 이메일 (본인 소유 확인 후 입력):", "Real email for '" + uname + "' (enter it only after confirming it is theirs):", "Email thật cho '" + uname + "' (chỉ nhập sau khi xác nhận là của họ):", "'" + uname + "' 的真实邮箱（确认归其所有后再填写）：", "'" + uname + "' の実際のメール（本人のものと確認してから入力）："][L],
            placeholder: 'email@example.com', type: 'text',
            confirmText: ['등록', 'Save', 'Lưu', '保存', '登録'][L],
            onConfirm: function (em) {
              v2fetch('/api/v2/users?id=' + id, { method: 'PATCH', body: { email: String(em || '').trim() } })
                .then(function () { V.showModalToast(['이메일이 등록되었습니다', 'Email saved', 'Đã lưu email', '邮箱已保存', 'メールを保存しました'][L]); V._renderUsersTab(body); })
                .catch(function (e) {
                  var m = e.message === 'email_taken' ? ['이미 사용 중인 이메일입니다', 'That email is already in use', 'Email này đã được sử dụng', '该邮箱已被使用', 'そのメールは既に使われています'][L]
                    : e.message === 'invalid_email' ? ['이메일 형식이 올바르지 않습니다', 'Invalid email', 'Email không hợp lệ', '邮箱格式不正确', 'メール形式が正しくありません'][L] : e.message;
                  V.showModalToast(m, true);
                });
            }
          });
        };
      });

      // Toggle Active Status
      Array.prototype.forEach.call(body.querySelectorAll('button[data-toggle-id]'), function (btn) {
        btn.onclick = function () {
          var id = btn.getAttribute('data-toggle-id');
          var active = btn.getAttribute('data-active') === '1';
          v2fetch('/api/v2/users?id=' + id, { method: 'PATCH', body: { isActive: !active } })
            .then(function () {
              V.showModalToast([active ? '계정이 비활성화되었습니다' : '계정이 활성화되었습니다', active ? 'Account has been deactivated' : 'Account has been activated', active ? 'Tài khoản đã bị vô hiệu hóa' : 'Tài khoản đã được kích hoạt', active ? '账号已禁用' : '账号已启用', active ? 'アカウントが無効化されました' : 'アカウントが有効化されました'][L]);
              V._renderUsersTab(body);
            })
            .catch(function (e) {
              V.showModalToast(['상태 변경 실패: ', 'Status update failed: ', 'Đổi trạng thái thất bại: ', '修改状态失败: ', 'ステータス変更失敗: '][L] + e.message, true);
            });
        };
      });

      // Delete User (-)
      Array.prototype.forEach.call(body.querySelectorAll('button[data-del-id]'), function (btn) {
        btn.onclick = function () {
          var id = btn.getAttribute('data-del-id');
          var uname = btn.getAttribute('data-uname');
          V.showConfirmModal({
            icon: '🗑️',
            title: ['계정 비활성화/삭제', 'Deactivate / Delete Account', 'Vô hiệu hóa / Xóa tài khoản', '禁用 / 删除账号', 'アカウントの無効化/削除'][L],
            message: ["'" + uname + "' 계정을 삭제하시겠습니까?\n이 작업은 데이터베이스에서 해당 계정을 삭제합니다.", "Are you sure you want to delete account '" + uname + "'?\nThis will remove the account from the database.", "Bạn có chắc muốn xóa tài khoản '" + uname + "'?\nThao tác này sẽ xóa tài khoản khỏi cơ sở dữ liệu.", "确定要删除账号 '" + uname + "' 吗？\n此操作将从数据库中删除该账号。", "'" + uname + "' アカウントを削除してもよろしいですか？\nこの操作によりデータベースから削除されます。"][L],
            confirmText: ['삭제하기', 'Delete', 'Xóa', '删除', '削除する'][L],
            confirmColor: '#dc2626',
            cancelText: ['취소', 'Cancel', 'Hủy', '取消', 'キャンセル'][L],
            onConfirm: function () {
              v2fetch('/api/v2/users?id=' + id + '&hard=1', { method: 'DELETE' })
                .then(function () {
                  V.showModalToast(["'" + uname + "' 계정이 삭제되었습니다", "Account '" + uname + "' has been deleted", "Đã xóa tài khoản '" + uname + "'", "账号 '" + uname + "' 已删除", "'" + uname + "' アカウントが削除されました"][L]);
                  V._renderUsersTab(body);
                })
                .catch(function (e) {
                  // delete_failed = the account still owns booking history: it can only be deactivated.
                  var hist = e && e.message === 'delete_failed';
                  V.showModalToast(hist
                    ? ['이력이 있는 계정은 삭제할 수 없습니다. 대신 “비활성화”를 사용하세요.', 'This account has booking history and cannot be deleted. Use Deactivate instead.', 'Tài khoản có lịch sử nên không thể xóa. Hãy dùng “Vô hiệu hóa”.', '该账号有历史记录，无法删除。请改用“禁用”。', '履歴があるアカウントは削除できません。代わりに「無効化」を使ってください。'][L]
                    : ['삭제 실패: ', 'Delete failed: ', 'Xóa thất bại: ', '删除失败: ', '削除失敗: '][L] + e.message, true);
                });
            }
          });
        };
      });

    }).catch(function (e) { V.showSettingsError(body, e); });
  };

  // ── Tab 2: Granular Permissions Matrix ──
  // English: Granular permissions matrix for individual staff across 5 functional categories
  V._renderPermsTab = function (body) {
    var L = (typeof lang === 'number') ? lang : 0;
    var render = function (d) {
      var nonAdmin = d.users.filter(function (u) { return u.role !== 'ADMIN'; });
      if (!nonAdmin.length) {
        body.innerHTML = '<div style="color:#94a3b8;font-size:12px;padding:30px;text-align:center">' +
          ['권한을 개별 설정할 직원이 없습니다 (관리자는 기본 전권한).', 'No staff to configure (Admins have full access by default).', 'Không có nhân viên nào để phân quyền (Quản trị viên có toàn quyền mặc định).', '没有可单独配置权限的员工（管理员默认拥有全权限）。', '個別に権限を設定するスタッフがいません（管理者はデフォルトで全権限）。'][L] + '</div>';
        return;
      }
      var byCat = {};
      d.permissions.forEach(function (p) { (byCat[p.category] = byCat[p.category] || []).push(p); });
      var pending = {};

      var CAT_NAMES = {
        sidebar: ['좌측 사이드바 (1.공항/2.차량투어/3.택시/4.정기투어)', 'Left Sidebar (1.Airport/2.Vehicle Tour/3.Taxi/4.Schedule Tour)', 'Sidebar trái (1.Sân bay/2.Tour xe/3.Taxi/4.Tour định kỳ)', '左侧边栏 (1.机场/2.包车游览/3.出租车/4.定期游览)', '左サイドバー (1.空港/2.車両ツアー/3.タクシー/4.定期ツアー)'],
        detail: ['세부항목 탭 (1.기사/2.손님/G.캘린더)', 'Detail Tabs (1.Driver/2.Guest/G.Calendar)', 'Tab chi tiết (1.Tài xế/2.Khách/G.Lịch)', '详细项目标签页 (1.司机/2.客户/G.日历)', '詳細タブ (1.ドライバー/2.お客様/G.カレンダー)'],
        quote: ['견적 (단가비교 및 동기화)', 'Quotes (Price Comparison & Sync)', 'Báo giá (So sánh giá & Đồng bộ)', '报价 (单价对比及同步)', '見積 (単価比較および同期)'],
        history: ['이력 (조회/수정/삭제/캘린더저장)', 'History (View/Edit/Delete/Calendar Save)', 'Lịch sử (Xem/Sửa/Xóa/Lưu lịch)', '历史记录 (查询/修改/删除/保存到日历)', '履歴 (閲覧/修正/削除/カレンダー保存)'],
        settings: ['설정 · AI (연동 및 계정관리)', 'Settings · AI (Integration & Accounts)', 'Cài đặt · AI (Liên kết & Tài khoản)', '设置 · AI (对接及账号管理)', '設定 · AI (連携およびアカウント管理)'],
      };

      var PERM_LABELS = {
        'svc.airport.view': ['1. 공항 (픽업/샌딩)', '1. Airport (Pickup/Dropoff)', '1. Sân bay (Đón/Tiễn)', '1. 机场 (接机/送机)', '1. 空港 (送迎)'],
        'svc.airport.edit': ['1. 공항 — 작성/수정', '1. Airport — Write/Edit', '1. Sân bay — Viết/Sửa', '1. 机场 — 填写/修改', '1. 空港 — 作成/修正'],
        'svc.cartour.view': ['2. 차량투어', '2. Car Tour', '2. Tour xe', '2. 包车游览', '2. 車両ツアー'],
        'svc.cartour.edit': ['2. 차량투어 — 작성/수정', '2. Car Tour — Write/Edit', '2. Tour xe — Viết/Sửa', '2. 包车游览 — 填写/修改', '2. 車両ツアー — 作成/修正'],
        'svc.taxi.view': ['3. 택시', '3. Taxi', '3. Taxi', '3. 出租车', '3. タクシー'],
        'svc.taxi.edit': ['3. 택시 — 작성/수정', '3. Taxi — Write/Edit', '3. Taxi — Viết/Sửa', '3. 出租车 — 填写/修改', '3. タクシー — 作成/修正'],
        'svc.scheduled.view': ['4. 정기투어', '4. Scheduled Tour', '4. Tour định kỳ', '4. 定期游览', '4. 定期ツアー'],
        'svc.scheduled.edit': ['4. 정기투어 — 작성/수정', '4. Scheduled Tour — Write/Edit', '4. Tour định kỳ — Viết/Sửa', '4. 定期游览 — 填写/修改', '4. 定期ツアー — 作成/修正'],
        'svc.legacy.view': ['(은퇴) 골프/렌트카/G투어 이력 열람', '(Retired) Golf/Rentcar/G-tour history', '(Ngưng) Lịch sử Golf/Thuê xe/G-tour', '(下线) 高尔夫/租车/G游览历史查看', '(終了) ゴルフ/レンタカー/Gツアー履歴閲覧'],
        'tab.driver.view': ['1. 기사 (견적요청/발송/확정)', '1. Driver (Quote/Send/Confirm)', '1. Tài xế (Yêu cầu/Gửi/Xác nhận)', '1. 司机 (询价/发送/确认)', '1. ドライバー (見積依頼/送信/確定)'],
        'tab.guest.view': ['2. 손님 (견적안내/확정)', '2. Guest (Quote Info/Confirm)', '2. Khách (Báo giá/Xác nhận)', '2. 客户 (报价说明/确认)', '2. お客様 (見積案内/確定)'],
        'tab.calendar.view': ['G. 캘린더용', 'G. For Calendar', 'G. Dùng cho lịch', 'G. 日历用', 'G. カレンダー用'],
        'tab.calendar.submit': ['G. 캘린더 제출', 'G. Calendar Submit', 'G. Gửi lịch', 'G. 提交日历', 'G. カレンダー提出'],
        'quote.compare.view': ['견적비교 조회', 'Quote Comparison View', 'Xem so sánh báo giá', '报价对比查询', '見積比較照会'],
        'quote.compare.import': ['견적비교 단가 업로드', 'Quote Rate Import', 'Tải lên đơn giá báo giá', '报价单价上传', '見積単価アップロード'],
        'history.view.own': ['내 이력 조회', 'View Own History', 'Xem lịch sử của tôi', '查看个人历史', '自分の履歴照会'],
        'history.view.all': ['전체 이력 조회', 'View All History', 'Xem toàn bộ lịch sử', '查看全部历史', '全体履歴照会'],
        'history.edit': ['이력 수정', 'Edit History', 'Sửa lịch sử', '修改历史记录', '履歴修正'],
        'history.delete': ['이력 삭제', 'Delete History', 'Xóa lịch sử', '删除历史记录', '履歴削除'],
        'history.calendar.push': ['캘린더 저장(웹훅 전송)', 'Save to Calendar (Webhook Push)', 'Lưu vào lịch (Gửi webhook)', '保存到日历 (推送Webhook)', 'カレンダー保存 (Webhook送信)'],
        'ai.parse.run': ['AI 자동분석 실행', 'Run AI Auto-Analysis', 'Chạy phân tích AI', '运行 AI 自动分析', 'AI自動解析実行'],
        'settings.view': ['설정 페이지 접근', 'Access Settings Page', 'Truy cập trang cài đặt', '访问设置页面', '設定ページアクセス'],
        'settings.users.manage': ['직원 계정 생성/수정/삭제', 'Staff Accounts CRUD', 'Quản lý tài khoản nhân viên', '员工账号增删改', 'スタッフアカウント作成/修正/削除'],
        'settings.perms.manage': ['권한 제어', 'Permission Control', 'Kiểm soát phân quyền', '权限控制', '権限管理'],
        'settings.api.manage': ['API/연동 환경변수 관리', 'API & Integration Management', 'Quản lý API & biến môi trường liên kết', 'API及对接环境变量管理', 'API/連携環境変数管理'],
        'settings.audit.view': ['감사 로그 열람', 'View Audit Logs', 'Xem nhật ký kiểm toán', '查看审计日志', '監査ログ閲覧'],
      };

      var renderGrid = function (userId) {
        var targetUser = d.users.filter(function (u) { return u.id === userId; })[0];
        if (!targetUser) return '';
        var base = d.rolePermissions.filter(function (r) { return r.role === targetUser.role; }).map(function (r) { return r.code; });
        var ov = {};
        d.overrides.filter(function (o) { return o.user_id === userId; }).forEach(function (o) { ov[o.code] = o.allow; });

        var effective = function (code) {
          if (code in pending) return pending[code] === null ? base.indexOf(code) >= 0 : pending[code];
          if (code in ov) return ov[code] === 1;
          return base.indexOf(code) >= 0;
        };

        var isMod = function (code) {
          if (code in pending) return pending[code] !== null;
          return code in ov;
        };

        var catHtml = Object.keys(byCat).map(function (cat) {
          var items = byCat[cat].map(function (p) {
            var on = effective(p.code);
            var mod = isMod(p.code);
            var labelText = (PERM_LABELS[p.code] && PERM_LABELS[p.code][L]) || p.label_ko || p.code;
            var modBadge = ['수정됨', 'Modified', 'Đã sửa', '已修改', '修正済'][L];
            return '<label style="display:flex;align-items:center;gap:7px;padding:5px 7px;font-size:11px;cursor:pointer;border-radius:5px;background:' + (mod ? '#fffbeb' : 'transparent') + '">' +
              '<input type="checkbox" data-code="' + p.code + '" ' + (on ? 'checked' : '') + '>' +
              '<span style="flex:1;font-weight:' + (on ? '700' : '400') + '">' + esc(labelText) + '</span>' +
              (mod ? '<span style="padding:1px 5px;background:#fef3c7;color:#92400e;border-radius:6px;font-size:9px;font-weight:800">' + modBadge + '</span>' : '') +
              '<code style="color:#94a3b8;font-size:9px">' + esc(p.code) + '</code>' +
            '</label>';
          }).join('');

          var catTitle = (CAT_NAMES[cat] && CAT_NAMES[cat][L]) || cat;
          return '<fieldset style="border:1.5px solid #e2e8f0;border-radius:8px;padding:10px 12px;margin-bottom:10px;background:#fff">' +
            '<legend style="font-size:11px;font-weight:800;color:#1e293b;padding:0 6px">' + esc(catTitle) + '</legend>' +
            '<div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(280px,1fr));gap:4px">' + items + '</div>' +
          '</fieldset>';
        }).join('');
        return catHtml;
      };

      body.innerHTML =
        '<div style="background:#fff;border:1px solid #e2e8f0;border-radius:10px;padding:14px 16px">' +
          '<div style="display:flex;gap:10px;align-items:center;margin-bottom:12px;flex-wrap:wrap">' +
            '<span style="font-size:12px;font-weight:800;color:#0f172a">' + ['직원 선택:', 'Select Staff:', 'Chọn nhân viên:', '选择员工:', 'スタッフ選択:'][L] + '</span>' +
            '<select id="lv2-perm-user" style="padding:7px 12px;border:1.5px solid #cbd5e1;border-radius:7px;font-size:12px;font-family:inherit;font-weight:700"></select>' +
            '<button id="lv2-perm-save" style="padding:8px 18px;background:#2563eb;color:#fff;border:none;border-radius:7px;font-size:12px;font-weight:700;cursor:pointer;display:none">' + ['💾 변경사항 저장', '💾 Save Changes', '💾 Lưu thay đổi', '💾 保存更改', '💾 変更を保存'][L] + '</button>' +
            '<span id="lv2-perm-msg" style="font-size:11px;font-weight:700"></span>' +
          '</div>' +
          '<p style="font-size:11px;color:#64748b;margin-bottom:12px">' + ['체크 = 허용. 기본 역할과 다른 설정은 노란색으로 표시되며 [변경사항 저장] 시 즉시 적용됩니다.', 'Check = Allow. Custom overrides are highlighted in yellow and take effect upon saving.', 'Tích chọn = Cho phép. Các quyền khác với vai trò mặc định được tô vàng và áp dụng khi lưu.', '勾选 = 允许。与默认角色不同的自定义配置以黄色高亮显示，保存后立即生效。', 'チェック = 許可。デフォルトと異なる設定は黄色でハイライトされ、保存時に適用されます。'][L] + '</p>' +
          '<div id="lv2-perm-grid"></div>' +
        '</div>';

      var sel = $('lv2-perm-user');
      sel.innerHTML = nonAdmin.map(function (u) {
        return '<option value="' + u.id + '">' + esc(u.display_name) + ' (' + esc(u.username) + ') · ' + u.role + '</option>';
      }).join('');

      var draw = function () {
        pending = {};
        $('lv2-perm-grid').innerHTML = renderGrid(sel.value);
        $('lv2-perm-save').style.display = 'none';
        $('lv2-perm-msg').textContent = '';
        Array.prototype.forEach.call($('lv2-perm-grid').querySelectorAll('input[type=checkbox]'), function (cb) {
          cb.onchange = function () {
            pending[cb.getAttribute('data-code')] = cb.checked;
            $('lv2-perm-save').style.display = 'inline-block';
            $('lv2-perm-save').textContent = ['💾 변경사항 저장', '💾 Save Changes', '💾 Lưu thay đổi', '💾 保存更改', '💾 変更を保存'][L] + ' (' + Object.keys(pending).length + ')';
          };
        });
      };
      sel.onchange = draw;
      draw();

      $('lv2-perm-save').onclick = function () {
        var msg = $('lv2-perm-msg');
        msg.style.color = '#64748b';
        msg.textContent = ['저장 중…', 'Saving…', 'Đang lưu…', '保存中…', '保存中…'][L];
        v2fetch('/api/v2/users/permissions', { method: 'POST', body: { userId: sel.value, grants: pending } })
          .then(function () {
            msg.style.color = '#15803d';
            msg.textContent = ['✓ 저장 완료', '✓ Saved successfully', '✓ Đã lưu thành công', '✓ 保存完成', '✓ 保存完了'][L];
            V.showModalToast(['권한 설정이 저장되었습니다', 'Permissions saved successfully', 'Đã lưu cấu hình phân quyền', '权限设置已保存', '権限設定が保存されました'][L]);
            V._settingsCache = null;
            V._renderPermsTab(body);
          })
          .catch(function (e) {
            msg.style.color = '#dc2626';
            msg.textContent = ['오류: ', 'Error: ', 'Lỗi: ', '错误: ', 'エラー: '][L] + esc(e.message);
            V.showModalToast(['저장 실패: ', 'Save failed: ', 'Lưu thất bại: ', '保存失败: ', '保存失敗: '][L] + e.message, true);
          });
      };
    };

    if (V._settingsCache) render(V._settingsCache);
    else v2fetch('/api/v2/users').then(function (d) { V._settingsCache = d; render(d); }).catch(function (e) { V.showSettingsError(body, e); });
  };

  // ── Tab 3: API Connections (Calendar Webhook & Google Sheets) ──
  // English: Calendar webhook & Google Sheets price sync configuration
  V._renderApiTab = function (body) {
    var L = (typeof lang === 'number') ? lang : 0;
    v2fetch('/api/v2/settings').then(function (d) {
      var find = function (k) { return (d.items || []).filter(function (i) { return i.key === k; })[0] || {}; };
      var calHealth = (d.health || []).filter(function (h) { return h.provider === 'calendar'; })[0];

      var healthHtml = calHealth
        ? '<div style="display:inline-flex;align-items:center;gap:6px;padding:4px 10px;border:1.5px solid ' +
            (calHealth.status === 'ok' ? '#86efac' : '#fecaca') + ';border-radius:20px;font-size:11px;background:' +
            (calHealth.status === 'ok' ? '#f0fdf4' : '#fef2f2') + ';margin-bottom:12px">' +
            '<span style="width:7px;height:7px;border-radius:50%;background:' + (calHealth.status === 'ok' ? '#22c55e' : '#ef4444') + '"></span>' +
            '<b>' + (calHealth.status === 'ok' ? ['최근 전송 성공', 'Recent Push Success', 'Gửi gần nhất thành công', '最近推送成功', '最近の送信成功'][L] : ['전송 실패', 'Push Failed', 'Gửi thất bại', '推送失败', '送信失敗'][L]) + '</b>' +
            (calHealth.checked_at ? ' <span style="color:#94a3b8">(' + calHealth.checked_at + ')</span>' : '') +
          '</div>'
        : '';

      var calUrl = find('calendar.endpoint_url');
      var calSec = find('calendar.api_secret');
      var calEn = find('calendar.enabled');
      var sheetId = find('quotes.sheet_id');
      var sheetKey = find('quotes.sheet_api_key');

      var secretHint = function (item) {
        if (item && item.configured) {
          return ['설정됨 (', 'Configured (', 'Đã cấu hình (', '已配置 (', '設定済み ('][L] + esc(item.hint || '') + [') — 변경 시 새 값 입력', ') — Enter new value to change', ') — Nhập giá trị mới để thay đổi', ') — 如需修改请输入新值', ') — 変更する場合は新しい値を入力'][L];
        }
        return ['미설정', 'Not Configured', 'Chưa cấu hình', '未配置', '未設定'][L];
      };

      body.innerHTML =
        '<div style="background:#fff;border:1px solid #e2e8f0;border-radius:10px;padding:16px;margin-bottom:16px">' +
          '<h3 style="font-size:13px;font-weight:800;color:#0f172a;margin-bottom:6px">' + ['📅 캘린더 대시보드 연동', '📅 Calendar Dashboard Integration', '📅 Liên kết bảng điều khiển lịch', '📅 日历看板对接', '📅 カレンダーダッシュボード連携'][L] + '</h3>' +
          '<p style="font-size:11px;color:#64748b;margin-bottom:12px">' + ['📤 Submit 하면 예약이 캘린더 대시보드로 바로 전송됩니다. 캘린더 → 연동 → 예약 대시보드 카드에서 만든 Endpoint URL 과 API 키를 붙여넣고 저장한 뒤 연결 테스트를 누르세요.', '📤 Submit sends the booking to the Calendar dashboard right away. Paste the Endpoint URL and the API key created in Calendar → Integrations → Booking dashboard card, save, then press Test connection.', '📤 Submit sẽ gửi đặt chỗ sang dashboard Lịch ngay. Dán Endpoint URL và API key tạo ở Lịch → Tích hợp → thẻ Dashboard Booking, lưu, rồi nhấn Kiểm tra kết nối.', '📤 提交后预订会立即发送到日历看板。粘贴在 日历 → 集成 → 预订看板 卡片中生成的 Endpoint URL 和 API 密钥，保存后点击连接测试。', '📤 提出すると予約がすぐにカレンダーダッシュボードへ送信されます。カレンダー → 連携 → 予約ダッシュボードのカードで作成した Endpoint URL と API キーを貼り付けて保存し、接続テストを押してください。'][L] + '</p>' +
          healthHtml +
          '<div style="display:flex;flex-direction:column;gap:10px;max-width:540px">' +
            '<div><label style="font-size:10px;font-weight:800;color:#64748b;display:block;margin-bottom:3px">' + ['엔드포인트 URL (https://)', 'Endpoint URL (https://)', 'URL điểm cuối (https://)', '端点 URL (https://)', 'エンドポイントURL (https://)'][L] + '</label>' +
            '<input id="lv2-api-cal-url" value="' + esc(calUrl.value || '') + '" placeholder="https://dash-calendar.pages.dev/api/intake" style="width:100%;box-sizing:border-box;padding:8px 10px;border:1.5px solid #e2e8f0;border-radius:7px;font-size:12px"></div>' +
            '<div><label style="font-size:10px;font-weight:800;color:#64748b;display:block;margin-bottom:3px">' + ['App API Secret (HMAC 서명키)', 'App API Secret (HMAC Signature Key)', 'Khóa bí mật API (Chữ ký HMAC)', 'App API Secret (HMAC 签名密钥)', 'App API Secret (HMAC署名キー)'][L] + '</label>' +
            '<input id="lv2-api-cal-sec" type="password" placeholder="' + secretHint(calSec) + '" style="width:100%;box-sizing:border-box;padding:8px 10px;border:1.5px solid #e2e8f0;border-radius:7px;font-size:12px"></div>' +
            '<div><label style="font-size:10px;font-weight:800;color:#64748b;display:block;margin-bottom:3px">' + ['연동 사용 여부', 'Enable Integration', 'Bật liên kết', '启用对接', '連携の有効化'][L] + '</label>' +
            '<select id="lv2-api-cal-en" style="width:100%;box-sizing:border-box;padding:8px 10px;border:1.5px solid #e2e8f0;border-radius:7px;font-size:12px">' +
              '<option value="true"' + (calEn.value !== 'false' ? ' selected' : '') + '>' + ['사용', 'Enabled', 'Bật', '启用', '有効'][L] + '</option>' +
              '<option value="false"' + (calEn.value === 'false' ? ' selected' : '') + '>' + ['중지', 'Disabled', 'Tắt', '禁用', '無効'][L] + '</option>' +
            '</select></div>' +
          '</div>' +
          '<div style="margin-top:12px">' +
            '<button id="lv2-api-cal-save" style="padding:8px 18px;background:#2563eb;color:#fff;border:none;border-radius:7px;font-size:11px;font-weight:700;cursor:pointer">' + ['💾 캘린더 설정 저장', '💾 Save Calendar Settings', '💾 Lưu cài đặt lịch', '💾 保存日历设置', '💾 カレンダー設定を保存'][L] + '</button>' +
            '<button id="lv2-api-cal-test" style="margin-left:8px;padding:8px 18px;background:#fff;color:#2563eb;border:1.5px solid #2563eb;border-radius:7px;font-size:11px;font-weight:700;cursor:pointer">' + ['🔌 연결 테스트', '🔌 Test connection', '🔌 Kiểm tra kết nối', '🔌 连接测试', '🔌 接続テスト'][L] + '</button>' +
            '<span id="lv2-api-cal-msg" style="margin-left:10px;font-size:11px"></span>' +
          '</div>' +
        '</div>' +

        '<div style="background:#fff;border:1px solid #e2e8f0;border-radius:10px;padding:16px">' +
          '<h3 style="font-size:13px;font-weight:800;color:#0f172a;margin-bottom:6px">' + ['📊 견적 비교 단가 소스 (Google Sheets)', '📊 Quote Comparison Price Source (Google Sheets)', '📊 Nguồn đơn giá so sánh báo giá (Google Sheets)', '📊 报价对比单价来源 (Google Sheets)', '📊 見積比較単価ソース (Google Sheets)'][L] + '</h3>' +
          '<div style="display:flex;flex-direction:column;gap:10px;max-width:540px;margin-top:10px">' +
            '<div><label style="font-size:10px;font-weight:800;color:#64748b;display:block;margin-bottom:3px">Google Sheet ID</label>' +
            '<input id="lv2-api-sheet-id" value="' + esc(sheetId.value || '') + '" placeholder="1C-GmutUbX7nrSHALqb5eFWE_qTR44cOGfaka5uDU528" style="width:100%;box-sizing:border-box;padding:8px 10px;border:1.5px solid #e2e8f0;border-radius:7px;font-size:12px"></div>' +
            '<div><label style="font-size:10px;font-weight:800;color:#64748b;display:block;margin-bottom:3px">' + ['Sheets API Key', 'Sheets API Key', 'Khóa API Sheets', 'Sheets API Key', 'Sheets API Key'][L] + '</label>' +
            '<input id="lv2-api-sheet-key" type="password" placeholder="' + secretHint(sheetKey) + '" style="width:100%;box-sizing:border-box;padding:8px 10px;border:1.5px solid #e2e8f0;border-radius:7px;font-size:12px"></div>' +
          '</div>' +
          '<div style="display:flex;gap:8px;margin-top:12px">' +
            '<button id="lv2-api-sheet-save" style="padding:8px 18px;background:#2563eb;color:#fff;border:none;border-radius:7px;font-size:11px;font-weight:700;cursor:pointer">' + ['💾 시트 설정 저장', '💾 Save Sheets Settings', '💾 Lưu cài đặt Sheets', '💾 保存表格设置', '💾 シート設定を保存'][L] + '</button>' +
            '<button id="lv2-api-sheet-sync" style="padding:8px 18px;background:#fff;color:#2563eb;border:1.5px solid #2563eb;border-radius:7px;font-size:11px;font-weight:700;cursor:pointer">' + ['🔄 지금 재동기화', '🔄 Resync Now', '🔄 Đồng bộ ngay', '🔄 立即重新同步', '🔄 今すぐ再同期'][L] + '</button>' +
          '</div>' +
          '<div id="lv2-api-sheet-msg" style="margin-top:8px;font-size:11px"></div>' +
        '</div>';

      $('lv2-api-cal-save').onclick = function () {
        var entries = [
          { key: 'calendar.endpoint_url', value: $('lv2-api-cal-url').value },
          { key: 'calendar.enabled', value: $('lv2-api-cal-en').value },
        ];
        var sec = $('lv2-api-cal-sec').value;
        if (sec) entries.push({ key: 'calendar.api_secret', value: sec });

        v2fetch('/api/v2/settings', { method: 'POST', body: { entries: entries } })
          .then(function () {
            V.showModalToast(['캘린더 연동 설정이 저장되었습니다', 'Calendar settings saved successfully', 'Đã lưu cấu hình liên kết lịch', '日历对接设置已保存', 'カレンダー連携設定が保存されました'][L]);
            $('lv2-api-cal-sec').value = '';
            V._renderApiTab(body);
          })
          .catch(function (e) {
            V.showModalToast(['저장 실패: ', 'Save failed: ', 'Lưu thất bại: ', '保存失败: ', '保存失敗: '][L] + e.message, true);
          });
      };

      $('lv2-api-cal-test').onclick = function () {
        var btn = this, msg = $('lv2-api-cal-msg');
        btn.disabled = true; msg.style.color = '#64748b';
        msg.textContent = ['테스트 중…', 'Testing…', 'Đang kiểm tra…', '测试中…', 'テスト中…'][L];
        v2fetch('/api/v2/calendar/test', { method: 'POST', body: {} })
          .then(function () {
            msg.style.color = '#15803d';
            msg.textContent = ['✓ 캘린더가 테스트를 받았습니다', '✓ Calendar received the test', '✓ Lịch đã nhận được bản thử', '✓ 日历已收到测试', '✓ カレンダーがテストを受信しました'][L];
          })
          .catch(function (e) {
            msg.style.color = '#b91c1c';
            msg.textContent = '✕ ' + ((e.data && e.data.hint) || e.message);
          })
          .then(function () { btn.disabled = false; });
      };

      $('lv2-api-sheet-save').onclick = function () {
        var msg = $('lv2-api-sheet-msg');
        var entries = [{ key: 'quotes.sheet_id', value: $('lv2-api-sheet-id').value }];
        var key = $('lv2-api-sheet-key').value;
        if (key) entries.push({ key: 'quotes.sheet_api_key', value: key });

        v2fetch('/api/v2/settings', { method: 'POST', body: { entries: entries } })
          .then(function () {
            V.showModalToast(['구글 시트 설정이 저장되었습니다', 'Google Sheets settings saved successfully', 'Đã lưu cài đặt Google Sheets', 'Google 表格设置已保存', 'Googleスプレッドシート設定が保存されました'][L]);
            $('lv2-api-sheet-key').value = '';
            V._renderApiTab(body);
          })
          .catch(function (e) {
            V.showModalToast(['저장 실패: ', 'Save failed: ', 'Lưu thất bại: ', '保存失败: ', '保存失敗: '][L] + e.message, true);
          });
      };

      $('lv2-api-sheet-sync').onclick = function () {
        var msg = $('lv2-api-sheet-msg');
        msg.style.color = '#64748b';
        msg.textContent = ['동기화 중…', 'Syncing…', 'Đang đồng bộ…', '正在同步…', '同期中…'][L];
        v2fetch('/api/v2/quotes/import', { method: 'POST', body: { source: 'sheets' } })
          .then(function (r) {
            msg.style.color = '#15803d';
            msg.textContent = ['✓ 동기화 완료', '✓ Sync Complete', '✓ Đồng bộ hoàn tất', '✓ 同步完成', '✓ 同期完了'][L] + ' (' + (r.results ? r.results.length : '') + ')';
            V.showModalToast(['시트 단가 재동기화가 완료되었습니다', 'Sheet price resync complete', 'Đã hoàn tất đồng bộ lại đơn giá', '表格单价重新同步完成', 'シート単価の再同期が完了しました'][L]);
          })
          .catch(function (e) {
            msg.style.color = '#dc2626';
            msg.textContent = ['오류: ', 'Error: ', 'Lỗi: ', '错误: ', 'エラー: '][L] + esc(e.message);
            V.showModalToast(['동기화 실패: ', 'Sync failed: ', 'Đồng bộ thất bại: ', '同步失败: ', '同期失敗: '][L] + e.message, true);
          });
      };

    }).catch(function (e) { V.showSettingsError(body, e); });
  };

  // ── Tab 4: Gemini Enterprise AI (Configuration & Live Connection Probe) ──
  // English: Gemini Enterprise AI configuration with encrypted key storage and live connection latency probe
  var AI_TXT = {
    keySet:    ['설정됨 ({h}) — 변경 시 새 값 입력', 'Set ({h}) — type a new key to change it', 'Đã đặt ({h}) — nhập khóa mới để thay đổi', '已设置 ({h}) — 输入新值即可更改', '設定済み ({h}) — 変更する場合は新しい値を入力'],
    keyNote:   ['AES-256-GCM 으로 암호화 저장되며, 저장 후 어떤 API 응답에도 원문이 노출되지 않습니다.', 'Stored encrypted with AES-256-GCM; the key is never returned by any API after saving.', 'Được lưu mã hóa AES-256-GCM; sau khi lưu, khóa không bao giờ hiển thị trong bất kỳ phản hồi API nào.', '以 AES-256-GCM 加密保存，保存后任何 API 响应都不会返回原文。', 'AES-256-GCMで暗号化して保存され、保存後はどのAPI応答にも原文は表示されません。'],
    model:     ['모델 선택', 'Model', 'Chọn mô hình', '选择模型', 'モデル選択'],
    mFlash:    ['권장 · 항상 최신 Flash', 'recommended · always the latest Flash', 'khuyên dùng · luôn là Flash mới nhất', '推荐 · 始终为最新 Flash', '推奨 · 常に最新のFlash'],
    mLite:     ['가장 저렴 · 빠름', 'cheapest · fastest', 'rẻ nhất · nhanh nhất', '最便宜 · 最快', '最安 · 高速'],
    mPro:      ['고급 추론 · 복잡한 문의', 'advanced reasoning · complex inquiries', 'suy luận nâng cao · yêu cầu phức tạp', '高级推理 · 复杂咨询', '高度な推論 · 複雑な問い合わせ'],
    mPinned:   ['버전 고정', 'pinned version', 'cố định phiên bản', '固定版本', 'バージョン固定'],
    mCurrent:  ['현재 저장값 · 은퇴 시 자동 전환', 'current value · switches automatically when retired', 'giá trị hiện tại · tự chuyển khi ngừng hỗ trợ', '当前保存值 · 停用时自动切换', '現在の保存値 · 廃止時は自動切替'],
    enabled:   ['AI 자동분석 사용', 'Use AI auto-analysis', 'Dùng phân tích AI tự động', '使用 AI 自动分析', 'AI自動分析を使用'],
    on:        ['사용 (Gemini AI + 규칙 Fallback)', 'On (Gemini AI + rule fallback)', 'Bật (Gemini AI + quy tắc dự phòng)', '启用 (Gemini AI + 规则后备)', '使用 (Gemini AI + ルールのフォールバック)'],
    off:       ['중지 (내장 규칙 파서만 사용)', 'Off (built-in rule parser only)', 'Tắt (chỉ dùng bộ phân tích quy tắc có sẵn)', '停用 (仅使用内置规则解析器)', '停止 (内蔵ルールパーサーのみ)'],
    save:      ['💾 저장', '💾 Save', '💾 Lưu', '💾 保存', '💾 保存'],
    test:      ['🔌 연결 테스트', '🔌 Test connection', '🔌 Kiểm tra kết nối', '🔌 连接测试', '🔌 接続テスト'],
    saved:     ['AI 설정이 저장되었습니다', 'AI settings saved', 'Đã lưu cài đặt AI', 'AI 设置已保存', 'AI設定を保存しました'],
    saveFail:  ['저장 실패: ', 'Save failed: ', 'Lưu thất bại: ', '保存失败: ', '保存に失敗: '],
    testing:   ['⏳ Gemini API 연결 테스트 중…', '⏳ Testing the Gemini API connection…', '⏳ Đang kiểm tra kết nối Gemini API…', '⏳ 正在测试 Gemini API 连接…', '⏳ Gemini API 接続をテスト中…'],
    okTxt:     ['✅ 연결 성공', '✅ Connected', '✅ Kết nối thành công', '✅ 连接成功', '✅ 接続成功'],
    failTxt:   ['❌ 연결 실패', '❌ Connection failed', '❌ Kết nối thất bại', '❌ 连接失败', '❌ 接続失敗'],
    failMsg:   ['연결에 실패했습니다', 'Could not connect', 'Không thể kết nối', '连接失败', '接続できませんでした'],
  };
  V._renderAiTab = function (body) {
    var L = (typeof lang === 'number') ? lang : 0;
    var A = function (k) { return AI_TXT[k][L] || AI_TXT[k][1]; };
    v2fetch('/api/v2/settings').then(function (d) {
      var find = function (k) { return (d.items || []).filter(function (i) { return i.key === k; })[0] || {}; };
      var aiHealth = (d.health || []).filter(function (h) { return h.provider === 'gemini'; })[0];

      var keyItem = find('gemini.api_key');
      var modelItem = find('gemini.model');
      var enItem = find('gemini.enabled');
      var curModel = modelItem.value || 'gemini-flash-latest';

      var healthText = aiHealth && aiHealth.status === 'ok'
        ? ['연결 정상 (OK)', 'Connection Healthy (OK)', 'Kết nối tốt (OK)', '连接正常 (OK)', '接続正常 (OK)'][L]
        : aiHealth && aiHealth.status === 'fail'
        ? ['연결 실패', 'Connection Failed', 'Kết nối thất bại', '连接失败', '接続失敗'][L]
        : ['미확인 — 연결 테스트를 실행하세요', 'Unverified — Please run connection test', 'Chưa kiểm tra — Vui lòng chạy thử kết nối', '未验证 — 请运行连接测试', '未確認 — 接続テストを実行してください'][L];

      var healthHtml =
        '<div style="display:inline-flex;align-items:center;gap:7px;padding:6px 12px;border:1.5px solid ' +
          (aiHealth && aiHealth.status === 'ok' ? '#86efac' : aiHealth && aiHealth.status === 'fail' ? '#fecaca' : '#e2e8f0') +
          ';border-radius:20px;font-size:11px;margin-bottom:14px;background:' +
          (aiHealth && aiHealth.status === 'ok' ? '#f0fdf4' : aiHealth && aiHealth.status === 'fail' ? '#fef2f2' : '#f8fafc') + '">' +
          '<span style="width:8px;height:8px;border-radius:50%;background:' +
            (aiHealth && aiHealth.status === 'ok' ? '#22c55e' : aiHealth && aiHealth.status === 'fail' ? '#ef4444' : '#94a3b8') + '"></span>' +
          '<b>' + healthText + '</b>' +
          (aiHealth && aiHealth.latency_ms ? ' <span style="color:#64748b">(' + aiHealth.latency_ms + 'ms)</span>' : '') +
          (aiHealth && aiHealth.checked_at ? ' <span style="color:#94a3b8">· ' + aiHealth.checked_at + '</span>' : '') +
        '</div>';

      body.innerHTML =
        '<div style="background:#fff;border:1px solid #e2e8f0;border-radius:10px;padding:16px">' +
          '<h3 style="font-size:13px;font-weight:800;color:#0f172a;margin-bottom:6px">' + ['🤖 Gemini Enterprise AI 자동분석', '🤖 Gemini Enterprise AI Auto-Analysis', '🤖 Tự động phân tích Gemini Enterprise AI', '🤖 Gemini Enterprise AI 自动分析', '🤖 Gemini Enterprise AI 自動分析'][L] + '</h3>' +
          '<p style="font-size:11px;color:#64748b;margin-bottom:12px">' +
            ['직원이 복사해 붙여넣은 고객 문의 텍스트를 Gemini AI 가 자동 분석해 각 입력 필드에 매핑합니다.<br><b>키가 없거나 연결이 끊겨도</b> 내장된 규칙 파서로 자동 전환되므로 기존 기능은 100% 정상 작동합니다.',
             'Gemini AI automatically parses customer inquiry text and maps it to booking fields.<br><b>Even without an API key or if disconnected</b>, it falls back to the built-in rule parser, keeping all core features 100% operational.',
             'Gemini AI tự động phân tích tin nhắn tư vấn khách hàng và điền vào các ô nhập liệu.<br><b>Ngay cả khi không có khóa hoặc mất kết nối</b>, hệ thống sẽ tự động chuyển sang bộ phân tích quy tắc có sẵn để đảm bảo hoạt động 100%.',
             'Gemini AI 自动分析客服复制粘贴的客户咨询文本并映射到各个输入字段。<br><b>即使未配置密钥或断开连接</b>，也会自动切换为内置规则解析器，所有基础功能 100% 正常运行。',
             'スタッフが貼り付けたお問い合わせテキストをGemini AIが自動解析し、各入力フィールドにマッピングします。<br><b>キーがない場合や接続が切断された場合でも</b>内蔵ルールパーサーに自動フォールバックし、基本機能は100%正常に動作します。'][L] +
          '</p>' +
          healthHtml +
          '<div style="display:flex;flex-direction:column;gap:10px;max-width:540px">' +
            '<div>' +
              '<label style="font-size:10px;font-weight:800;color:#64748b;display:block;margin-bottom:3px">' + ['Gemini API 키', 'Gemini API Key', 'Khóa API Gemini', 'Gemini API 密钥', 'Gemini APIキー'][L] + '</label>' +
              '<input id="lv2-ai-key" type="password" placeholder="' +
                (keyItem.configured ? esc(A('keySet').replace('{h}', keyItem.hint || '')) : 'AIzaSy…') +
                '" style="width:100%;box-sizing:border-box;padding:8px 10px;border:1.5px solid #e2e8f0;border-radius:7px;font-size:12px">' +
              '<span style="font-size:10px;color:#94a3b8;margin-top:2px;display:block">' + A('keyNote') + '</span>' +
            '</div>' +
            '<div>' +
              '<label style="font-size:10px;font-weight:800;color:#64748b;display:block;margin-bottom:3px">' + A('model') + '</label>' +
              '<select id="lv2-ai-model" style="width:100%;box-sizing:border-box;padding:8px 10px;border:1.5px solid #e2e8f0;border-radius:7px;font-size:12px">' +
                // Google 이 모델을 자주 은퇴시키므로 '-latest' 별칭을 기본으로 쓴다 (자동으로 최신 모델 연결)
                [['gemini-flash-latest', 'gemini-flash-latest (' + A('mFlash') + ')'],
                 ['gemini-flash-lite-latest', 'gemini-flash-lite-latest (' + A('mLite') + ')'],
                 ['gemini-pro-latest', 'gemini-pro-latest (' + A('mPro') + ')'],
                 ['gemini-3.6-flash', 'gemini-3.6-flash (' + A('mPinned') + ')']]
                  .concat([['gemini-flash-latest', 'gemini-flash-lite-latest', 'gemini-pro-latest', 'gemini-3.6-flash'].indexOf(curModel) < 0
                    ? [[curModel, curModel + ' (' + A('mCurrent') + ')']] : []])
                  .map(function (o) { return '<option value="' + esc(o[0]) + '"' + (curModel === o[0] ? ' selected' : '') + '>' + esc(o[1]) + '</option>'; }).join('') +
              '</select>' +
            '</div>' +
            '<div>' +
              '<label style="font-size:10px;font-weight:800;color:#64748b;display:block;margin-bottom:3px">' + A('enabled') + '</label>' +
              '<select id="lv2-ai-enabled" style="width:100%;box-sizing:border-box;padding:8px 10px;border:1.5px solid #e2e8f0;border-radius:7px;font-size:12px">' +
                '<option value="true"' + (enItem.value !== 'false' ? ' selected' : '') + '>' + A('on') + '</option>' +
                '<option value="false"' + (enItem.value === 'false' ? ' selected' : '') + '>' + A('off') + '</option>' +
              '</select>' +
            '</div>' +
          '</div>' +
          '<div style="display:flex;gap:8px;margin-top:14px">' +
            '<button id="lv2-ai-save" style="padding:9px 18px;background:#2563eb;color:#fff;border:none;border-radius:7px;font-size:11px;font-weight:700;cursor:pointer">' + A('save') + '</button>' +
            '<button id="lv2-ai-test" style="padding:9px 18px;background:#fff;color:#2563eb;border:1.5px solid #2563eb;border-radius:7px;font-size:11px;font-weight:700;cursor:pointer">' + A('test') + '</button>' +
          '</div>' +
          '<div id="lv2-ai-msg" style="margin-top:10px;font-size:11px"></div>' +
          '<div id="lv2-ai-test-result" style="margin-top:12px"></div>' +
        '</div>';

      // Save AI configuration
      $('lv2-ai-save').onclick = function () {
        var entries = [
          { key: 'gemini.model', value: $('lv2-ai-model').value },
          { key: 'gemini.enabled', value: $('lv2-ai-enabled').value },
        ];
        var key = $('lv2-ai-key').value;
        if (key) entries.push({ key: 'gemini.api_key', value: key });

        v2fetch('/api/v2/settings', { method: 'POST', body: { entries: entries } })
          .then(function () {
            V.showModalToast(A('saved'));
            $('lv2-ai-key').value = '';
            V._renderAiTab(body);
          })
          .catch(function (e) {
            V.showModalToast(A('saveFail') + e.message, true);
          });
      };

      // Test AI connection probe
      $('lv2-ai-test').onclick = function () {
        var msg = $('lv2-ai-msg');
        var box = $('lv2-ai-test-result');
        msg.style.color = '#64748b'; msg.textContent = A('testing');
        box.innerHTML = '';
        var key = $('lv2-ai-key').value;
        var model = $('lv2-ai-model').value;

        v2fetch('/api/v2/ai/test', { method: 'POST', body: key ? { apiKey: key, model: model } : { model: model } })
          .then(function (r) {
            msg.textContent = '';
            box.innerHTML =
              '<div style="padding:12px;border:1.5px solid ' + (r.ok ? '#86efac' : '#fecaca') +
                ';background:' + (r.ok ? '#f0fdf4' : '#fef2f2') + ';border-radius:8px;font-size:11px">' +
                '<div style="font-weight:800;color:' + (r.ok ? '#15803d' : '#dc2626') + ';margin-bottom:4px">' +
                  (r.ok ? A('okTxt') : A('failTxt')) +
                  (r.latencyMs ? ' <span style="font-weight:400;color:#64748b">(' + r.latencyMs + 'ms)</span>' : '') +
                '</div>' +
                '<div style="color:#334155">' + esc(r.message || '') + '</div>' +
                (r.sample ? '<pre style="margin-top:6px;padding:6px;background:#0f172a;color:#e2e8f0;border-radius:5px;font-size:10px;overflow:auto">' +
                  esc(JSON.stringify(r.sample, null, 2)) + '</pre>' : '') +
              '</div>';
          })
          .catch(function (e) {
            msg.textContent = '';
            box.innerHTML =
              '<div style="padding:12px;border:1.5px solid #fecaca;background:#fef2f2;border-radius:8px;font-size:11px">' +
                '<div style="font-weight:800;color:#dc2626;margin-bottom:4px">' + A('failTxt') + '</div>' +
                // 서버는 실제 원인을 data.message 에 담아 보낸다 ('HTTP 502' 같은 상태코드 대신 그걸 보여준다)
                '<div style="color:#334155;line-height:1.6">' + esc((e.data && e.data.message) || e.message || A('failMsg')) + '</div>' +
                (e.data && e.data.detail ? '<div style="margin-top:6px;color:#94a3b8;font-size:10px">Google: ' + esc(e.data.detail) + '</div>' : '') +
              '</div>';
          });
      };

    }).catch(function (e) { V.showSettingsError(body, e); });
  };

  // ═════════════════════════════════════════════════════════════════════════
  //  10. 배선 — 원본 함수를 감싼다
  //     English: Lifecycle Installation & Hook Wrapping
  // ═════════════════════════════════════════════════════════════════════════
  function wrap(name, after) {
    if (typeof window[name] !== 'function') return;
    var prev = window[name];
    if (!V.originals[name]) V.originals[name] = prev;
    window[name] = function () {
      var r = prev.apply(this, arguments);
      try { after.apply(this, arguments); } catch (e) { console.warn('[AppV2] ' + name, e); }
      return r;
    };
  }

  // ═════════════════════════════════════════════════════════════════════════
  //  Master Admin Check: only ADMIN_ACCOUNTS(v1, 현재 'eric') 는 true.
  //  MANAGER_ACCOUNTS('ys', 'luna' 등)와 그 외 STAFF 는 항상 false — 관리자 전용
  //  기능(사이드바/필드 추가·삭제 버튼 등)이 매니저에게도 보이면 안 되기 때문이다.
  //  ★ 예전엔 "localhost/file:// 이면 무조건 true" 우회가 있었는데, 이게 실제
  //  매니저 계정으로 로컬(npm run dev)에서 테스트할 때도 관리자 버튼을 보여주는
  //  버그의 원인이었다 — 완전히 제거했다. 로컬에서 관리자 기능을 테스트하려면
  //  ADMIN_ACCOUNTS 계정(eric)으로 직접 로그인해야 한다.
  //  English: Master admin check — strictly by logged-in username against v1's
  //  ADMIN_ACCOUNTS list. The old "always true on localhost/file://" bypass is
  //  removed — it was why a MANAGER session on `npm run dev` (always localhost)
  //  incorrectly saw admin-only delete buttons.
  // ═════════════════════════════════════════════════════════════════════════
  V.isMasterAdmin = function () {
    try {
      // Supabase 프로필이 로드됐으면 그 role 이 정본 (최고 관리자 SUPER_ADMIN_EMAIL 포함)
      if (V.v2User) return V.v2User.role === 'ADMIN';
      var u = (sessionStorage.getItem('sbd_auth') || '').trim().toLowerCase();
      if (!u) return false;
      if (typeof ADMIN_ACCOUNTS !== 'undefined' && Array.isArray(ADMIN_ACCOUNTS)) {
        return ADMIN_ACCOUNTS.some(function (a) { return (a.name || '').toLowerCase() === u; });
      }
      // ADMIN_ACCOUNTS 를 못 찾는 극히 예외적인 경우에만 마지막 안전장치로 'eric' 하드코딩 비교
      return u === 'eric';
    } catch (e) {
      return false;
    }
  };

  // ═════════════════════════════════════════════════════════════════════════
  //  Sidebar Group & Sub-Item Management (5, 6, 7... and items within groups)
  // ═════════════════════════════════════════════════════════════════════════
  V.rebuildSvcToNav = function () {
    V.SVC_TO_NAV = {};
    V.NAV.forEach(function (g) {
      if (g.children) {
        g.children.forEach(function (c) {
          if (!V.SVC_TO_NAV[c.svc]) {
            V.SVC_TO_NAV[c.svc] = { group: g.id, sub: c.id };
          }
        });
      }
    });
  };

  V.getNextGroupNo = function () {
    var maxNo = 4;
    V.NAV.forEach(function (g) {
      var n = parseInt(g.no, 10);
      if (!isNaN(n) && n > maxNo) maxNo = n;
    });
    return maxNo + 1;
  };

  // Standard 5-language dictionary for service templates
  var SVC_TPL_NAMES = {
    TX: ['택시 (편도)', 'Taxi (one-way)', 'Taxi (một chiều)', '出租车（单程）', 'タクシー（片道）'],
    RT: ['택시 (왕복)', 'Taxi (round-trip)', 'Taxi (khứ hồi)', '出租车（往返）', 'タクシー（往復）'],
    AP: ['공항 픽업 (공항➔호텔)', 'Airport Pickup (Airport→Hotel)', 'Đón sân bay (Sân bay→KS)', '机场接机 (机场→酒店)', '空港送迎 (空港→ホテル)'],
    AS: ['공항 샌딩 (호텔➔공항)', 'Airport Drop-off (Hotel→Airport)', 'Tiễn sân bay (KS→Sân bay)', '机场送机 (酒店→机场)', '空港見送り (ホテル→空港)'],
    TT: ['차량투어', 'Vehicle Tour', 'Tour xe', '包车游', '車両ツアー'],
    SP: ['공항 ➔ 투어', 'Airport ➔ Tour', 'Sân bay ➔ Tour', '机场 ➔ 旅游', '空港 ➔ ツアー'],
    SPR: ['투어 ➔ 공항', 'Tour ➔ Airport', 'Tour ➔ Sân bay', '旅游 ➔ 机场', 'ツアー ➔ 空港'],
    AE: ['정기투어', 'Schedule Tour', 'Tour định kỳ', '定期游', '定期ツアー']
  };
  V.SVC_TPL_NAMES = SVC_TPL_NAMES;

  V.getLocalizedItemLabel = function (c, L) {
    if (typeof L !== 'number' || L < 0 || L > 4) L = 1;
    // 관리자가 ✏️ 로 직접 이름을 바꾼 항목은 표준 템플릿명으로 되돌리지 않는다
    if (c.labelOverridden) return V.lt(c.label, L, c._builtinLabel);
    if (c.svc && V.SVC_TPL_NAMES && V.SVC_TPL_NAMES[c.svc]) {
      var tplList = V.SVC_TPL_NAMES[c.svc];
      var cLabelArr = Array.isArray(c.label) ? c.label : [c.label];
      var isStandardTpl = cLabelArr.some(function (lbl) {
        if (!lbl || typeof lbl !== 'string') return false;
        var clean = lbl.toLowerCase().replace(/[\(\)➔→\s]/g, '');
        return tplList.some(function (t) {
          return clean === t.toLowerCase().replace(/[\(\)➔→\s]/g, '') ||
                 clean.indexOf('taxi') !== -1 || clean.indexOf('택시') !== -1 ||
                 clean.indexOf('airport') !== -1 || clean.indexOf('공항') !== -1 || clean.indexOf('sânbay') !== -1;
        });
      });
      var allIdentical = cLabelArr.length >= 5 && cLabelArr.every(function (val) { return val === cLabelArr[0]; });
      if (isStandardTpl || (allIdentical && !c.isCustom)) {
        return tplList[L] || tplList[1] || tplList[0];
      }
    }
    return V.lt(c.label, L) || '';
  };

  V.getLocalizedGroupTitle = function (grp, L) {
    if (typeof L !== 'number' || L < 0 || L > 4) L = 1;
    // 관리자가 ✏️ 로 직접 이름을 바꾼 그룹은 "Service N" 패턴 판정 없이 그대로 쓴다
    if (grp.labelOverridden) return V.lt(grp.label, L, grp._builtinLabel);
    var grpNo = grp.no || '';
    var defaultTitles = ['서비스 ' + grpNo, 'Service ' + grpNo, 'Dịch vụ ' + grpNo, '服务 ' + grpNo, 'サービス ' + grpNo];
    var raw = Array.isArray(grp.label) ? (grp.label[L] || grp.label[0]) : (grp.title || '');
    var isDefaultPattern = /(?:Service|Dịch vụ|서비스|服务)\s*\d+/i.test(raw) ||
      (Array.isArray(grp.label) && grp.label.every(function (v) { return v === grp.label[0]; }) && /(?:Service|Dịch vụ|서비스|服务)/i.test(grp.label[0]));
    if (isDefaultPattern && grpNo) {
      return defaultTitles[L];
    }
    if (Array.isArray(grp.label) && uniqText(grp.label).length) return V.lt(grp.label, L);
    return raw || defaultTitles[L] || ('Service ' + grpNo);
  };

  // ═════════════════════════════════════════════════════════════════════════
  //  사이드바 버튼 이름 수정 (✏️) — 그룹 제목/하위 항목 라벨 모두 대상.
  //  add/remove(V.saveCustomNav)와는 별개 저장소를 쓴다 — 어떤 그룹/항목이
  //  있는지(add/remove)와 그 이름이 뭔지(edit)는 서로 독립적인 관심사라서다.
  //  English: Inline "edit label" (pencil icon) for sidebar group titles and
  //  item labels — stored separately from add/remove so existing built-in
  //  buttons (not just custom ones) can also be renamed.
  // ═════════════════════════════════════════════════════════════════════════
  V.NAV_LABEL_KEY = 'app_v2_nav_label_overrides';

  V.getNavLabelOverrides = function () {
    try { return JSON.parse(localStorage.getItem(V.NAV_LABEL_KEY) || '{}'); } catch (e) { return {}; }
  };
  V.saveNavLabelOverrides = function (map) {
    try { localStorage.setItem(V.NAV_LABEL_KEY, JSON.stringify(map)); } catch (e) {}
  };

  /** 저장된 override 를 현재 V.NAV 에 다시 얹는다 — 새로고침/재구성 후 호출 */
  V.applyNavLabelOverrides = function () {
    var map = V.getNavLabelOverrides();
    V.NAV.forEach(function (g) {
      var go = map['group:' + g.id];
      if (go) {
        if (!g._builtinLabel && !g.labelOverridden) g._builtinLabel = g.label;
        g.label = Array.isArray(go) ? go.slice() : go; g.labelOverridden = true;
      }
      (g.children || []).forEach(function (c) {
        var io = map['item:' + c.id];
        if (io) {
          if (!c._builtinLabel && !c.labelOverridden) c._builtinLabel = c.label;
          c.label = Array.isArray(io) ? io.slice() : io; c.labelOverridden = true;
        }
      });
    });
  };

  function _navPromptLabel(currentLabel, onSave) {
    var L = (typeof lang === 'number' && lang >= 0 && lang <= 4) ? lang : 1;
    var current = Array.isArray(currentLabel) ? (currentLabel[L] || currentLabel[1] || currentLabel[0] || '') : (currentLabel || '');
    V.showPromptModal({
      icon: '✏️',
      title: ['버튼 이름 수정', 'Edit Button Label', 'Sửa nhãn nút', '编辑按钮名称', 'ボタン名を編集'][L],
      value: current,
      confirmText: ['저장', 'Save', 'Lưu', '保存', '保存'][L],
      cancelText: ['취소', 'Cancel', 'Hủy', '取消', 'キャンセル'][L],
      onConfirm: function (val) {
        var v = (val || '').trim();
        if (!v || v === current) return;
        onSave(v);
        if (typeof toast === 'function') {
          toast(['이름이 변경되었습니다', 'Label updated', 'Đã cập nhật nhãn', '名称已更新', '名前が変更されました'][L], 'ok');
        }
      }
    });
  }

  V.editNavGroupLabel = function (groupId) {
    if (!V.isMasterAdmin()) return;
    var g = V.NAV.filter(function (x) { return x.id === groupId; })[0];
    if (!g) return;
    _navPromptLabel(V.getLocalizedGroupTitle(g, V.curLang()), function (newText) {
      var map = V.getNavLabelOverrides();
      map['group:' + groupId] = V.mlSet(map['group:' + groupId], V.curLang(), newText);
      if (!g._builtinLabel && !g.labelOverridden) g._builtinLabel = g.label;
      g.label = map['group:' + groupId].slice();
      g.labelOverridden = true;
      V.saveNavLabelOverrides(map);
      V.buildGrid();
    });
  };

  V.editNavItemLabel = function (itemId) {
    if (!V.isMasterAdmin()) return;
    var item = null;
    V.NAV.forEach(function (g) { (g.children || []).forEach(function (c) { if (c.id === itemId) item = c; }); });
    if (!item) return;
    _navPromptLabel(V.getLocalizedItemLabel(item, V.curLang()), function (newText) {
      var map = V.getNavLabelOverrides();
      map['item:' + itemId] = V.mlSet(map['item:' + itemId], V.curLang(), newText);
      if (!item._builtinLabel && !item.labelOverridden) item._builtinLabel = item.label;
      item.label = map['item:' + itemId].slice();
      item.labelOverridden = true;
      V.saveNavLabelOverrides(map);
      V.buildGrid();
    });
  };

  V.deduplicateNav = function () {
    var seenNo = {};
    var clean = [];
    var changed = false;
    // Automatically purge any custom group that has no children
    V.NAV = V.NAV.filter(function (g) {
      var isCust = g.isCustom || (parseInt(g.no, 10) >= 5);
      if (isCust && (!g.children || g.children.length === 0)) {
        changed = true;
        return false;
      }
      return true;
    });

    V.NAV.forEach(function (g) {
      var noKey = String(g.no);
      if (!seenNo[noKey]) {
        seenNo[noKey] = g;
        clean.push(g);
      } else {
        changed = true;
        var primary = seenNo[noKey];
        primary.children = primary.children || [];
        (g.children || []).forEach(function (c) {
          if (!primary.children.some(function (pc) { return pc.id === c.id || pc.badge === c.badge; })) {
            primary.children.push(c);
          }
        });
      }
    });
    if (changed) {
      V.NAV = clean;
      V.saveCustomNav();
      V.rebuildSvcToNav();
    }
  };

  V.updateActiveBadge = function () {
    var L = (typeof lang === 'number' && lang >= 0 && lang <= 4) ? lang : 1;
    var activeChild = null;
    if (V.activeNavSub) {
      V.NAV.forEach(function (g) {
        (g.children || []).forEach(function (c) {
          if (c.id === V.activeNavSub) activeChild = c;
        });
      });
    }
    var cur = (typeof curSvc !== 'undefined') ? curSvc : null;
    if (!activeChild && cur && V.SVC_TO_NAV && V.SVC_TO_NAV[cur]) {
      var navInfo = V.SVC_TO_NAV[cur];
      var grp = V.NAV.filter(function (g) { return g.id === navInfo.group; })[0];
      if (grp && grp.children) {
        activeChild = grp.children.filter(function (c) { return c.id === navInfo.sub; })[0];
      }
    }
    if (!activeChild && cur) {
      V.NAV.forEach(function (g) {
        (g.children || []).forEach(function (c) {
          if (!activeChild && c.svc === cur) activeChild = c;
        });
      });
    }
    if (activeChild) {
      var _nb = $('svcNumBadge');
      if (_nb) {
        _nb.textContent = activeChild.badge;
        if (activeChild.color) _nb.style.background = activeChild.color;
      }
      var _sName = $('svcName');
      if (_sName) {
        var lbl = V.getLocalizedItemLabel ? V.getLocalizedItemLabel(activeChild, L) : (activeChild.label[L] || activeChild.label[0]);
        if (lbl) _sName.textContent = lbl.replace(/\n/g, ' ');
      }
    }
  };

  V.openAddItemToGroupModal = function (groupId) {
    if (!V.isMasterAdmin()) return;
    var L = (typeof lang === 'number' && lang >= 0 && lang <= 4) ? lang : 1;
    var grp = V.NAV.filter(function (x) { return x.id === groupId; })[0];
    if (!grp) return;

    var nextIdx = (grp.children ? grp.children.length : 0) + 1;
    var defaultBadge = grp.no + '-' + String.fromCharCode(64 + nextIdx);

    var overlay = $('lv2-add-svc-modal');
    if (!overlay) {
      overlay = document.createElement('div');
      overlay.id = 'lv2-add-svc-modal';
      overlay.style.cssText = 'position:fixed;top:0;left:0;width:100%;height:100%;background:rgba(15,23,42,0.55);z-index:99999;display:flex;align-items:center;justify-content:center;backdrop-filter:blur(3px);';
      document.body.appendChild(overlay);
    }
    overlay.style.display = 'flex';

    var svcOpts = [
      { code: 'TX', name: ['택시 편도', 'Taxi (one-way)', 'Taxi một chiều', '出租车单程', 'タクシー片道'][L] || 'Taxi (one-way)' },
      { code: 'RT', name: ['택시 왕복', 'Taxi (round-trip)', 'Taxi khứ hồi', '出租车往返', 'タクシー往復'][L] || 'Taxi (round-trip)' },
      { code: 'AP', name: ['공항 픽업', 'Airport Pickup', 'Đón sân bay', '机场接机', '空港送迎'][L] || 'Airport Pickup' },
      { code: 'AS', name: ['공항 샌딩', 'Airport Drop-off', 'Tiễn sân bay', '机场送机', '空港見送り'][L] || 'Airport Drop-off' },
      { code: 'TT', name: ['차량투어', 'Vehicle Tour', 'Tour xe', '包车游', '車両ツアー'][L] || 'Vehicle Tour' },
      { code: 'SP', name: ['공항 ➔ 투어', 'Airport ➔ Tour', 'Sân bay ➔ Tour', '机场 ➔ 旅游', '空港 ➔ ツアー'][L] || 'Airport ➔ Tour' },
      { code: 'SPR', name: ['투어 ➔ 공항', 'Tour ➔ Airport', 'Tour ➔ Sân bay', '旅游 ➔ 机场', 'ツアー ➔ 空港'][L] || 'Tour ➔ Airport' },
      { code: 'AE', name: ['정기투어', 'Schedule Tour', 'Tour định kỳ', '定期游', '定期ツアー'][L] || 'Schedule Tour' }
    ].map(function (s) {
      return '<option value="' + s.code + '"' + (s.code === 'TX' ? ' selected' : '') + '>' + s.code + ' — ' + s.name + '</option>';
    }).join('');

    var defaultItemName = ['택시 (편도)', 'Taxi (one-way)', 'Taxi (một chiều)', '出租车（单程）', 'タクシー（片道）'][L] || 'Taxi (one-way)';
    var gT = V.getLocalizedGroupTitle(grp, L);
    var modalTitle = ['＋ ' + grp.no + '. ' + gT + ' 그룹에 항목 추가', '＋ Add Item to ' + grp.no + '. ' + gT, '＋ Thêm mục vào nhóm ' + grp.no + '. ' + gT, '＋ 添加项目至 ' + grp.no + '. ' + gT, '＋ ' + grp.no + '. ' + gT + ' に項目追加'][L];
    var lblBadge = ['배지 코드', 'Badge Code', 'Mã phân loại (Badge)', '徽标代码', 'バッジコード'][L];
    var lblLabel = ['표시 이름 (라벨)', 'Display Name (Label)', 'Tên hiển thị (Nhãn)', '显示名称（标签）', '表示名（ラベル）'][L];
    var lblTpl = ['서비스 템플릿', 'Service Template', 'Mẫu dịch vụ', '服务模板', 'サービステンプレート'][L];
    var btnCancel = ['취소', 'Cancel', 'Hủy', '取消', 'キャンセル'][L];
    var btnSubmit = ['＋ 항목 추가', '＋ Add Item', '＋ Thêm mục', '＋ 添加项目', '＋ 項目追加'][L];

    overlay.innerHTML =
      '<div style="background:#fff;border-radius:14px;box-shadow:0 20px 25px -5px rgba(0,0,0,0.2);width:400px;max-width:92%;overflow:hidden;font-family:inherit">' +
        '<div style="background:#0f172a;color:#fff;padding:14px 18px;display:flex;align-items:center;justify-content:space-between">' +
          '<div style="font-weight:800;font-size:14px">' + modalTitle + '</div>' +
          '<button type="button" id="lv2-qi-close" style="background:none;border:none;color:#94a3b8;font-size:20px;cursor:pointer">✕</button>' +
        '</div>' +
        '<div style="padding:18px">' +
          '<div style="margin-bottom:12px">' +
            '<label style="display:block;font-size:11px;font-weight:700;color:#334155;margin-bottom:4px">' + lblBadge + '</label>' +
            '<input id="lv2-qi-badge" value="' + defaultBadge + '" style="width:100%;box-sizing:border-box;padding:8px 10px;border:1.5px solid #cbd5e1;border-radius:8px;font-size:12px;font-weight:700">' +
          '</div>' +
          '<div style="margin-bottom:12px">' +
            '<label style="display:block;font-size:11px;font-weight:700;color:#334155;margin-bottom:4px">' + lblLabel + '</label>' +
            '<input id="lv2-qi-label" value="' + defaultItemName + '" style="width:100%;box-sizing:border-box;padding:8px 10px;border:1.5px solid #cbd5e1;border-radius:8px;font-size:12px">' +
          '</div>' +
          '<div style="margin-bottom:18px">' +
            '<label style="display:block;font-size:11px;font-weight:700;color:#334155;margin-bottom:4px">' + lblTpl + '</label>' +
            '<select id="lv2-qi-svc" style="width:100%;box-sizing:border-box;padding:8px 10px;border:1.5px solid #cbd5e1;border-radius:8px;font-size:12px">' + svcOpts + '</select>' +
          '</div>' +
          '<div style="display:flex;gap:8px;justify-content:flex-end">' +
            '<button type="button" id="lv2-qi-cancel" style="padding:8px 14px;border:1px solid #cbd5e1;background:#fff;border-radius:8px;font-size:12px;cursor:pointer">' + btnCancel + '</button>' +
            '<button type="button" id="lv2-qi-submit" style="padding:8px 18px;border:none;background:#2563eb;color:#fff;font-weight:700;border-radius:8px;font-size:12px;cursor:pointer">' + btnSubmit + '</button>' +
          '</div>' +
        '</div>' +
      '</div>';

    $('lv2-qi-close').onclick = function () { overlay.style.display = 'none'; };
    $('lv2-qi-cancel').onclick = function () { overlay.style.display = 'none'; };
    $('lv2-qi-submit').onclick = function () {
      var badgeVal = $('lv2-qi-badge').value.trim() || defaultBadge;
      var lblVal = $('lv2-qi-label').value.trim() || defaultItemName;
      var svcCode = $('lv2-qi-svc').value;
      V.addItemToGroup(groupId, badgeVal, lblVal, svcCode);
      overlay.style.display = 'none';
    };
  };

  V.addItemToGroup = function (groupId, badge, labelText, svcCode) {
    var grp = V.NAV.filter(function (x) { return x.id === groupId; })[0];
    if (!grp) return;

    var pal = { color: '#0284c7', border: '#0284c7', bg: '#f0f9ff' };
    var subId = groupId + '_sub_' + Date.now();

    var itemLabels;
    var tplNames = V.SVC_TPL_NAMES[svcCode || 'TX'];
    var isDefaultItem = !labelText || (tplNames && tplNames.some(function (t) { return t.toLowerCase().trim() === labelText.toLowerCase().trim(); }));
    if (isDefaultItem && tplNames) {
      itemLabels = [tplNames[0], tplNames[1], tplNames[2], tplNames[3], tplNames[4]];
    } else {
      itemLabels = V.mlSet(null, V.curLang(), labelText);
    }

    var newItem = {
      id: subId,
      svc: svcCode || 'TX',
      badge: badge,
      label: itemLabels,
      color: pal.color,
      border: pal.border,
      bg: pal.bg,
      isCustom: true
    };

    grp.children = grp.children || [];
    grp.children.push(newItem);
    V.collapsedGroups[groupId] = false;

    V.saveCustomNav();
    V.rebuildSvcToNav();
    V.buildGrid();
    V.selectSubItem(groupId, subId, svcCode);
  };

  V.openAddNewGroupModal = function () {
    if (!V.isMasterAdmin()) return;
    var L = (typeof lang === 'number' && lang >= 0 && lang <= 4) ? lang : 1;
    var overlay = $('lv2-add-svc-modal');
    if (!overlay) {
      overlay = document.createElement('div');
      overlay.id = 'lv2-add-svc-modal';
      overlay.style.cssText = 'position:fixed;top:0;left:0;width:100%;height:100%;background:rgba(15,23,42,0.55);z-index:99999;display:flex;align-items:center;justify-content:center;backdrop-filter:blur(3px);';
      document.body.appendChild(overlay);
    }
    overlay.style.display = 'flex';

    var nextNo = V.getNextGroupNo();
    var defaultTitle = ['서비스 ' + nextNo, 'Service ' + nextNo, 'Dịch vụ ' + nextNo, '服务 ' + nextNo, 'サービス ' + nextNo][L];
    var defaultItemName = ['택시 (편도)', 'Taxi (one-way)', 'Taxi (một chiều)', '出租车（单程）', 'タクシー（片道）'][L];

    var svcOpts = [
      { code: 'TX', name: ['택시 편도', 'Taxi (one-way)', 'Taxi một chiều', '出租车单程', 'タクシー片道'][L] },
      { code: 'RT', name: ['택시 왕복', 'Taxi (round-trip)', 'Taxi khứ hồi', '出租车往返', 'タクシー往復'][L] },
      { code: 'AP', name: ['공항 픽업', 'Airport Pickup', 'Đón sân bay', '机场接机', '空港送迎'][L] },
      { code: 'AS', name: ['공항 샌딩', 'Airport Drop-off', 'Tiễn sân bay', '机场送机', '空港見送り'][L] },
      { code: 'TT', name: ['차량투어', 'Vehicle Tour', 'Tour xe', '包车游', '車両ツアー'][L] },
      { code: 'SP', name: ['공항 ➔ 투어', 'Airport ➔ Tour', 'Sân bay ➔ Tour', '机场 ➔ 旅游', '空港 ➔ ツアー'][L] },
      { code: 'SPR', name: ['투어 ➔ 공항', 'Tour ➔ Airport', 'Tour ➔ Sân bay', '旅游 ➔ 机场', 'ツアー ➔ 空港'][L] },
      { code: 'AE', name: ['정기투어', 'Schedule Tour', 'Tour định kỳ', '定期游', '定期ツアー'][L] }
    ].map(function (s) {
      return '<option value="' + s.code + '"' + (s.code === 'TX' ? ' selected' : '') + '>' + s.code + ' — ' + s.name + '</option>';
    }).join('');

    var modalTitle = ['＋ 새 서비스 그룹 생성 (번호: ' + nextNo + ')', '＋ Create New Service Group (No: ' + nextNo + ')', '＋ Tạo nhóm dịch vụ mới (Số: ' + nextNo + ')', '＋ 创建新服务组 (序号: ' + nextNo + ')', '＋ 新規サービスグループ作成 (番号: ' + nextNo + ')'][L];
    var lblGroupNo = ['그룹 번호', 'Group Number', 'Số thứ tự nhóm', '组序号', 'グループ番号'][L];
    var lblGroupName = ['서비스 그룹 이름', 'Service Group Name', 'Tên nhóm dịch vụ', '服务组名称', 'サービスグループ名'][L];
    var lblItemName = ['첫 번째 항목 이름 (' + nextNo + '-A)', 'First Item Name (' + nextNo + '-A)', 'Tên mục đầu tiên (' + nextNo + '-A)', '第一个项目名称 (' + nextNo + '-A)', '最初の項目名 (' + nextNo + '-A)'][L];
    var lblTpl = ['서비스 템플릿', 'Service Template', 'Mẫu dịch vụ', '服务模板', 'サービステンプレート'][L];
    var btnCancel = ['취소', 'Cancel', 'Hủy', '取消', 'キャンセル'][L];
    var btnSubmit = ['＋ 그룹 및 항목 생성', '＋ Create Group & Item', '＋ Tạo nhóm & mục', '＋ 创建组与项目', '＋ グループ＆項目作成'][L];

    overlay.innerHTML =
      '<div style="background:#fff;border-radius:14px;box-shadow:0 20px 25px -5px rgba(0,0,0,0.2);width:420px;max-width:92%;overflow:hidden;font-family:inherit">' +
        '<div style="background:#0f172a;color:#fff;padding:14px 18px;display:flex;align-items:center;justify-content:space-between">' +
          '<div style="font-weight:800;font-size:14px">' + modalTitle + '</div>' +
          '<button type="button" id="lv2-qg-close" style="background:none;border:none;color:#94a3b8;font-size:20px;cursor:pointer">✕</button>' +
        '</div>' +
        '<div style="padding:18px">' +
          '<div style="margin-bottom:12px">' +
            '<label style="display:block;font-size:11px;font-weight:700;color:#334155;margin-bottom:4px">' + lblGroupNo + '</label>' +
            '<input id="lv2-qg-no" type="text" inputmode="numeric" value="' + nextNo + '" style="width:100%;box-sizing:border-box;padding:8px 10px;border:1.5px solid #cbd5e1;border-radius:8px;font-size:12px;font-weight:700">' +
            '<div id="lv2-qg-err" style="color:#dc2626;font-size:11px;min-height:14px;margin-top:4px"></div>' +
          '</div>' +
          '<div style="margin-bottom:12px">' +
            '<label style="display:block;font-size:11px;font-weight:700;color:#334155;margin-bottom:4px">' + lblGroupName + '</label>' +
            '<input id="lv2-qg-title" value="' + defaultTitle + '" style="width:100%;box-sizing:border-box;padding:8px 10px;border:1.5px solid #cbd5e1;border-radius:8px;font-size:12px">' +
          '</div>' +
          '<div style="margin-bottom:12px">' +
            '<label style="display:block;font-size:11px;font-weight:700;color:#334155;margin-bottom:4px">' + lblItemName + '</label>' +
            '<input id="lv2-qg-itemname" value="' + defaultItemName + '" style="width:100%;box-sizing:border-box;padding:8px 10px;border:1.5px solid #cbd5e1;border-radius:8px;font-size:12px">' +
          '</div>' +
          '<div style="margin-bottom:18px">' +
            '<label style="display:block;font-size:11px;font-weight:700;color:#334155;margin-bottom:4px">' + lblTpl + '</label>' +
            '<select id="lv2-qg-svc" style="width:100%;box-sizing:border-box;padding:8px 10px;border:1.5px solid #cbd5e1;border-radius:8px;font-size:12px">' + svcOpts + '</select>' +
          '</div>' +
          '<div style="display:flex;gap:8px;justify-content:flex-end">' +
            '<button type="button" id="lv2-qg-cancel" style="padding:8px 14px;border:1px solid #cbd5e1;background:#fff;border-radius:8px;font-size:12px;cursor:pointer">' + btnCancel + '</button>' +
            '<button type="button" id="lv2-qg-submit" style="padding:8px 18px;border:none;background:#2563eb;color:#fff;font-weight:700;border-radius:8px;font-size:12px;cursor:pointer">' + btnSubmit + '</button>' +
          '</div>' +
        '</div>' +
      '</div>';

    var noInput = $('lv2-qg-no');
    var errEl = $('lv2-qg-err');
    var clearErr = function () { errEl.textContent = ''; noInput.style.borderColor = '#cbd5e1'; };
    noInput.oninput = clearErr;

    $('lv2-qg-close').onclick = function () { overlay.style.display = 'none'; };
    $('lv2-qg-cancel').onclick = function () { overlay.style.display = 'none'; };
    $('lv2-qg-submit').onclick = function () {
      var noVal = noInput.value.trim() || String(nextNo);
      var titleVal = $('lv2-qg-title').value.trim() || defaultTitle;
      var itemLabel = $('lv2-qg-itemname').value.trim() || defaultItemName;
      var svcCode = $('lv2-qg-svc').value;

      // ★ 이 모달(z-index:99999)은 v1 toast()(z-index:9999)보다 위에 떠 있어서
      // toast 로만 에러를 알리면 모달에 가려 사용자 눈에 전혀 보이지 않는다 — 반드시
      // 모달 안에 직접 에러 메시지를 그려야 한다.
      // English: This modal renders above v1's toast() (higher z-index), so a toast-only
      // error is invisible behind it — must render the error inline inside the modal.
      if (!noVal || !/^\d+$/.test(noVal)) {
        errEl.textContent = ['그룹 번호는 숫자만 입력해주세요.', 'Group number must be a number.', 'Số nhóm phải là số.', '组编号必须为数字。', 'グループ番号は数字で入力してください。'][L];
        noInput.style.borderColor = '#dc2626';
        noInput.focus();
        return;
      }

      var exists = V.NAV.some(function (g) { return String(g.no) === String(noVal); });
      if (exists) {
        errEl.textContent = ['서비스 그룹 ' + noVal + '번이 이미 존재합니다. 다른 번호를 입력해주세요.',
                   'Service group ' + noVal + ' already exists. Please enter a different number.',
                   'Nhóm dịch vụ ' + noVal + ' đã tồn tại. Vui lòng nhập số khác.',
                   '服务组 ' + noVal + ' 已存在。请输入其他序号。',
                   'サービスグループ ' + noVal + ' は既に存在します。別の番号を入力してください。'][L];
        noInput.style.borderColor = '#dc2626';
        noInput.focus();
        return;
      }

      V.createNewServiceGroupWithItem(noVal, titleVal, itemLabel, svcCode);
      overlay.style.display = 'none';
    };
  };

  V.createNewServiceGroupWithItem = function (numStr, titleText, itemLabel, svcCode) {
    if (V.NAV.some(function (g) { return String(g.no) === String(numStr); })) return;
    var groupId = 'custom_grp_' + numStr + '_' + Date.now();
    var subId = numStr + '-A';
    var pal = { color: '#ea580c', border: '#f97316', bg: '#fff7ed' };

    var defaultTitles = ['서비스 ' + numStr, 'Service ' + numStr, 'Dịch vụ ' + numStr, '服务 ' + numStr, 'サービス ' + numStr];
    var isDefaultTitle = !titleText || /(?:Service|Dịch vụ|서비스|服务)\s*\d+/i.test(titleText);
    var groupLabels = isDefaultTitle ? defaultTitles : V.mlSet(null, V.curLang(), titleText);

    var itemLabels;
    var tplNames = V.SVC_TPL_NAMES[svcCode || 'TX'];
    var isDefaultItem = !itemLabel || (tplNames && tplNames.some(function (t) { return t.toLowerCase().trim() === itemLabel.toLowerCase().trim(); }));
    if (isDefaultItem && tplNames) {
      itemLabels = [tplNames[0], tplNames[1], tplNames[2], tplNames[3], tplNames[4]];
    } else {
      itemLabels = V.mlSet(null, V.curLang(), itemLabel);
    }

    var newGroup = {
      id: groupId,
      no: String(numStr),
      title: titleText || defaultTitles[1],
      label: groupLabels,
      isCustom: true,
      children: [
        {
          id: subId,
          svc: svcCode || 'TX',
          badge: numStr + '-A',
          label: itemLabels,
          color: pal.color,
          border: pal.border,
          bg: pal.bg,
          isCustom: true
        }
      ]
    };

    V.NAV.push(newGroup);
    V.saveCustomNav();
    V.rebuildSvcToNav();
    // Open straight into edit mode: this group didn't exist a moment ago, so there was
    // no pencil session to create it under. Starting it in edit mode means the pencil
    // ("Done editing") still ends up being the thing that saves it, instead of leaving
    // this dirty with no save path now that there's no floating Save Layout button.
    V.sidebarEditMode[groupId] = true;
    V.buildGrid();
    if (V.decorateChecklistFields) V.decorateChecklistFields();
    V.selectSubItem(groupId, subId, svcCode);
  };

  V.removeCustomGroup = function (groupId) {
    if (!V.isMasterAdmin()) return;
    var group = V.NAV.filter(function (g) { return g.id === groupId; })[0];
    if (!group) return;
    var L = (typeof lang === 'number' && lang >= 0 && lang <= 4) ? lang : 1;
    var grpTitle = (V.getLocalizedGroupTitle ? V.getLocalizedGroupTitle(group, L) : (group.label[L] || group.label[0] || group.title));
    var tag = group.no + ' ' + grpTitle;
    V.showConfirmModal({
      icon: '🗑️',
      title: ['서비스 그룹 삭제 ' + tag, 'Delete ' + tag + ' service group', 'Xóa nhóm dịch vụ ' + tag, '删除服务组 ' + tag, tag + ' サービスグループを削除'][L],
      message: ['전체 서비스 그룹과 내부 하위 항목이 모두 삭제됩니다.', 'The entire service group and all items within it will be deleted.', 'Toàn bộ nhóm dịch vụ và các mục con bên trong sẽ bị xóa.', '整个服务组及其子项目都将被删除。', 'サービスグループ全体と内部の項目がすべて削除されます。'][L],
      confirmText: ['그룹 삭제', 'Delete Group', 'Xóa nhóm', '删除组', 'グループ削除'][L],
      confirmColor: '#dc2626',
      cancelText: ['취소', 'Cancel', 'Hủy', '取消', 'キャンセル'][L],
      onConfirm: function () {
        V.NAV = V.NAV.filter(function (g) { return g.id !== groupId; });
        V.saveCustomNav();
        V.rebuildSvcToNav();
        V.buildGrid();
        if (typeof toast === 'function') toast(['서비스 그룹이 삭제되었습니다: ', 'Service group deleted: ', 'Đã xóa nhóm dịch vụ: ', '服务组已删除: ', 'サービスグループが削除されました: '][L] + tag, 'ok');
      }
    });
  };

  V.removeCustomSidebarItem = function (subId) {
    if (!V.isMasterAdmin()) return;
    var item = null;
    V.NAV.forEach(function (g) { (g.children || []).forEach(function (c) { if (c.id === subId) item = c; }); });
    if (!item) return;
    var L = (typeof lang === 'number' && lang >= 0 && lang <= 4) ? lang : 1;
    var itemLabel = (V.getLocalizedItemLabel ? V.getLocalizedItemLabel(item, L) : (item.label[L] || item.label[0])).replace(/\n/g, ' ');
    var tag = item.badge + ' ' + itemLabel;
    V.showConfirmModal({
      icon: '🗑️',
      title: ['항목 삭제 ' + tag, 'Delete ' + tag + ' item', 'Xóa mục ' + tag, '删除项目 ' + tag, tag + ' 項目を削除'][L],
      message: ['이 서비스 항목이 사이드바에서 삭제됩니다.', 'This service item will be removed from the sidebar.', 'Mục dịch vụ này sẽ bị xóa khỏi thanh bên.', '此服务项目将从侧边栏中移除。', 'このサービス項目がサイドバーから削除されます。'][L],
      confirmText: ['항목 삭제', 'Delete Item', 'Xóa mục', '删除项', '項目削除'][L],
      confirmColor: '#dc2626',
      cancelText: ['취소', 'Cancel', 'Hủy', '取消', 'キャンセル'][L],
      onConfirm: function () {
        V.NAV.forEach(function (g) {
          g.children = g.children.filter(function (c) { return c.id !== subId; });
        });
        V.NAV = V.NAV.filter(function (g) { return !g.isCustom || g.children.length > 0; });
        V.saveCustomNav();
        V.rebuildSvcToNav();
        V.buildGrid();
        if (typeof toast === 'function') toast(['항목이 삭제되었습니다: ', 'Item deleted: ', 'Đã xóa mục: ', '项目已删除: ', '項目が削除されました: '][L] + tag, 'ok');
      }
    });
  };

  // Built-in group: soft-hide from the sidebar (kept in V.NAV / V.SVC_TO_NAV so
  // history restore for old bookings using this group's services still resolves).
  V.hideNavGroup = function (groupId) {
    if (!V.isMasterAdmin()) return;
    var group = V.NAV.filter(function (g) { return g.id === groupId; })[0];
    if (!group) return;
    var L = (typeof lang === 'number' && lang >= 0 && lang <= 4) ? lang : 1;
    var grpTitle = (V.getLocalizedGroupTitle ? V.getLocalizedGroupTitle(group, L) : (group.label[L] || group.label[0] || group.title));
    var tag = group.no + ' ' + grpTitle;
    V.showConfirmModal({
      icon: '🗑️',
      title: ['서비스 그룹 삭제 ' + tag, 'Delete ' + tag + ' service group', 'Xóa nhóm dịch vụ ' + tag, '删除服务组 ' + tag, tag + ' サービスグループを削除'][L],
      message: ['사이드바에서만 숨겨지며, 이 그룹에 속한 과거 예약 이력은 그대로 조회할 수 있습니다.', 'This only hides it from the sidebar — past booking history under this group can still be viewed normally.', 'Chỉ ẩn khỏi thanh bên — lịch sử đặt chỗ cũ thuộc nhóm này vẫn xem được bình thường.', '仅从侧边栏隐藏 — 该组下的历史预订记录仍可正常查看。', 'サイドバーからのみ非表示になり、このグループの過去の予約履歴は引き続き閲覧できます。'][L],
      confirmText: ['그룹 삭제', 'Delete Group', 'Xóa nhóm', '删除组', 'グループ削除'][L],
      confirmColor: '#dc2626',
      cancelText: ['취소', 'Cancel', 'Hủy', '取消', 'キャンセル'][L],
      onConfirm: function () {
        V.hiddenNav = V.hiddenNav || { groups: [], items: [] };
        if (V.hiddenNav.groups.indexOf(groupId) === -1) V.hiddenNav.groups.push(groupId);
        V.saveHiddenNav();
        V.buildGrid();
        if (typeof toast === 'function') toast(['서비스 그룹이 삭제되었습니다: ', 'Service group deleted: ', 'Đã xóa nhóm dịch vụ: ', '服务组已删除: ', 'サービスグループが削除されました: '][L] + tag, 'ok');
      }
    });
  };

  // Built-in item: soft-hide from the sidebar (same history-safety rationale as hideNavGroup).
  V.hideNavItem = function (subId) {
    if (!V.isMasterAdmin()) return;
    var item = null;
    V.NAV.forEach(function (g) { (g.children || []).forEach(function (c) { if (c.id === subId) item = c; }); });
    if (!item || item.noDelete) return;
    var L = (typeof lang === 'number' && lang >= 0 && lang <= 4) ? lang : 1;
    var itemLabel = (V.getLocalizedItemLabel ? V.getLocalizedItemLabel(item, L) : (item.label[L] || item.label[0])).replace(/\n/g, ' ');
    var tag = item.badge + ' ' + itemLabel;
    V.showConfirmModal({
      icon: '🗑️',
      title: ['항목 삭제 ' + tag, 'Delete ' + tag + ' item', 'Xóa mục ' + tag, '删除项目 ' + tag, tag + ' 項目を削除'][L],
      message: ['사이드바에서만 숨겨지며, 이 항목의 과거 예약 이력은 그대로 조회할 수 있습니다.', 'This only hides it from the sidebar — past booking history for this item can still be viewed normally.', 'Chỉ ẩn khỏi thanh bên — lịch sử đặt chỗ cũ của mục này vẫn xem được bình thường.', '仅从侧边栏隐藏 — 该项目的历史预订记录仍可正常查看。', 'サイドバーからのみ非表示になり、この項目の過去の予約履歴は引き続き閲覧できます。'][L],
      confirmText: ['항목 삭제', 'Delete Item', 'Xóa mục', '删除项', '項目削除'][L],
      confirmColor: '#dc2626',
      cancelText: ['취소', 'Cancel', 'Hủy', '取消', 'キャンセル'][L],
      onConfirm: function () {
        V.hiddenNav = V.hiddenNav || { groups: [], items: [] };
        if (V.hiddenNav.items.indexOf(subId) === -1) V.hiddenNav.items.push(subId);
        V.saveHiddenNav();
        V.buildGrid();
        if (typeof toast === 'function') toast(['항목이 삭제되었습니다: ', 'Item deleted: ', 'Đã xóa mục: ', '项目已删除: ', '項目が削除されました: '][L] + tag, 'ok');
      }
    });
  };

  V.saveCustomNav = function () {
    try {
      var customGroups = V.NAV.filter(function (g) { return g.isCustom; });
      var customItems = [];
      V.NAV.forEach(function (g) {
        if (!g.isCustom) {
          g.children.forEach(function (c) {
            if (c.isCustom) customItems.push({ groupId: g.id, item: c });
          });
        }
      });
      localStorage.setItem('app_v2_custom_nav', JSON.stringify({ groups: customGroups, items: customItems }));
      if (V.markCustomizationDirty && !V._applyingRemoteCustomizations) V.markCustomizationDirty();
    } catch (e) {}
  };

  V.loadLocalCustomNav = function () {
    try {
      var saved = JSON.parse(localStorage.getItem('app_v2_custom_nav') || '{}');
      if (saved.groups && saved.groups.length) {
        saved.groups.forEach(function (sg) {
          if (!sg.children || sg.children.length === 0) {
            return; // Skip empty custom groups
          }
          sg.isCustom = true;
          if (!V.NAV.some(function (g) { return g.id === sg.id || String(g.no) === String(sg.no); })) {
            V.NAV.push(sg);
          }
        });
      }
      if (saved.items && saved.items.length) {
        saved.items.forEach(function (si) {
          var g = V.NAV.filter(function (x) { return x.id === si.groupId; })[0];
          if (g && !g.children.some(function (c) { return c.id === si.item.id; })) {
            // "4-C" 항목은 삭제(-) 아이콘을 표시하지 않는다 (사용자 요청)
            if (si.item && si.item.badge === '4-C') si.item.noDelete = true;
            g.children.push(si.item);
          }
        });
      }
      V.deduplicateNav();
      V.rebuildSvcToNav();
    } catch (e) {}
  };

  // ═════════════════════════════════════════════════════════════════════════
  //  Checklist Field Operations: Sections, Modals, Delete (-), Auto-Placeholder
  // ═════════════════════════════════════════════════════════════════════════
  V.FIELD_STORAGE_KEY = 'app_v2_field_customs';

  V.getAllFieldCustoms = function () {
    try { return JSON.parse(localStorage.getItem(V.FIELD_STORAGE_KEY) || '{}'); } catch (e) { return {}; }
  };

  V.saveAllFieldCustoms = function (all) {
    try { localStorage.setItem(V.FIELD_STORAGE_KEY, JSON.stringify(all)); } catch (e) {}
    if (V.markCustomizationDirty && !V._applyingRemoteCustomizations) V.markCustomizationDirty();
  };

  V.getSvcFieldCustom = function (svc) {
    var all = V.getAllFieldCustoms();
    return all[svc] || { labels: {}, hidden: [], added: [], sections: [], hiddenSections: [], badges: {} };
  };

  V.saveSvcFieldCustom = function (svc, cfg) {
    var all = V.getAllFieldCustoms();
    // saved under the current layout → already "migrated" (see V.migrateFieldCustoms)
    if (cfg && typeof cfg === 'object') { cfg._fo6 = 1; cfg._fo7 = 1; cfg._nameC = 1; }
    all[svc] = cfg;
    V.saveAllFieldCustoms(all);
  };

  // One-time, per-service migrations of admin field customs. Each service config
  // carries a flag once migrated, so the result survives a round trip through the
  // server layout bundle and later admin edits (drag-reorder, badge edits) stick.
  //  _fo6   : drop the pre-6-category fieldOrder (Date→Time→Pickup→Dropoff→Pax→Luggage)
  //  _nameC : "1. Name" moved back into Contact Info (18.11.26 PDF) — every numeric
  //           badge moves up one (2. Date → 1. Date … 12. Messenger → 11. Messenger)
  V.migrateFieldCustoms = function (all) {
    if (!all || typeof all !== 'object') return false;
    var touched = false;
    Object.keys(all).forEach(function (s) {
      var c = all[s];
      if (!c || typeof c !== 'object') return;
      if (!c._fo6) {
        if (Array.isArray(c.fieldOrder)) delete c.fieldOrder;
        c._fo6 = 1; touched = true;
      }
      // _fo7: 18.11.26 (12) — City 는 1. 날짜 행으로, "+" 는 칸 두 개 (landTime / 2-C flight 신설)
      if (!c._fo7) {
        if (Array.isArray(c.fieldOrder)) delete c.fieldOrder;
        c._fo7 = 1; touched = true;
      }
      if (!c._nameC) {
        var b = c.badges;
        if (b && typeof b === 'object') {
          Object.keys(b).forEach(function (k) {
            var v = String(b[k] == null ? '' : b[k]).trim(), m;
            if (k === 'engName') { if (/^C?\d+$/i.test(v)) delete b[k]; return; }
            if (/^\d+$/.test(v)) { if (+v > 1) b[k] = String(+v - 1); }
            // Name 이 연락 정보 C1 로 들어오므로 기존 C1, C2… 는 한 칸씩 밀린다
            else if ((m = /^C(\d+)$/i.exec(v))) b[k] = 'C' + (+m[1] + 1);
          });
        }
        c._nameC = 1; touched = true;
      }
    });
    return touched;
  };
  (function () {
    try {
      var all = V.getAllFieldCustoms();
      if (V.migrateFieldCustoms(all)) V.saveAllFieldCustoms(all);
    } catch (e) {}
  })();
  V._stripStaleFieldOrder = function (obj) { V.migrateFieldCustoms(obj); };

  // ═════════════════════════════════════════════════════════════════════════
  //  6-category field layout (Booking-DASH_항목변경_18.11.26 (5).pdf)
  //  1 날짜 · 2 시간 · 3 Pick up address · 4 Drop off address · 5 인원수 · 6 짐양
  //  "A+B" in the PDF = one category row with two inputs (2nd one: f.joinPrev = true).
  //  Field ids are kept, so saved bookings, paste mapping, AI parse and the
  //  calendar title keep working. [ko, en, vi, zh, ja]
  // ═════════════════════════════════════════════════════════════════════════
  var SIXL = {
    landFlt: ['랜딩시간+항공편명', 'Landing Time+Flight number', 'Giờ hạ cánh+Số hiệu chuyến bay', '落地时间+航班号', '着陸時間+便名'],
    airport: ['공항명', 'Name of the airport', 'Tên sân bay', '机场名称', '空港名'],
    airFlt:  ['공항명+항공편명', 'Name of the airport+Flight number', 'Tên sân bay+Số hiệu chuyến bay', '机场名称+航班号', '空港名+便名'],
    puAddr:  ['픽업 (숙소+주소)', 'Pick up (Hotel+Address)', 'Điểm đón (KS+địa chỉ)', '上车地点 (酒店+地址)', '乗車地 (ホテル+住所)'],
    doAddr:  ['드랍 (숙소+주소)', 'Drop off (Hotel+Address)', 'Điểm trả (KS+địa chỉ)', '下车地点 (酒店+地址)', '降車地 (ホテル+住所)'],
    htlPu:   ['숙소 픽업시간', 'Hotel Pickup Time', 'Giờ đón tại KS', '酒店接送时间', 'ホテル送迎時間'],
    htlRet:  ['숙소 픽업시간+(복귀) 픽업시간', 'Hotel Pickup Time+(Return) Pickup Time', 'Giờ đón tại KS+(Chiều về) Giờ đón', '酒店接送时间+(返程)接送时间', 'ホテル送迎時間+(帰り)送迎時間'],
    tourCity:['투어시간+서비스지역 (도시명)', 'Tour Hours+Service Area (City)', 'Khung giờ tour+Khu vực dịch vụ (Thành phố)', '游览时间+服务区域 (城市)', 'ツアー時間+サービス地域 (都市名)'],
    bookFlt: ['부킹예약시간+항공편명', 'Tour Booking Time+Flight number', 'Giờ đặt tour+Số hiệu chuyến bay', '预订时间+航班号', '予約時間+便名'],
    bookCity:['부킹예약시간+서비스지역 (도시명)', 'Tour Booking Time+Service Area (City)', 'Giờ đặt tour+Khu vực dịch vụ (Thành phố)', '预订时间+服务区域 (城市)', '予約時間+サービス地域 (都市名)'],
    puCity:  ['픽업시간+서비스지역 (도시명)', 'Pickup Time+Service Area (City)', 'Giờ đón+Khu vực dịch vụ (Thành phố)', '接送时间+服务区域 (城市)', '送迎時間+サービス地域 (都市名)'],
    pax:     ['인원수', 'No of Passengers', 'Số hành khách', '乘客人数', '人数'],
    // 18.11.26 (12)
    cityL:   ['서비스지역 (도시명)', 'Service Area (City)', 'Khu vực dịch vụ (Thành phố)', '服务区域 (城市)', 'サービス地域 (都市名)'],
    tourHrs: ['투어시간', 'Tour Hours', 'Khung giờ tour', '游览时间', 'ツアー時間'],
    bookTime:['부킹예약시간', 'Tour Booking Time', 'Giờ đặt tour', '预订时间', '予約時間'],
    puTime:  ['픽업시간', 'Pickup Time', 'Giờ đón', '接送时间', '送迎時間'],
    landTime:['랜딩시간', 'Landing Time', 'Giờ hạ cánh', '落地时间', '着陸時間'],
    fltNo:   ['항공편명', 'Flight number', 'Số hiệu chuyến bay', '航班号', '便名'],
  };
  var SIXPH = {
    flight: ['KE402 (07:10am)', 'KE402 (07:10am)', 'KE402 (07:10am)', 'KE402 (07:10am)', 'KE402 (07:10am)'],
    city:   ['시드니', 'Sydney', 'Sydney', '悉尼', 'シドニー'],
    hotel:  ['숙소명 + 주소', 'Hotel name + address', 'Tên KS + địa chỉ', '酒店名称 + 地址', 'ホテル名 + 住所'],
    ret:    ['(복귀) 16:00', '(Return) 16:00', '(Chiều về) 16:00', '(返程) 16:00', '(帰り) 16:00'],
    time:   ['13:50', '13:50', '13:50', '13:50', '13:50'],
    range:  ['08:00 - 16:00', '08:00 - 16:00', '08:00 - 16:00', '08:00 - 16:00', '08:00 - 16:00'],
    fltNo:  ['KE402', 'KE402', 'KE402', 'KE402', 'KE402'],
  };
  // rows: [mainId, labelKey|null, joinedId?] — then pax, luggage (memo/source follow untouched)
  //  18.11.26 (12): "Service Area (City)" 는 모두 1. 날짜 행으로 ('+city' = 날짜 라벨 뒤에 "+Service Area (City)"),
  //  "+" 는 박스 두 개 — 1-A Landing Time | Flight number, 2-C Name of the airport | Flight number.
  V.SIX_CAT = {
    AP:  { rows: [['date'], ['landTime', 'landFlt', 'flight'], ['airport', 'airport'], ['dest', 'doAddr']] },
    AS:  { rows: [['date'], ['pickupTime', 'htlPu'], ['pickup', 'puAddr'], ['airport', 'airport']] },
    TT:  { rows: [['date', '+city', 'tourName'], ['tourHours', 'tourHrs'], ['pickupDrop', 'puAddr'], ['dropoff', 'doAddr']] },
    SP:  { rows: [['date'], ['tourHours', 'bookFlt', 'flight'], ['airport', 'airport'], ['dest', 'doAddr']] },
    SPR: { rows: [['date', '+city', 'city'], ['tourHours', 'bookTime'], ['pickup', 'puAddr'], ['airport', 'airFlt', 'flight']] },
    TX:  { rows: [['date', '+city', 'city'], ['pickupTime', 'puTime'], ['from', 'puAddr'], ['to', 'doAddr']] },
    RT:  { rows: [['date'], ['departPickup', 'htlRet', 'returnPickup'], ['depart', 'puAddr'], ['dest', 'doAddr']], drop: ['city', 'returnFrom', 'returnTo'] },
  };
  // 새로 생긴 칸 (원래 T 에 없던 id) — [라벨, 예시]
  var SIX_NEW = { landTime: ['landTime', 'time'], flight: ['fltNo', 'fltNo'] };
  // 시간 칸: 투어(2-A..2-C)는 from/to, 나머지는 단순 시간 (24시간제)
  V.TIME_FIELDS = ['landTime', 'pickupTime', 'departPickup', 'returnPickup'];
  /** id → category (1..6) per service, used by the multi-date carry-over */
  V.SIX_CAT_OF = {};
  V.applySixCategory = function () {
    if (typeof T === 'undefined') return;
    Object.keys(V.SIX_CAT).forEach(function (svc) {
      var tpl = T[svc]; if (!tpl || !Array.isArray(tpl.fields)) return;
      var spec = V.SIX_CAT[svc], byId = {}, used = {}, out = [], cat = V.SIX_CAT_OF[svc] = {};
      tpl.fields.forEach(function (f) { byId[f[0]] = f; });
      var take = function (id, lblKey, join, ph, n) {
        var nw = SIX_NEW[id];
        var f = byId[id] ? byId[id].slice() : (nw ? [id, SIXL[nw[0]].slice(), SIXPH[nw[1]].slice(), 'text'] : [id, SIXL.doAddr.slice(), SIXPH.hotel.slice(), 'textarea']);
        if (lblKey === '+city') f[1] = f[1].map(function (x, i) { return String(x || '').replace(/\s*\+.*$/, '') + '+' + SIXL.cityL[i]; });
        else if (lblKey) f[1] = SIXL[lblKey].slice();
        if (V.TIME_FIELDS.indexOf(id) !== -1 && id !== 'returnPickup') f[2] = SIXPH.time.slice();
        if (id === 'tourHours') f[2] = SIXPH.range.slice();
        if (ph) f[2] = ph.slice();
        if (join) f.joinPrev = true;
        used[id] = 1; cat[id] = n; out.push(f);
      };
      spec.rows.forEach(function (r, k) {
        take(r[0], r[1] || null, false, null, k + 1);
        if (r[2]) take(r[2], null, true, r[2] === 'returnPickup' ? SIXPH.ret : (r[2] === 'flight' ? SIXPH.fltNo : (r[2] === 'city' || r[2] === 'tourName' ? SIXPH.city : null)), k + 1);
      });
      if (byId.pax) take('pax', 'pax', false, null, 5);
      if (byId.luggage) take('luggage', null, false, null, 6);
      tpl.fields.forEach(function (f) {
        if (used[f[0]] || (spec.drop || []).indexOf(f[0]) !== -1) return;
        out.push(f);
      });
      tpl.fields = out;
    });
  };
  try { V.applySixCategory(); } catch (e) { console.warn('[AppV2] sixCategory', e); }

  /** field "kind" for carrying values across different services (multi-date) */
  V.FIELD_KIND = {
    airport: 'airport',
    dest: 'hotel', pickup: 'hotel', pickupDrop: 'hotel', dropoff: 'hotel', from: 'hotel', to: 'hotel', depart: 'hotel',
    city: 'city', tourName: 'city',
    landTime: 'time', pickupTime: 'time', departPickup: 'time', tourHours: 'range',
  };

  V.getFieldBadge = function (svc, id, fallbackCode) {
    var cfg = V.getSvcFieldCustom(svc);
    var badges = cfg.badges || {};
    return badges[id] || fallbackCode;
  };

  // ═════════════════════════════════════════════════════════════════════════
  //  v3.3 요청 11번 — 검은 박스(텍스트 출력) 줄 끝에 붙는 관리자 추가 문구.
  //  (++) 버튼으로 켜고 끈다: 켠 경우에만 해당 문구가 출력에 나타난다.
  //  예) "B.JPY 10,000 (please pay in cash to the driver)"
  //  지금 선택된 텍스트 템플릿(1-A Pickup / 2-B Guest confirm …)별로 따로 저장되므로,
  //  같은 필드라도 기사용/손님용 문구를 다르게 둘 수 있다.
  //  English: Admin-editable per-field, per-template trailing note for the preview box.
  // ═════════════════════════════════════════════════════════════════════════
  V.extraKey = function (id, tpl) {
    return String(tpl == null ? '*' : tpl) + ':' + id;
  };
  V.getFieldExtra = function (svc, id, tpl) {
    var e = (V.getSvcFieldCustom(svc).extras || {})[V.extraKey(id, tpl)];
    return { text: (e && e.text) || '', on: !!(e && e.on) };
  };
  /** index.html 의 _fieldExtraText() 진입점 — 꺼져 있으면 빈 문자열 */
  V.getFieldExtraText = function (svc, id, tpl) {
    var e = V.getFieldExtra(svc, id, tpl);
    return e.on ? e.text : '';
  };
  V.setFieldExtra = function (svc, id, tpl, text, on) {
    var cfg = V.getSvcFieldCustom(svc);
    cfg.extras = cfg.extras || {};
    var k = V.extraKey(id, tpl);
    if (!text) delete cfg.extras[k];
    else cfg.extras[k] = { text: text, on: !!on };
    V.saveSvcFieldCustom(svc, cfg);
  };
  V.curTextTpl = function () {
    return (typeof textTpl === 'number') ? textTpl : 0;
  };

  // ═════════════════════════════════════════════════════════════════════════
  //  v3.3 요청 9번 — 다중선택 버튼(결제상태 / 지불방식 / 예약대행방식 …)을
  //  활성 / 비활성(아주 흐린 회색)으로 둘 수 있다. 비활성 버튼은 화면에서 흐려지고
  //  텍스트 출력에서도 그 값이 빠진다. 선택지가 하나뿐인 입력칸에는 해당되지 않는다.
  //  English: Per-service active/inactive state for multiple-choice pickers.
  // ═════════════════════════════════════════════════════════════════════════
  V.isOptionActive = function (svc, selectId) {
    return (V.getSvcFieldCustom(svc).optOff || []).indexOf(selectId) === -1;
  };
  V.setOptionActive = function (svc, selectId, on) {
    var cfg = V.getSvcFieldCustom(svc);
    cfg.optOff = (cfg.optOff || []).slice();
    var i = cfg.optOff.indexOf(selectId);
    if (on && i !== -1) cfg.optOff.splice(i, 1);
    else if (!on && i === -1) cfg.optOff.push(selectId);
    V.saveSvcFieldCustom(svc, cfg);
  };
  V.toggleOptionActive = function (selectId) {
    var svc = (typeof curSvc !== 'undefined') ? curSvc : null;
    if (!svc) return;
    V.setOptionActive(svc, selectId, !V.isOptionActive(svc, selectId));
    var st = V.CDD_STATE[selectId];
    if (st && st.opts) V.decorateCustomDropdown(st.opts);
    V.renderCustomDropdownPanel(selectId);
    if (typeof updatePreview === 'function') updatePreview();
  };

  V.setFieldBadge = function (svc, id, code) {
    var cfg = V.getSvcFieldCustom(svc);
    cfg.badges = cfg.badges || {};
    if (code) cfg.badges[id] = code;
    else delete cfg.badges[id];
    V.saveSvcFieldCustom(svc, cfg);
  };

  // ═════════════════════════════════════════════════════════════════════════
  //  v3.0 — 텍스트 출력(검은 박스) 고정 문구 관리자 편집
  //  요구사항: "검은 박스에 있는 내용도 관리자가 자유롭게 변경할 수 있도록 구현"
  //
  //  index.html 의 PHRASE_DEFAULTS(기본 문구) + _PH(key, langIdx, vars) 출력 경로에
  //  관리자 수정본을 얹는다. 저장은 다른 커스터마이즈(사이드바/필드/버튼)와 똑같이
  //  localStorage 캐시 + /api/v2/sidebar 공유 번들로 동기화된다 — 한 관리자가 바꾸면
  //  모든 직원 화면에 동일하게 적용된다.
  //  English: Admin-editable fixed phrases of the text-output preview box.
  // ═════════════════════════════════════════════════════════════════════════
  V.PHRASE_STORAGE_KEY = 'app_v2_phrases';
  V.LANG_NAMES = ['한국어 (KR)', 'English (EN)', 'Tiếng Việt (VN)', '中文 (ZH)', '日本語 (JA)'];

  // 편집 UI 에 보여줄 그룹/설명 (문구 키는 index.html PHRASE_DEFAULTS 와 1:1)
  V.PHRASE_GROUPS = [
    {
      title: ['견적 안내', 'Quote messages', 'Tin nhắn báo giá', '报价信息', '見積案内'],
      keys: [
        ['t1.closing', ['D1.기사견적 마지막 줄', 'D1 Driver quote closing', 'Dòng cuối D1', 'D1结尾', 'D1締めの一行'], [1]],
        ['quote.closing.prepay', ['견적 마지막 줄 (전액 사전결제)', 'Quote closing (full prepay)', 'Dòng cuối báo giá (trả trước)', '报价结尾（全额预付）', '見積締め（全額前払）'], [2, 8]],
        ['quote.closing.split', ['견적 마지막 줄 (예약금+현지금)', 'Quote closing (deposit + local cash)', 'Dòng cuối báo giá (cọc + tiền mặt)', '报价结尾（定金+当地现金）', '見積締め（内金+現地払）'], [2, 8]],
        ['t2.note', ['견적 하단 주의문구', 'Quote footnote', 'Ghi chú cuối báo giá', '报价备注', '見積注記'], [2]],
        ['t39.intro', ['견적B/C 인사말', 'Quote B/C intro', 'Lời mở báo giá B/C', '报价B/C开场', '見積B/C挨拶'], [3, 9]],
        ['t39.local.prepay', ['[1]현지기사 (전액 사전결제)', '[1]Local driver (full prepay)', '[1]Tài xế địa phương (trả trước)', '[1]当地司机（全额预付）', '[1]現地ドライバー（全額前払）'], [3, 9]],
        ['t39.local.split', ['[1]현지기사 (예약금+현지금)', '[1]Local driver (deposit + cash)', '[1]Tài xế địa phương (cọc + tiền mặt)', '[1]当地司机（定金+现金）', '[1]現地ドライバー（内金+現地払）'], [3, 9]],
        ['t39.korean.prepay', ['[2]한인기사 (전액 사전결제)', '[2]Korean driver (full prepay)', '[2]Tài xế Hàn (trả trước)', '[2]韩国司机（全额预付）', '[2]韓国人ドライバー（全額前払）'], [3, 9]],
        ['t39.korean.split', ['[2]한인기사 (예약금+현지금)', '[2]Korean driver (deposit + cash)', '[2]Tài xế Hàn (cọc + tiền mặt)', '[2]韩国司机（定金+现金）', '[2]韓国人ドライバー（内金+現地払）'], [3, 9]],
        ['t9.east.prepay', ['[3]동부해안 (전액 사전결제)', '[3]East coast (full prepay)', '[3]Bờ Đông (trả trước)', '[3]东海岸（全额预付）', '[3]東海岸（全額前払）'], [9]],
        ['t9.east.split', ['[3]동부해안 (예약금+현지금)', '[3]East coast (deposit + cash)', '[3]Bờ Đông (cọc + tiền mặt)', '[3]东海岸（定金+现金）', '[3]東海岸（内金+現地払）'], [9]],
      ],
    },
    {
      title: ['확정 안내', 'Confirmation messages', 'Tin nhắn xác nhận', '确认信息', '確定案内'],
      keys: [
        ['t4.closing', ['D3.기사컨펌 마지막 줄', 'D3 Driver confirm closing', 'Dòng cuối D3', 'D3结尾', 'D3締めの一行'], [4]],
        ['notice.driverContact', ['#안내 1 — 기사 사전 연락', '#Notice 1 — driver will contact', '#Lưu ý 1 — tài xế liên hệ', '#提示1 — 司机联系', '#案内1 — ドライバー連絡'], [5]],
        ['notice.noGuide', ['#안내 2 — 가이드 미포함', '#Notice 2 — no guide included', '#Lưu ý 2 — không có HDV', '#提示2 — 不含导游', '#案内2 — ガイド無し'], [5]],
        ['notice.cancelPolicy', ['#안내 3 — 취소/환불 규정', '#Notice 3 — cancellation policy', '#Lưu ý 3 — chính sách hủy', '#提示3 — 取消政策', '#案内3 — キャンセル規定'], [5]],
        ['t56.closing', ['확정서 마지막 줄', 'Confirmation closing', 'Dòng cuối xác nhận', '确认书结尾', '確定書締めの一行'], [5, 6]],
      ],
    },
  ];

  V.loadPhrases = function () {
    try { V.phrases = JSON.parse(localStorage.getItem(V.PHRASE_STORAGE_KEY) || '{}'); }
    catch (e) { V.phrases = {}; }
    return V.phrases;
  };
  V.savePhrases = function (all) {
    V.phrases = all || V.phrases || {};
    try { localStorage.setItem(V.PHRASE_STORAGE_KEY, JSON.stringify(V.phrases)); } catch (e) {}
    if (V.markCustomizationDirty && !V._applyingRemoteCustomizations) V.markCustomizationDirty();
  };

  /** index.html 의 _PH() 가 호출하는 진입점 — 수정본이 없으면 null 을 돌려 기본값을 쓰게 한다. */
  V.getPhrase = function (key, langIdx) {
    if (!V.phrases) V.loadPhrases();
    var row = V.phrases[key];
    if (!row) return null;
    var v = row[langIdx];
    return (typeof v === 'string' && v !== '') ? v : null;
  };
  V.setPhrase = function (key, langIdx, text) {
    if (!V.phrases) V.loadPhrases();
    var row = V.phrases[key] || {};
    if (text === null || text === '') delete row[langIdx];
    else row[langIdx] = text;
    if (Object.keys(row).length) V.phrases[key] = row;
    else delete V.phrases[key];
    V.savePhrases(V.phrases);
  };
  V.phraseDefault = function (key, langIdx) {
    try {
      var d = (typeof PHRASE_DEFAULTS !== 'undefined') ? PHRASE_DEFAULTS[key] : null;
      return (d && d[langIdx] != null) ? d[langIdx] : '';
    } catch (e) { return ''; }
  };

  /** 텍스트 출력 미리보기 헤더에 붙는 관리자 전용 "문구 편집" 버튼 */
  V.mountPhraseEditBtn = function () {
    var hdr = $('prevHdrTxt');
    if (!hdr || !hdr.parentElement) return;
    var existing = $('lv2PhraseEditBtn');
    if (!V.isMasterAdmin || !V.isMasterAdmin()) { if (existing) existing.remove(); return; }
    var L = (typeof lang === 'number' && lang >= 0 && lang <= 4) ? lang : 1;
    var label = ['✎ 문구 편집', '✎ Edit phrases', '✎ Sửa câu chữ', '✎ 编辑文案', '✎ 文言編集'][L];
    if (existing) { existing.textContent = label; return; }
    var btn = document.createElement('button');
    btn.id = 'lv2PhraseEditBtn';
    btn.type = 'button';
    btn.textContent = label;
    btn.style.cssText = 'margin-left:6px;padding:2px 8px;border-radius:10px;border:1px solid rgba(255,255,255,.45);' +
      'background:rgba(255,255,255,.14);color:#fff;font-size:10px;font-weight:700;cursor:pointer;font-family:inherit';
    btn.onclick = function (e) { e.stopPropagation(); V.openPhraseEditor(); };
    hdr.parentElement.insertBefore(btn, hdr.nextSibling);
  };

  // ═════════════════════════════════════════════════════════════════════════
  //  v3.0 — 브랜드(로고 이미지 · 시스템 이름) 관리자 편집
  //  요구사항: "we can easily edit logo image and text on setting."
  //  로고/이름을 바꾸면 로그인 화면과 좌측 사이드바에 동시에 반영된다.
  //  저장은 문구(phrases)와 같은 공유 레이아웃 번들(/api/v2/sidebar) 경로를 쓴다.
  //  English: Admin-editable brand (logo image + system name), shared across staff.
  // ═════════════════════════════════════════════════════════════════════════
  V.BRAND_STORAGE_KEY = 'app_v2_brand';
  V.BRAND_DEFAULT_LOGO = 'assets/logo.svg';
  V.BRAND_MAX_LOGO_PX = 256;      // 저장 전 리사이즈 상한
  V.BRAND_MAX_LOGO_BYTES = 300000; // data URL 길이 상한 (약 300KB)

  V.loadBrand = function () {
    try { V.brand = JSON.parse(localStorage.getItem(V.BRAND_STORAGE_KEY) || '{}'); }
    catch (e) { V.brand = {}; }
    return V.brand;
  };
  V.saveBrand = function (brand) {
    V.brand = brand || {};
    try { localStorage.setItem(V.BRAND_STORAGE_KEY, JSON.stringify(V.brand)); } catch (e) {}
    if (V.markCustomizationDirty && !V._applyingRemoteCustomizations) V.markCustomizationDirty();
    V.applyBrand();
  };

  /** 저장된 브랜드 값을 로그인 화면 + 사이드바에 반영. 값이 없으면 기본값(i18n 이름/기본 로고)을 유지. */
  // v3.2 (2026-09-27 요청): "Booking Management System → Consultant System 으로 바꿨는데
  // 일부만 바뀐다". 시스템 이름이 찍히는 자리가 5곳(로그인 제목 / 로그인 하단 / 상단 헤더 /
  // 사이드바 / 브라우저 탭 제목)인데 두 곳만 갱신하고 있었다 — 전부 한 번에 반영한다.
  // English: apply the custom system name to every place it is printed.
  V.BRAND_NAME_IDS = ['loginTitleTxt', 'sideBrandName', 'appTitleTxt'];
  V.applyBrand = function () {
    if (!V.brand) V.loadBrand();
    var logo = V.brand.logo || V.BRAND_DEFAULT_LOGO;
    document.querySelectorAll('.login-logo img, img.b-mark').forEach(function (img) {
      if (img.getAttribute('src') !== logo) img.setAttribute('src', logo);
    });
    var name = (V.brand.name || '').trim();
    if (!name) {
      // 이름을 비우면(=기본값으로 초기화) 언어별 기본 이름으로 되돌린다.
      // _applyStaticI18n 은 래핑되어 다시 applyBrand 를 부르므로 원본을 직접 호출한다.
      if (V._brandRestoring) return;
      V._brandRestoring = true;
      try {
        var orig = V.originals && V.originals._applyStaticI18n;
        if (typeof orig === 'function') orig();
        if (V._defaultTitle) document.title = V._defaultTitle;
        var verEl = $('loginVer');
        var titleEl = $('loginTitleTxt');
        if (verEl && titleEl && typeof APP_VERSION === 'string') {
          verEl.textContent = titleEl.textContent + ' (' + APP_VERSION + ')';
        }
      } catch (e) {} finally { V._brandRestoring = false; }
      return;
    }
    V.BRAND_NAME_IDS.forEach(function (id) {
      var el = $(id);
      if (el && el.textContent !== name) el.textContent = name;
    });
    // 로그인 화면 하단의 "<시스템 이름> (v3.2 (09/27))" 줄
    var ver = $('loginVer');
    if (ver) {
      var v = (typeof APP_VERSION === 'string' && APP_VERSION) ? ' (' + APP_VERSION + ')' : '';
      if (ver.textContent !== name + v) ver.textContent = name + v;
    }
    // 브라우저 탭 제목 — "| Company" 꼬리표는 그대로 둔다
    try {
      var tail = (document.title.split('|')[1] || '').trim();
      var want = tail ? (name + ' | ' + tail) : name;
      if (document.title !== want) document.title = want;
    } catch (e) {}
  };

  /** 업로드한 이미지를 정사각 캔버스로 축소해 data URL 로 만든다 (파일 서버 없이 저장하기 위함) */
  V.readLogoFile = function (file) {
    return new Promise(function (resolve, reject) {
      if (!file) return reject(new Error('no file'));
      if (!/^image\//.test(file.type)) return reject(new Error('not an image'));
      var fr = new FileReader();
      fr.onerror = function () { reject(new Error('read failed')); };
      fr.onload = function () {
        var img = new Image();
        img.onerror = function () { reject(new Error('decode failed')); };
        img.onload = function () {
          var max = V.BRAND_MAX_LOGO_PX;
          var scale = Math.min(1, max / Math.max(img.width, img.height));
          var w = Math.max(1, Math.round(img.width * scale));
          var h = Math.max(1, Math.round(img.height * scale));
          var cv = document.createElement('canvas');
          cv.width = w; cv.height = h;
          cv.getContext('2d').drawImage(img, 0, 0, w, h);
          var url = cv.toDataURL('image/png');
          if (url.length > V.BRAND_MAX_LOGO_BYTES) url = cv.toDataURL('image/jpeg', 0.85);
          if (url.length > V.BRAND_MAX_LOGO_BYTES) return reject(new Error('too large'));
          resolve(url);
        };
        img.src = fr.result;
      };
      fr.readAsDataURL(file);
    });
  };

  /** [설정] 패널의 "🏷 브랜드" 탭 */
  /* Settings > Login theme: preview of the festival backgrounds. Nothing is saved; the sign-in screen
     always follows the festival calendar (Auto). Uses loginThemeList / autoLoginThemeId / LOGIN_THEME_BASE
     from the LOGIN FESTIVAL THEME block in index.html. */
  // Festival names for the Login theme tab (themes.json holds the English name).
  V.THEME_NAMES = {
    'new-years-day': ['신정 (새해 첫날)', 'Ngày đầu năm mới'],
    'australia-day': ['호주의 날', 'Ngày Quốc khánh Úc'],
    'lunar-new-year': ['설날 (음력 새해)', 'Tết Nguyên Đán'],
    'harmony-week': ['하모니 위크', 'Tuần lễ Hòa hợp'],
    'easter': ['부활절', 'Lễ Phục sinh'],
    'anzac-day': ['안작 데이', 'Ngày ANZAC'],
    'naidoc-week': ['NAIDOC 주간', 'Tuần lễ NAIDOC'],
    'christmas-day': ['크리스마스', 'Lễ Giáng sinh'],
    'holi': ['홀리 축제', 'Lễ hội Holi'],
    'eid-al-fitr': ['이드 알피트르 (라마단 포함)', 'Lễ Eid al-Fitr (kèm tháng Ramadan)'],
    'eid-al-adha': ['이드 알아드하', 'Lễ Eid al-Adha'],
    'national-reconciliation-week': ['국가 화해 주간', 'Tuần lễ Hòa giải Quốc gia'],
    'western-australia-day': ['서호주의 날', 'Ngày Tây Úc'],
    'kings-birthday': ['국왕 탄신일', 'Sinh nhật Nhà vua'],
    'labour-day': ['노동절 / 8시간 노동의 날', 'Ngày Lao động / Ngày Tám giờ'],
    'mid-autumn-festival': ['추석 (중추절)', 'Tết Trung thu'],
    'melbourne-cup-day': ['멜버른 컵 데이', 'Ngày đua ngựa Melbourne Cup'],
    'diwali': ['디왈리', 'Lễ hội Diwali'],
    'remembrance-day': ['현충일 (리멤버런스 데이)', 'Ngày Tưởng niệm'],
    'boxing-day': ['박싱 데이', 'Ngày Boxing Day'],
    'mardi-gras': ['시드니 게이 레즈비언 마디그라', 'Lễ hội Mardi Gras Sydney'],
    'vivid-sydney': ['비비드 시드니', 'Lễ hội ánh sáng Vivid Sydney'],
    'adelaide-fringe': ['애들레이드 프린지', 'Lễ hội Adelaide Fringe'],
    'comedy-festival': ['멜버른 국제 코미디 페스티벌', 'Liên hoan Hài kịch Quốc tế Melbourne'],
    'floriade': ['플로리아드 (꽃 축제)', 'Lễ hội hoa Floriade'],
    'national-multicultural-festival': ['국가 다문화 축제', 'Lễ hội Đa văn hóa Quốc gia'],
    'brisbane-festival': ['브리즈번 페스티벌', 'Lễ hội Brisbane'],
    'sydney-festival': ['시드니 페스티벌', 'Lễ hội Sydney'],
    'womadelaide': ['워매들레이드', 'Lễ hội WOMADelaide'],
    'mothers-day': ['어머니날', 'Ngày của Mẹ'],
    'fathers-day': ['아버지날', 'Ngày của Cha'],
    'songkran': ['송끄란 (태국 새해)', 'Tết Songkran (Năm mới Thái Lan)'],
    'onam': ['오남 축제', 'Lễ hội Onam'],
    'greek-festival': ['안티포디스 그리스 축제', 'Lễ hội Hy Lạp Antipodes'],
    'afl-grand-final': ['AFL 그랜드 파이널', 'Chung kết AFL'],
    'new-years-eve': ['새해 전날 (12월 31일)', 'Đêm Giao thừa']
  };
  V.themeName = function (t, L) {
    var n = V.THEME_NAMES[t.id];
    if (L === 0 && n) return n[0];
    if (L === 2 && n) return n[1];
    return V.lt(t.name, L) || t.name;
  };
  V._renderLoginThemeTab = function (body) {
    var L = (typeof lang === 'number' && lang >= 0 && lang <= 4) ? lang : 1;
    var tx = function (a) { return a[L] || a[1]; };
    loginThemeList().then(function (list) {
      body.innerHTML =
        '<div style="font-size:12px;font-weight:800;color:#0f172a;margin-bottom:6px">' + esc(tx(['로그인 화면 테마', 'Login screen theme', 'Giao diện màn hình đăng nhập', '登录界面主题', 'ログイン画面テーマ'])) + '</div>' +
        '<p style="font-size:11px;color:#64748b;line-height:1.55;margin-bottom:12px">' + esc(tx([
          '로그인 화면은 항상 축제 달력(자동)을 따릅니다. 여기는 미리보기이며 아무것도 저장되지 않습니다.',
          'The sign-in screen always follows the festival calendar (Auto). This is a preview only: nothing is saved.',
          'Màn hình đăng nhập luôn theo lịch lễ hội (Tự động). Đây chỉ là bản xem trước: không lưu gì cả.',
          '登录界面始终遵循节日日历（自动）。此处仅为预览，不会保存任何内容。',
          'ログイン画面は常に祭りカレンダー（自動）に従います。これはプレビューのみで、何も保存されません。'])) + '</p>' +
        '<label for="ltSel" style="display:block;font-size:11px;font-weight:700;color:#64748b">' + esc(tx(['테마', 'Theme', 'Giao diện', '主题', 'テーマ'])) + '</label>' +
        '<select id="ltSel" style="width:100%;max-width:100%;box-sizing:border-box;padding:8px 10px;border:1px solid #cbd5e1;border-radius:8px;font-size:13px;margin:4px 0 10px">' +
          '<option value="off">' + esc(tx(['끔 (기본 배경)', 'Off (plain background)', 'Tắt (nền thường)', '关闭（普通背景）', 'オフ（通常の背景）'])) + '</option>' +
          '<option value="auto" selected>' + esc(tx(['자동 (축제 1일 전부터)', 'Auto (switches 1 day before each festival)', 'Tự động (chuyển trước mỗi lễ hội 1 ngày)', '自动（节日前1天切换）', '自動（各祭りの1日前に切替）'])) + '</option>' +
          list.map(function (t) { return '<option value="' + esc(t.id) + '">' + esc(V.themeName(t, L)) + '</option>'; }).join('') +
        '</select>' +
        '<div id="ltPreview" style="width:100%;max-width:820px;aspect-ratio:16/10;border-radius:12px;background:#101d3a"></div>' +
        '<div id="ltNote" style="font-size:12px;color:#64748b;margin-top:6px;min-height:16px"></div>';
      var paint = function () {
        var sel = document.getElementById('ltSel').value;
        var id = sel === 'auto' ? autoLoginThemeId(list) : sel;
        var th = id === 'off' ? null : list.filter(function (x) { return x.id === id; })[0];
        document.getElementById('ltNote').textContent = sel === 'auto'
          ? (th ? tx(['자동 적용 중: ', 'Auto is showing: ', 'Tự động đang hiển thị: ', '自动显示：', '自動表示中：']) + V.themeName(th, L)
                : tx(['자동: 지금은 축제가 없습니다 (기본 배경).', 'Auto: no festival right now (plain background).', 'Tự động: hiện không có lễ hội (nền thường).', '自动：目前没有节日（普通背景）。', '自動：現在祭りはありません（通常の背景）。']))
          : tx(['로그인 화면에서 보려면 주소 뒤에 다음을 붙이세요: ', 'To see it on the sign-in screen add this to the address: ', 'Để xem trên màn hình đăng nhập, thêm vào địa chỉ: ', '要在登录界面查看，请在地址后添加：', 'ログイン画面で見るにはアドレスに追加：']) + '?theme=' + sel;
        document.getElementById('ltPreview').style.background = th
          ? 'url(' + LOGIN_THEME_BASE + encodeURIComponent(th.id) + '.svg) center bottom/cover no-repeat,linear-gradient(180deg,' + th.bgDark + ' 0%,' + th.bgLight + ' 100%)'
          : '#101d3a';
      };
      document.getElementById('ltSel').addEventListener('change', paint);
      paint();
    });
  };

  V._renderBrandTab = function (body) {
    var L = (typeof lang === 'number' && lang >= 0 && lang <= 4) ? lang : 1;
    if (!V.brand) V.loadBrand();
    var curLogo = V.brand.logo || V.BRAND_DEFAULT_LOGO;
    body.innerHTML =
      '<p style="font-size:11px;color:#64748b;line-height:1.55;margin-bottom:12px">' +
        esc(['로고와 시스템 이름을 바꾸면 로그인 화면과 좌측 사이드바에 함께 적용됩니다.',
             'Changing the logo or name applies to both the login screen and the sidebar.',
             'Thay đổi logo hoặc tên sẽ áp dụng cho cả màn hình đăng nhập và thanh bên.',
             '更改徽标或名称将同时应用于登录界面和侧边栏。',
             'ロゴまたは名称の変更は、ログイン画面とサイドバーの両方に適用されます。'][L]) + '</p>' +
      '<div style="font-size:12px;font-weight:800;color:#0f172a;margin-bottom:6px">' +
        esc(['로고 이미지', 'Logo image', 'Hình logo', '徽标图片', 'ロゴ画像'][L]) + '</div>' +
      '<div style="display:flex;align-items:center;gap:12px;margin-bottom:16px">' +
        '<img id="lv2-brand-preview" src="' + esc(curLogo) + '" alt="logo" ' +
          'style="width:64px;height:64px;object-fit:contain;border:1px solid #e2e8f0;border-radius:10px;background:#f8fafc">' +
        '<input type="file" id="lv2-brand-file" accept="image/*" style="font-size:11px">' +
      '</div>' +
      '<div style="font-size:12px;font-weight:800;color:#0f172a;margin-bottom:6px">' +
        esc(['시스템 이름 (텍스트)', 'System name (text)', 'Tên hệ thống (văn bản)', '系统名称（文本）', 'システム名（テキスト）'][L]) + '</div>' +
      '<input id="lv2-brand-name" type="text" value="' + esc(V.brand.name || '') + '" ' +
        'placeholder="Booking Management System" ' +
        'style="width:100%;box-sizing:border-box;padding:9px 12px;border:1.5px solid #cbd5e1;border-radius:8px;font-size:12px;font-family:inherit;outline:none">' +
      '<div style="display:flex;gap:10px;justify-content:flex-end;padding-top:16px;margin-top:14px;border-top:1px solid #e2e8f0">' +
        '<button type="button" id="lv2-brand-reset" style="margin-right:auto;padding:8px 14px;border:1px solid #fecaca;background:#fef2f2;color:#b91c1c;border-radius:8px;font-size:12px;font-weight:700;cursor:pointer;font-family:inherit">' +
          esc(['기본값으로 초기화', 'Reset to default', 'Khôi phục mặc định', '恢复默认', '既定値に戻す'][L]) + '</button>' +
        '<button type="button" id="lv2-brand-save" style="padding:8px 20px;border:none;background:#2563eb;color:#fff;font-weight:700;border-radius:8px;font-size:12px;cursor:pointer;font-family:inherit">' +
          esc(['저장', 'Save', 'Lưu', '保存', '保存'][L]) + '</button>' +
      '</div>';

    var pendingLogo = null;
    $('lv2-brand-file').onchange = function (e) {
      var f = e.target.files && e.target.files[0];
      if (!f) return;
      V.readLogoFile(f).then(function (url) {
        pendingLogo = url;
        $('lv2-brand-preview').src = url;
      }).catch(function (err) {
        if (typeof toast === 'function') {
          toast(['이미지를 불러오지 못했습니다 (최대 300KB): ', 'Could not load image (max 300KB): ', 'Không tải được ảnh (tối đa 300KB): ', '无法加载图片（最大300KB）：', '画像を読み込めません（最大300KB）: '][L] + err.message, 'error');
        }
      });
    };
    $('lv2-brand-reset').onclick = function () {
      pendingLogo = null;
      $('lv2-brand-preview').src = V.BRAND_DEFAULT_LOGO;
      $('lv2-brand-name').value = '';
    };
    $('lv2-brand-save').onclick = function () {
      var name = $('lv2-brand-name').value.trim();
      var logo = pendingLogo || ($('lv2-brand-preview').src === V.BRAND_DEFAULT_LOGO ? '' : $('lv2-brand-preview').getAttribute('src'));
      if (logo === V.BRAND_DEFAULT_LOGO) logo = '';
      var brand = {};
      if (name) brand.name = name;
      if (logo) brand.logo = logo;
      V.saveBrand(brand);
      var save = (typeof V.saveLayout === 'function') ? V.saveLayout() : null;
      var done = function () {
        if (typeof toast === 'function') toast(['브랜드 설정이 저장되었습니다', 'Brand settings saved', 'Đã lưu cài đặt thương hiệu', '品牌设置已保存', 'ブランド設定を保存しました'][L], 'ok');
      };
      if (save && save.then) save.then(done); else done();
    };
  };

  /** 문구 편집 입력줄(HTML) — 설정 패널 탭과 단독 모달이 함께 쓴다 */
  V.phraseRowsHTML = function () {
    if (!V.phrases) V.loadPhrases();
    var L = (typeof lang === 'number' && lang >= 0 && lang <= 4) ? lang : 1;
    var rows = '';
    V.PHRASE_GROUPS.forEach(function (g) {
      rows += '<div style="margin:14px 0 6px;font-size:12px;font-weight:900;color:#0f172a;border-bottom:1.5px solid #e2e8f0;padding-bottom:4px">' +
        esc(g.title[L]) + '</div>';
      g.keys.forEach(function (pair) {
        var key = pair[0], name = pair[1][L];
        // v3.3 요청 7번: 이 문구가 어떤 세부항목에서 출력되는지 앞에 칩으로 표시한다
        // (예: "1-B Send Quote"). 어느 탭을 고쳐야 하는지 바로 알 수 있게.
        var tags = (pair[2] || []).map(function (t) {
          return '<span class="lv2-phrase-tag">' + esc(V.tplItemLabel(t, L)) + '</span>';
        }).join('');
        rows += '<div style="margin:10px 0 14px">' +
          '<div style="font-size:11px;font-weight:700;color:#334155;margin-bottom:4px">' + tags + esc(name) +
            ' <span style="color:#94a3b8;font-weight:500">(' + esc(key) + ')</span></div>';
        [0, 1, 2].forEach(function (li) {
          var cur = V.getPhrase(key, li);
          var def = V.phraseDefault(key, li);
          rows += '<div style="display:flex;gap:6px;align-items:flex-start;margin-bottom:4px">' +
            '<span style="flex:0 0 96px;font-size:10px;color:#64748b;padding-top:7px">' + esc(V.LANG_NAMES[li]) + '</span>' +
            '<textarea data-phrase-key="' + esc(key) + '" data-phrase-lang="' + li + '" rows="2" ' +
              'placeholder="' + esc(def) + '" ' +
              'style="flex:1;min-width:0;box-sizing:border-box;padding:6px 8px;border:1.5px solid #cbd5e1;border-radius:6px;' +
              'font-size:11px;font-family:inherit;line-height:1.45;resize:vertical">' + esc(cur == null ? def : cur) + '</textarea>' +
          '</div>';
        });
        rows += '</div>';
      });
    });
    return rows;
  };

  /** 편집 중인 입력값을 모아 저장 — root 안의 textarea 들만 본다 */
  V.collectAndSavePhrases = function (root) {
    var L = (typeof lang === 'number' && lang >= 0 && lang <= 4) ? lang : 1;
    var all = {};
    root.querySelectorAll('textarea[data-phrase-key]').forEach(function (ta) {
      var key = ta.getAttribute('data-phrase-key');
      var li = parseInt(ta.getAttribute('data-phrase-lang'), 10);
      var val = ta.value.trim();
      // 기본값과 같으면 저장하지 않는다 — 나중에 기본 문구가 개선되면 자동으로 따라가도록.
      if (!val || val === V.phraseDefault(key, li)) return;
      all[key] = all[key] || {};
      all[key][li] = val;
    });
    V.savePhrases(all);
    if (typeof updatePreview === 'function') updatePreview();
    var save = (typeof V.saveLayout === 'function') ? V.saveLayout() : null;
    var done = function () {
      if (typeof toast === 'function') toast(['문구가 저장되었습니다', 'Phrases saved', 'Đã lưu câu chữ', '文案已保存', '文言を保存しました'][L], 'ok');
    };
    if (save && save.then) save.then(done); else done();
  };

  V.resetPhraseInputs = function (root) {
    root.querySelectorAll('textarea[data-phrase-key]').forEach(function (ta) {
      ta.value = V.phraseDefault(ta.getAttribute('data-phrase-key'), parseInt(ta.getAttribute('data-phrase-lang'), 10));
    });
  };

  /** [설정] 패널의 "📝 출력 문구" 탭 */
  V._renderPhrasesTab = function (body) {
    var L = (typeof lang === 'number' && lang >= 0 && lang <= 4) ? lang : 1;
    body.innerHTML =
      '<p style="font-size:11px;color:#64748b;line-height:1.55;margin-bottom:6px">' +
        esc(V.phraseHelpText(L)) + '</p>' +
      '<div id="lv2-phrase-tab-body">' + V.phraseRowsHTML() + '</div>' +
      '<div style="display:flex;gap:10px;justify-content:flex-end;padding-top:12px;border-top:1px solid #e2e8f0;margin-top:10px">' +
        '<button type="button" id="lv2-phrase-tab-reset" style="margin-right:auto;padding:8px 14px;border:1px solid #fecaca;background:#fef2f2;color:#b91c1c;border-radius:8px;font-size:12px;font-weight:700;cursor:pointer;font-family:inherit">' +
          esc(['기본값으로 초기화', 'Reset to defaults', 'Khôi phục mặc định', '恢复默认', '既定値に戻す'][L]) + '</button>' +
        '<button type="button" id="lv2-phrase-tab-save" style="padding:8px 20px;border:none;background:#2563eb;color:#fff;font-weight:700;border-radius:8px;font-size:12px;cursor:pointer;font-family:inherit">' +
          esc(['저장', 'Save', 'Lưu', '保存', '保存'][L]) + '</button>' +
      '</div>';
    $('lv2-phrase-tab-reset').onclick = function () { V.resetPhraseInputs(body); };
    $('lv2-phrase-tab-save').onclick = function () { V.collectAndSavePhrases(body); };
  };

  V.phraseHelpText = function (L) {
    return ['미리보기(검은 박스)에 출력되는 고정 문구입니다. 빈칸으로 두면 기본 문구가 쓰입니다. {platform} {naver} {naver2} {local} 은 실제 금액/결제수단으로 치환되므로 그대로 두세요.',
            'These are the fixed phrases printed in the preview box. Leave a field empty to keep the default. Keep {platform} {naver} {naver2} {local} — they are replaced with real values.',
            'Đây là các câu cố định in ra ở khung xem trước. Để trống sẽ dùng mặc định. Giữ nguyên {platform} {naver} {naver2} {local} — chúng được thay bằng giá trị thật.',
            '这些是预览框中输出的固定文案。留空则使用默认值。请保留 {platform} {naver} {naver2} {local}，它们会被替换为实际值。',
            'プレビュー枠に出力される固定文言です。空欄なら既定値が使われます。{platform} {naver} {naver2} {local} は実際の値に置換されるためそのまま残してください。'][L];
  };

  V.openPhraseEditor = function () {
    if (!V.isMasterAdmin || !V.isMasterAdmin()) return;
    if (!V.phrases) V.loadPhrases();
    var L = (typeof lang === 'number' && lang >= 0 && lang <= 4) ? lang : 1;
    var old = $('lv2-phrase-modal');
    if (old) old.remove();

    var rows = V.phraseRowsHTML();

    var modal = document.createElement('div');
    modal.id = 'lv2-phrase-modal';
    modal.style.cssText = 'position:fixed;inset:0;z-index:99999;background:rgba(15,23,42,.65);backdrop-filter:blur(3px);' +
      'display:flex;align-items:center;justify-content:center;padding:16px';
    modal.innerHTML =
      '<div style="background:#fff;border-radius:14px;width:100%;max-width:720px;max-height:86vh;display:flex;flex-direction:column;' +
        'box-shadow:0 25px 60px rgba(0,0,0,.45);font-family:inherit">' +
        '<div style="padding:18px 20px 10px">' +
          '<h4 style="font-size:14px;font-weight:900;color:#0f172a">' +
            esc(['텍스트 출력 문구 편집', 'Edit text-output phrases', 'Sửa câu chữ đầu ra', '编辑文本输出文案', 'テキスト出力の文言編集'][L]) + '</h4>' +
          '<p style="font-size:11px;color:#64748b;margin-top:5px;line-height:1.5">' +
            esc(V.phraseHelpText(L)) + '</p>' +
        '</div>' +
        '<div id="lv2-phrase-body" style="flex:1;overflow:auto;padding:0 20px 8px">' + rows + '</div>' +
        '<div style="display:flex;gap:10px;justify-content:flex-end;padding:12px 20px 18px;border-top:1px solid #e2e8f0">' +
          '<button type="button" id="lv2-phrase-reset" style="margin-right:auto;padding:8px 14px;border:1px solid #fecaca;background:#fef2f2;color:#b91c1c;border-radius:8px;font-size:12px;font-weight:700;cursor:pointer;font-family:inherit">' +
            esc(['기본값으로 초기화', 'Reset to defaults', 'Khôi phục mặc định', '恢复默认', '既定値に戻す'][L]) + '</button>' +
          '<button type="button" id="lv2-phrase-cancel" style="padding:8px 16px;border:1px solid #cbd5e1;background:#f8fafc;color:#475569;border-radius:8px;font-size:12px;font-weight:700;cursor:pointer;font-family:inherit">' +
            esc(['취소', 'Cancel', 'Hủy', '取消', 'キャンセル'][L]) + '</button>' +
          '<button type="button" id="lv2-phrase-save" style="padding:8px 20px;border:none;background:#2563eb;color:#fff;font-weight:700;border-radius:8px;font-size:12px;cursor:pointer;font-family:inherit">' +
            esc(['저장', 'Save', 'Lưu', '保存', '保存'][L]) + '</button>' +
        '</div>' +
      '</div>';
    document.body.appendChild(modal);

    var close = function () { modal.remove(); };
    modal.onclick = function (e) { if (e.target === modal) close(); };
    $('lv2-phrase-cancel').onclick = close;

    $('lv2-phrase-reset').onclick = function () { V.resetPhraseInputs(modal); };
    $('lv2-phrase-save').onclick = function () {
      V.collectAndSavePhrases(modal);
      close();
    };
  };

  // ═════════════════════════════════════════════════════════════════════════
  //  Shared Layout Persistence — every app_v2_* localStorage customization
  //  bundled into one object and synced through the already-existing
  //  GET/POST /api/v2/sidebar endpoint (functions/api/v2/sidebar/index.js),
  //  which the frontend never called before this. Server is the source of
  //  truth; localStorage stays as the offline/first-paint cache.
  // ═════════════════════════════════════════════════════════════════════════
  V._layoutVersion = 0;
  V._layoutDirty = false;

  V.collectLayoutBundle = function () {
    var customNav = { groups: [], items: [] };
    try { customNav = JSON.parse(localStorage.getItem('app_v2_custom_nav') || '{}'); } catch (e) {}
    var fc = V.getAllFieldCustoms();
    return {
      version: V._layoutVersion || 0,
      hiddenNav: V.hiddenNav || { groups: [], items: [] },
      customNav: { groups: customNav.groups || [], items: customNav.items || [] },
      tplCustom: V.tplCustom || { hidden: [], added: [], labels: {} },
      fieldCustoms: fc,
      editLists: V.editLists || {},
      navLabelOverrides: V.getNavLabelOverrides ? V.getNavLabelOverrides() : {},
      phrases: V.phrases || V.loadPhrases(),
      brand: V.brand || V.loadBrand(),
    };
  };

  /** Applies a layout bundle (from the server, or reloaded after a save conflict) to local state + DOM. */
  V.applyLayoutBundle = function (config) {
    if (!config || typeof config !== 'object') return;
    V._applyingRemoteCustomizations = true;
    try {
      if (config.hiddenNav) {
        V.hiddenNav = { groups: config.hiddenNav.groups || [], items: config.hiddenNav.items || [] };
        V.saveHiddenNav();
      }
      if (config.customNav) {
        try { localStorage.setItem('app_v2_custom_nav', JSON.stringify(config.customNav)); } catch (e) {}
      }
      if (config.tplCustom) {
        V.tplCustom = { hidden: config.tplCustom.hidden || [], added: config.tplCustom.added || [], labels: config.tplCustom.labels || {} };
        V.saveTplCustom();
      }
      if (config.fieldCustoms) {
        V._stripStaleFieldOrder(config.fieldCustoms);
        V.saveAllFieldCustoms(config.fieldCustoms);
      }
      if (config.editLists) { V.editLists = config.editLists; V.saveEditLists(); }
      if (config.phrases) V.savePhrases(config.phrases);
      if (config.brand) V.saveBrand(config.brand);
      if (config.navLabelOverrides && V.saveNavLabelOverrides) V.saveNavLabelOverrides(config.navLabelOverrides);
      V._layoutVersion = typeof config.version === 'number' ? config.version : 0;
      V._layoutDirty = false;
      V.renderSaveLayoutBtn();

      // Re-derive in-memory state from the caches just written, then re-render —
      // same sequence V.install() runs at boot.
      if (typeof V.loadLocalCustomNav === 'function') V.loadLocalCustomNav();
      if (typeof V.applyNavLabelOverrides === 'function') V.applyNavLabelOverrides();
      if (typeof V.buildGrid === 'function') V.buildGrid();
      if (typeof V.renderPersonPicker === 'function') V.renderPersonPicker();
      if (typeof curSvc !== 'undefined' && curSvc) {
        if (typeof V.syncServiceFields === 'function') V.syncServiceFields(curSvc);
        if (typeof window.renderChecklist === 'function') window.renderChecklist();
      }
    } finally {
      V._applyingRemoteCustomizations = false;
    }
  };

  /** Reserved hook already called from every local save path (see saveAllFieldCustoms/saveEditLists/saveTplCustom/saveCustomNav) — was never defined until now. */
  V.markCustomizationDirty = function () {
    V._layoutDirty = true;
  };

  /** No floating save button — the per-group pencil ("Done editing") is the only save
   * trigger. Every action that dirties the layout happens inside a pencil-on session
   * (see toggleSidebarEditMode / toggleTplEditMode, and createNewServiceGroupWithItem
   * which opens the new group straight into edit mode), so there's nothing left for a
   * standalone button to catch. Kept as a function (no-op) since older callers still
   * invoke it after every dirty-marking save. */
  V.renderSaveLayoutBtn = function () {
    var existing = document.getElementById('lv2SaveLayoutBtn');
    if (existing) existing.remove();
  };

  /** Saves the current local customization state to the shared server config (admin-only, enforced server-side too). */
  V.saveLayout = function () {
    var L = (typeof lang === 'number' && lang >= 0 && lang <= 4) ? lang : 1;
    var btn = document.getElementById('lv2SaveLayoutBtn');
    if (btn) { btn.disabled = true; btn.style.opacity = '0.6'; }
    return v2fetch('/api/v2/sidebar', { method: 'POST', body: { config: V.collectLayoutBundle() } })
      .then(function (d) {
        V._layoutVersion = (d && d.config && typeof d.config.version === 'number') ? d.config.version : (V._layoutVersion + 1);
        V._layoutDirty = false;
        V.renderSaveLayoutBtn();
        if (typeof toast === 'function') {
          toast(['레이아웃이 저장되었습니다', 'Layout saved', 'Đã lưu bố cục', '布局已保存', 'レイアウトを保存しました'][L], 'ok');
        }
      })
      .catch(function (err) {
        if (btn) { btn.disabled = false; btn.style.opacity = '1'; }
        if (err && err.status === 409 && err.data && err.data.config) {
          if (typeof V.showConfirmModal === 'function') {
            V.showConfirmModal({
              title: ['다른 관리자가 먼저 저장했습니다', 'Another admin saved first', 'Quản trị viên khác đã lưu trước', '另一位管理员已先保存', '他の管理者が先に保存しました'][L],
              message: ['최신 레이아웃을 불러온 뒤 변경사항을 다시 적용해주세요.', 'Reload the latest layout, then redo your change.', 'Vui lòng tải lại bố cục mới nhất rồi thực hiện lại thay đổi.', '请重新加载最新布局后再次进行更改。', '最新のレイアウトを読み込んだ後、変更をやり直してください。'][L],
              confirmText: ['새로고침', 'Reload', 'Tải lại', '重新加载', '再読み込み'][L],
              confirmColor: '#2563eb',
              onConfirm: function () { V.applyLayoutBundle(err.data.config); },
              onCancel: function () {
                if (typeof toast === 'function') {
                  toast(['저장되지 않았습니다. 새로고침 후 다시 시도해주세요.', 'Not saved — reload and try again.', 'Chưa được lưu — vui lòng tải lại và thử lại.', '未保存 — 请重新加载后重试。', '保存されませんでした。再読み込みして再試行してください。'][L], 'error');
                }
              },
            });
          } else {
            V.applyLayoutBundle(err.data.config);
          }
        } else if (typeof toast === 'function') {
          toast(['저장 실패: ', 'Save failed: ', 'Lưu thất bại: ', '保存失败: ', '保存に失敗しました: '][L] + ((err && err.message) || ''), 'error');
        }
      });
  };

  /** True if the local caches already hold any panel/nav/template customization — used to avoid an empty server config silently erasing pre-existing local-only work. */
  V._hasLocalLayoutData = function () {
    var fc = V.getAllFieldCustoms();
    if (fc && Object.keys(fc).length) return true;
    if (V.editLists && Object.keys(V.editLists).length) return true;
    var tpl = V.tplCustom || {};
    if ((tpl.hidden || []).length || (tpl.added || []).length || Object.keys(tpl.labels || {}).length) return true;
    var hn = V.hiddenNav || {};
    if ((hn.groups || []).length || (hn.items || []).length) return true;
    try {
      var cn = JSON.parse(localStorage.getItem('app_v2_custom_nav') || '{}');
      if ((cn.groups || []).length || (cn.items || []).length) return true;
    } catch (e) {}
    var nl = V.getNavLabelOverrides ? V.getNavLabelOverrides() : {};
    if (Object.keys(nl).length) return true;
    if (Object.keys(V.phrases || V.loadPhrases()).length) return true;
    if (Object.keys(V.brand || V.loadBrand()).length) return true;
    return false;
  };

  /** True if a server config carries no actual customization (a fresh/never-saved layout). */
  V._isEmptyLayoutConfig = function (cfg) {
    if (!cfg) return true;
    if (cfg.fieldCustoms && Object.keys(cfg.fieldCustoms).length) return false;
    if (cfg.editLists && Object.keys(cfg.editLists).length) return false;
    var tpl = cfg.tplCustom || {};
    if ((tpl.hidden || []).length || (tpl.added || []).length || Object.keys(tpl.labels || {}).length) return false;
    var hn = cfg.hiddenNav || {};
    if ((hn.groups || []).length || (hn.items || []).length) return false;
    var cn = cfg.customNav || {};
    if ((cn.groups || []).length || (cn.items || []).length) return false;
    var nl = cfg.navLabelOverrides || {};
    if (Object.keys(nl).length) return false;
    if (cfg.phrases && Object.keys(cfg.phrases).length) return false;
    if (cfg.brand && Object.keys(cfg.brand).length) return false;
    return true;
  };

  /** Fetches the shared layout once per session (after auth resolves) and applies it — server is the source of truth, local cache is the fallback on failure. */
  V._layoutSynced = false;
  V.syncLayoutFromServer = function () {
    if (V._layoutSynced) return Promise.resolve();
    V._layoutSynced = true;
    return v2fetch('/api/v2/sidebar').then(function (d) {
      if (!d || !d.config) return;
      // A blank server config (nothing ever saved yet) must never silently wipe
      // pre-existing local-only customizations — that's the one failure mode
      // that turns "sync" into "delete everyone's local edits on next login."
      // Keep local as-is and flag it dirty so an admin can push it up once.
      if (V._isEmptyLayoutConfig(d.config) && V._hasLocalLayoutData()) {
        V._layoutVersion = typeof d.config.version === 'number' ? d.config.version : 0;
        V.markCustomizationDirty();
        return;
      }
      V.applyLayoutBundle(d.config);
    }).catch(function () {
      // offline / server error — keep whatever localStorage already has cached
    });
  };

  V.syncServiceFields = function (svc) {
    try {
      if (!svc || typeof T === 'undefined' || !T || !T[svc]) return;
      V._origTFields = V._origTFields || {};
      if (!V._origTFields[svc]) {
        V._origTFields[svc] = T[svc].fields.map(function (f) {
          var c = [f[0], f[1] ? f[1].slice() : [], f[2] ? f[2].slice() : [], f[3], f[4]];
          if (f.joinPrev) c.joinPrev = true; // 6-category: 2nd input of the same row
          return c;
        });
      }

      var cfg = V.getSvcFieldCustom(svc);
      var orig = V._origTFields[svc];
      var hiddenSections = cfg.hiddenSections || [];
      var isMainHidden = hiddenSections.indexOf('sec_main') !== -1;

      // 1. Filter out hidden fields (if main section is hidden, exclude all built-in fields)
      var hiddenList = cfg.hidden || [];
      var filtered = isMainHidden ? [] : orig.filter(function (f) {
        return hiddenList.indexOf(f[0]) === -1;
      }).map(function (f) {
        var c = [f[0], f[1] ? f[1].slice() : [], f[2] ? f[2].slice() : [], f[3], f[4]];
        if (f.joinPrev) c.joinPrev = true;
        return c;
      });

      // 2. Apply custom labels
      var customLabels = cfg.labels || {};
      filtered.forEach(function (f) {
        var id = f[0];
        if (customLabels[id]) {
          var ml = V.lt5(customLabels[id], f[1]);
          f[1] = ml;
          if (typeof FIELD_SHORT_LABELS !== 'undefined' && FIELD_SHORT_LABELS) {
            FIELD_SHORT_LABELS[id] = ml.slice();
          }
        }
      });

      // 3. Append added custom fields belonging to main section
      var addedList = cfg.added || [];
      addedList.forEach(function (af) {
        var secId = af.sectionId || 'sec_main';
        if (secId !== 'sec_main') return; // rendered in custom sections
        if (isMainHidden) return; // main section is deleted
        if (hiddenList.indexOf(af.id) !== -1) return;

        var id = af.id;
        var lbl = V.lt5(af.labels || af.label);
        var ph = V.lt5(af.placeholder || af.ph || af.labels || af.label);
        var type = af.type || 'text';
        // v3.3 요청 10번: 새 버튼(필드)도 다중선택으로 만들 수 있다 — 선택지는
        // 6번째 자리로 넘기면 index.html 의 mkField() 가 <select> 로 그린다.
        filtered.push([id, lbl, ph, type === 'select' ? 'select' : type, true, af.options || null]);
        if (typeof FIELD_SHORT_LABELS !== 'undefined' && FIELD_SHORT_LABELS) {
          FIELD_SHORT_LABELS[id] = lbl;
        }
      });

      T[svc].fields = filtered;
    } catch (err) {
      console.warn('[AppV2] syncServiceFields error:', err);
    }
  };

  V.inlineEditFieldLabel = function (lblEl, id, svc) {
    if (!V.isMasterAdmin()) return;
    if (lblEl.querySelector('input')) return;
    var currentText = lblEl.textContent.trim();
    var origHtml = lblEl.innerHTML;

    var input = document.createElement('input');
    input.type = 'text';
    input.value = currentText;
    input.style.cssText = 'font-size:10px;padding:2px 4px;border:1.5px solid #2563eb;border-radius:4px;font-family:inherit;width:110px;max-width:100%;outline:none;background:#fff;box-sizing:border-box;';

    lblEl.innerHTML = '';
    lblEl.appendChild(input);
    input.focus();
    input.select();

    var committed = false;
    function commit() {
      if (committed) return;
      committed = true;
      var newText = input.value.trim();
      if (!newText || newText === currentText) {
        lblEl.innerHTML = origHtml;
        return;
      }
      lblEl.textContent = newText;

      var custom = V.getSvcFieldCustom(svc);
      var curL = V.curLang();
      custom.labels = custom.labels || {};
      custom.labels[id] = V.mlSet(custom.labels[id], curL, newText);
      if (custom.added && custom.added.length) {
        custom.added.forEach(function (af) {
          if (af.id === id) {
            af.labels = V.mlSet(af.labels || af.label, curL, newText);
            af.label = newText;
          }
        });
      }
      V.saveSvcFieldCustom(svc, custom);

      V.syncServiceFields(svc);
      if (typeof updatePreview === 'function') updatePreview();

      var L = (typeof lang === 'number' && lang >= 0 && lang <= 4) ? lang : 1;
      if (typeof toast === 'function') {
        toast(['이름 변경 완료: ', 'Renamed to: ', 'Đã đổi tên: ', '已更名为: ', '名前変更完了: '][L] + newText, 'ok');
      }
    }

    input.onblur = commit;
    input.onkeydown = function (e) {
      if (e.key === 'Enter') {
        e.preventDefault();
        input.blur();
      } else if (e.key === 'Escape') {
        committed = true;
        lblEl.innerHTML = origHtml;
      }
    };
  };

  /** Rename a field's badge code (e.g. "P1", "C1") — same inline-edit UX as the label, any panel. */
  V.inlineEditFieldBadge = function (badgeEl, id, svc) {
    if (!V.isMasterAdmin()) return;
    if (badgeEl.querySelector('input')) return;
    var currentText = badgeEl.textContent.trim();
    var origHtml = badgeEl.innerHTML;
    // .fn is a fixed 18x18 circle (CSS class) — save the exact inline style attribute so
    // it can be restored byte-for-byte, and temporarily widen just this instance so the
    // edit input isn't invisibly clipped/squeezed inside the tiny fixed circle.
    var origStyleAttr = badgeEl.getAttribute('style');

    var input = document.createElement('input');
    input.type = 'text';
    input.value = currentText;
    input.maxLength = 4;
    input.style.cssText = 'font-size:10px;padding:0;border:none;font-family:inherit;width:100%;outline:none;background:transparent;box-sizing:border-box;text-align:center;color:#0f172a;';

    badgeEl.style.width = 'auto';
    badgeEl.style.minWidth = '30px';
    badgeEl.style.height = '18px';
    badgeEl.style.borderRadius = '5px';
    badgeEl.style.background = '#fff';
    badgeEl.style.border = '1.5px solid #2563eb';
    badgeEl.style.padding = '0 3px';
    badgeEl.style.position = 'relative';
    badgeEl.style.zIndex = '5';
    badgeEl.innerHTML = '';
    badgeEl.appendChild(input);
    input.focus();
    input.select();

    function restoreStyle() {
      if (origStyleAttr === null) badgeEl.removeAttribute('style');
      else badgeEl.setAttribute('style', origStyleAttr);
    }

    var committed = false;
    function commit() {
      if (committed) return;
      committed = true;
      var newText = input.value.trim().toUpperCase();
      if (!newText || newText === currentText) {
        restoreStyle();
        badgeEl.innerHTML = origHtml;
        return;
      }
      restoreStyle();
      badgeEl.textContent = newText;
      V.setFieldBadge(svc, id, newText);

      var L = (typeof lang === 'number' && lang >= 0 && lang <= 4) ? lang : 1;
      if (typeof toast === 'function') {
        toast(['배지 변경 완료: ', 'Badge changed to: ', 'Đã đổi mã: ', '标签已更改为: ', 'バッジを変更しました: '][L] + newText, 'ok');
      }
    }

    input.onblur = commit;
    input.onkeydown = function (e) {
      if (e.key === 'Enter') {
        e.preventDefault();
        input.blur();
      } else if (e.key === 'Escape') {
        committed = true;
        restoreStyle();
        badgeEl.innerHTML = origHtml;
      }
    };
  };

  // Delete compare row (e.g. Q1, Q2, Q3) with modal
  V.deleteCompareRow = function (qNum) {
    if (!V.isMasterAdmin()) return;
    var L = (typeof lang === 'number' && lang >= 0 && lang <= 4) ? lang : 1;
    V.showConfirmModal({
      icon: '🗑️',
      title: ['비교견적 Q' + qNum + ' 행을 삭제하시겠습니까?', 'Delete quote comparison row Q' + qNum + '?', 'Xóa hàng báo giá Q' + qNum + '?', '删除报价对比行 Q' + qNum + '？', '見積比較行 Q' + qNum + ' を削除しますか？'][L],
      message: ['이 비교견적 행을 삭제하시겠습니까?\\n아래 행들의 값이 순차적으로 올라옵니다.', 'Are you sure you want to delete quote comparison row Q' + qNum + '?\\nSubsequent rows will shift up.', 'Bạn có chắc chắn muốn xóa hàng so sánh báo giá Q' + qNum + ' này không?\\nCác hàng phía sau sẽ tự động dồn lên.', '确定要删除报价对比行 Q' + qNum + ' 吗？\\n后面的行将自动上移。', '見積比較行 Q' + qNum + ' を削除してもよろしいですか？\\n後続の行が自動的に繰り上がります。'][L],
      confirmText: ['행 삭제', 'Delete Row', 'Xóa hàng', '删除行', '行削除'][L],
      confirmColor: '#dc2626',
      cancelText: ['취소', 'Cancel', 'Hủy', '取消', 'キャンセル'][L],
      onConfirm: function () {
        try {
          if (typeof _cmpRowCount !== 'undefined' && _cmpRowCount > 0) {
            for (var i = qNum; i < _cmpRowCount; i++) {
              var curEl = $('f_cmpNote' + i);
              var nextEl = $('f_cmpNote' + (i + 1));
              if (curEl && nextEl) {
                curEl.value = nextEl.value;
              }
            }
            var lastEl = $('f_cmpNote' + _cmpRowCount);
            if (lastEl) lastEl.value = '';
            var lastWrap = $('wrap_cmpRow' + _cmpRowCount);
            if (lastWrap) lastWrap.remove();

            _cmpRowCount = Math.max(0, _cmpRowCount - 1);
          }
          if (typeof renderChecklist === 'function') renderChecklist();
          if (typeof updatePreview === 'function') updatePreview();
          setTimeout(function () {
            if (V.decorateChecklistFields) V.decorateChecklistFields();
          }, 15);
          if (typeof toast === 'function') toast(['비교견적 Q' + qNum + ' 행이 삭제되었습니다', 'Quote row Q' + qNum + ' deleted', 'Đã xóa hàng Q' + qNum, '已删除报价行 Q' + qNum, '見積行 Q' + qNum + ' が削除されました'][L], 'ok');
        } catch (e) {
          console.warn('[AppV2] deleteCompareRow error:', e);
        }
      }
    });
  };

  // Delete checklist field (service fields, contact fields, etc.) with modal
  V.deleteChecklistField = function (id, labelText, svc) {
    if (!V.isMasterAdmin()) return;

    if (id.indexOf('cmpNote') === 0 || id.indexOf('cmpRow') === 0) {
      var qNum = parseInt(id.replace(/\D/g, ''), 10);
      if (!isNaN(qNum) && qNum > 0) {
        V.deleteCompareRow(qNum);
        return;
      }
    }

    var L = (typeof lang === 'number' && lang >= 0 && lang <= 4) ? lang : 1;
    V.showConfirmModal({
      icon: '🗑️',
      title: ['"' + labelText + '" 필드를 삭제하시겠습니까?', 'Delete "' + labelText + '" field?', 'Xóa trường "' + labelText + '"?', '删除 "' + labelText + '" 字段？', '「' + labelText + '」フィールドを削除しますか？'][L],
      message: ['이 필드를 삭제하시겠습니까?\\n더 이상 양식 및 미리보기에 표시되지 않습니다.', 'Are you sure you want to delete this field?\\nIt will no longer appear in the form or preview.', 'Bạn có chắc chắn muốn xóa trường này không?\\nTrường sẽ không còn hiển thị trong form và bản xem trước.', '确定要删除此字段吗？\\n它将不再显示在表单和预览中。', 'このフィールドを削除してもよろしいですか？\\nフォームおよびプレビューに表示されなくなります。'][L],
      confirmText: ['필드 삭제', 'Delete Field', 'Xóa trường', '删除字段', 'フィールド削除'][L],
      confirmColor: '#dc2626',
      cancelText: ['취소', 'Cancel', 'Hủy', '取消', 'キャンセル'][L],
      onConfirm: function () {
        var custom = V.getSvcFieldCustom(svc);
        custom.hidden = custom.hidden || [];
        if (custom.hidden.indexOf(id) === -1) {
          custom.hidden.push(id);
        }
        if (custom.added && custom.added.length) {
          custom.added = custom.added.filter(function (f) { return f.id !== id; });
        }
        V.saveSvcFieldCustom(svc, custom);

        V.syncServiceFields(svc);
        if (typeof renderChecklist === 'function') {
          renderChecklist();
        }
        if (typeof updatePreview === 'function') {
          updatePreview();
        }

        setTimeout(function () {
          V.decorateChecklistFields();
        }, 15);

        if (typeof toast === 'function') {
          toast(['필드 삭제 완료: ', 'Deleted: ', 'Đã xóa: ', '已删除: ', '削除完了: '][L] + labelText, 'ok');
        }
      }
    });
  };

  // Delete section (Airport Pickup Fields or custom sections like Airport Pickup Fields 1.22)
  V.deleteSection = function (svc, sectionId, sectionTitle) {
    if (!V.isMasterAdmin()) return;
    var L = (typeof lang === 'number' && lang >= 0 && lang <= 4) ? lang : 1;
    V.showConfirmModal({
      icon: '🗑️',
      title: ['"' + sectionTitle + '" 그룹을 삭제하시겠습니까?', 'Delete "' + sectionTitle + '" section?', 'Xóa nhóm "' + sectionTitle + '"?', '删除 "' + sectionTitle + '" 组？', '「' + sectionTitle + '」グループを削除しますか？'][L],
      message: ['이 그룹과 포함된 모든 필드가 삭제/숨김 처리됩니다.\\n하단의 새 그룹 추가 버튼으로 언제든지 새 그룹을 만들 수 있습니다.', 'This section and all its fields will be deleted/hidden.\\nYou can create new sections anytime using the button below.', 'Nhóm này và tất cả các trường bên trong sẽ bị xóa.\\nBạn có thể tạo nhóm mới bất kỳ lúc nào bằng nút Thêm nhóm ở dưới cùng.', '此组及其内部的所有字段将被删除/隐藏。\\n您可以随时通过下方按钮创建新组。', 'このグループと内部のすべてのフィールドが削除/非表示になります。\\n下部の新規グループ追加ボタンからいつでも作成できます。'][L],
      confirmText: ['그룹 삭제', 'Delete Section', 'Xóa nhóm', '删除组', 'グループ削除'][L],
      confirmColor: '#dc2626',
      cancelText: ['취소', 'Cancel', 'Hủy', '取消', 'キャンセル'][L],
      onConfirm: function () {
        var custom = V.getSvcFieldCustom(svc);
        var isCustomSec = (custom.sections || []).some(function (s) { return s.id === sectionId; });
        if (!isCustomSec) {
          // Built-in section (sec_main / contact / car / payment / calTitle / compare) —
          // v1 always renders it fresh, so it's hidden rather than structurally removed.
          custom.hiddenSections = custom.hiddenSections || [];
          if (custom.hiddenSections.indexOf(sectionId) === -1) {
            custom.hiddenSections.push(sectionId);
          }
        } else {
          custom.sections = (custom.sections || []).filter(function (s) { return s.id !== sectionId; });
          custom.added = (custom.added || []).filter(function (f) { return f.sectionId !== sectionId; });
        }
        V.saveSvcFieldCustom(svc, custom);

        V.syncServiceFields(svc);
        if (typeof renderChecklist === 'function') renderChecklist();
        if (typeof updatePreview === 'function') updatePreview();
        setTimeout(function () {
          if (V.decorateChecklistFields) V.decorateChecklistFields();
        }, 15);

        if (typeof toast === 'function') {
          toast(['그룹이 삭제되었습니다: ', 'Section deleted: ', 'Đã xóa nhóm: ', '已删除组: ', 'グループが削除されました: '][L] + sectionTitle, 'ok');
        }
      }
    });
  };

  // Restore main section if previously deleted
  V.restoreMainSection = function (svc) {
    var custom = V.getSvcFieldCustom(svc);
    custom.hiddenSections = (custom.hiddenSections || []).filter(function (s) { return s !== 'sec_main'; });
    V.saveSvcFieldCustom(svc, custom);
    V.syncServiceFields(svc);
    if (typeof renderChecklist === 'function') renderChecklist();
    if (typeof updatePreview === 'function') updatePreview();
    setTimeout(function () {
      if (V.decorateChecklistFields) V.decorateChecklistFields();
    }, 15);
    var L = (typeof lang === 'number' && lang >= 0 && lang <= 4) ? lang : 1;
    if (typeof toast === 'function') {
      toast(['기본 그룹이 복원되었습니다', 'Default section restored', 'Đã khôi phục nhóm mặc định', '已恢复默认组', 'デフォルトグループが復元されました'][L], 'ok');
    }
  };

  // Restore Contact Info section if previously deleted (mirrors restoreMainSection)
  V.restoreContactSection = function (svc) {
    var custom = V.getSvcFieldCustom(svc);
    custom.hiddenSections = (custom.hiddenSections || []).filter(function (s) { return s !== 'contact'; });
    V.saveSvcFieldCustom(svc, custom);
    if (typeof renderChecklist === 'function') renderChecklist();
    if (typeof updatePreview === 'function') updatePreview();
    setTimeout(function () {
      if (V.decorateChecklistFields) V.decorateChecklistFields();
    }, 15);
    var L = (typeof lang === 'number' && lang >= 0 && lang <= 4) ? lang : 1;
    if (typeof toast === 'function') {
      toast(['연락 정보가 복원되었습니다', 'Contact Info restored', 'Đã khôi phục thông tin liên lạc', '联系信息已恢复', '連絡情報が復元されました'][L], 'ok');
    }
  };

  // ═════════════════════════════════════════════════════════════════════════
  //  Generic (-)/edit decoration for the remaining fixed sections that were
  //  never part of the custom.sections system: Vehicle Info, Payment Info,
  //  Calendar Title, Compare Quotes. Same hide-only-from-view, never-touch-
  //  history rule as sec_main/contact — reuses V.deleteSection/inlineEditSectionTitle
  //  (both already generalized to accept any built-in sectionId) instead of
  //  duplicating that logic per section.
  // ═════════════════════════════════════════════════════════════════════════
  V.SIMPLE_SECTIONS = [
    { key: 'car', divId: 'carDivider', addField: true, title: ['차량 정보', 'Vehicle Info', 'Thông tin xe', '车辆信息', '車両情報'] },
    { key: 'payment', divId: 'payDivider', addField: true, title: ['결제 정보', 'Payment Info', 'Thông tin thanh toán', '支付信息', '支払情報'] },
    { key: 'calTitle', divId: 'calTitleDivider', addField: true, title: ['캘린더 제목', 'Calendar Title', 'Tiêu đề lịch', '日历标题', 'カレンダータイトル'] },
    // Compare Quotes already has its own native "+ Add Compare" button (built by v1's
    // own index.html markup, not this patch) — no addField here to avoid a duplicate.
    { key: 'compare', divId: 'cmpDivider', addField: false, title: ['비교 견적', 'Compare Quotes', 'So sánh báo giá', '比价', '比較見積り'] }
  ];

  /** Renders admin-added custom field rows for a built-in section that v1 itself owns
   * (Contact Info, Vehicle Info, Payment Info, Calendar Title) — these fields never go
   * through T[svc].fields/syncServiceFields (that only carries sec_main), so without this
   * they're saved but never actually shown. Must run for every viewer, not just while an
   * admin has edit mode on — only the (+)/(−) editing controls are edit-mode gated,
   * exactly like v1's own built-in fields in these sections. */
  V.renderBuiltinSectionFields = function (svc, custom, L, sectionKey, container, boundary) {
    var pending = (custom.added || []).filter(function (f) { return f.sectionId === sectionKey; });
    if (!pending.length) return;
    var exPfx = ['예) ', 'e.g. ', 'vd. ', '例）', '例）'][L] || 'e.g. ';
    pending.forEach(function (f) {
      if ($('wrap_' + f.id)) return; // already rendered
      var fLabel = V.lt(f.labels || f.label, L) || f.id;
      var fPhRaw = (f.placeholder && (f.placeholder[L] || f.placeholder[0])) || f.ph || fLabel;
      var curVal = (typeof collectCurrentValues === 'function' ? (collectCurrentValues()[f.id] || '') : '') || ($('f_' + f.id) ? $('f_' + f.id).value : '');
      var inp = (f.type === 'textarea')
        ? '<textarea class="fi ta" id="f_' + f.id + '" placeholder="' + esc(exPfx + fPhRaw) + '" oninput="updatePreview()" style="height:38px;padding:2px 7px;font-size:11px">' + esc(curVal) + '</textarea>'
        : '<input class="fi" type="text" id="f_' + f.id + '" placeholder="' + esc(exPfx + fPhRaw) + '" value="' + esc(curVal) + '" oninput="updatePreview()" style="padding:2px 7px;font-size:11px">';
      var fWrap = document.createElement('div');
      fWrap.className = 'cf';
      fWrap.id = 'wrap_' + f.id;
      fWrap.setAttribute('data-fid', f.id);   // v3.2: 편집 컨트롤이 붙을 필드 id 를 명시
      fWrap.innerHTML =
        '<div class="cf-lbl"><span class="fn" style="background:#0d9488">' + esc(V.getFieldBadge(svc, f.id, '+')) + '</span>' +
          '<span class="flbl" style="font-size:9.5px;line-height:1.25">' + esc(fLabel) + '</span></div>' +
        '<div class="cf-inp" id="wrap_inp_' + f.id + '">' + inp + '</div>';
      if (boundary) container.insertBefore(fWrap, boundary);
      else container.appendChild(fWrap);
    });
  };

  V.decorateSimpleSection = function (svc, custom, isMaster, L, sec) {
    var div = $(sec.divId);
    if (!div) return;
    var hidden = (custom.hiddenSections || []).indexOf(sec.key) !== -1;
    div.style.display = hidden ? 'none' : '';
    var node = div.nextElementSibling;
    while (node && !node.classList.contains('cdiv')) {
      if (node.classList.contains('cf')) {
        node.style.display = hidden ? 'none' : '';
        if (hidden) node.setAttribute('data-lv2-sec-hidden', '1');
        else node.removeAttribute('data-lv2-sec-hidden');
      }
      node = node.nextElementSibling;
    }

    var titleEl = div.querySelector('.cdivt');
    var override = (custom.sectionTitles || {})[sec.key] ? V.lt(custom.sectionTitles[sec.key], L, sec.title) : '';
    if (titleEl && override && !titleEl.querySelector('input')) titleEl.textContent = override;

    // Render admin-added custom fields for every viewer — must happen before the
    // isMaster-only branch below, which used to be the only place this ran and so only
    // ever showed these fields to an admin with edit mode on.
    if (sec.addField && !hidden) {
      V.renderBuiltinSectionFields(svc, custom, L, sec.key, div.parentNode, node);
    }

    if (!isMaster || hidden) {
      if (titleEl) { titleEl.ondblclick = null; titleEl.classList.remove('flbl-editable'); titleEl.removeAttribute('data-dbl-bound'); }
      var oldDel = div.querySelector('.lv2-cdiv-del-btn');
      if (oldDel) oldDel.remove();
      // BUGFIX: this branch used to remove only the (−) delete button, never the (+) add
      // button — once a page load had rendered it while edit mode was on for this group,
      // it stayed in the DOM forever on every later render, even with edit mode off.
      var oldAdd = div.querySelector('.lv2-cdiv-add-btn');
      if (oldAdd) oldAdd.remove();
      return;
    }

    if (titleEl && !titleEl.getAttribute('data-dbl-bound')) {
      titleEl.setAttribute('data-dbl-bound', '1');
      titleEl.classList.add('flbl-editable');
      titleEl.title = ['더블클릭하여 이름 변경', 'Double-click to rename', 'Nhấp đúp để đổi tên', '双击重命名', 'ダブルクリックで名前を変更'][L];
      titleEl.ondblclick = function (e) {
        e.stopPropagation();
        V.inlineEditSectionTitle(titleEl, sec.key, svc);
      };
    }

    if (sec.addField) {
      var addBtn = div.querySelector('.lv2-cdiv-add-btn');
      if (!addBtn) {
        addBtn = document.createElement('button');
        addBtn.type = 'button';
        addBtn.className = 'lv2-cdiv-add-btn';
        div.appendChild(addBtn);
      }
      addBtn.innerHTML = ['＋ 필드 추가', '＋ Add Field', '＋ Thêm trường', '＋ 添加字段', '＋ フィールド追加'][L];
      addBtn.title = ['이 그룹에 필드 추가', 'Add field to this section', 'Thêm trường vào nhóm này', '添加字段至此组', 'このグループにフィールドを追加'][L];
      addBtn.onclick = function (e) {
        e.stopPropagation();
        V.openAddFieldModal(svc, sec.key);
      };
    }

    var delBtn = div.querySelector('.lv2-cdiv-del-btn');
    if (!delBtn) {
      delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'lv2-cdiv-del-btn';
      delBtn.innerHTML = '−';
      div.appendChild(delBtn);
    }
    delBtn.title = ['이 그룹 삭제 (−)', 'Delete this section (−)', 'Xóa nhóm này (−)', '删除此组 (−)', 'このグループを削除 (−)'][L];
    delBtn.onclick = function (e) {
      e.stopPropagation();
      var titleText = override || (sec.title[L] || sec.title[0]);
      V.deleteSection(svc, sec.key, titleText);
    };
  };

  // Restore any of the V.SIMPLE_SECTIONS entries if previously hidden
  V.restoreSimpleSection = function (svc, sectionKey) {
    var custom = V.getSvcFieldCustom(svc);
    custom.hiddenSections = (custom.hiddenSections || []).filter(function (s) { return s !== sectionKey; });
    V.saveSvcFieldCustom(svc, custom);
    if (typeof renderChecklist === 'function') renderChecklist();
    if (typeof updatePreview === 'function') updatePreview();
    setTimeout(function () {
      if (V.decorateChecklistFields) V.decorateChecklistFields();
    }, 15);
    var L = (typeof lang === 'number' && lang >= 0 && lang <= 4) ? lang : 1;
    if (typeof toast === 'function') {
      toast(['그룹이 복원되었습니다', 'Section restored', 'Đã khôi phục nhóm', '组已恢复', 'グループが復元されました'][L], 'ok');
    }
  };

  // Inline edit custom section title
  V.inlineEditSectionTitle = function (lblEl, sectionId, svc) {
    if (!V.isMasterAdmin()) return;
    if (lblEl.querySelector('input')) return;
    var currentText = lblEl.textContent.trim();
    var origHtml = lblEl.innerHTML;

    var input = document.createElement('input');
    input.type = 'text';
    input.value = currentText;
    input.style.cssText = 'font-size:11px;font-weight:800;padding:2px 6px;border:1.5px solid #2563eb;border-radius:4px;font-family:inherit;width:180px;max-width:100%;outline:none;background:#fff;box-sizing:border-box;';

    lblEl.innerHTML = '';
    lblEl.appendChild(input);
    input.focus();
    input.select();

    var committed = false;
    function commit() {
      if (committed) return;
      committed = true;
      var newText = input.value.trim();
      if (!newText || newText === currentText) {
        lblEl.innerHTML = origHtml;
        return;
      }
      lblEl.textContent = newText;

      var custom = V.getSvcFieldCustom(svc);
      var curL = V.curLang();
      if (sectionId === 'sec_main') {
        custom.mainTitle = V.mlSet(custom.mainTitle, curL, newText);
      } else if ((custom.sections || []).some(function (s) { return s.id === sectionId; })) {
        (custom.sections || []).forEach(function (s) {
          if (s.id === sectionId) s.title = V.mlSet(s.title, curL, newText);
        });
      } else {
        // Built-in section (contact / car / payment / calTitle / compare) — its label is
        // computed fresh by v1's own render every time, so the override is re-applied by
        // V.decorateSimpleSection() after each renderChecklist() rather than stored on it.
        custom.sectionTitles = custom.sectionTitles || {};
        custom.sectionTitles[sectionId] = V.mlSet(custom.sectionTitles[sectionId], curL, newText);
      }
      V.saveSvcFieldCustom(svc, custom);

      var L = (typeof lang === 'number' && lang >= 0 && lang <= 4) ? lang : 1;
      if (typeof toast === 'function') {
        toast(['그룹 이름 변경: ', 'Section renamed: ', 'Đã đổi tên nhóm: ', '组更名: ', 'グループ名変更: '][L] + newText, 'ok');
      }
    }

    input.onblur = commit;
    input.onkeydown = function (e) {
      if (e.key === 'Enter') { e.preventDefault(); input.blur(); }
      else if (e.key === 'Escape') { committed = true; lblEl.innerHTML = origHtml; }
    };
  };

  // Open modal to add a brand new section (e.g. Airport Pickup Fields 1.22)
  V.openAddSectionModal = function (svc) {
    if (!V.isMasterAdmin()) return;
    var L = (typeof lang === 'number' && lang >= 0 && lang <= 4) ? lang : 1;
    var overlay = $('lv2-field-modal');
    if (!overlay) {
      overlay = document.createElement('div');
      overlay.id = 'lv2-field-modal';
      overlay.style.cssText = 'position:fixed;inset:0;background:rgba(15,23,42,0.6);z-index:99999;display:flex;align-items:center;justify-content:center;padding:16px;backdrop-filter:blur(3px);';
      document.body.appendChild(overlay);
    }
    overlay.style.display = 'flex';

    var custom = V.getSvcFieldCustom(svc);
    var isMainHidden = (custom.hiddenSections || []).indexOf('sec_main') !== -1;
    var isContactHidden = (custom.hiddenSections || []).indexOf('contact') !== -1;
    var tpl = (typeof T !== 'undefined' && T[svc]) ? T[svc] : null;
    var sName = tpl ? (tpl.name[L] || tpl.name[0] || svc) : svc;
    var defaultSecName = ['새 그룹', 'New section', 'Nhóm mới', '新分组', '新しいグループ'][L] || 'New section';
    var contactTitle = ['연락 정보', 'Contact Info', 'Thông tin liên lạc', '联系信息', '連絡情報'][L];

    var modalTitle = ['＋ 새 필드 그룹 추가', '＋ Add New Section', '＋ Thêm nhóm trường mới', '＋ 添加新字段组', '＋ 新規フィールドグループ追加'][L];
    var lblSecName = ['그룹 이름 (섹션 제목)', 'Section Name', 'Tên nhóm trường (Tiêu đề)', '字段组名称', 'グループ名'][L];
    var phSecName = ['예: ' + defaultSecName, 'e.g. ' + defaultSecName, 'vd: ' + defaultSecName, '例：' + defaultSecName, '例：' + defaultSecName][L];
    var btnCancel = ['취소', 'Cancel', 'Hủy', '取消', 'キャンセル'][L];
    var btnSubmit = ['＋ 그룹 생성', '＋ Create Section', '＋ Tạo nhóm', '＋ 创建组', '＋ グループ作成'][L];
    var btnRestoreMain = ['↺ 기본 그룹 복원', '↺ Restore Default Section', '↺ Khôi phục nhóm mặc định', '↺ 恢复默认组', '↺ デフォルトグループ復元'][L];
    var btnRestoreContact = ['↺ 연락 정보 복원', '↺ Restore Contact Info', '↺ Khôi phục thông tin liên lạc', '↺ 恢复联系信息', '↺ 連絡情報を復元'][L];
    var restoreLabel = ['↺ 복원', '↺ Restore', '↺ Khôi phục', '↺ 恢复', '↺ 復元'][L];
    var hiddenSimpleSections = V.SIMPLE_SECTIONS.filter(function (sec) {
      return (custom.hiddenSections || []).indexOf(sec.key) !== -1;
    });

    overlay.innerHTML =
      '<div style="background:#fff;border-radius:14px;box-shadow:0 25px 50px -12px rgba(0,0,0,0.25);width:420px;max-width:92%;overflow:hidden;font-family:inherit">' +
        '<div style="background:#0f172a;color:#fff;padding:14px 18px;display:flex;align-items:center;justify-content:space-between">' +
          '<div style="font-weight:800;font-size:14px">' + modalTitle + '</div>' +
          '<button type="button" id="lv2-sm-close" style="background:none;border:none;color:#94a3b8;font-size:20px;cursor:pointer">✕</button>' +
        '</div>' +
        '<div style="padding:18px">' +
          '<div style="margin-bottom:16px">' +
            '<label style="display:block;font-size:11px;font-weight:700;color:#334155;margin-bottom:4px">' + lblSecName + '</label>' +
            '<input id="lv2-sm-name" placeholder="' + esc(phSecName) + '" value="' + esc(defaultSecName) + '" ' +
              'style="width:100%;box-sizing:border-box;padding:9px 12px;border:1.5px solid #cbd5e1;border-radius:8px;font-size:12px;outline:none;font-weight:700">' +
          '</div>' +
          (isMainHidden ?
            '<div style="margin-bottom:16px;padding:10px 12px;background:#eff6ff;border:1px dashed #93c5fd;border-radius:8px;display:flex;align-items:center;justify-content:space-between">' +
              '<span style="font-size:11px;color:#1e40af;font-weight:600">' + esc(sName) + ' Fields</span>' +
              '<button type="button" id="lv2-sm-restore" style="padding:4px 10px;border:1px solid #3b82f6;background:#fff;color:#1d4ed8;border-radius:6px;font-size:11px;font-weight:700;cursor:pointer">' + btnRestoreMain + '</button>' +
            '</div>' : '') +
          (isContactHidden ?
            '<div style="margin-bottom:16px;padding:10px 12px;background:#eff6ff;border:1px dashed #93c5fd;border-radius:8px;display:flex;align-items:center;justify-content:space-between">' +
              '<span style="font-size:11px;color:#1e40af;font-weight:600">' + esc(contactTitle) + '</span>' +
              '<button type="button" id="lv2-sm-restore-contact" style="padding:4px 10px;border:1px solid #3b82f6;background:#fff;color:#1d4ed8;border-radius:6px;font-size:11px;font-weight:700;cursor:pointer">' + btnRestoreContact + '</button>' +
            '</div>' : '') +
          (hiddenSimpleSections.length ?
            '<div style="margin-bottom:16px;display:flex;flex-direction:column;gap:6px">' +
              hiddenSimpleSections.map(function (sec) {
                var t = V.lt((custom.sectionTitles || {})[sec.key], L, sec.title) || sec.title[0];
                return '<div style="padding:10px 12px;background:#eff6ff;border:1px dashed #93c5fd;border-radius:8px;display:flex;align-items:center;justify-content:space-between">' +
                  '<span style="font-size:11px;color:#1e40af;font-weight:600">' + esc(t) + '</span>' +
                  '<button type="button" class="lv2-sm-restore-simple" data-sec="' + sec.key + '" style="padding:4px 10px;border:1px solid #3b82f6;background:#fff;color:#1d4ed8;border-radius:6px;font-size:11px;font-weight:700;cursor:pointer">' + restoreLabel + '</button>' +
                '</div>';
              }).join('') +
            '</div>' : '') +
          '<div style="display:flex;gap:10px;justify-content:flex-end">' +
            '<button type="button" id="lv2-sm-cancel" style="padding:8px 16px;border:1px solid #cbd5e1;background:#f8fafc;color:#475569;border-radius:8px;font-size:12px;font-weight:700;cursor:pointer">' + esc(btnCancel) + '</button>' +
            '<button type="button" id="lv2-sm-submit" style="padding:8px 20px;border:none;background:#2563eb;color:#fff;font-weight:700;border-radius:8px;font-size:12px;cursor:pointer">' + esc(btnSubmit) + '</button>' +
          '</div>' +
        '</div>' +
      '</div>';

    var inp = $('lv2-sm-name');
    inp.focus();
    inp.select();

    var close = function () { overlay.style.display = 'none'; };
    $('lv2-sm-close').onclick = close;
    $('lv2-sm-cancel').onclick = close;
    overlay.onclick = function (e) { if (e.target === overlay) close(); };

    var restoreBtn = $('lv2-sm-restore');
    if (restoreBtn) {
      restoreBtn.onclick = function () {
        close();
        V.restoreMainSection(svc);
      };
    }
    var restoreContactBtn = $('lv2-sm-restore-contact');
    if (restoreContactBtn) {
      restoreContactBtn.onclick = function () {
        close();
        V.restoreContactSection(svc);
      };
    }
    Array.prototype.forEach.call(overlay.querySelectorAll('.lv2-sm-restore-simple'), function (btn) {
      btn.onclick = function () {
        var key = btn.getAttribute('data-sec');
        close();
        V.restoreSimpleSection(svc, key);
      };
    });

    var submit = function () {
      var name = inp.value.trim();
      if (!name) {
        inp.focus();
        inp.style.borderColor = '#dc2626';
        return;
      }
      var secId = 'sec_' + Date.now();
      var cfg = V.getSvcFieldCustom(svc);
      cfg.sections = cfg.sections || [];
      cfg.sections.push({ id: secId, title: V.mlSet(null, V.curLang(), name) });
      V.saveSvcFieldCustom(svc, cfg);

      close();
      if (typeof renderChecklist === 'function') renderChecklist();
      if (typeof updatePreview === 'function') updatePreview();
      setTimeout(function () {
        if (V.decorateChecklistFields) V.decorateChecklistFields();
      }, 15);

      if (typeof toast === 'function') {
        toast(['새 필드 그룹이 생성되었습니다: ', 'Section created: ', 'Đã tạo nhóm trường: ', '已创建字段组: ', 'フィールドグループが作成されました: '][L] + name, 'ok');
      }
    };

    $('lv2-sm-submit').onclick = submit;
    inp.onkeydown = function (e) { if (e.key === 'Enter') submit(); if (e.key === 'Escape') close(); };
  };

  // Add Field Modal: Automatically sets the placeholder to the field name!
  V.openAddFieldModal = function (svc, targetSectionId) {
    targetSectionId = targetSectionId || 'sec_main';
    if (!V.isMasterAdmin()) return;
    var L = (typeof lang === 'number' && lang >= 0 && lang <= 4) ? lang : 1;
    var overlay = $('lv2-field-modal');
    if (!overlay) {
      overlay = document.createElement('div');
      overlay.id = 'lv2-field-modal';
      overlay.style.cssText = 'position:fixed;inset:0;background:rgba(15,23,42,0.6);z-index:99999;display:flex;align-items:center;justify-content:center;padding:16px;backdrop-filter:blur(3px);';
      document.body.appendChild(overlay);
    }
    overlay.style.display = 'flex';

    var modalTitle = ['＋ 필드 추가', '＋ Add Field', '＋ Thêm trường mới', '＋ 添加字段', '＋ フィールド追加'][L];
    var lblFieldName = ['필드 이름', 'Field Name', 'Tên trường', '字段名称', 'フィールド名'][L];
    var phFieldName = ['예: 가이드, 항공편, 승차지점...', 'e.g. Tour Guide, Flight Number, Pickup Spot...', 'vd: Hướng dẫn viên, Giờ bay, Điểm đón...', '例：导游、航班号、接送地点...', '例：ガイド、便名、乗車場所...'][L];
    var lblPh = ['입력 힌트 (플레이스홀더 - 필드명에 맞게 자동 입력)', 'Input Hint (Placeholder - auto-filled from field name)', 'Gợi ý nhập (Placeholder - tự động điền theo tên trường)', '输入提示（占位符 - 根据字段名自动填写）', '入力ヒント（プレースホルダー - フィールド名から自動入力）'][L];
    var phPh = ['필드명에 맞게 자동 입력...', 'Auto-filled from field name...', 'Tự động điền theo tên trường...', '根据字段名自动填写...', 'フィールド名から自動入力...'][L];
    var lblType = ['입력 유형', 'Input Type', 'Kiểu nhập', '输入类型', '入力タイプ'][L];
    var optSingle = ['한 줄 텍스트 (Input)', 'Single-line Text (Input)', 'Văn bản 1 dòng (Input)', '单行文本 (Input)', '1行テキスト (Input)'][L];
    var optMulti = ['여러 줄 텍스트 (Textarea)', 'Multi-line Text (Textarea)', 'Văn bản nhiều dòng (Textarea)', '多行文本 (Textarea)', '複数行テキスト (Textarea)'][L];
    // v3.3 요청 10번: 새 버튼도 곧바로 다중선택으로 만들 수 있다.
    var optSelect = ['다중선택 (드롭다운)', 'Multiple choice (Dropdown)', 'Nhiều lựa chọn (Dropdown)', '多选 (下拉菜单)', '複数選択（ドロップダウン）'][L];
    var lblOpts = ['선택지 (한 줄에 하나씩 — 나중에 드롭다운에서 바로 추가·수정 가능)', 'Choices (one per line — you can also add/edit them later right in the dropdown)', 'Lựa chọn (mỗi dòng một mục — có thể sửa sau ngay trong dropdown)', '选项（每行一个 — 之后也可在下拉菜单中直接增改）', '選択肢（1行に1つ — 後からドロップダウン内でも追加・編集できます）'][L];
    var phOpts = ['기사님께 전달\n계좌이체', 'Cash to Driver\nBank Transfer', 'Trả tài xế\nChuyển khoản', '交给司机\n银行转账', '手渡し\n銀行振込'][L];
    var btnCancel = ['취소', 'Cancel', 'Hủy', '取消', 'キャンセル'][L];
    var btnSubmit = ['＋ 필드 추가', '＋ Add Field', '＋ Thêm trường', '＋ 添加字段', '＋ フィールド追加'][L];

    overlay.innerHTML =
      '<div style="background:#fff;border-radius:14px;box-shadow:0 25px 50px -12px rgba(0,0,0,0.25);width:420px;max-width:92%;overflow:hidden;font-family:inherit">' +
        '<div style="background:#0f172a;color:#fff;padding:14px 18px;display:flex;align-items:center;justify-content:space-between">' +
          '<div style="font-weight:800;font-size:14px">' + modalTitle + '</div>' +
          '<button type="button" id="lv2-fm-close" style="background:none;border:none;color:#94a3b8;font-size:20px;cursor:pointer">✕</button>' +
        '</div>' +
        '<div style="padding:18px">' +
          '<div style="margin-bottom:12px">' +
            '<label style="display:block;font-size:11px;font-weight:700;color:#334155;margin-bottom:4px">' + lblFieldName + '</label>' +
            '<input id="lv2-fm-name" placeholder="' + esc(phFieldName) + '" ' +
              'style="width:100%;box-sizing:border-box;padding:9px 12px;border:1.5px solid #cbd5e1;border-radius:8px;font-size:12px;outline:none">' +
          '</div>' +
          '<div style="margin-bottom:12px">' +
            '<label style="display:block;font-size:11px;font-weight:700;color:#334155;margin-bottom:4px">' + lblPh + '</label>' +
            '<input id="lv2-fm-ph" placeholder="' + esc(phPh) + '" ' +
              'style="width:100%;box-sizing:border-box;padding:9px 12px;border:1.5px solid #cbd5e1;border-radius:8px;font-size:12px;outline:none">' +
          '</div>' +
          '<div style="margin-bottom:18px">' +
            '<label style="display:block;font-size:11px;font-weight:700;color:#334155;margin-bottom:4px">' + lblType + '</label>' +
            '<select id="lv2-fm-type" style="width:100%;box-sizing:border-box;padding:9px 12px;border:1.5px solid #cbd5e1;border-radius:8px;font-size:12px">' +
              '<option value="text">' + esc(optSingle) + '</option>' +
              '<option value="textarea">' + esc(optMulti) + '</option>' +
              '<option value="select">' + esc(optSelect) + '</option>' +
            '</select>' +
          '</div>' +
          '<div id="lv2-fm-opts-wrap" style="margin-bottom:18px;display:none">' +
            '<label style="display:block;font-size:11px;font-weight:700;color:#334155;margin-bottom:4px">' + esc(lblOpts) + '</label>' +
            '<textarea id="lv2-fm-opts" rows="4" placeholder="' + esc(phOpts) + '" ' +
              'style="width:100%;box-sizing:border-box;padding:9px 12px;border:1.5px solid #cbd5e1;border-radius:8px;font-size:12px;outline:none;font-family:inherit;line-height:1.5;resize:vertical"></textarea>' +
          '</div>' +
          '<div style="display:flex;gap:10px;justify-content:flex-end">' +
            '<button type="button" id="lv2-fm-cancel" style="padding:8px 16px;border:1px solid #cbd5e1;background:#f8fafc;color:#475569;border-radius:8px;font-size:12px;font-weight:700;cursor:pointer">' + esc(btnCancel) + '</button>' +
            '<button type="button" id="lv2-fm-submit" style="padding:8px 20px;border:none;background:#2563eb;color:#fff;font-weight:700;border-radius:8px;font-size:12px;cursor:pointer">' + esc(btnSubmit) + '</button>' +
          '</div>' +
        '</div>' +
      '</div>';

    var inpName = $('lv2-fm-name');
    var inpPh = $('lv2-fm-ph');
    var typeSel = $('lv2-fm-type');
    var optsWrap = $('lv2-fm-opts-wrap');
    typeSel.onchange = function () {
      optsWrap.style.display = typeSel.value === 'select' ? '' : 'none';
    };
    inpName.focus();

    inpName.oninput = function () {
      if (!inpPh.getAttribute('data-manual')) {
        inpPh.value = inpName.value.trim();
      }
    };
    inpPh.oninput = function () {
      inpPh.setAttribute('data-manual', '1');
    };

    var close = function () { overlay.style.display = 'none'; };
    $('lv2-fm-close').onclick = close;
    $('lv2-fm-cancel').onclick = close;
    overlay.onclick = function (e) { if (e.target === overlay) close(); };

    var submit = function () {
      var fieldName = inpName.value.trim();
      if (!fieldName) {
        inpName.focus();
        inpName.style.borderColor = '#dc2626';
        return;
      }
      var phRaw = inpPh.value.trim() || fieldName;
      var phClean = phRaw.replace(/^(e\.g\.|vd\.|vd:|ex\.|예\))\s*/i, '');
      if (!phClean) phClean = fieldName;
      var type = typeSel.value;
      var options = null;
      if (type === 'select') {
        options = ($('lv2-fm-opts').value || '').split('\n')
          .map(function (o) { return o.trim(); })
          .filter(function (o, i, arr) { return o && arr.indexOf(o) === i; });
        if (!options.length) {
          $('lv2-fm-opts').focus();
          $('lv2-fm-opts').style.borderColor = '#dc2626';
          return;
        }
      }

      var id = 'cstm_' + Date.now();
      var custom = V.getSvcFieldCustom(svc);
      custom.added = custom.added || [];
      custom.added.push({
        id: id,
        sectionId: targetSectionId,
        labels: V.mlSet(null, V.curLang(), fieldName),
        placeholder: V.mlSet(null, V.curLang(), phClean),
        type: type,
        options: options
      });
      V.saveSvcFieldCustom(svc, custom);

      V.syncServiceFields(svc);
      if (typeof renderChecklist === 'function') renderChecklist();
      if (typeof updatePreview === 'function') updatePreview();
      setTimeout(function () { V.decorateChecklistFields(); }, 15);

      close();
      if (typeof toast === 'function') {
        toast(['새 필드가 추가되었습니다: ', 'Field added: ', 'Đã thêm trường: ', '已添加字段: ', 'フィールドが追加されました: '][L] + fieldName, 'ok');
      }
    };

    $('lv2-fm-submit').onclick = submit;
    inpName.onkeydown = function (e) { if (e.key === 'Enter') submit(); if (e.key === 'Escape') close(); };
    inpPh.onkeydown = function (e) { if (e.key === 'Enter') submit(); if (e.key === 'Escape') close(); };
  };

  // Add Contact Modal: Automatically sets the placeholder to the contact name!
  V.openAddContactModal = function () {
    if (!V.isMasterAdmin()) return;
    var L = (typeof lang === 'number' && lang >= 0 && lang <= 4) ? lang : 1;
    var svc = (typeof curSvc !== 'undefined') ? curSvc : 'AP';
    var overlay = $('lv2-field-modal');
    if (!overlay) {
      overlay = document.createElement('div');
      overlay.id = 'lv2-field-modal';
      overlay.style.cssText = 'position:fixed;inset:0;background:rgba(15,23,42,0.6);z-index:99999;display:flex;align-items:center;justify-content:center;padding:16px;backdrop-filter:blur(3px);';
      document.body.appendChild(overlay);
    }
    overlay.style.display = 'flex';

    var modalTitle = ['＋ 연락처 항목 추가', '＋ Add Contact Field', '＋ Thêm mục liên lạc', '＋ 添加联系方式', '＋ 連絡先項目追加'][L];
    var lblContactName = ['연락처 채널명', 'Contact Channel Name', 'Tên kênh liên lạc', '联系渠道名称', '連絡チャンネル名'][L];
    var phContactName = ['예: 텔레그램, 라인, 바이버, 이메일...', 'e.g. Telegram, Line, Viber, Email...', 'vd: Telegram, Line, Viber, Email...', '例：Telegram、Line、Viber、邮箱...', '例：Telegram、LINE、Viber、メール...'][L];
    var lblPh = ['입력 힌트 (플레이스홀더)', 'Input Hint (Placeholder)', 'Gợi ý nhập (Placeholder)', '输入提示（占位符）', '入力ヒント（プレースホルダー）'][L];
    var phPh = ['채널명에 맞게 자동 입력...', 'Auto-filled from channel name...', 'Tự động điền theo tên liên lạc...', '根据渠道名自动填写...', 'チャンネル名から自動入力...'][L];
    var btnCancel = ['취소', 'Cancel', 'Hủy', '取消', 'キャンセル'][L];
    var btnSubmit = ['＋ 연락처 추가', '＋ Add Contact', '＋ Thêm liên lạc', '＋ 添加联系方式', '＋ 連絡先追加'][L];

    overlay.innerHTML =
      '<div style="background:#fff;border-radius:14px;box-shadow:0 25px 50px -12px rgba(0,0,0,0.25);width:400px;max-width:92%;overflow:hidden;font-family:inherit">' +
        '<div style="background:#0f172a;color:#fff;padding:14px 18px;display:flex;align-items:center;justify-content:space-between">' +
          '<div style="font-weight:800;font-size:14px">' + modalTitle + '</div>' +
          '<button type="button" id="lv2-cm-close" style="background:none;border:none;color:#94a3b8;font-size:20px;cursor:pointer">✕</button>' +
        '</div>' +
        '<div style="padding:18px">' +
          '<div style="margin-bottom:12px">' +
            '<label style="display:block;font-size:11px;font-weight:700;color:#334155;margin-bottom:4px">' + lblContactName + '</label>' +
            '<input id="lv2-cm-name" placeholder="' + esc(phContactName) + '" ' +
              'style="width:100%;box-sizing:border-box;padding:9px 12px;border:1.5px solid #cbd5e1;border-radius:8px;font-size:12px;outline:none">' +
          '</div>' +
          '<div style="margin-bottom:18px">' +
            '<label style="display:block;font-size:11px;font-weight:700;color:#334155;margin-bottom:4px">' + lblPh + '</label>' +
            '<input id="lv2-cm-ph" placeholder="' + esc(phPh) + '" ' +
              'style="width:100%;box-sizing:border-box;padding:9px 12px;border:1.5px solid #cbd5e1;border-radius:8px;font-size:12px;outline:none">' +
          '</div>' +
          '<div style="display:flex;gap:10px;justify-content:flex-end">' +
            '<button type="button" id="lv2-cm-cancel-btn" style="padding:8px 16px;border:1px solid #cbd5e1;background:#f8fafc;color:#475569;border-radius:8px;font-size:12px;font-weight:700;cursor:pointer">' + esc(btnCancel) + '</button>' +
            '<button type="button" id="lv2-cm-submit-btn" style="padding:8px 20px;border:none;background:#0d9488;color:#fff;font-weight:700;border-radius:8px;font-size:12px;cursor:pointer">' + esc(btnSubmit) + '</button>' +
          '</div>' +
        '</div>' +
      '</div>';

    var inpName = $('lv2-cm-name');
    var inpPh = $('lv2-cm-ph');
    inpName.focus();

    inpName.oninput = function () {
      if (!inpPh.getAttribute('data-manual')) {
        inpPh.value = inpName.value.trim();
      }
    };
    inpPh.oninput = function () {
      inpPh.setAttribute('data-manual', '1');
    };

    var close = function () { overlay.style.display = 'none'; };
    $('lv2-cm-close').onclick = close;
    $('lv2-cm-cancel-btn').onclick = close;
    overlay.onclick = function (e) { if (e.target === overlay) close(); };

    var submit = function () {
      var contactName = inpName.value.trim();
      if (!contactName) {
        inpName.focus();
        inpName.style.borderColor = '#dc2626';
        return;
      }
      var phRaw = inpPh.value.trim() || contactName;
      var phClean = phRaw.replace(/^(e\.g\.|vd\.|vd:|ex\.|예\))\s*/i, '');
      if (!phClean) phClean = contactName;

      var id = 'cstm_cnt_' + Date.now();
      var custom = V.getSvcFieldCustom(svc);
      custom.added = custom.added || [];
      custom.added.push({
        id: id,
        sectionId: 'contact',
        labels: V.mlSet(null, V.curLang(), contactName),
        placeholder: V.mlSet(null, V.curLang(), phClean),
        type: 'text'
      });
      V.saveSvcFieldCustom(svc, custom);

      V.syncServiceFields(svc);
      if (typeof renderChecklist === 'function') renderChecklist();
      if (typeof updatePreview === 'function') updatePreview();
      setTimeout(function () { V.decorateChecklistFields(); }, 15);

      close();
      if (typeof toast === 'function') {
        toast(['연락처 항목이 추가되었습니다: ', 'Contact field added: ', 'Đã thêm liên lạc: ', '已添加联系方式: ', '連絡先が追加されました: '][L] + contactName, 'ok');
      }
    };

    $('lv2-cm-submit-btn').onclick = submit;
    inpName.onkeydown = function (e) { if (e.key === 'Enter') submit(); if (e.key === 'Escape') close(); };
    inpPh.onkeydown = function (e) { if (e.key === 'Enter') submit(); if (e.key === 'Escape') close(); };
  };

  V.resetSvcFields = function (svc) {
    if (!V.isMasterAdmin()) return;
    var L = (typeof lang === 'number' && lang >= 0 && lang <= 4) ? lang : 1;
    V.showConfirmModal({
      icon: '↺',
      title: ['기본 설정으로 초기화하시겠습니까?', 'Reset to default fields?', 'Khôi phục mặc định?', '恢复为默认字段？', '初期設定に戻しますか？'][L],
      message: ['이 서비스의 모든 필드를 원래 기본 목록으로 되돌리시겠습니까?', 'Reset all fields for this service back to the original default list?', 'Khôi phục tất cả trường của dịch vụ này về danh sách mặc định ban đầu?', '将此服务的所有字段重置回最初的默认列表？', 'このサービスのすべてのフィールドを初期のデフォルトリストに戻しますか？'][L],
      confirmText: ['초기화', 'Reset', 'Khôi phục', '重置', '初期化'][L],
      confirmColor: '#2563eb',
      cancelText: ['취소', 'Cancel', 'Hủy', '取消', 'キャンセル'][L],
      onConfirm: function () {
        V.saveSvcFieldCustom(svc, { labels: {}, hidden: [], added: [], sections: [], hiddenSections: [] });
        V.syncServiceFields(svc);
        if (typeof renderChecklist === 'function') {
          renderChecklist();
        }
        if (typeof updatePreview === 'function') {
          updatePreview();
        }
        setTimeout(function () {
          V.decorateChecklistFields();
        }, 15);
        if (typeof toast === 'function') {
          toast(['기본 필드로 복원되었습니다', 'Reset to default fields', 'Đã khôi phục các trường mặc định', '已恢复默认字段', 'デフォルトフィールドに復元されました'][L], 'ok');
        }
      }
    });
  };

  // Built-in defaults, mirrored from index.html's own MESSENGER_APPS/MESSENGER_APP_ORDER
  // and PAY_PLATFORMS/PAY_PLATFORM_LABELS (those are local to v1's render function, not
  // reachable from here) — used only to seed V.getEditList() the first time, so behavior
  // is unchanged until an admin actually customizes either list.
  var DEFAULT_MESSENGER_ORDER = ['whatsapp', 'kakao', 'wechat', 'zalo'];
  var DEFAULT_MESSENGER_LABELS = {
    whatsapp: ['왓츠앱', 'WhatsApp', 'WhatsApp', 'WhatsApp', 'WhatsApp'],
    kakao: ['카톡', 'Kakao', 'Kakao', 'Kakao', 'Kakao'],
    wechat: ['위챗', 'WeChat', 'WeChat', '微信', 'WeChat'],
    zalo: ['잘로', 'Zalo', 'Zalo', 'Zalo', 'Zalo']
  };
  var DEFAULT_PAYSTATUS_ORDER = ['결제완료', '결제확인중', '결제대기'];
  var DEFAULT_PAYSTATUS_LABELS = {
    '결제완료': ['결제완료', 'Paid', 'Đã TT', '已付款', '支払済'],
    '결제확인중': ['결제확인중', 'Verifying', 'Đang XN', '确认中', '確認中'],
    '결제대기': ['결제대기', 'Pending', 'Chờ TT', '待付款', '支払待ち']
  };
  // Mirrored from index.html's own DTAGS/TAG_LABELS (Assigned Driver's contact-app tag
  // prefix picker). Unlike messenger/payStatus, the KEY here is not an opaque internal
  // id — it's the literal prefix text glued directly onto the driver number at entry
  // time (e.g. "Z-" + "1234" -> "Z-1234"), which is why it keeps the blank '' entry as
  // a protected (unrenameable/undeletable) first option — that's the existing "no tag"
  // default behavior for a brand-new booking.
  var DEFAULT_DRIVERTAG_ORDER = ['', 'Z-', 'W-', 'G-', 'K-', 'L-', 'KL-', 'O-'];
  var DEFAULT_DRIVERTAG_LABELS = {
    '': ['──태그──', '──Tag──', '──Thẻ──', '──标签──', '──タグ──'],
    'Z-': ['잘로 Z-', 'Zalo Z-', 'Zalo Z-', 'Zalo Z-', 'Zalo Z-'],
    'W-': ['왓츠앱 W-', 'WhatsApp W-', 'WhatsApp W-', 'WhatsApp W-', 'WhatsApp W-'],
    'G-': ['구글챗 G-', 'Google Chat G-', 'Google Chat G-', 'Google Chat G-', 'Google Chat G-'],
    'K-': ['카톡 K-', 'KakaoTalk K-', 'KakaoTalk K-', 'KakaoTalk K-', 'KakaoTalk K-'],
    'L-': ['라인 L-', 'Line L-', 'Line L-', 'Line L-', 'Line L-'],
    'KL-': ['클룩 KL-', 'Klook KL-', 'Klook KL-', 'Klook KL-', 'Klook KL-'],
    'O-': ['기타 O-', 'Other O-', 'Khác O-', '其他 O-', 'その他 O-']
  };
  var DEFAULT_CALPLATFORM_ORDER = [
    '', '스스S', '스스T', '스스R', '페북', '시드톡', '번개톡', '에이톡',
    '채널1', '채널2', '채널3', '채널4', '채널5', '채널6', '라인', '인스타', '기타'
  ];
  var DEFAULT_CALPLATFORM_LABELS = {
    '': ['── 예약플랫폼 ──', '── Booking Platform ──', '── Nền tảng đặt chỗ ──', '── 预订平台 ──', '── 予約プラットフォーム ──'],
    '스스S': ['스스S', '스스S', '스스S', '스스S', '스스S'],
    '스스T': ['스스T', '스스T', '스스T', '스스T', '스스T'],
    '스스R': ['스스R', '스스R', '스스R', '스스R', '스스R'],
    '페북': ['페북', 'Facebook', 'Facebook', 'Facebook', 'Facebook'],
    '시드톡': ['시드톡', '시드톡', '시드톡', '시드톡', '시드톡'],
    '번개톡': ['번개톡', '번개톡', '번개톡', '번개톡', '번개톡'],
    '에이톡': ['에이톡', '에이톡', '에이톡', '에이톡', '에이톡'],
    '채널1': ['채널1', 'Channel 1', 'Kênh 1', '渠道1', 'チャンネル1'],
    '채널2': ['채널2', 'Channel 2', 'Kênh 2', '渠道2', 'チャンネル2'],
    '채널3': ['채널3', 'Channel 3', 'Kênh 3', '渠道3', 'チャンネル3'],
    '채널4': ['채널4', 'Channel 4', 'Kênh 4', '渠道4', 'チャンネル4'],
    '채널5': ['채널5', 'Channel 5', 'Kênh 5', '渠道5', 'チャンネル5'],
    '채널6': ['채널6', 'Channel 6', 'Kênh 6', '渠道6', 'チャンネル6'],
    '라인': ['라인', 'LINE', 'LINE', 'LINE', 'LINE'],
    '인스타': ['인스타', 'Instagram', 'Instagram', 'Instagram', 'Instagram'],
    '기타': ['기타', 'Other', 'Khác', '其他', 'その他']
  };

  // ── v3.2 (2026-09-27 요청) ────────────────────────────────────────────────
  //  "Booking Platform 처럼 (+ / − / edit / save) 버튼이 있어서 관리자가 자유롭게 바꿀 수
  //   있어야 하는데 일부 드롭다운은 버튼 자체가 없다" — 결제방식 / 손님결제 플랫폼 /
  //   지불방식 / 예약대행방식 네 개를 같은 편집 프레임워크(CDD)에 연결한다.
  //  아래 기본값은 index.html 의 PAYMENT_OPTS · PAY_PLATFORMS · PAY_LOCAL_METHOD ·
  //  PAY_AGENCY_METHOD 를 그대로 옮긴 것이다(그쪽은 렌더 함수 지역변수라 여기서 못 읽는다).
  //  관리자가 실제로 손대기 전까지는 동작이 완전히 같다.
  // English: wire the remaining payment dropdowns into the same editable framework.
  var DEFAULT_PAYMENT_ORDER = [
    '결제1) 전액사전결제',
    '결제2) 예약금+현지금',
    '결제3) 예약금+현지금 (부킹피포함)',
    '결제4) 전액현지금 (부킹피 포함)'
  ];
  var DEFAULT_PAYMENT_LABELS = {
    '결제1) 전액사전결제': ['결제1) 전액사전결제 (예약대행금 포함)', 'Pay1) Full Prepay (incl. agency fee)', 'TT1) Thanh toán trước (gồm phí đại lý)', '支付1) 全额预付（含代订费）', '支払1) 全額前払（代行料込）'],
    '결제2) 예약금+현지금': ['결제2) 예약금+현지금', 'Pay2) Deposit + Local Cash', 'TT2) Đặt cọc + Tiền mặt', '支付2) 定金+现金', '支払2) 予約金+現金'],
    '결제3) 예약금+현지금 (부킹피포함)': ['결제3) 예약금+현지금 (부킹피포함)', 'Pay3) Deposit + Local (incl. fee)', 'TT3) Đặt cọc + Tiền mặt (phí đặt)', '支付3) 定金+现金(含预订费)', '支払3) 予約金+現金(予約料込)'],
    '결제4) 전액현지금 (부킹피 포함)': ['결제4) 전액현지금 (부킹피 포함)', 'Pay4) Local Cash only (incl. fee)', 'TT4) Tiền mặt (phí đặt chỗ)', '支付4) 全额现金(含预订费)', '支払4) 現金のみ(予約料込)']
  };
  var DEFAULT_PAYPLATFORM_ORDER = ['네이버 결제금', '베트남 계좌이체', '기타'];
  var DEFAULT_PAYPLATFORM_LABELS = {
    '네이버 결제금': ['네이버 결제금', 'Naver Pay', 'Naver Pay', 'Naver支付', 'Naver支払'],
    '베트남 계좌이체': ['베트남 계좌이체', 'Vietnam Bank Transfer', 'Chuyển khoản VN', '越南银行转账', 'ベトナム口座振込'],
    '기타': ['기타', 'Other', 'Khác', '其他', 'その他']
  };
  var DEFAULT_LOCALMETHOD_ORDER = ['', '기사님께 전달', '계좌이체'];
  var DEFAULT_LOCALMETHOD_LABELS = {
    '': ['── 지불방식 ──', '── Payment Method ──', '── Phương thức thanh toán ──', '── 支付方式 ──', '── 支払方法 ──'],
    '기사님께 전달': ['기사님께 전달', 'Cash to Driver', 'Trả tài xế', '交给司机', '手渡し'],
    '계좌이체': ['계좌이체', 'Bank Transfer', 'Chuyển khoản', '银行转账', '銀行振込']
  };
  var DEFAULT_AGENCYMETHOD_ORDER = ['', '클룩결제', '기타플랫폼', '카드결제', '계좌이체', '기타'];
  var DEFAULT_AGENCYMETHOD_LABELS = {
    '': ['── 예약대행방식 ──', '── Agency Payment Method ──', '── Phương thức đại lý ──', '── 代订方式 ──', '── 予約代行方式 ──'],
    '클룩결제': ['클룩결제', 'Klook Payment', 'Thanh toán Klook', 'Klook支付', 'Klook決済'],
    '기타플랫폼': ['기타플랫폼', 'Other Platform', 'Nền tảng khác', '其他平台', 'その他PF'],
    '카드결제': ['카드결제', 'Card Payment', 'Thẻ', '刷卡', 'カード決済'],
    '계좌이체': ['계좌이체', 'Bank Transfer', 'Chuyển khoản', '银行转账', '銀行振込'],
    '기타': ['기타', 'Other', 'Khác', '其他', 'その他']
  };

  // ═════════════════════════════════════════════════════════════════════════
  //  Custom in-dropdown editable picker — replaces a native <select> visually
  //  with a small trigger button + floating panel, so (edit)/(−)/(+) controls
  //  live INSIDE the dropdown's own popup (as option rows), not as separate
  //  buttons sitting beside it. The native <select> stays in the DOM (hidden)
  //  as the source of truth, so every existing onchange="..." handler on it
  //  keeps firing exactly as before — the panel just sets its value and
  //  dispatches a real 'change' event instead of replacing that logic.
  // ═════════════════════════════════════════════════════════════════════════
  V.CDD_STATE = {}; // selectId -> { open, editingKey, confirmDelKey, opts }
  V.decorateCustomDropdown = function (opts) {
    var sel = $(opts.selectId);
    if (!sel) return;
    sel.style.display = 'none';

    var st = V.CDD_STATE[opts.selectId] = V.CDD_STATE[opts.selectId] || { open: false, editingKey: null, confirmDelKey: null };
    st.opts = opts;

    var list = V.getEditList(opts.listKey, opts.defaultOrder, opts.defaultLabels);
    var L = opts.L;
    // 18.11.26 (14): 여러 날짜 묶음에서는 Day 마다 서비스(그룹 목록)가 다르다 — 다른 그룹 목록에서 고른 값
    // (예: 관리자가 만든 결제방식)이 이 목록에 없다고 첫 항목으로 바꿔 버리면 금액까지 지워진다. 그 값은 그대로 둔다.
    try {
      var _keepV = sel.value;
      if (_keepV && list.order.indexOf(_keepV) === -1 && V.mdbActive && V.mdbActive()) {
        var _base = String(opts.listKey || '').split(':')[0], _lbl = null;
        Object.keys(V.editLists || {}).forEach(function (k) {
          var l2 = V.editLists[k];
          if (!_lbl && (k === _base || k.indexOf(_base + ':') === 0) && l2 && l2.labels && l2.labels[_keepV]) _lbl = l2.labels[_keepV];
        });
        if (!_lbl && opts.defaultLabels && opts.defaultLabels[_keepV]) _lbl = opts.defaultLabels[_keepV];
        var _labels = {}; Object.keys(list.labels || {}).forEach(function (k) { _labels[k] = list.labels[k]; });
        _labels[_keepV] = _lbl || [_keepV, _keepV, _keepV, _keepV, _keepV];
        list = { order: list.order.concat([_keepV]), labels: _labels };
      }
    } catch (e) {}
    // Keep the hidden native <select>'s own <option> elements in sync with the edit
    // list. A native select silently ignores sel.value = "..." for any value that
    // doesn't match one of its actual <option> elements — without this, picking a
    // newly-added custom option (or one added by a different, since-switched group)
    // would look selected in our panel/trigger but leave the real underlying value
    // (what getChecklistText()/_updateDriverNick() etc. actually read) unchanged.
    // v3.2: 옵션 목록을 다시 그리는 과정에서 select 의 실효값이 조용히 바뀔 수 있다
    // (없어진 값 → 브라우저가 첫 옵션으로 자동 선택). 그 경우에도 onchange 를 한 번 돌려야
    // 값에 연동된 화면(손님결제 플랫폼 라벨, 결제 행 표시 등)이 같이 갱신된다.
    var valueBeforeSync = sel.value;
    var optsHtml = list.order.map(function (k) {
      var lbl = (V.lt(list.labels[k], L) || k);
      return '<option value="' + esc(k) + '">' + esc(lbl) + '</option>';
    }).join('');
    if (sel.innerHTML !== optsHtml) {
      var prevVal = sel.value;
      sel.innerHTML = optsHtml;
      if (list.order.indexOf(prevVal) !== -1) sel.value = prevVal;
    }
    var curVal = list.order.indexOf(sel.value) !== -1 ? sel.value : list.order[0];
    if (sel.value !== curVal) sel.value = curVal;
    if (sel.value !== valueBeforeSync) {
      // 값이 실제로 바뀌었을 때만 onchange 를 돌린다 (이름 변경/삭제로 키가 달라진 경우 등)
      try { sel.dispatchEvent(new Event('change', { bubbles: true })); } catch (e) {}
      if (typeof sel.onchange === 'function') { try { sel.onchange.call(sel, sel); } catch (e) {} }
    }
    var curLbl = (V.lt(list.labels[curVal], L) || curVal);

    var trigId = 'lv2_cdd_trig_' + opts.selectId;
    var trig = $(trigId);
    if (!trig) {
      trig = document.createElement('button');
      trig.type = 'button';
      trig.id = trigId;
      trig.className = 'lv2-cdd-trigger';
      sel.insertAdjacentElement('afterend', trig);
      trig.onclick = function (e) { e.stopPropagation(); V.toggleCustomDropdown(opts.selectId); };
    }
    // v3.3 요청 9번: 비활성으로 꺼 둔 다중선택 버튼은 아주 흐린 회색으로 보인다.
    var _svcNow = (typeof curSvc !== 'undefined') ? curSvc : null;
    var _optOn = !_svcNow || V.isOptionActive(_svcNow, opts.selectId);
    trig.className = 'lv2-cdd-trigger' + (_optOn ? '' : ' lv2-opt-off');
    trig.innerHTML = '<span class="lv2-cdd-lbl">' + esc(curLbl) + '</span><span class="lv2-cdd-arrow">▾</span>';

    var panelId = 'lv2_cdd_panel_' + opts.selectId;
    var panel = $(panelId);
    if (!panel) {
      panel = document.createElement('div');
      panel.id = panelId;
      panel.className = 'lv2-cdd-panel';
      panel.style.display = 'none';
      document.body.appendChild(panel);
    }
    // Leaving edit mode while this panel happened to be open shouldn't leave it stuck
    // open with stale (now-hidden) edit controls.
    if (!opts.isMaster && st.open) {
      st.open = false; st.editingKey = null; st.confirmDelKey = null;
      panel.style.display = 'none';
    }
    if (st.open) V.renderCustomDropdownPanel(opts.selectId);
  };
  V.toggleCustomDropdown = function (selectId) {
    var st = V.CDD_STATE[selectId];
    if (!st) return;
    // Only one panel open at a time — close any other that's currently open.
    Object.keys(V.CDD_STATE).forEach(function (id) {
      if (id !== selectId && V.CDD_STATE[id].open) {
        V.CDD_STATE[id].open = false;
        var p = $('lv2_cdd_panel_' + id);
        if (p) p.style.display = 'none';
      }
    });
    st.open = !st.open;
    st.editingKey = null;
    st.confirmDelKey = null;
    var panel = $('lv2_cdd_panel_' + selectId);
    if (!panel) return;
    if (st.open) {
      panel.style.display = 'block';
      V.renderCustomDropdownPanel(selectId);
      V.positionCustomDropdownPanel(selectId);
    } else {
      panel.style.display = 'none';
    }
  };
  V.positionCustomDropdownPanel = function (selectId) {
    var trig = $('lv2_cdd_trig_' + selectId), panel = $('lv2_cdd_panel_' + selectId);
    if (!trig || !panel) return;
    var r = trig.getBoundingClientRect();
    if (r.width === 0 && r.height === 0) return;

    var vw = window.innerWidth;
    var vh = window.innerHeight;
    var margin = 8;
    var gap = 4;

    // If the trigger scrolled completely out of viewport, hide panel
    if (r.bottom < 0 || r.top > vh) {
      panel.style.display = 'none';
      return;
    } else {
      panel.style.display = 'block';
    }

    // Horizontal positioning
    var minW = Math.max(r.width, 175);
    var left = r.left;
    if (left + minW > vw - margin) {
      left = Math.max(margin, vw - minW - margin);
    }
    if (left < margin) left = margin;

    panel.style.left = left + 'px';
    panel.style.right = 'auto';
    panel.style.minWidth = minW + 'px';
    panel.style.maxWidth = Math.max(minW, vw - margin * 2) + 'px';

    // Vertical positioning: Flip upward if space below is too tight and space above is larger
    var spaceBelow = vh - r.bottom - margin;
    var spaceAbove = r.top - margin;
    var prefMaxH = 280;

    var openUpward = (spaceBelow < 200 && spaceAbove > spaceBelow);

    if (openUpward) {
      var maxH = Math.min(prefMaxH, Math.max(100, spaceAbove - gap));
      panel.style.top = 'auto';
      panel.style.bottom = (vh - r.top + gap) + 'px';
      panel.style.maxHeight = maxH + 'px';
    } else {
      var maxH = Math.min(prefMaxH, Math.max(100, spaceBelow - gap));
      panel.style.bottom = 'auto';
      panel.style.top = (r.bottom + gap) + 'px';
      panel.style.maxHeight = maxH + 'px';
    }
  };
  V.renderCustomDropdownPanel = function (selectId) {
    var st = V.CDD_STATE[selectId];
    var panel = $('lv2_cdd_panel_' + selectId);
    if (!st || !panel) return;
    var opts = st.opts, L = opts.L;
    var sel = $(selectId);
    var list = V.getEditList(opts.listKey, opts.defaultOrder, opts.defaultLabels);
    var curVal = sel ? sel.value : list.order[0];

    if (st.confirmDelKey) {
      var delLbl = (V.lt(list.labels[st.confirmDelKey], L) || st.confirmDelKey);
      panel.innerHTML =
        '<div style="padding:12px">' +
          '<div style="font-weight:800;font-size:12.5px;margin-bottom:6px">' + esc(['이 항목을 삭제할까요?', 'Delete this option?', 'Xóa mục này?', '删除此选项？', 'この項目を削除しますか？'][L]) + '</div>' +
          '<div style="font-size:11.5px;color:#64748b;margin-bottom:12px">' + esc(delLbl) + '</div>' +
          '<div style="display:flex;gap:8px;justify-content:flex-end">' +
            '<button type="button" class="lv2-cdd-btn" onclick="event.stopPropagation();AppV2.cddDeleteCancel(\'' + selectId + '\')">' + esc(['취소', 'Cancel', 'Hủy', '取消', 'キャンセル'][L]) + '</button>' +
            '<button type="button" class="lv2-cdd-btn danger" onclick="event.stopPropagation();AppV2.cddDeleteConfirm(\'' + selectId + '\')">' + esc(['삭제', 'Delete', 'Xóa', '删除', '削除'][L]) + '</button>' +
          '</div>' +
        '</div>';
      V.positionCustomDropdownPanel(selectId);
      return;
    }

    var rows = list.order.map(function (k) {
      if (st.editingKey === k) {
        var curText = (V.lt(list.labels[k], L) || k);
        return '<div style="display:flex;gap:6px;align-items:center;padding:6px 8px;border-bottom:1px solid #eef1f5">' +
          '<input id="lv2_cdd_edit_inp" value="' + esc(curText) + '" style="flex:1;min-width:0;font-size:12px;padding:4px 6px;border:1px solid #93c5fd;border-radius:5px" ' +
            'onclick="event.stopPropagation()" onkeydown="event.stopPropagation();if(event.key===\'Enter\'){event.preventDefault();AppV2.cddEditConfirm(\'' + selectId + '\',\'' + k + '\');}if(event.key===\'Escape\')AppV2.cddEditCancel(\'' + selectId + '\');">' +
          '<span class="lv2-nav-edit-btn" onclick="event.stopPropagation();AppV2.cddEditConfirm(\'' + selectId + '\',\'' + k + '\')" title="' + esc(['저장', 'Save', 'Lưu', '保存', '保存'][L]) + '">✓</span>' +
          '<span class="lv2-custom-card-del" onclick="event.stopPropagation();AppV2.cddEditCancel(\'' + selectId + '\')" title="' + esc(['취소', 'Cancel', 'Hủy', '取消', 'キャンセル'][L]) + '" style="background:transparent"></span>' +
        '</div>';
      }
      var lbl = (V.lt(list.labels[k], L) || k);
      var on = k === curVal;
      // A protected key (e.g. driverTag's blank "no tag" placeholder) keeps the field's
      // existing default behavior intact — it's always selectable but never renamed or
      // removed, so it can't be edited away to nothing.
      var isProtected = opts.protectedKeys && opts.protectedKeys.indexOf(k) !== -1;
      return '<div class="' + (on ? 'lv2-cdd-selected' : '') + '" style="display:flex;align-items:center;gap:4px;padding:3px 6px;border-bottom:1px solid #eef1f5;' + (on ? 'background:#eff6ff' : '') + '">' +
        '<span onclick="event.stopPropagation();AppV2.cddSelectOption(\'' + selectId + '\',\'' + k + '\')" style="flex:1;min-width:0;padding:6px 4px;cursor:pointer;font-size:12px;' + (on ? 'font-weight:700;color:#1d4ed8' : 'color:#0f172a') + '">' + esc(lbl) + '</span>' +
        (opts.isMaster && !isProtected ?
          '<span class="lv2-nav-edit-btn" onclick="event.stopPropagation();AppV2.cddEditStart(\'' + selectId + '\',\'' + k + '\')" title="' + esc(['이름 수정', 'Edit', 'Sửa', '编辑', '編集'][L]) + '">✎</span>' +
          '<span class="lv2-custom-card-del" onclick="event.stopPropagation();AppV2.cddDeleteStart(\'' + selectId + '\',\'' + k + '\')" title="' + esc(['삭제', 'Delete', 'Xóa', '删除', '削除'][L]) + '"></span>'
          : '') +
      '</div>';
    }).join('');

    // v3.3 요청 9번: 이 버튼 자체를 켜고 끄는 행 (관리자 편집 모드에서만 보인다)
    var svcNow = (typeof curSvc !== 'undefined') ? curSvc : null;
    var optOn = !svcNow || V.isOptionActive(svcNow, selectId);
    var stateRow = !opts.isMaster ? '' :
      '<div style="display:flex;align-items:center;gap:6px;padding:6px 8px;border-bottom:1px solid #e2e8f0;background:#f8fafc">' +
        '<span style="flex:1;min-width:0;font-size:10.5px;font-weight:800;color:' + (optOn ? '#15803d' : '#94a3b8') + '">' +
          esc(optOn ? ['● 활성', '● Active', '● Đang bật', '● 启用', '● 有効'][L]
                    : ['○ 비활성', '○ Inactive', '○ Đang tắt', '○ 停用', '○ 無効'][L]) + '</span>' +
        '<button type="button" class="lv2-cdd-btn" onclick="event.stopPropagation();AppV2.toggleOptionActive(\'' + selectId + '\')">' +
          esc(optOn ? ['끄기', 'Turn off', 'Tắt', '停用', 'オフ'][L] : ['켜기', 'Turn on', 'Bật', '启用', 'オン'][L]) + '</button>' +
      '</div>';

    var addRow = !opts.isMaster ? '' :
      '<div style="display:flex;gap:6px;align-items:center;padding:7px 8px">' +
        '<input id="lv2_cdd_add_inp" placeholder="' + esc(['새 항목', 'New option', 'Mục mới', '新选项', '新規項目'][L]) + '" style="flex:1;min-width:0;font-size:12px;padding:4px 6px;border:1px solid #cbd5e1;border-radius:5px" ' +
          'onclick="event.stopPropagation()" onkeydown="event.stopPropagation();if(event.key===\'Enter\'){event.preventDefault();AppV2.cddAddConfirm(\'' + selectId + '\');}">' +
        '<button type="button" class="lv2-opt-add-btn" onclick="event.stopPropagation();AppV2.cddAddConfirm(\'' + selectId + '\')" title="' + esc(['추가', 'Add', 'Thêm', '添加', '追加'][L]) + '">+</button>' +
      '</div>';

    panel.innerHTML = stateRow + rows + addRow;
    V.positionCustomDropdownPanel(selectId);
    var selRow = panel.querySelector('.lv2-cdd-selected');
    if (selRow && !st.editingKey && !st.confirmDelKey) {
      try { selRow.scrollIntoView({ block: 'nearest' }); } catch (e) {}
    }
  };
  V.cddSelectOption = function (selectId, key) {
    var sel = $(selectId);
    if (!sel) return;
    sel.value = key;
    try { sel.dispatchEvent(new Event('change', { bubbles: true })); } catch (e) {}
    if (typeof sel.onchange === 'function') {
      try { sel.onchange.call(sel, sel); } catch (e) {}
    }
    if (selectId === 'f_driverTag' && typeof window.setDriverTag === 'function') {
      try { window.setDriverTag(key); } catch (e) {}
    }
    if (selectId === 'f_calPlatform' && typeof window.onCalPlatformChange === 'function') {
      try { window.onCalPlatformChange(sel); } catch (e) {}
    }
    V.toggleCustomDropdown(selectId);
    var st = V.CDD_STATE[selectId];
    if (st) V.decorateCustomDropdown(st.opts);
  };
  V.cddEditStart = function (selectId, key) {
    var st = V.CDD_STATE[selectId]; if (!st) return;
    if (st.opts.protectedKeys && st.opts.protectedKeys.indexOf(key) !== -1) return;
    st.editingKey = key;
    V.renderCustomDropdownPanel(selectId);
    setTimeout(function () { var i = $('lv2_cdd_edit_inp'); if (i) { i.focus(); i.select(); } }, 0);
  };
  V.cddEditCancel = function (selectId) {
    var st = V.CDD_STATE[selectId]; if (!st) return;
    st.editingKey = null;
    V.renderCustomDropdownPanel(selectId);
  };
  V.cddEditConfirm = function (selectId, key) {
    var st = V.CDD_STATE[selectId]; if (!st) return;
    var opts = st.opts;
    var inp = $('lv2_cdd_edit_inp');
    var v = (inp ? inp.value : '').trim();
    if (!v) return;
    var list = V.getEditList(opts.listKey, opts.defaultOrder, opts.defaultLabels);
    if (opts.useValueAsKey && key !== v) {
      var idx = list.order.indexOf(key);
      if (idx !== -1) list.order[idx] = v;
      var prevLbl = list.labels[key];
      delete list.labels[key];
      list.labels[v] = V.mlSet(prevLbl, V.curLang(), v);
      var sel = $(selectId);
      if (sel && sel.value === key) {
        sel.value = v;
        try { sel.dispatchEvent(new Event('change', { bubbles: true })); } catch (e) {}
        if (typeof sel.onchange === 'function') { try { sel.onchange.call(sel, sel); } catch (e) {} }
        if (selectId === 'f_driverTag' && typeof window.setDriverTag === 'function') { try { window.setDriverTag(v); } catch (e) {} }
        if (selectId === 'f_calPlatform' && typeof window.onCalPlatformChange === 'function') { try { window.onCalPlatformChange(sel); } catch (e) {} }
      }
    } else {
      list.labels[key] = V.mlSet(list.labels[key], V.curLang(), v);
    }
    V.editLists[opts.listKey] = list;
    V.saveEditLists();
    st.editingKey = null;
    V.decorateCustomDropdown(opts);
    V.renderCustomDropdownPanel(selectId);
  };
  V.cddDeleteStart = function (selectId, key) {
    var st = V.CDD_STATE[selectId]; if (!st) return;
    if (st.opts.protectedKeys && st.opts.protectedKeys.indexOf(key) !== -1) return;
    var list = V.getEditList(st.opts.listKey, st.opts.defaultOrder, st.opts.defaultLabels);
    var L = st.opts.L;
    if (list.order.length <= 1) {
      if (typeof toast === 'function') toast(['최소 1개 항목은 남아있어야 합니다', 'At least one option must remain', 'Phải còn ít nhất 1 mục', '至少保留 1 项', '少なくとも1つは残す必要があります'][L], 'warn');
      return;
    }
    st.confirmDelKey = key;
    V.renderCustomDropdownPanel(selectId);
  };
  V.cddDeleteCancel = function (selectId) {
    var st = V.CDD_STATE[selectId]; if (!st) return;
    st.confirmDelKey = null;
    V.renderCustomDropdownPanel(selectId);
  };
  V.cddDeleteConfirm = function (selectId) {
    var st = V.CDD_STATE[selectId]; if (!st || !st.confirmDelKey) return;
    var key = st.confirmDelKey;
    var opts = st.opts;
    var list = V.getEditList(opts.listKey, opts.defaultOrder, opts.defaultLabels);
    list.order = list.order.filter(function (k) { return k !== key; });
    delete list.labels[key];
    V.editLists[opts.listKey] = list;
    V.saveEditLists();
    st.confirmDelKey = null;
    var sel = $(selectId);
    if (sel && sel.value === key) {
      sel.value = list.order[0] || '';
      try { sel.dispatchEvent(new Event('change', { bubbles: true })); } catch (e) {}
      if (typeof sel.onchange === 'function') { try { sel.onchange.call(sel, sel); } catch (e) {} }
      if (selectId === 'f_driverTag' && typeof window.setDriverTag === 'function') { try { window.setDriverTag(sel.value); } catch (e) {} }
      if (selectId === 'f_calPlatform' && typeof window.onCalPlatformChange === 'function') { try { window.onCalPlatformChange(sel); } catch (e) {} }
    }
    V.decorateCustomDropdown(opts);
    V.renderCustomDropdownPanel(selectId);
  };
  V.cddAddConfirm = function (selectId) {
    var st = V.CDD_STATE[selectId]; if (!st) return;
    var opts = st.opts;
    var inp = $('lv2_cdd_add_inp');
    var v = (inp ? inp.value : '').trim();
    if (!v) return;
    var list = V.getEditList(opts.listKey, opts.defaultOrder, opts.defaultLabels);
    var key = opts.useValueAsKey ? v : ('custom_' + Date.now().toString(36));
    if (list.order.indexOf(key) === -1) {
      list.order.push(key);
    }
    list.labels[key] = V.mlSet(null, V.curLang(), v);
    V.editLists[opts.listKey] = list;
    V.saveEditLists();
    V.decorateCustomDropdown(opts);
    V.renderCustomDropdownPanel(selectId);
  };
  document.addEventListener('click', function (e) {
    Object.keys(V.CDD_STATE).forEach(function (id) {
      var st = V.CDD_STATE[id];
      if (!st.open) return;
      var panel = $('lv2_cdd_panel_' + id), trig = $('lv2_cdd_trig_' + id);
      if (panel && !panel.contains(e.target) && trig && !trig.contains(e.target)) {
        st.open = false;
        st.editingKey = null;
        st.confirmDelKey = null;
        panel.style.display = 'none';
      }
    });
  });
  window.addEventListener('resize', function () {
    Object.keys(V.CDD_STATE || {}).forEach(function (id) {
      if (V.CDD_STATE[id] && V.CDD_STATE[id].open) {
        V.positionCustomDropdownPanel(id);
      }
    });
  });
  window.addEventListener('scroll', function () {
    Object.keys(V.CDD_STATE || {}).forEach(function (id) {
      if (V.CDD_STATE[id] && V.CDD_STATE[id].open) {
        V.positionCustomDropdownPanel(id);
      }
    });
  }, true);
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') {
      Object.keys(V.CDD_STATE || {}).forEach(function (id) {
        var st = V.CDD_STATE[id];
        if (st && st.open) {
          st.open = false;
          st.editingKey = null;
          st.confirmDelKey = null;
          var panel = $('lv2_cdd_panel_' + id);
          if (panel) panel.style.display = 'none';
        }
      });
    }
  });

  // English: listKey is scoped per sidebar NAV group ('messenger:<groupId>') so that
  // adding/renaming/removing an option while editing e.g. Airport never touches Taxi's,
  // Car Tour's, or Schedule Tour's own copy of the same dropdown — each group's edit
  // toggle only ever affects that group's own data, same rule as everything else gated
  // by V.canEditSvc(). A group that hasn't been customized yet seeds from whatever the
  // old single global list held (back when this wasn't per-group) so no admin's prior
  // customization is silently lost — falling back to the hardcoded defaults only if
  // neither exists yet.
  V.scopedEditList = function (baseKey, svc, defaultOrder, defaultLabels) {
    var groupId = V.resolveNavGroupId(svc) || 'default';
    var scopedKey = baseKey + ':' + groupId;
    if (V.editLists[scopedKey]) return { key: scopedKey, order: defaultOrder, labels: defaultLabels };
    var legacy = V.editLists[baseKey]; // pre-per-group data, used only to seed this group once
    return {
      key: scopedKey,
      order: (legacy && legacy.order && legacy.order.length) ? legacy.order : defaultOrder,
      labels: (legacy && legacy.labels) ? legacy.labels : defaultLabels
    };
  };
  // English: Used by index.html's getChecklistText() to look up a custom label for the
  // currently-selected service's own scoped list first (falling back to the legacy
  // pre-per-group global list, then null so the caller's own built-in fallback applies)
  // — mirrors the read side of the same per-group scoping used above.
  V.getScopedEditLabel = function (baseKey, svc, optKey, lang) {
    if (!optKey) return null;
    var glob = V.editLists && V.editLists[baseKey + ':all'];
    if (glob && glob.labels && glob.labels[optKey]) return V.lt(glob.labels[optKey], lang) || null;
    var groupId = (V.resolveNavGroupId ? V.resolveNavGroupId(svc) : null) || 'default';
    var scoped = V.editLists && V.editLists[baseKey + ':' + groupId];
    if (scoped && scoped.labels && scoped.labels[optKey]) return V.lt(scoped.labels[optKey], lang) || null;
    var legacy = V.editLists && V.editLists[baseKey];
    if (legacy && legacy.labels && legacy.labels[optKey]) return V.lt(legacy.labels[optKey], lang) || null;
    return null;
  };
  /**
   * 18.11.26 (12): 예약 플랫폼 · 메신저는 상단 박스에 "한 번만" 입력 — 서비스(그룹)마다 목록이 다르면
   * Day 를 옮길 때 값이 사라진다. 그래서 하나의 공통 목록(baseKey:all)을 쓰고, 처음에는 그룹별로
   * 관리자가 만들어 둔 목록을 모두 합쳐서 시작한다.
   */
  V.globalEditList = function (baseKey, defaultOrder, defaultLabels) {
    var key = baseKey + ':all';
    if (V.editLists[key]) return { key: key, order: defaultOrder, labels: defaultLabels };
    var order = [], labels = {};
    var add = function (lst) {
      if (!lst || !lst.order) return;
      lst.order.forEach(function (k) {
        if (order.indexOf(k) === -1) { order.push(k); labels[k] = (lst.labels && lst.labels[k]) || defaultLabels[k] || [k, k, k, k, k]; }
      });
    };
    Object.keys(V.editLists).forEach(function (k) { if (k.indexOf(baseKey + ':') === 0) add(V.editLists[k]); });
    add(V.editLists[baseKey]);
    add({ order: defaultOrder, labels: defaultLabels });
    if (order.indexOf('') > 0) { order.splice(order.indexOf(''), 1); order.unshift(''); }
    return { key: key, order: order, labels: labels };
  };
  V.decorateMessengerField = function (svc, isMaster, L) {
    var seeded = V.globalEditList('messenger', DEFAULT_MESSENGER_ORDER, DEFAULT_MESSENGER_LABELS);
    V.decorateCustomDropdown({
      selectId: 'f_messengerType',
      listKey: seeded.key, defaultOrder: seeded.order, defaultLabels: seeded.labels,
      isMaster: isMaster, L: L
    });
  };
  V.decoratePayStatusField = function (svc, isMaster, L) {
    var seeded = V.scopedEditList('payStatus', svc, DEFAULT_PAYSTATUS_ORDER, DEFAULT_PAYSTATUS_LABELS);
    V.decorateCustomDropdown({
      selectId: 'f_payStatus',
      listKey: seeded.key, defaultOrder: seeded.order, defaultLabels: seeded.labels,
      isMaster: isMaster, L: L
    });
  };
  V.decorateDriverTagField = function (svc, isMaster, L) {
    var seeded = V.scopedEditList('driverTag', svc, DEFAULT_DRIVERTAG_ORDER, DEFAULT_DRIVERTAG_LABELS);
    V.decorateCustomDropdown({
      selectId: 'f_driverTag',
      listKey: seeded.key, defaultOrder: seeded.order, defaultLabels: seeded.labels,
      isMaster: isMaster, L: L,
      protectedKeys: [''],
      useValueAsKey: true
    });
  };
  V.decorateCalPlatformField = function (svc, isMaster, L) {
    var seeded = V.globalEditList('calPlatform', DEFAULT_CALPLATFORM_ORDER, DEFAULT_CALPLATFORM_LABELS);
    V.decorateCustomDropdown({
      selectId: 'f_calPlatform',
      listKey: seeded.key, defaultOrder: seeded.order, defaultLabels: seeded.labels,
      isMaster: isMaster, L: L,
      protectedKeys: [''],
      useValueAsKey: true
    });
  };

  V.decoratePaymentField = function (svc, isMaster, L) {
    // 결제방식: 값(key)이 화면 로직(어떤 결제 행을 보여줄지)을 결정하므로 값은 그대로 두고
    // 라벨만 바꾸게 한다. 새로 추가한 항목은 index.html 의 onPaymentChange() 가
    // "알 수 없는 결제방식 = 모든 결제 행 표시"로 처리한다.
    var seeded = V.scopedEditList('payment', svc, DEFAULT_PAYMENT_ORDER, DEFAULT_PAYMENT_LABELS);
    V.decorateCustomDropdown({
      selectId: 'f_payment',
      listKey: seeded.key, defaultOrder: seeded.order, defaultLabels: seeded.labels,
      isMaster: isMaster, L: L
    });
  };
  V.decoratePayPlatformField = function (svc, isMaster, L) {
    // 손님결제 플랫폼: 선택값이 그대로 텍스트 출력("N." 줄)의 이름으로 쓰이므로
    // 입력한 문자열을 키로 쓴다(useValueAsKey) — 새 플랫폼을 추가하면 그 이름이 그대로 출력된다.
    var seeded = V.scopedEditList('payPlatform', svc, DEFAULT_PAYPLATFORM_ORDER, DEFAULT_PAYPLATFORM_LABELS);
    V.decorateCustomDropdown({
      selectId: 'f_payPlatform',
      listKey: seeded.key, defaultOrder: seeded.order, defaultLabels: seeded.labels,
      isMaster: isMaster, L: L,
      useValueAsKey: true
    });
  };
  V.decorateLocalMethodField = function (svc, isMaster, L) {
    var seeded = V.scopedEditList('payLocalMethod', svc, DEFAULT_LOCALMETHOD_ORDER, DEFAULT_LOCALMETHOD_LABELS);
    V.decorateCustomDropdown({
      selectId: 'f_payLocalMethod',
      listKey: seeded.key, defaultOrder: seeded.order, defaultLabels: seeded.labels,
      isMaster: isMaster, L: L,
      protectedKeys: [''],
      useValueAsKey: true
    });
  };
  V.decorateAgencyMethodField = function (svc, isMaster, L) {
    var seeded = V.scopedEditList('payAgencyMethod', svc, DEFAULT_AGENCYMETHOD_ORDER, DEFAULT_AGENCYMETHOD_LABELS);
    V.decorateCustomDropdown({
      selectId: 'f_payAgencyMethod',
      listKey: seeded.key, defaultOrder: seeded.order, defaultLabels: seeded.labels,
      isMaster: isMaster, L: L,
      protectedKeys: [''],
      useValueAsKey: true
    });
  };

  // ═════════════════════════════════════════════════════════════════════════
  //  v3.3 요청 8번 — "추가하면 위/아래로 쉽게 옮길 수 있어야 한다".
  //  이전에는 관리자가 추가한 필드가 항상 그룹 맨 뒤에만 붙어서 맨 위로 올릴 수가
  //  없었다. 옮긴 결과를 필드 id 순서 배열(cfg.fieldOrder)로 저장하고, 화면·텍스트
  //  출력·붙여넣기 분석이 모두 index.html 의 _applyFieldOrder() 를 통해 같은 순서를
  //  쓴다. 순서에 없는(=나중에 추가된) 필드는 원래 자리 그대로 뒤에 남는다.
  //  English: Persisted per-service field order, with ▲▼ controls on every row.
  // ═════════════════════════════════════════════════════════════════════════
  V.sortByFieldOrder = function (svc, list, getId) {
    var ord = V.getSvcFieldCustom(svc).fieldOrder;
    if (!ord || !ord.length) return list;
    // v3.4 요청 4번: 저장된 순서에 없는 항목을 맨 뒤로 밀지 않는다 — 결제 정보처럼 한 항목이
    // 여러 행을 그리는 메타 항목이 뒤로 밀리면서 그룹 전체가 아래로 내려가던 문제를 막는다.
    var known = [], fixed = {};
    list.forEach(function (x, i) {
      if (ord.indexOf(getId(x)) !== -1) known.push(x); else fixed[i] = x;
    });
    if (!known.length) return list;
    known.sort(function (a, b) { return ord.indexOf(getId(a)) - ord.indexOf(getId(b)); });
    var out = [], k = 0;
    for (var i = 0; i < list.length; i++) {
      out.push(Object.prototype.hasOwnProperty.call(fixed, i) ? fixed[i] : known[k++]);
    }
    return out;
  };

  /** 지금 화면에 그려진 모든 필드행의 id 를 DOM 순서대로 (= 저장할 정본 순서) */
  V.currentFieldOrder = function (container) {
    var ids = [];
    Array.prototype.forEach.call(container.querySelectorAll('.cf'), function (row) {
      var id = row.getAttribute('data-fid');
      if (id && ids.indexOf(id) === -1) ids.push(id);
    });
    return ids;
  };

  /** dir = -1 (위로) / +1 (아래로). 구분선(.cdiv)을 넘어 다른 그룹으로는 넘어가지 않는다. */
  V.moveChecklistField = function (svc, id, dir) {
    if (!V.canEditSvc(svc)) return;
    var container = $('fieldsContainer');
    if (!container) return;
    var L = (typeof lang === 'number' && lang >= 0 && lang <= 4) ? lang : 1;
    var nodes = Array.prototype.filter.call(container.children, function (el) {
      return el.classList && (el.classList.contains('cf') || el.classList.contains('cdiv'));
    });
    var at = -1;
    for (var i = 0; i < nodes.length; i++) {
      if (nodes[i].classList.contains('cf') && nodes[i].getAttribute('data-fid') === id) { at = i; break; }
    }
    if (at === -1) return;
    // 숨겨진 행(결제방식에 따라 안 보이는 P행 등)은 건너뛰고 실제로 보이는 이웃과 자리를 바꾼다.
    var j = at + dir;
    while (j >= 0 && j < nodes.length && nodes[j].classList.contains('cf') &&
           nodes[j].style.display === 'none') j += dir;
    if (j < 0 || j >= nodes.length || !nodes[j].classList.contains('cf')) {
      if (typeof toast === 'function') {
        toast(['이 그룹에서 더 이상 옮길 수 없습니다', 'Already at the edge of this section',
               'Đã ở đầu/cuối nhóm này', '已在该组的边界', 'このグループの端です'][L], 'warn');
      }
      return;
    }
    var order = V.currentFieldOrder(container);
    var a = order.indexOf(id), b = order.indexOf(nodes[j].getAttribute('data-fid'));
    if (a === -1 || b === -1) return;
    order.splice(b, 0, order.splice(a, 1)[0]);
    var cfg = V.getSvcFieldCustom(svc);
    cfg.fieldOrder = order;
    V.saveSvcFieldCustom(svc, cfg);
    V.syncServiceFields(svc);
    if (typeof renderChecklist === 'function') renderChecklist();
    // v3.4 요청 4번: 목록 정렬만으로는 행 단위 순서를 못 바꾸는 그룹(연락처/차량/결제/캘린더
    // 제목/비교견적)이 있으므로, 화면에 그려진 행 자체를 한 번 더 재배치한다.
    if (typeof _applyDomFieldOrder === 'function') _applyDomFieldOrder();
    if (typeof updatePreview === 'function') updatePreview();
    setTimeout(function () { V.decorateChecklistFields(); }, 15);
  };

  /** (++) 추가 문구 편집기 — 비우고 저장하면 그대로 꺼진다 (요청 11번) */
  V.openFieldExtraEditor = function (svc, id, labelText) {
    if (!V.canEditSvc(svc)) return;
    var L = (typeof lang === 'number' && lang >= 0 && lang <= 4) ? lang : 1;
    var tpl = V.curTextTpl();
    var cur = V.getFieldExtra(svc, id, tpl);
    var tplName = V.tplItemLabel ? V.tplItemLabel(tpl, L) : ('T' + tpl);
    V.showPromptModal({
      icon: '➕',
      title: ['검은 박스 추가 문구 (++)', 'Extra text in the black box (++)',
              'Thêm chữ vào khung đen (++)', '黑框附加文案 (++)', '黒ボックス追加文言 (++)'][L],
      message: (labelText || id) + '  ·  ' + tplName + '  —  ' +
        ['이 문구는 (++) 를 켠 경우에만 출력됩니다. 비우고 저장하면 꺼집니다.',
         'Shown only while (++) is on. Save it empty to turn it off.',
         'Chỉ hiện khi (++) đang bật. Lưu rỗng để tắt.',
         '仅在 (++) 开启时显示。留空保存即关闭。',
         '(++) がオンのときだけ表示されます。空で保存するとオフになります。'][L],
      placeholder: ['예) (please pay in cash to the driver)', 'e.g. (please pay in cash to the driver)',
                    'vd. (please pay in cash to the driver)', '例：(please pay in cash to the driver)',
                    '例）(please pay in cash to the driver)'][L],
      value: cur.text,
      confirmText: ['적용 (켜기)', 'Apply (on)', 'Áp dụng (bật)', '应用（开启）', '適用（オン）'][L],
      onConfirm: function (val) {
        var text = (val || '').trim();
        V.setFieldExtra(svc, id, tpl, text, !!text);
        if (typeof updatePreview === 'function') updatePreview();
        V.decorateChecklistFields();
        if (typeof toast === 'function') {
          toast(text
            ? ['추가 문구가 켜졌습니다', 'Extra text is on', 'Đã bật chữ thêm', '附加文案已开启', '追加文言をオンにしました'][L]
            : ['추가 문구가 꺼졌습니다', 'Extra text is off', 'Đã tắt chữ thêm', '附加文案已关闭', '追加文言をオフにしました'][L], 'ok');
        }
      }
    });
  };

  /** 텍스트 템플릿 번호 → 화면에 보이는 항목 이름 ("1-B Send Quote") */
  V.tplItemLabel = function (tplNo, L) {
    var found = null;
    (V.DETAIL || []).forEach(function (g) {
      (g.children || []).forEach(function (c) { if (c.tpl === tplNo) found = c; });
    });
    ((V.tplCustom && V.tplCustom.added) || []).forEach(function (c) {
      if (c.tpl === tplNo && !found) found = c;
    });
    if (found) {
      return V.lt((V.tplCustom && V.tplCustom.labels && V.tplCustom.labels[found.id]) || found.label, L, V.isPerLang(found.label) ? found.label : null) ||
             (found.label && found.label[0]) || found.id;
    }
    if (tplNo === 7) {
      return ['G. 캘린더용', 'G. For Calendar', 'G. Dùng cho lịch', 'G. 日历用', 'G. カレンダー用'][L];
    }
    try {
      if (typeof TPL_LABELS !== 'undefined' && TPL_LABELS[tplNo]) {
        return (typeof _tplLabelDisplay === 'function')
          ? _tplLabelDisplay(TPL_LABELS[tplNo]) : TPL_LABELS[tplNo];
      }
    } catch (e) {}
    return 'T' + tplNo;
  };

  // v3.3 요청 10번 — 관리자가 추가한 "다중선택" 필드의 선택지 편집 UI.
  // 기본 드롭다운 8종과 똑같은 (선택 / ✎ / − / ＋) 패널을 그대로 재사용한다.
  V.decorateAddedSelectFields = function (svc, isMaster, L) {
    var custom = V.getSvcFieldCustom(svc);
    (custom.added || []).forEach(function (af) {
      if ((af.type || 'text') !== 'select') return;
      if (!$('f_' + af.id)) return;
      var defOrder = (af.options && af.options.length) ? af.options.slice() : [''];
      var defLabels = {};
      defOrder.forEach(function (o) { defLabels[o] = [o, o, o, o, o]; });
      var seeded = V.scopedEditList('cstmopt:' + af.id, svc, defOrder, defLabels);
      V.decorateCustomDropdown({
        selectId: 'f_' + af.id,
        listKey: seeded.key, defaultOrder: seeded.order, defaultLabels: seeded.labels,
        isMaster: isMaster, L: L, useValueAsKey: true
      });
    });
  };

  V.decorateChecklistFields = function () {
    var container = $('fieldsContainer');
    if (!container) return;
    var svc = (typeof curSvc !== 'undefined') ? curSvc : null;
    if (!svc) return;

    // Booking-detail edit controls follow the SAME per-group toggle as the sidebar: only
    // on when the group this service belongs to (e.g. Airport) has been switched into edit
    // mode, so editing Airport's checklist never exposes Car Tour's (or any other group's).
    var isMaster = V.canEditSvc(svc);
    var L = (typeof lang === 'number' && lang >= 0 && lang <= 4) ? lang : 1;
    var dblHint =['더블클릭하여 필드 이름 변경', 'Double-click to rename field', 'Nhấp đúp để đổi tên trường', '双击修改字段名称', 'ダブルクリックでフィールド名を変更'][L];
    var badgeDblHint = ['더블클릭하여 배지 코드 변경 (예: P1, C1)', 'Double-click to rename badge code (e.g. P1, C1)', 'Nhấp đúp để đổi mã (vd. P1, C1)', '双击修改标签代码（如 P1、C1）', 'ダブルクリックでバッジコードを変更（例: P1, C1）'][L];
    var delHint = ['이 필드 삭제 (−)', 'Delete this field (−)', 'Xóa trường này (−)', '删除此字段 (−)', 'このフィールドを削除 (−)'][L];
    var delSecHint = ['이 그룹 삭제 (−)', 'Delete this section (−)', 'Xóa nhóm này (−)', '删除此组 (−)', 'このグループを削除 (−)'][L];
    var moveUpHint = ['위로 이동 (▲)', 'Move up (▲)', 'Lên trên (▲)', '上移 (▲)', '上へ移動 (▲)'][L];
    var moveDnHint = ['아래로 이동 (▼)', 'Move down (▼)', 'Xuống dưới (▼)', '下移 (▼)', '下へ移動 (▼)'][L];
    var extraHint = ['검은 박스 추가 문구 (++)', 'Extra text in the black box (++)', 'Thêm chữ vào khung đen (++)', '黑框附加文案 (++)', '黒ボックス追加文言 (++)'][L];
    var custom = V.getSvcFieldCustom(svc);
    var isMainHidden = (custom.hiddenSections || []).indexOf('sec_main') !== -1;

    // ─────────────────────────────────────────────────────────────────────────
    // 1. Top Section Divider: Main Service Fields (e.g. Airport Pickup Fields)
    //    Now equipped with [+ Add Field] and [-] Delete Section button (NO Reset button)
    // ─────────────────────────────────────────────────────────────────────────
    var oldTopDivider = $('lv2SvcFieldsDivider');
    if (isMaster && !isMainHidden) {
      var tpl = (typeof T !== 'undefined' && T[svc]) ? T[svc] : null;
      var sName = tpl ? (tpl.name[L] || tpl.name[0] || svc) : svc;
      var fldSuf = [' 필드', ' Fields', ' (Các trường)', ' 字段', ' フィールド'][L];
      var mainTitle = custom.mainTitle ? V.lt(custom.mainTitle, L) : (sName + fldSuf);
      var addBtnText = ['＋ 필드 추가', '＋ Add Field', '＋ Thêm trường', '＋ 添加字段', '＋ フィールド追加'][L];
      var addBtnTitle = ['이 서비스에 필드 추가', 'Add field to this service', 'Thêm trường vào dịch vụ này', '添加字段至此服务', 'このサービスにフィールドを追加'][L];

      if (!oldTopDivider && container.firstElementChild) {
        var topDiv = document.createElement('div');
        topDiv.className = 'cdiv';
        topDiv.id = 'lv2SvcFieldsDivider';
        topDiv.style.cssText = 'gap:4px;margin-bottom:6px;';
        topDiv.innerHTML =
          '<div class="cdivl" style="flex:0 0 16px"></div>' +
          '<div class="cdivt flbl-editable" id="lv2SvcFieldsTitle" style="font-weight:800;cursor:pointer" title="' + dblHint + '">' + esc(mainTitle) + '</div>' +
          '<div class="cdivl"></div>' +
          '<button type="button" class="lv2-cdiv-add-btn" id="lv2AddSvcFieldBtn" title="' + addBtnTitle + '">' + addBtnText + '</button>' +
          '<button type="button" class="lv2-cdiv-del-btn" id="lv2DelSvcFieldBtn" title="' + delSecHint + '">−</button>';

        container.insertBefore(topDiv, container.firstElementChild);

        var titleEl = $('lv2SvcFieldsTitle');
        if (titleEl) titleEl.ondblclick = function () { V.inlineEditSectionTitle(titleEl, 'sec_main', svc); };
        var bAdd = $('lv2AddSvcFieldBtn');
        if (bAdd) bAdd.onclick = function () { V.openAddFieldModal(svc, 'sec_main'); };
        var bDel = $('lv2DelSvcFieldBtn');
        if (bDel) bDel.onclick = function () { V.deleteSection(svc, 'sec_main', mainTitle); };
      } else if (oldTopDivider) {
        var titleEl = $('lv2SvcFieldsTitle');
        if (titleEl) titleEl.textContent = mainTitle;
        var btnAddEl = $('lv2AddSvcFieldBtn');
        if (btnAddEl) { btnAddEl.textContent = addBtnText; btnAddEl.title = addBtnTitle; }
      }
    } else {
      if (oldTopDivider) oldTopDivider.remove();
    }

    // ─────────────────────────────────────────────────────────────────────────
    // 2. Add [+ Add Contact] button to Contact Info divider (#contactDivider)
    // ─────────────────────────────────────────────────────────────────────────
    var contactDiv = $('contactDivider');
    var isContactHidden = (custom.hiddenSections || []).indexOf('contact') !== -1;
    if (contactDiv) {
      // A field row "belongs" to whichever divider precedes it in DOM order, so hiding
      // the whole Contact Info section means hiding every .cf row up to the next .cdiv
      // (car info divider / a custom section) — same non-destructive hide, not a delete.
      // Marked with data-lv2-sec-hidden so step 5's per-field loop below (which resets
      // display on any row not individually in custom.hidden) doesn't undo this.
      contactDiv.style.display = isContactHidden ? 'none' : '';
      var node = contactDiv.nextElementSibling;
      while (node && !node.classList.contains('cdiv')) {
        if (node.classList.contains('cf')) {
          node.style.display = isContactHidden ? 'none' : '';
          if (isContactHidden) node.setAttribute('data-lv2-sec-hidden', '1');
          else node.removeAttribute('data-lv2-sec-hidden');
        }
        node = node.nextElementSibling;
      }
    }
    // Render admin-added custom fields for every viewer (not just while an admin has
    // this group's edit mode on) — this section previously only ever grew the (+)/(−)
    // buttons below, never the actual field rows, so anything added here was saved but
    // silently never appeared to anyone, admin included, once edit mode was off.
    if (contactDiv && !isContactHidden) {
      V.renderBuiltinSectionFields(svc, custom, L, 'contact', contactDiv.parentNode, node);
    }
    if (contactDiv) {
      var contactTitleEl = contactDiv.querySelector('.cdivt');
      var contactTitleOverride = (custom.sectionTitles || {})['contact'] ? V.lt(custom.sectionTitles.contact, L) : '';
      if (contactTitleEl && contactTitleOverride && !contactTitleEl.querySelector('input')) {
        contactTitleEl.textContent = contactTitleOverride;
      }
    }
    if (contactDiv && isMaster && !isContactHidden) {
      var contactTitle = V.lt((custom.sectionTitles || {})['contact'], L, ['연락 정보', 'Contact Info', 'Thông tin liên lạc', '联系信息', '連絡情報']);
      var contactTitleEl2 = contactDiv.querySelector('.cdivt');
      if (contactTitleEl2 && !contactTitleEl2.getAttribute('data-dbl-bound')) {
        contactTitleEl2.setAttribute('data-dbl-bound', '1');
        contactTitleEl2.classList.add('flbl-editable');
        contactTitleEl2.title = dblHint;
        contactTitleEl2.ondblclick = function (e) {
          e.stopPropagation();
          V.inlineEditSectionTitle(contactTitleEl2, 'contact', svc);
        };
      }
      var btnAddContact = contactDiv.querySelector('.lv2-cdiv-add-btn');
      var contactBtnText = ['＋ 연락처 추가', '＋ Add Contact', '＋ Thêm liên lạc', '＋ 添加联系方式', '＋ 連絡先追加'][L];
      var contactBtnTitle = ['새 연락처 항목 추가', 'Add new contact field', 'Thêm mục liên lạc mới', '添加新联系方式', '新規連絡先項目追加'][L];
      if (!btnAddContact) {
        btnAddContact = document.createElement('button');
        btnAddContact.type = 'button';
        btnAddContact.className = 'lv2-cdiv-add-btn';
        btnAddContact.innerHTML = contactBtnText;
        btnAddContact.title = contactBtnTitle;
        btnAddContact.onclick = function (e) {
          e.stopPropagation();
          V.openAddContactModal();
        };
        contactDiv.appendChild(btnAddContact);
      } else {
        btnAddContact.innerHTML = contactBtnText;
        btnAddContact.title = contactBtnTitle;
      }

      var btnDelContact = contactDiv.querySelector('.lv2-cdiv-del-btn');
      if (!btnDelContact) {
        btnDelContact = document.createElement('button');
        btnDelContact.type = 'button';
        btnDelContact.className = 'lv2-cdiv-del-btn';
        btnDelContact.innerHTML = '−';
        contactDiv.appendChild(btnDelContact);
      }
      btnDelContact.title = delSecHint;
      btnDelContact.onclick = function (e) {
        e.stopPropagation();
        V.deleteSection(svc, 'contact', contactTitle);
      };
    } else if (contactDiv) {
      // BUGFIX: this block only ever ADDED the (+)/(−) buttons when isMaster was true —
      // there was no matching removal, so once they'd been created on an earlier render
      // (while this group's edit mode was on) they stayed visible on every later render
      // even with edit mode off. Mirror decorateSimpleSection's cleanup here too.
      var contactTitleEl3 = contactDiv.querySelector('.cdivt');
      if (contactTitleEl3) {
        contactTitleEl3.ondblclick = null;
        contactTitleEl3.classList.remove('flbl-editable');
        contactTitleEl3.removeAttribute('data-dbl-bound');
      }
      var oldAddContact = contactDiv.querySelector('.lv2-cdiv-add-btn');
      if (oldAddContact) oldAddContact.remove();
      var oldDelContact = contactDiv.querySelector('.lv2-cdiv-del-btn');
      if (oldDelContact) oldDelContact.remove();
    }

    // ─────────────────────────────────────────────────────────────────────────
    // 2-b. Same (−)/edit for Vehicle Info, Payment Info, Calendar Title, Compare Quotes
    // ─────────────────────────────────────────────────────────────────────────
    V.SIMPLE_SECTIONS.forEach(function (sec) {
      V.decorateSimpleSection(svc, custom, isMaster, L, sec);
    });

    // ─────────────────────────────────────────────────────────────────────────
    // 2-c. (+)/(edit)/(−) for the C3 Messenger app picker (f_messengerType) and
    //      the Payment Status picker (f_payStatus) — same per-group edit-mode
    //      gating as everything else above.
    // ─────────────────────────────────────────────────────────────────────────
    if (V.decorateMessengerField) V.decorateMessengerField(svc, isMaster, L);
    if (V.decoratePayStatusField) V.decoratePayStatusField(svc, isMaster, L);
    if (V.decorateDriverTagField) V.decorateDriverTagField(svc, isMaster, L);
    if (V.decorateCalPlatformField) V.decorateCalPlatformField(svc, isMaster, L);
    // v3.2: 나머지 결제 드롭다운 4종도 같은 (+/−/✎/저장) 편집 UI 를 갖는다
    if (V.decoratePaymentField) V.decoratePaymentField(svc, isMaster, L);
    if (V.decoratePayPlatformField) V.decoratePayPlatformField(svc, isMaster, L);
    if (V.decorateLocalMethodField) V.decorateLocalMethodField(svc, isMaster, L);
    if (V.decorateAgencyMethodField) V.decorateAgencyMethodField(svc, isMaster, L);
    // v3.3 요청 10번: 관리자가 추가한 다중선택 필드도 같은 편집 패널을 갖는다
    if (V.decorateAddedSelectFields) V.decorateAddedSelectFields(svc, isMaster, L);

    // ─────────────────────────────────────────────────────────────────────────
    // 3. Render Custom Sections (e.g. Airport Pickup Fields 1.22) & their fields
    // ─────────────────────────────────────────────────────────────────────────
    var existingCustomDividers = container.querySelectorAll('.lv2-custom-sec-divider, .lv2-sec-field-wrap');
    Array.prototype.forEach.call(existingCustomDividers, function (el) { el.remove(); });

    var customSections = custom.sections || [];
    var customFields = custom.added || [];
    var exPfx = ['예) ', 'e.g. ', 'vd. ', '例）', '例）'][L] || 'e.g. ';

    if (customSections.length > 0) {
      customSections.forEach(function (sec, sIdx) {
        var secDiv = document.createElement('div');
        secDiv.className = 'cdiv lv2-custom-sec-divider';
        secDiv.id = 'lv2_sec_' + sec.id;
        secDiv.style.cssText = 'gap:4px;margin-top:14px;margin-bottom:6px;';
        var addSecFldText = ['＋ 필드 추가', '＋ Add Field', '＋ Thêm trường', '＋ 添加字段', '＋ フィールド追加'][L];
        var addSecFldTitle = ['이 그룹에 필드 추가', 'Add field to this section', 'Thêm trường vào nhóm này', '添加字段至此组', 'このグループにフィールドを追加'][L];

        secDiv.innerHTML =
          '<div class="cdivl" style="flex:0 0 16px"></div>' +
          '<div class="cdivt flbl-editable" id="lv2_sectitle_' + sec.id + '" style="font-weight:800;color:#0d9488;cursor:pointer" title="' + dblHint + '">' + esc(V.lt(sec.title, L)) + '</div>' +
          '<div class="cdivl"></div>' +
          (isMaster ?
            '<button type="button" class="lv2-cdiv-add-btn" id="lv2_secadd_' + sec.id + '" title="' + addSecFldTitle + '">' + addSecFldText + '</button>' +
            '<button type="button" class="lv2-cdiv-del-btn" id="lv2_secdel_' + sec.id + '" title="' + delSecHint + '">−</button>' : '');

        var bottomBtn = $('lv2AddSectionBtn');
        if (bottomBtn) {
          container.insertBefore(secDiv, bottomBtn);
        } else {
          container.appendChild(secDiv);
        }

        if (isMaster) {
          var sTitleEl = $('lv2_sectitle_' + sec.id);
          if (sTitleEl) sTitleEl.ondblclick = function () { V.inlineEditSectionTitle(sTitleEl, sec.id, svc); };
          var bAddSec = $('lv2_secadd_' + sec.id);
          if (bAddSec) bAddSec.onclick = function () { V.openAddFieldModal(svc, sec.id); };
          var bDelSec = $('lv2_secdel_' + sec.id);
          if (bDelSec) bDelSec.onclick = function () { V.deleteSection(svc, sec.id, V.lt(sec.title, L)); };
        }

        // Render fields belonging to this section
        var secFields = customFields.filter(function (cf) { return cf.sectionId === sec.id; });
        secFields = V.sortByFieldOrder(svc, secFields, function (cf) { return cf.id; });
        secFields.forEach(function (f, fIdx) {
          var fWrap = document.createElement('div');
          fWrap.className = 'cf lv2-sec-field-wrap';
          fWrap.id = 'wrap_' + f.id;
          fWrap.setAttribute('data-fid', f.id);   // v3.2

          var fLabel = V.lt(f.labels || f.label, L) || f.id;
          var fPhRaw = (f.placeholder && (f.placeholder[L] || f.placeholder[0])) || f.ph || fLabel;
          var fPh = exPfx + fPhRaw;
          var curVal = (typeof collectCurrentValues === 'function' ? (collectCurrentValues()[f.id] || '') : '') || ($('f_' + f.id) ? $('f_' + f.id).value : '');

          // v3.3 요청 10번: 다중선택으로 추가한 필드는 <select> 로 그린다 —
          // 선택지 편집(✎/−/＋)은 decorateAddedSelectFields() 가 입혀준다.
          var inp;
          if (f.type === 'select') {
            var selOpts = (f.options || []).map(function (o) {
              return '<option value="' + esc(o) + '"' + (curVal === o ? ' selected' : '') + '>' + esc(o) + '</option>';
            }).join('');
            inp = '<select class="fi" id="f_' + f.id + '" onchange="updatePreview()" style="padding:2px 7px;font-size:11px;cursor:pointer">' + selOpts + '</select>';
          } else if (f.type === 'textarea') {
            inp = '<textarea class="fi ta" id="f_' + f.id + '" placeholder="' + esc(fPh) + '" oninput="updatePreview()" style="height:38px;padding:2px 7px;font-size:11px">' + esc(curVal) + '</textarea>';
          } else {
            inp = '<input class="fi" type="text" id="f_' + f.id + '" placeholder="' + esc(fPh) + '" value="' + esc(curVal) + '" oninput="updatePreview()" style="padding:2px 7px;font-size:11px">';
          }

          var badgeNum = (sIdx + 1) + '.' + (fIdx + 1);

          fWrap.innerHTML =
            '<div class="cf-lbl">' +
              '<span class="fn" style="background:#0d9488">' + esc(V.getFieldBadge(svc, f.id, badgeNum)) + '</span>' +
              '<span class="flbl" style="font-size:9.5px;line-height:1.25">' + esc(fLabel) + '</span>' +
            '</div>' +
            '<div class="cf-inp" id="wrap_inp_' + f.id + '">' + inp + '</div>';

          var bBtn = $('lv2AddSectionBtn');
          if (bBtn) {
            container.insertBefore(fWrap, bBtn);
          } else {
            container.appendChild(fWrap);
          }
        });
      });
    }

    // ─────────────────────────────────────────────────────────────────────────
    // 4. Bottom Button: [+ Add New Section] (e.g. Airport Pickup Fields 1.22)
    // ─────────────────────────────────────────────────────────────────────────
    if (isMaster) {
      var addSecBtn = $('lv2AddSectionBtn');
      var addSecBtnLabel = ['새 필드 그룹 추가', 'Add New Section', 'Thêm nhóm trường mới', '添加新字段组', '新規フィールドグループ追加'][L];
      var addSecBtnTitle = ['새 필드 그룹을 생성합니다 (예: New section)', 'Create a new field section (e.g. New section)', 'Tạo nhóm trường mới (vd: New section)', '创建新字段组 (例：New section)', '新規フィールドグループを作成します (例：New section)'][L];

      if (!addSecBtn) {
        addSecBtn = document.createElement('button');
        addSecBtn.type = 'button';
        addSecBtn.id = 'lv2AddSectionBtn';
        addSecBtn.className = 'lv2-add-section-btn';
        addSecBtn.innerHTML = '<span>＋</span> ' + addSecBtnLabel;
        addSecBtn.title = addSecBtnTitle;
        addSecBtn.onclick = function (e) {
          e.stopPropagation();
          V.openAddSectionModal(svc);
        };
        container.appendChild(addSecBtn);
      } else {
        addSecBtn.innerHTML = '<span>＋</span> ' + addSecBtnLabel;
        addSecBtn.title = addSecBtnTitle;
        if (container.lastElementChild !== addSecBtn) {
          container.appendChild(addSecBtn);
        }
      }
    } else {
      var oldAddSecBtn = $('lv2AddSectionBtn');
      if (oldAddSecBtn) oldAddSecBtn.remove();
    }

    // ─────────────────────────────────────────────────────────────────────────
    // 5. Decorate EVERY field row (.cf) with editable label and (-) delete button
    // ─────────────────────────────────────────────────────────────────────────
    var rows = container.querySelectorAll('.cf');
    Array.prototype.forEach.call(rows, function (row) {
      // v3.2: 행이 스스로 선언한 data-fid 가 정본이다.
      // 예전엔 행 안의 첫 .fi 입력 id 로 필드를 추측했는데, 입력 id 와 필드 id 가 다른 행
      // (Assigned Driver: 행=driverNick / 입력=f_driverNum, 캘린더 제목: 행=calPlatform)에서는
      // 배지·라벨 수정이 엉뚱한 키(driverNum)로 저장돼 화면에 영영 반영되지 않았다
      // (사용자 리포트: "(V2) Assigned Driver → (11) 로 바꿨는데 일부는 변경이 안 됨").
      var id = row.getAttribute('data-fid') || '';
      if (!id) {
        var wrap = row.querySelector('.cf-inp');
        if (wrap && wrap.id) id = wrap.id.replace(/^wrap_inp_/, '').replace(/^wrap_/, '');
      }
      if (!id) {
        var inp = row.querySelector('.fi');
        if (inp && inp.id) id = inp.id.replace(/^f_/, '');
      }
      if (!id && row.id) id = row.id.replace(/^wrap_/, '');
      if (!id) return;

      // Built-in EXTRA_FIELDS rows (e.g. Contact Info's name/phone/messenger) are rendered
      // by v1's own loop and never go through syncServiceFields' T[svc].fields filtering,
      // so a hidden id would otherwise keep reappearing on every renderChecklist(). Custom
      // "added" fields ARE already filtered pre-render, so this is a harmless no-op for them.
      if ((custom.hidden || []).indexOf(id) !== -1) {
        row.style.display = 'none';
        return;
      }
      // A row hidden by its whole section (e.g. Contact Info deleted) was already set to
      // display:none above — don't undo that here, this loop only tracks per-field hides.
      if (row.getAttribute('data-lv2-sec-hidden') === '1') return;
      row.style.display = '';

      var flbl = row.querySelector('.flbl');
      var cfLbl = row.querySelector('.cf-lbl');
      var fnEl = row.querySelector('.fn');

      // v3.2: 관리자가 바꾼 라벨을 모든 행에 적용한다. syncServiceFields() 는 T[svc].fields
      // (서비스 본 필드)만 갱신하므로, 연락처/차량/결제/캘린더 제목처럼 EXTRA_FIELDS 로 그려지는
      // 행들은 이름을 바꿔도 화면에 반영되지 않았다. 관리자뿐 아니라 모든 사용자에게 적용해야
      // 바뀐 이름이 실제로 보인다(텍스트 출력도 이 라벨을 그대로 읽어간다).
      var customLabel = (custom.labels || {})[id] ? V.lt((custom.labels || {})[id], L) : '';
      if (customLabel && flbl && !flbl.querySelector('input') &&
          flbl.textContent.trim() !== customLabel) {
        flbl.textContent = customLabel;
      }

      if (isMaster) {
        if (flbl && !flbl.getAttribute('data-dbl-bound')) {
          flbl.setAttribute('data-dbl-bound', '1');
          flbl.classList.add('flbl-editable');
          flbl.title = dblHint;
          flbl.ondblclick = function (e) {
            e.stopPropagation();
            V.inlineEditFieldLabel(flbl, id, svc);
          };
        }

        if (fnEl && !fnEl.getAttribute('data-dbl-bound')) {
          fnEl.setAttribute('data-dbl-bound', '1');
          fnEl.classList.add('flbl-editable');
          fnEl.style.cursor = 'pointer';
          fnEl.title = badgeDblHint;
          fnEl.ondblclick = function (e) {
            e.stopPropagation();
            V.inlineEditFieldBadge(fnEl, id, svc);
          };
        }

        // v3.3 요청 8번: 추가한 항목도 위/아래로 자유롭게 옮길 수 있어야 한다.
        if (cfLbl && !cfLbl.querySelector('.lv2-field-move-btn')) {
          var upBtn = document.createElement('button');
          upBtn.type = 'button';
          upBtn.className = 'lv2-field-move-btn';
          upBtn.innerHTML = '▲';
          upBtn.title = moveUpHint;
          upBtn.style.marginLeft = 'auto';
          upBtn.onclick = function (e) { e.stopPropagation(); V.moveChecklistField(svc, id, -1); };
          cfLbl.appendChild(upBtn);

          var dnBtn = document.createElement('button');
          dnBtn.type = 'button';
          dnBtn.className = 'lv2-field-move-btn';
          dnBtn.innerHTML = '▼';
          dnBtn.title = moveDnHint;
          dnBtn.onclick = function (e) { e.stopPropagation(); V.moveChecklistField(svc, id, 1); };
          cfLbl.appendChild(dnBtn);
        }

        // v3.3 요청 11번: (++) — 검은 박스 줄 끝에 붙는 추가 문구를 넣고 켜고 끈다.
        var exBtn = cfLbl ? cfLbl.querySelector('.lv2-field-extra-btn') : null;
        if (cfLbl && !exBtn) {
          exBtn = document.createElement('button');
          exBtn.type = 'button';
          exBtn.className = 'lv2-field-extra-btn';
          exBtn.innerHTML = '++';
          exBtn.onclick = function (e) {
            e.stopPropagation();
            V.openFieldExtraEditor(svc, id, flbl ? flbl.textContent.trim() : id);
          };
          cfLbl.appendChild(exBtn);
        }
        if (exBtn) {
          var exState = V.getFieldExtra(svc, id, V.curTextTpl());
          exBtn.className = 'lv2-field-extra-btn' + (exState.on ? ' on' : '');
          exBtn.title = extraHint + (exState.text ? ' — ' + exState.text : '');
        }

        if (cfLbl && !cfLbl.querySelector('.lv2-field-del-btn')) {
          var delBtn = document.createElement('button');
          delBtn.type = 'button';
          delBtn.className = 'lv2-field-del-btn';
          delBtn.innerHTML = '−';
          delBtn.title = delHint;
          // ▲▼/(++) 가 이미 오른쪽 정렬을 잡았으므로 CSS 의 margin-left:auto 를 해제한다
          delBtn.style.setProperty('margin-left', '0', 'important');
          delBtn.onclick = function (e) {
            e.stopPropagation();
            var labelText = flbl ? flbl.textContent.trim() : id;
            V.deleteChecklistField(id, labelText, svc);
          };
          cfLbl.appendChild(delBtn);
        }
      } else {
        var oldBtn = cfLbl ? cfLbl.querySelector('.lv2-field-del-btn') : null;
        if (oldBtn) oldBtn.remove();
        Array.prototype.forEach.call(
          cfLbl ? cfLbl.querySelectorAll('.lv2-field-move-btn, .lv2-field-extra-btn') : [],
          function (b) { b.remove(); }
        );
        if (flbl) {
          flbl.removeAttribute('data-dbl-bound');
          flbl.classList.remove('flbl-editable');
          flbl.ondblclick = null;
        }
        if (fnEl) {
          fnEl.removeAttribute('data-dbl-bound');
          fnEl.classList.remove('flbl-editable');
          fnEl.style.cursor = '';
          fnEl.ondblclick = null;
        }
      }
    });

    // v3.4 요청 4번: 이 함수가 그룹별 커스텀 필드행(renderBuiltinSectionFields)을 새로 끼워
    // 넣으므로, 관리자가 정한 ▲▼ 순서를 마지막에 한 번 더 적용한다. 이미 맞는 순서면
    // DOM 을 건드리지 않으므로 옵저버와 무한루프가 생기지 않는다.
    if (typeof _applyDomFieldOrder === 'function') {
      try { _applyDomFieldOrder(); } catch (e) {}
    }
  };

  V.setupChecklistObserver = function () {
    var container = $('fieldsContainer');
    if (container && !container._lv2Observed) {
      container._lv2Observed = true;
      var obs = new MutationObserver(function (mutations) {
        var hasCf = false;
        for (var i = 0; i < mutations.length; i++) {
          if (mutations[i].addedNodes && mutations[i].addedNodes.length) {
            for (var j = 0; j < mutations[i].addedNodes.length; j++) {
              var n = mutations[i].addedNodes[j];
              if (n.id === 'lv2SvcFieldsDivider' || n.id === 'lv2AddSectionBtn' || (n.classList && (n.classList.contains('lv2-custom-sec-divider') || n.classList.contains('lv2-sec-field-wrap') || n.classList.contains('lv2-add-section-btn') || n.classList.contains('lv2-cdiv-del-btn') || n.classList.contains('lv2-cdiv-add-btn') || n.classList.contains('lv2-field-del-btn')))) {
                continue;
              }
              if (n.classList && (n.classList.contains('cf') || n.classList.contains('cdiv'))) {
                hasCf = true;
                break;
              }
            }
          }
          if (hasCf) break;
        }
        if (hasCf) {
          setTimeout(function () {
            V.decorateChecklistFields();
          }, 10);
        }
      });
      obs.observe(container, { childList: true });
    }
  };

  // ═════════════════════════════════════════════════════════════════════════
  //  Quoter/Confirmer letter picker (#personPicker) — admin can add/remove the
  //  staff-initial buttons (B, C, D, F, J, N, T...) used to tag a booking's Service
  //  ID. v1 had these hardcoded directly in index.html markup with no way to change
  //  them without editing code; this replaces that static list with one backed by
  //  the same editLists store already wired into save/load (collectLayoutBundle /
  //  applyLayoutBundle), so it saves and syncs exactly like everything else here.
  // ═════════════════════════════════════════════════════════════════════════
  V.QUOTER_LETTERS_KEY = 'quoterLetters';
  V.QUOTER_DEFAULT_LETTERS = ['B', 'C', 'D', 'F', 'J', 'N', 'T'];
  V.personPickerEditMode = false;

  // ───────────────────────────────────────────────────────────────────────
  //  v3.4 (2026-09-28 요청 3번)
  //  1) 마케터 / 견적인 / 확정인 — 세 역할이 하나의 이니셜 목록을 같이 쓰던 것을
  //     역할별 목록으로 분리했다. 각 역할에서 (+ 추가 / × 삭제 / 더블클릭 수정)을
  //     따로 하고, 편집을 끝내면 그대로 저장된다.
  //  2) 역할 "용어"(Marketer / Estimator / Confirmer) 자체도 편집모드의 [✎ 용어]
  //     버튼으로 자유롭게 바꿀 수 있다. 바꾼 이름은 상단 버튼·피커 제목·이력 카드에
  //     모두 반영된다.
  // ───────────────────────────────────────────────────────────────────────
  V.ROLE_POSITIONS = ['mark', 'front', 'back'];
  V.ROLE_TERMS_KEY = 'roleTerms';
  V.ROLE_TERM_DEFAULTS = {
    mark: ['마케터', 'Marketer', 'Người tiếp thị', '营销人', 'マーケター'],
    front: ['견적인', 'Estimator', 'Người báo giá', '报价人', '見積人'],
    back: ['확정인', 'Confirmer', 'Người xác nhận', '确认人', '確定人'],
  };

  /** 지금 열려 있는 피커가 어느 역할의 것인지 — index.html 의 _pickPos 를 그대로 쓴다 */
  V.curRolePos = function () {
    // _pickPos 는 index.html 의 let 변수라 초기화 전(TDZ)에 읽으면 ReferenceError 가 난다.
    var pos = '';
    try { pos = (typeof _pickPos !== 'undefined') ? _pickPos : ''; } catch (e) { pos = ''; }
    return V.ROLE_POSITIONS.indexOf(pos) !== -1 ? pos : 'front';
  };

  V.getRoleTerm = function (pos, L) {
    var li = (typeof L === 'number' && L >= 0 && L <= 4) ? L
      : ((typeof lang === 'number' && lang >= 0 && lang <= 4) ? lang : 1);
    var saved = V.editLists[V.ROLE_TERMS_KEY];
    var custom = saved && saved.labels && saved.labels[pos];
    var d = V.ROLE_TERM_DEFAULTS[pos] || V.ROLE_TERM_DEFAULTS.mark;
    if (custom) return V.lt(custom, li, d) || d[li] || d[1];
    return d[li] || d[1];
  };

  V.setRoleTerm = function (pos, term) {
    var saved = V.editLists[V.ROLE_TERMS_KEY] || { order: V.ROLE_POSITIONS.slice(), labels: {} };
    if (!saved.labels) saved.labels = {};
    if (term) saved.labels[pos] = V.mlSet(saved.labels[pos], V.curLang(), term);
    else delete saved.labels[pos];
    saved.order = V.ROLE_POSITIONS.slice();
    V.editLists[V.ROLE_TERMS_KEY] = saved;
    V.saveEditLists();
    V.refreshRoleUi();
  };

  /** 바뀐 용어를 상단 버튼 / 피커 제목 / 이력 카드에 즉시 반영 */
  V.refreshRoleUi = function () {
    try { if (typeof _syncTsBtn === 'function') _syncTsBtn(); } catch (e) {}
    var lbl = $('personPickerLabel');
    if (lbl) {
      var L = (typeof lang === 'number' && lang >= 0 && lang <= 4) ? lang : 1;
      lbl.textContent = V.getRoleTerm(V.curRolePos(), L) + ' ' +
        ['선택:', 'Select:', 'Chọn:', '选择：', '選択：'][L];
    }
    try { if (typeof renderCopyLog === 'function') renderCopyLog(); } catch (e) {}
  };

  V.quoterKey = function (pos) {
    return V.QUOTER_LETTERS_KEY + '_' + (pos || V.curRolePos());
  };

  V.getQuoterLetters = function (pos) {
    var saved = V.editLists[V.quoterKey(pos)];
    if (saved && Array.isArray(saved.order) && saved.order.length) return saved.order.slice();
    // 역할별로 나누기 전(v3.3 이하)에 쓰던 공통 목록이 있으면 그것으로 한 번 씨앗을 심는다
    var legacy = V.editLists[V.QUOTER_LETTERS_KEY];
    if (legacy && Array.isArray(legacy.order) && legacy.order.length) return legacy.order.slice();
    return V.QUOTER_DEFAULT_LETTERS.slice();
  };

  V.saveQuoterLetters = function (order, pos) {
    V.editLists[V.quoterKey(pos)] = { order: order };
    V.saveEditLists();
  };

  V.renderPersonPicker = function () {
    var container = $('personPicker');
    if (!container) return;
    var isAdmin = V.isMasterAdmin && V.isMasterAdmin();
    var L = (typeof lang === 'number' && lang >= 0 && lang <= 4) ? lang : 1;
    var editMode = isAdmin && V.personPickerEditMode;
    var pos = V.curRolePos();
    var letters = V.getQuoterLetters(pos);
    var term = V.getRoleTerm(pos, L);

    var labelHtml =
      '<span id="personPickerLabel" style="font-size:10px;color:rgba(255,255,255,.7);font-weight:700">' +
        esc(term) + ' ' + esc(['선택:', 'Select:', 'Chọn:', '选择：', '選択：'][L]) + '</span>';

    var btnStyle = 'font-size:11px;font-weight:800;padding:2px 8px;border-radius:4px;border:1px solid rgba(255,255,255,.4);background:rgba(255,255,255,.2);color:#fff;cursor:pointer';

    var html = labelHtml +
      '<button type="button" onclick="clearPersonSuffix()" style="' + btnStyle + '">+</button>';

    var dblRenameHint = esc(['더블클릭하여 이름 변경', 'Double-click to rename', 'Nhấp đúp để đổi tên', '双击修改名称', 'ダブルクリックで名前を変更'][L]);
    letters.forEach(function (letter) {
      var letterJs = esc(letter).replace(/'/g, "\\'");
      html += '<span style="position:relative;display:inline-flex">' +
        '<button type="button" onclick="' + (editMode ? '' : ('selectPersonLetter(\'' + letterJs + '\')')) + '"' +
          (editMode ? ' ondblclick="event.stopPropagation();AppV2.editQuoterLetter(\'' + letterJs + '\')" title="' + dblRenameHint + '"' : '') +
          ' style="' + btnStyle + (editMode ? ';cursor:text' : '') + '">' + esc(letter) + '</button>' +
        (editMode ?
          '<span onclick="event.stopPropagation();AppV2.removeQuoterLetter(\'' + letterJs + '\')" title="' +
            esc(['이 항목 삭제', 'Delete this', 'Xóa mục này', '删除此项', 'この項目を削除'][L]) +
            '" style="position:absolute;top:-6px;right:-6px;width:14px;height:14px;border-radius:50%;background:#dc2626;color:#fff;font-size:9px;line-height:14px;text-align:center;cursor:pointer;font-weight:900">×</span>'
          : '') +
      '</span>';
    });

    if (editMode) {
      html += '<button type="button" onclick="event.stopPropagation();AppV2.addQuoterLetter()" style="font-size:11px;font-weight:800;padding:2px 8px;border-radius:4px;border:1px dashed rgba(255,255,255,.6);background:transparent;color:#fff;cursor:pointer">' +
        esc(['+ 추가', '+ Add', '+ Thêm', '+ 添加', '+ 追加'][L]) + '</button>';
      // v3.4 요청 3번 — 역할 용어(Marketer / Estimator / Confirmer) 자체를 바꾼다
      html += '<button type="button" onclick="event.stopPropagation();AppV2.editRoleTerm()" title="' +
        esc(['이 단계의 이름(용어)을 변경', 'Rename this step (term)', 'Đổi tên bước này', '修改此步骤名称', 'この段階の名称を変更'][L]) +
        '" style="font-size:11px;font-weight:800;padding:2px 8px;border-radius:4px;border:1px dashed #fbbf24;background:transparent;color:#fde68a;cursor:pointer">' +
        esc(['✎ 용어', '✎ Term', '✎ Thuật ngữ', '✎ 名称', '✎ 名称'][L]) + '</button>';
      html += '<button type="button" onclick="event.stopPropagation();AppV2.toggleQuoterEditMode()" style="font-size:11px;font-weight:800;padding:2px 8px;border-radius:4px;border:1px solid #22c55e;background:#16a34a;color:#fff;cursor:pointer">' +
        esc(['💾 저장', '💾 Save', '💾 Lưu', '💾 保存', '💾 保存'][L]) + '</button>';
    }
    if (isAdmin) {
      html += '<span class="lv2-group-edit-toggle' + (editMode ? ' on' : '') + '" onclick="event.stopPropagation();AppV2.toggleQuoterEditMode()" title="' +
        esc(editMode
          ? ['편집 끝내기', 'Done editing', 'Xong chỉnh sửa', '完成编辑', '編集終了'][L]
          : [term + ' 목록 편집', 'Edit ' + term + ' list', 'Chỉnh sửa danh sách', '编辑列表', 'リストを編集'][L]) +
        '" style="margin-left:4px">✏️</span>';
    }

    container.innerHTML = html;
  };

  V.toggleQuoterEditMode = function () {
    if (!V.isMasterAdmin || !V.isMasterAdmin()) return;
    var wasOn = !!V.personPickerEditMode;
    V.personPickerEditMode = !wasOn;
    V.renderPersonPicker();
    if (wasOn && V._layoutDirty && typeof V.saveLayout === 'function') V.saveLayout();
  };

  /** v3.4 요청 3번 — 마케터/견적인/확정인 용어 변경 (비우고 저장하면 기본 용어로 복귀) */
  V.editRoleTerm = function () {
    if (!V.isMasterAdmin || !V.isMasterAdmin()) return;
    var L = (typeof lang === 'number' && lang >= 0 && lang <= 4) ? lang : 1;
    var pos = V.curRolePos();
    V.showPromptModal({
      icon: '✎',
      title: ['단계 이름(용어) 변경', 'Rename step (term)', 'Đổi tên bước', '修改步骤名称', '段階の名称を変更'][L],
      message: ['상단 버튼·피커 제목·이력 카드에 모두 반영됩니다. 비우고 저장하면 기본 이름으로 돌아갑니다.',
                'Applies to the top buttons, the picker title and the history cards. Save it empty to restore the default.',
                'Áp dụng cho nút trên cùng, tiêu đề bộ chọn và thẻ lịch sử. Lưu rỗng để khôi phục mặc định.',
                '将应用于顶部按钮、选择器标题和历史卡片。留空保存即恢复默认。',
                '上部ボタン・ピッカー見出し・履歴カードに反映されます。空で保存すると既定名に戻ります。'][L],
      placeholder: V.ROLE_TERM_DEFAULTS[pos][L],
      value: V.getRoleTerm(pos, L),
      confirmText: ['저장', 'Save', 'Lưu', '保存', '保存'][L],
      onConfirm: function (val) {
        V.setRoleTerm(pos, String(val || '').trim());
        V.renderPersonPicker();
        if (typeof toast === 'function') {
          toast(['용어가 저장되었습니다', 'Term saved', 'Đã lưu thuật ngữ', '名称已保存', '名称を保存しました'][L], 'ok');
        }
      },
    });
  };

  V.addQuoterLetter = function () {
    if (!V.isMasterAdmin || !V.isMasterAdmin()) return;
    var L = (typeof lang === 'number' && lang >= 0 && lang <= 4) ? lang : 1;
    var pos = V.curRolePos();
    var term = V.getRoleTerm(pos, L);
    V.showPromptModal({
      icon: '🔤',
      title: [term + ' 항목 추가', 'Add ' + term + ' option', 'Thêm ' + term, '添加' + term, term + 'を追加'][L],
      message: ['버튼에 표시할 이니셜을 1~2자로 입력하세요.', 'Enter a 1-2 character initial to show on the button.', 'Nhập viết tắt 1-2 ký tự để hiển thị trên nút.', '请输入1-2个字符的缩写显示在按钮上。', 'ボタンに表示するイニシャルを1〜2文字で入力してください。'][L],
      placeholder: ['예: K', 'e.g. K', 'vd: K', '例：K', '例：K'][L],
      minLength: 1,
      onConfirm: function (val) {
        var letter = String(val || '').trim().toUpperCase().slice(0, 2);
        if (!letter) return;
        var letters = V.getQuoterLetters(pos);
        if (letters.indexOf(letter) !== -1) {
          if (typeof toast === 'function') {
            toast(['이미 존재하는 항목입니다: ', 'Already exists: ', 'Đã tồn tại: ', '已存在: ', '既に存在します: '][L] + letter, 'error');
          }
          return;
        }
        letters.push(letter);
        V.saveQuoterLetters(letters, pos);
        V.renderPersonPicker();
        if (typeof toast === 'function') {
          toast(['항목이 추가되었습니다: ', 'Added: ', 'Đã thêm: ', '已添加: ', '追加しました: '][L] + letter, 'ok');
        }
      },
    });
  };

  V.editQuoterLetter = function (oldLetter) {
    if (!V.isMasterAdmin || !V.isMasterAdmin()) return;
    var L = (typeof lang === 'number' && lang >= 0 && lang <= 4) ? lang : 1;
    var pos = V.curRolePos();
    V.showPromptModal({
      icon: '✏️',
      title: ['이름 변경: ' + oldLetter, 'Rename: ' + oldLetter, 'Đổi tên: ' + oldLetter, '重命名: ' + oldLetter, '名前変更: ' + oldLetter][L],
      placeholder: ['예: K', 'e.g. K', 'vd: K', '例：K', '例：K'][L],
      value: oldLetter,
      minLength: 1,
      onConfirm: function (val) {
        var newLetter = String(val || '').trim().toUpperCase().slice(0, 2);
        if (!newLetter || newLetter === oldLetter) return;
        var letters = V.getQuoterLetters(pos);
        if (letters.indexOf(newLetter) !== -1) {
          if (typeof toast === 'function') {
            toast(['이미 존재하는 항목입니다: ', 'Already exists: ', 'Đã tồn tại: ', '已存在: ', '既に存在します: '][L] + newLetter, 'error');
          }
          return;
        }
        var idx = letters.indexOf(oldLetter);
        if (idx === -1) return;
        letters[idx] = newLetter;
        V.saveQuoterLetters(letters, pos);
        V.renderPersonPicker();
        if (typeof toast === 'function') {
          toast(['이름이 변경되었습니다: ', 'Renamed to: ', 'Đã đổi tên: ', '已更名为: ', '名前変更完了: '][L] + newLetter, 'ok');
        }
      },
    });
  };

  V.removeQuoterLetter = function (letter) {
    if (!V.isMasterAdmin || !V.isMasterAdmin()) return;
    var L = (typeof lang === 'number' && lang >= 0 && lang <= 4) ? lang : 1;
    var pos = V.curRolePos();
    V.showConfirmModal({
      icon: '🗑️',
      title: (['삭제: ', 'Delete: ', 'Xóa: ', '删除: ', '削除: '][L]) + letter,
      message: ['이 항목을 목록에서 삭제할까요?', 'Remove this option from the list?', 'Xóa mục này khỏi danh sách?', '从列表中删除此项？', 'この項目をリストから削除しますか？'][L],
      confirmText: ['삭제', 'Delete', 'Xóa', '删除', '削除'][L],
      confirmColor: '#dc2626',
      onConfirm: function () {
        var letters = V.getQuoterLetters(pos).filter(function (l) { return l !== letter; });
        V.saveQuoterLetters(letters, pos);
        V.renderPersonPicker();
      },
    });
  };

  // ═════════════════════════════════════════════════════════════════════════
  //  Multi-Date Master Booking — 여러 날짜 · 여러 서비스를 한 묶음으로 예약한다.
  //  (18.11.26 PDF #11)
  //   · Day 목록은 카드 대신 한 줄짜리 표(날짜 · 서비스 선택 · ⧉ · ✕) — 공간 최소화
  //   · Day 마다 서비스(1-A / 2-B …)를 따로 고른다
  //   · 다음 Day 로 가면 "바로 전날" 값이 자동으로 채워진다 (날짜는 +1일)
  //   · 한 번만 입력하는 정보(Booking No / 예약 플랫폼 / 이름 / 연락처)는 상단 검은 박스로 옮긴다
  //   · 검은 박스(텍스트 출력)는 Day 1…N 전체를 한 번에 — 같은 줄은 위에 공통으로,
  //     다른 줄만 Day 별로 따로 나열한다 (Day1: AB-1C / Day2: AB-2C → 공통 AC, Day1 B-1, Day2 B-2)
  //   · Day 를 오가도 Booking No · Time Stamp · 담당자 이니셜은 초기화되지 않는다
  // ═════════════════════════════════════════════════════════════════════════
  V.MDB_KEY = 'app_v2_mdb';

  // '1-A' -> 'AP' 역색인 (V.NAV 가 정본)
  V.CODE2SVC = {};
  V.MDB_CODES = [];
  try {
    V.NAV.forEach(function (g) {
      g.children.forEach(function (c) {
        if (c.badge && c.svc && !V.CODE2SVC[c.badge]) { V.CODE2SVC[c.badge] = c.svc; V.MDB_CODES.push(c.badge); }
      });
    });
  } catch (e) {}
  /** svc('AP') -> 화면 배지('1-A'). 같은 svc 를 쓰는 배지가 여럿이면 지금 열린 메뉴를 우선한다. */
  V.mdbCodeOf = function (svc) {
    if (V.activeNavSub && V.CODE2SVC[V.activeNavSub] === svc) return V.activeNavSub;
    for (var i = 0; i < V.MDB_CODES.length; i++) if (V.CODE2SVC[V.MDB_CODES[i]] === svc) return V.MDB_CODES[i];
    return '';
  };

  var MDBT = {
    add:    ['＋ 여러 날짜 예약 추가', '+ Add Multi-Date Booking', '+ Thêm đặt nhiều ngày', '+ 添加多日预订', '+ 複数日予約を追加'],
    master: ['#묶음 예약번호', '#Master Booking No', '#Số đặt chỗ tổng', '#主预订号', '#マスター予約番号'],
    split:  ['여러 날짜 일정', 'Multi-Date Schedule', 'Lịch nhiều ngày', '多日日程', '複数日日程'],
    found:  ['문의글에서 {n}개 일정 감지', '{n} schedules detected in the inquiry', 'Phát hiện {n} lịch trong tin nhắn', '从咨询中识别出{n}个日程', '問い合わせから{n}件の日程を検出'],
    apply:  ['전체 적용 ({n}개 일정)', 'Master Apply ({n} schedules)', 'Áp dụng tất cả ({n} lịch)', '全部应用 ({n}个日程)', '一括適用 ({n}件)'],
    prev:   ['← 이전', '← Prev', '← Trước', '← 上一天', '← 前へ'],
    next:   ['다음', 'Next', 'Tiếp', '下一天', '次へ'],
    day:    ['Day {n}', 'Day {n}', 'Ngày {n}', '第{n}天', 'Day {n}'],
    none:   ['문의글에서 일정을 찾지 못했습니다. 날짜와 서비스코드(예: 11/18 1-A)를 포함해 주세요.', 'No schedules found. Include a date and a service code (e.g. 11/18 1-A).', 'Không tìm thấy lịch. Hãy ghi ngày và mã dịch vụ (vd: 11/18 1-A).', '未找到日程。请包含日期和服务代码（如 11/18 1-A）。', '日程が見つかりません。日付とサービスコード（例: 11/18 1-A）を含めてください。'],
    dup:    ['이 일정 복제 (다음날)', 'Duplicate to next day', 'Nhân bản sang ngày sau', '复制到下一天', '翌日に複製'],
    del:    ['이 일정 삭제', 'Remove this day', 'Xóa ngày này', '删除此日', 'この日を削除'],
    addDay: ['＋ Day 추가', '+ Add day', '+ Thêm ngày', '+ 添加一天', '+ 日を追加'],
    exit:   ['묶음 종료', 'Exit multi-date', 'Thoát nhiều ngày', '退出多日', '複数日を終了'],
    made:   ['{n}개 일정이 생성되었습니다', '{n} schedules created', 'Đã tạo {n} lịch', '已创建{n}个日程', '{n}件の日程を作成しました'],
    once:   ['한 번만 입력', 'Entered once', 'Nhập một lần', '只需填写一次', '一度だけ入力'],
    plat:   ['예약 플랫폼', 'Booking Platform', 'Nền tảng đặt chỗ', '预订平台', '予約プラットフォーム'],
    svc:    ['서비스', 'Service', 'Dịch vụ', '服务', 'サービス'],
    date:   ['날짜', 'Date', 'Ngày', '日期', '日付'],
    common: ['공통 (Day 1–{n})', 'Common (Day 1–{n})', 'Chung (Ngày 1–{n})', '共同 (第1–{n}天)', '共通 (Day 1–{n})'],
    pend:   ['미입력', 'not entered yet', 'chưa nhập', '未填写', '未入力'],
    lock:   ['{d} 은(는) {c} 일정입니다 — 서비스는 왼쪽 일정표에서 바꾸세요', '{d} is booked as {c} — change the service in the schedule table', '{d} là {c} — đổi dịch vụ trong bảng lịch bên trái', '{d} 为 {c} — 请在日程表中更改服务', '{d} は {c} です — サービスは日程表で変更してください'],
    total:  ['합계 (Day 1–{n})', 'Total (Day 1–{n})', 'Tổng (Ngày 1–{n})', '合计 (第1–{n}天)', '合計 (Day 1–{n})'],
    perDay: ['Day 별', 'per day', 'theo ngày', '按天', 'Day別'],
    saveAll: ['📋 저장&복사 (Day 1–{n} 전체)', '📋 Save & Copy (all Day 1–{n})', '📋 Lưu & Sao chép (Ngày 1–{n})', '📋 保存并复制 (第1–{n}天)', '📋 保存&コピー (Day 1–{n})'],
    savedAll: ['Day 1–{n} 전체를 이력(History)에 저장했습니다 ✓', 'Saved all Day 1–{n} to History ✓', 'Đã lưu Ngày 1–{n} vào Lịch sử ✓', '已将第1–{n}天全部保存到历史 ✓', 'Day 1–{n} を履歴に保存しました ✓'],
    days:   ['{n}일', '{n} days', '{n} ngày', '{n}天', '{n}日間'],
    early:  ['다음 일정은 전날보다 이른 날짜로 입력할 수 없습니다 (같은 날은 가능) — {n} 이후로 선택하세요', 'A later day cannot be earlier than the day before (same day is OK) — pick {n} or later', 'Ngày sau không được sớm hơn ngày trước (cùng ngày thì được) — chọn từ {n} trở đi', '后一天的日期不能早于前一天（同一天可以）— 请选择 {n} 或之后', '次の日程は前日より前の日付にできません（同日は可）— {n} 以降を選んでください'],
  };
  V.mdbLockMsg = function (i, d) {
    return mdbx('lock').replace('{d}', mdbx('day', i + 1)).replace('{c}', d.code + ' ' + V.mdbSvcName(d.svc));
  };
  /** k: 문구 키, n: {n} 치환값, L: 언어 인덱스(생략 시 화면 언어) */
  var mdbx = function (k, n, L) {
    if (L == null) L = V.curLang();
    var s = (MDBT[k] && (MDBT[k][L] || MDBT[k][1])) || '';
    return n == null ? s : s.replace('{n}', n);
  };
  var outLang = function () { return (typeof transLang === 'number' && transLang >= 0 && transLang <= 4) ? transLang : V.curLang(); };

  // 한 번만 입력하는 정보 — 상단 박스로 옮기는 행
  V.MDB_COMMON_ROWS = ['engName', 'phone', 'messenger'];
  V.MDB_COMMON_IDS = ['engName', 'phone', 'messenger', 'messengerType', 'calPlatform'];

  V.mdbGet = function () {
    if (V._mdb) return V._mdb;
    try { V._mdb = JSON.parse(localStorage.getItem(V.MDB_KEY) || 'null'); } catch (e) { V._mdb = null; }
    return V._mdb;
  };
  V.mdbSet = function (st) {
    V._mdb = st;
    try { st ? localStorage.setItem(V.MDB_KEY, JSON.stringify(st)) : localStorage.removeItem(V.MDB_KEY); } catch (e) {}
  };
  V.mdbActive = function () { var s = V.mdbGet(); return !!(s && s.days && s.days.length); };

  V.mdbNewNo = function () {
    var d = new Date(), p = function (x) { return String(x).padStart(2, '0'); };
    return 'M-' + String(d.getFullYear()).slice(2) + p(d.getMonth() + 1) + p(d.getDate()) +
      '_' + String(Math.floor(Math.random() * 9000) + 1000);
  };

  /** MM/DD (+옵션 YYYY) -> ISO. 연도가 없고 날짜가 이미 지났으면 내년으로 본다. */
  V.mdbIso = function (mo, da, yr) {
    var now = new Date(), y = yr || now.getFullYear();
    var iso = y + '-' + String(mo).padStart(2, '0') + '-' + String(da).padStart(2, '0');
    if (!yr) {
      var t = new Date(iso + 'T00:00:00'), today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
      if (t < today) iso = (y + 1) + '-' + String(mo).padStart(2, '0') + '-' + String(da).padStart(2, '0');
    }
    return iso;
  };
  V.mdbAddDays = function (iso, n) {
    var p = V.parseDateText(iso); if (!p) return '';
    var t = new Date(p.y, p.mo - 1, p.d + n);
    return V.isoDate({ y: t.getFullYear(), mo: t.getMonth() + 1, d: t.getDate() });
  };
  V.mdbShortDate = function (iso) {
    var p = V.parseDateText(iso); if (!p) return '';
    var dt = new Date(p.y, p.mo - 1, p.d), L = V.curLang();
    return String(p.d).padStart(2, '0') + '/' + String(p.mo).padStart(2, '0') + ' ' + ((V.dateWeekdays[L] || V.dateWeekdays[1])[dt.getDay()] || '');
  };

  var MDB_KW = [
    [/공항\s*픽업|airport\s*pick|đón\s*sân\s*bay/i, '1-A'],
    [/공항\s*샌딩|drop\s*-?\s*off|tiễn\s*sân\s*bay/i, '1-B'],
    [/카\s*투어|차량\s*대절|car\s*tour|accommodation/i, '2-A'],
    [/택시|taxi/i, '3-A'],
  ];

  /** 붙여넣은 문의글 -> [{code, svc, date, raw}] */
  V.mdbParse = function (text) {
    var out = [];
    String(text || '').split(/\r?\n/).forEach(function (ln) {
      if (!ln.trim()) return;
      var m = /(?:^|[^\d])([1-4])\s*-\s*([A-Ca-c])(?![\w-])/.exec(ln);
      var code = m ? (m[1] + '-' + m[2].toUpperCase()) : null;
      if (!code) {
        for (var i = 0; i < MDB_KW.length; i++) { if (MDB_KW[i][0].test(ln)) { code = MDB_KW[i][1]; break; } }
      }
      if (!code || !V.CODE2SVC[code]) return;
      var d = /(\d{1,2})\s*[\/.\-]\s*(\d{1,2})/.exec(ln);
      out.push({
        code: code, svc: V.CODE2SVC[code],
        date: d ? V.mdbIso(parseInt(d[1], 10), parseInt(d[2], 10)) : '',
        raw: ln.trim(),
      });
    });
    return out;
  };

  V.mdbSvcName = function (svc, L) {
    try { return V.lt(T[svc].name, L == null ? V.curLang() : L) || svc; } catch (e) { return svc; }
  };
  V.mdbTabLabel = function (d, i) {
    return '[' + mdbx('day', i + 1) + '] ' + d.code + ' ' + V.mdbSvcName(d.svc);
  };

  /** 한 번만 입력하는 값 — 지금 화면(상단 박스)에서 읽는다 */
  V.mdbCommonVals = function () {
    var o = {};
    V.MDB_COMMON_IDS.forEach(function (id) { var el = $('f_' + id); if (el) o[id] = el.value; });
    return o;
  };

  /** 지금 화면의 입력값을 현재 Day 에 저장한다. */
  V.mdbStash = function () {
    var st = V.mdbGet(); if (!st) return;
    var d = st.days[st.cur]; if (!d) return;
    // 18.11.26 (13): 화면에 지금 Day 의 값이 올라와 있을 때만 저장한다 — 새로고침·초기화·이력 복원 직후의
    // 빈 화면을 그 Day 에 덮어써서 입력 내용이 사라지던 문제
    if (!V.mdbOwns(st)) return;
    try {
      if (typeof collectCurrentValues === 'function') {
        var v = collectCurrentValues();
        V.MDB_COMMON_IDS.forEach(function (id) { delete v[id]; });
        if (JSON.stringify(d.vals || {}) !== JSON.stringify(v)) d.tkey = null;
        d.vals = v;
        var p = V.parseDateText(v.date || v.pickupDT || '');
        if (p) {
          var iso = V.isoDate(p);
          // 손으로 다른 날짜를 넣으면 그 Day 는 수동 날짜 (자동 +1일 대상에서 빠진다)
          if (iso !== d.date) { d.date = iso; if (st.cur > 0) d.dateAuto = false; }
        }
      }
    } catch (e) {}
    var cv = V.mdbCommonVals();
    // 플랫폼 칸이 잠깐 비어 보이는 순간(다시 그리는 중)에 저장된 값을 지우지 않는다
    if (st.common && !cv.calPlatform && st.common.calPlatform && !V._platCleared) cv.calPlatform = st.common.calPlatform;
    st.common = cv;
    V.mdbPropagate(st, st.cur + 1);
    V.mdbSet(st);
  };

  /** 화면(폼)에 올라와 있는 Day 표시 — mdbGoto 가 그 Day 값을 화면에 올린 뒤에만 설정된다 */
  V.mdbOwnKey = function (st) { return st ? st.masterNo + ':' + st.cur : ''; };
  V.mdbOwns = function (st) {
    st = st || V.mdbGet();
    var d = st && st.days && st.days[st.cur];
    return !!(d && V._mdbFormFor === V.mdbOwnKey(st) && typeof curSvc !== 'undefined' && curSvc === d.svc && $('fieldsContainer'));
  };
  /** 새로고침 뒤 등 화면이 비어 있으면 지금 Day 를 다시 불러온다 */
  V.mdbResume = function () {
    var st = V.mdbGet(); if (!st || !st.days || !st.days[st.cur] || V.mdbOwns(st) || V._mdbBusy) return;
    try { V.mdbGoto(st.cur, true); } catch (e) {}
  };

  /**
   * 18.11.26 (12): Day 1 날짜가 정해지면 다음 Day 들은 +1일씩 자동 (손으로 바꾼 Day 는 그대로),
   * 그리고 각 Day 는 바로 전날 값을 카테고리대로 이어받는다 — 손으로 고친 칸은 그대로 두고
   * 자동으로 들어간 칸(d.auto 와 같은 값)만 전날 값을 따라간다. 아직 안 연 Day 도 미리 채워서
   * 검은 박스에 모든 Day 가 나오게 한다.
   */
  V.mdbPropagate = function (st, from) {
    if (!st || !st.days) return;
    for (var i = Math.max(1, from || 1); i < st.days.length; i++) {
      var d = st.days[i], prev = st.days[i - 1];
      if (d.dateAuto !== false && prev.date) {
        var nd = V.mdbAddDays(prev.date, 1);
        if (nd && nd !== d.date) { d.date = nd; d.tkey = null; }
      }
      if (prev.vals) {
        var c = V.mdbCarry(prev.vals, prev.svc, d.svc);
        d.vals = d.vals || {}; d.auto = d.auto || {};
        // 공항명·도시는 바로 전날에 없으면 그 전 Day 들에서 찾는다 (예: 1-A 공항 → 며칠 뒤 1-B 공항)
        var tcat = V.SIX_CAT_OF[d.svc] || {};
        Object.keys(tcat).forEach(function (id) {
          var kd = V.mdbKind(d.svc, id);
          if ((kd !== 'airport' && kd !== 'city') || String(c[id] || '').trim()) return;
          for (var j = i - 2; j >= 0; j--) {
            var pd = st.days[j], pv = pd.vals || {}, pc = V.SIX_CAT_OF[pd.svc] || {};
            var hit = Object.keys(pc).filter(function (pid) { return V.mdbKind(pd.svc, pid) === kd && String(pv[pid] || '').trim(); })[0];
            if (hit) { c[id] = pv[hit]; break; }
          }
        });
        Object.keys(c).forEach(function (k) {
          var cur = d.vals[k];
          var isAuto = Object.prototype.hasOwnProperty.call(d.auto, k) && d.auto[k] === cur;
          var isDef = !Object.prototype.hasOwnProperty.call(d.auto, k) && Object.prototype.hasOwnProperty.call(V.MDB_DEFAULTS, k) && V.MDB_DEFAULTS[k] === cur;
          if (cur == null || String(cur).trim() === '' || isAuto || isDef) {
            if (cur !== c[k]) { d.vals[k] = c[k]; d.tkey = null; }
            d.auto[k] = c[k];
          }
        });
      }
      if (d.vals && d.date) {
        var fd = V.formatDateForLang(d.date);
        if (V.parseDateText(d.vals.date || '') ? V.isoDate(V.parseDateText(d.vals.date)) !== d.date : true) { d.vals.date = fd; d.tkey = null; }
      }
    }
    V.mdbFixOrder(st);
  };
  /** Day i 가 가질 수 있는 가장 이른 날짜 = 그 앞 Day 들 중 마지막으로 정해진 날짜 */
  V.mdbMinDate = function (st, i) {
    if (!st || !st.days) return '';
    for (var j = i - 1; j >= 0; j--) if (st.days[j] && st.days[j].date) return st.days[j].date;
    return '';
  };
  /** 19.11.26 (15): 다음 Day 가 전날보다 이르면 전날 날짜로 맞춘다 (같은 날은 그대로). 바뀐 Day 번호 목록 */
  V.mdbFixOrder = function (st) {
    var fixed = [];
    if (!st || !st.days) return fixed;
    for (var i = 1; i < st.days.length; i++) {
      var d = st.days[i], mn = V.mdbMinDate(st, i);
      if (!d.date || !mn || d.date >= mn) continue;
      d.date = mn; d.tkey = null;
      if (d.vals) d.vals.date = V.formatDateForLang(mn);
      fixed.push(i);
    }
    return fixed;
  };

  V.mdbApplyVals = function (vals, quiet) {
    if (!vals) return;
    var sk = $('f_skipFields'); V._skipVal = vals.skipFields || ''; if (sk) sk.value = V._skipVal;
    // 이 Day 에 없는 값은 비운다 — 안 그러면 앞 Day 의 금액·기사 등이 화면에 남아 다음 Day 로 새어 들어간다
    try {
      var now = typeof collectCurrentValues === 'function' ? collectCurrentValues() : {};
      Object.keys(now).forEach(function (k) {
        if (V.MDB_COMMON_IDS.indexOf(k) !== -1 || Object.prototype.hasOwnProperty.call(vals, k)) return;
        var el = $('f_' + k);
        if (el && (el.tagName === 'TEXTAREA' || (el.tagName === 'INPUT' && el.type !== 'hidden' && el.type !== 'checkbox'))) el.value = '';
      });
    } catch (e) {}
    Object.keys(vals).forEach(function (k) {
      if (V.MDB_COMMON_IDS.indexOf(k) !== -1) return;
      var el = $('f_' + k);
      if (!el || typeof vals[k] !== 'string') return;
      // select 에 그 값의 option 이 없으면 값이 조용히 버려진다 — 먼저 만들어 둔다
      if (el.tagName === 'SELECT' && vals[k]) V.ensureOption(el, vals[k]);
      el.value = vals[k];
    });
    // 기사 배정(Z-1234)은 화면에서 태그+번호 두 칸으로 나뉘어 있다
    try {
      var dn = vals.driverNick, tag = $('f_driverTag'), num = $('f_driverNum');
      if (typeof dn === 'string' && tag && num) {
        var t = ''; Array.prototype.forEach.call(tag.options, function (o) { if (o.value && dn.indexOf(o.value) === 0 && o.value.length > t.length) t = o.value; });
        tag.value = t; num.value = t ? dn.slice(t.length) : dn;
      }
    } catch (e) {}
    // 결제방식에 따라 보이는 결제 행(P1/P2/P3/N)이 달라지므로 그 상태도 같이 맞춘다
    try {
      if (typeof vals.payment === 'string' && vals.payment && typeof onPaymentChange === 'function') {
        var was = V._mdbBusy; V._mdbBusy = true;
        try { onPaymentChange(vals.payment); } finally { V._mdbBusy = was; }
      }
    } catch (e) {}
    try { V.refreshSkipUi(); } catch (e) {}
    if (!quiet) { try { if (typeof updatePreview === 'function') updatePreview(); } catch (e) {} }
  };
  /** select 에 그 값의 option 이 없으면 (관리자가 추가한 플랫폼 등) 먼저 만들어 둔다 */
  V.ensureOption = function (sel, v) {
    if (!sel || sel.tagName !== 'SELECT' || !v) return;
    var has = Array.prototype.some.call(sel.options, function (o) { return o.value === v; });
    if (!has) { var o = document.createElement('option'); o.value = v; o.textContent = v; sel.appendChild(o); }
  };
  V.mdbApplyCommon = function (c) {
    if (!c) return;
    V.MDB_COMMON_IDS.forEach(function (id) {
      var el = $('f_' + id);
      if (!el || typeof c[id] !== 'string' || c[id] === '' || el.value === c[id]) return;
      V.ensureOption(el, c[id]);
      el.value = c[id];
    });
    V.redecorate('f_calPlatform'); V.redecorate('f_messengerType');
  };
  V.redecorate = function (selId) {
    try { var s = V.CDD_STATE && V.CDD_STATE[selId]; if (s && s.opts && $(selId)) V.decorateCustomDropdown(s.opts); } catch (e) {}
  };

  /**
   * 서비스 전환 — selectSvc() 는 Booking No / Time Stamp / 담당자 이니셜을 초기화하므로
   * 묶음 안에서 Day 를 오갈 때는 그 값들을 보존한다 (묶음 = Booking No 하나).
   */
  V.mdbSwitchSvc = function (svc) {
    if (typeof selectSvc !== 'function') return;
    var tid = $('taskId'), keep = {};
    try {
      keep.tid = tid ? tid.textContent : null;
      keep.ce = tid ? tid.contentEditable : null;
      keep.sid = _serviceIdSet; keep.m = _markL; keep.f = _frontL; keep.b = _backL;
    } catch (e) {}
    var code = V.mdbCodeOf(svc);
    if (code) V.activeNavSub = code;
    try { if (V.syncServiceFields) V.syncServiceFields(svc); } catch (e) {}
    selectSvc(svc);
    try {
      if (keep.tid != null && tid) { tid.textContent = keep.tid; tid.contentEditable = keep.ce; }
      _serviceIdSet = keep.sid; _markL = keep.m; _frontL = keep.f; _backL = keep.b;
      if (typeof _syncTsBtn === 'function') _syncTsBtn();
    } catch (e) {}
  };

  /**
   * 전날 값 → 새 Day 값 (18.11.26 PDF (5) 3번: "날짜 변경 시 카테고리를 따라 자동 복제").
   * 같은 id 는 그대로, 서비스가 다르면 6개 카테고리를 따라 옮긴다 — 같은 카테고리를 우선하되
   * 값의 종류(숙소/공항/도시)가 맞을 때만. 예) 1-A Drop off(숙소) → 다음날 2-A Pick up·Drop off(숙소),
   * 공항명은 숙소 칸으로 들어가지 않는다.
   */
  V.mdbKind = function (svc, id) { return id === 'tourName' && svc !== 'TT' ? null : (V.FIELD_KIND[id] || null); };
  // 다음 Day 로 넘기지 않는 값: 날짜 · 금액 · 기사 배정 · 항공편명(그날 비행기만의 값) · 입력 안함 표시
  // 18.11.26 (17): 다음 Day 는 전날의 모든 정보(결제 정보 · 기사 · 항공편 포함)를 기본값으로 이어받는다 — 날짜만 제외
  V.MDB_NOCARRY = /^(date|pickupDT|returnDT|skipFields$|multiDay$|cmpNote)/;
  // 화면이 처음 그려질 때 자동으로 들어가는 기본값 — 사용자가 고른 값이 아니므로 전날 값으로 채워도 된다
  V.MDB_DEFAULTS = { payment: '결제2) 예약금+현지금', payStatus: '결제대기', payLocalMethod: '기사님께 전달', payCvtCur: 'VND',
    payCvtMethod: '계좌이체', curSel: 'JPY', payPlatform: '네이버 결제금' };
  /**
   * 18.11.26 (12) "Next" 기본값: 2.시간 · 3.Pick up(전날 묵은 주소) · 5.인원수 · 6.짐양 (+메모·차량·결제방식).
   *  - 시간: 같은 종류끼리만 (투어 from/to ↔ 투어, 단순 시간 ↔ 단순 시간)
   *  - Pick up(숙소): 전날 Drop off(숙소) → 없으면 전날 Pick up(숙소). 공항명은 공항 칸으로만.
   *  - Drop off(숙소): 전날 Drop off 에서만.
   * sameDay(같은 Day 의 서비스만 바꿀 때): Pick up ← Pick up 을 먼저.
   */
  V.mdbCarry = function (prevVals, prevSvc, svc, sameDay) {
    prevVals = prevVals || {};
    var v = {};
    Object.keys(prevVals).forEach(function (k) {
      if (sameDay ? /^(skipFields)$/.test(k) : V.MDB_NOCARRY.test(k)) return;
      v[k] = prevVals[k];
    });
    if (typeof T === 'undefined' || !T[svc]) return v;
    var pcat = V.SIX_CAT_OF[prevSvc] || {}, tcat = V.SIX_CAT_OF[svc] || {};
    T[svc].fields.forEach(function (f) {
      var id = f[0], c = tcat[id], k = V.mdbKind(svc, id);
      if (!c || !k) return;                               // 인원수·짐양 등은 같은 id 그대로
      if (sameDay && prevSvc === svc) return;
      var cands = Object.keys(pcat).filter(function (pid) {
        return V.mdbKind(prevSvc, pid) === k && String(prevVals[pid] || '').trim() && (k !== 'hotel' || c !== 4 || pcat[pid] === 4);
      });
      var rank = function (pid) {
        if (k === 'hotel' && c === 3) return sameDay ? (pcat[pid] === 3 ? 0 : 1) : (pcat[pid] === 4 ? 0 : 1);
        return pid === id ? 0 : (pcat[pid] === c ? 1 : 2);
      };
      cands.sort(function (a, b) { return rank(a) - rank(b); });
      v[id] = cands.length ? prevVals[cands[0]] : '';
    });
    return v;
  };

  /** Day i 로 이동 — 현재 값 저장 → 서비스 전환 → 그 Day 값 복원(없으면 전날 값 복제) */
  V.mdbGoto = function (i, noStash) {
    var st = V.mdbGet(); if (!st || !st.days[i]) return;
    if (!noStash) V.mdbStash();
    st = V.mdbGet();
    // 바로 전날 값(카테고리별)을 기본값으로 — 빈 칸과 자동으로 들어간 칸만 (손으로 고친 칸은 유지)
    V.mdbPropagate(st, 1);
    var d = st.days[i];
    if (!d.vals) { d.vals = {}; if (d.date) d.vals.date = V.formatDateForLang(d.date); }
    st.cur = i; V.mdbSet(st);
    V._mdbBusy = true;
    try {
      if (typeof curSvc === 'undefined' || curSvc !== d.svc) V.mdbSwitchSvc(d.svc);
      else if (V.mdbCodeOf(d.svc)) V.activeNavSub = V.mdbCodeOf(d.svc);
      V.mdbApplyVals(d.vals, true);
      V.mdbApplyCommon(st.common);
      V._mdbFormFor = V.mdbOwnKey(st);
    } finally { V._mdbBusy = false; }
    try { if (V.updateActiveBadge) V.updateActiveBadge(); } catch (e) {}
    V.mdbRenderBar();
    V.mdbRenderSplitter();
    try { V.buildGrid(); } catch (e) {}
    try { if (typeof updatePreview === 'function') updatePreview(); } catch (e) {}
    V.mdbGuardLoaded();
  };

  /**
   * 18.11.26 (14): Day 를 불러온 직후, 사용자가 아무것도 입력하지 않았는데 화면 값이 바뀌면
   * (뒤늦게 도는 드롭다운 재장식·결제방식 연동 등) 그 Day 에 저장돼 있던 값을 다시 올리고 그대로 지킨다.
   */
  V.mdbGuardLoaded = function () {
    var st = V.mdbGet(); if (!st) return;
    var d = st.days[st.cur]; if (!d || !d.vals) return;
    var snap = JSON.parse(JSON.stringify(d.vals)), key = V.mdbOwnKey(st), t0 = V._mdbUserTs || 0;
    var check = function () {
      var s2 = V.mdbGet(); if (!s2 || V._mdbBusy || V.mdbOwnKey(s2) !== key || !V.mdbOwns(s2)) return;
      if ((V._mdbUserTs || 0) !== t0) return;            // 그 사이 사용자가 고쳤으면 사용자 입력이 우선
      var now = typeof collectCurrentValues === 'function' ? collectCurrentValues() : {};
      var bad = Object.keys(snap).filter(function (k) {
        return V.MDB_COMMON_IDS.indexOf(k) === -1 && Object.prototype.hasOwnProperty.call(now, k) &&
          String(snap[k] || '') !== '' && String(now[k] || '') !== String(snap[k]);
      });
      if (!bad.length) return;
      V._mdbBusy = true;
      try { V.mdbApplyVals(snap, true); } finally { V._mdbBusy = false; }
      var d2 = s2.days[s2.cur]; d2.vals = JSON.parse(JSON.stringify(snap)); d2.tkey = null;
      V.mdbSet(s2);
      try { if (typeof updatePreview === 'function') updatePreview(); } catch (e) {}
    };
    [30, 150, 600].forEach(function (ms) { setTimeout(check, ms); });
  };
  /** 실시간 저장: 칸에 입력할 때마다 지금 Day 에 바로 저장 (+ 사용자 입력 시각 기록) */
  V.mdbInstallLive = function () {
    if (V._mdbLiveOn) return; V._mdbLiveOn = true;
    var mark = function (e) {
      if (!e.isTrusted) return;
      var t = e.target;
      if (t && t.closest && t.closest('#lv2MdbBar .lv2-mdb-tabs, #lv2MdbBar .lv2-mdb-steps, #lv2MdbSplit')) return;
      V._mdbUserTs = Date.now() + Math.random();
    };
    ['input', 'change', 'keydown', 'mousedown'].forEach(function (ev) { document.addEventListener(ev, mark, true); });
    var live = function (e) {
      var t = e.target;
      if (!t || !t.id || !/^f_/.test(t.id) || V._mdbBusy || !V.mdbActive()) return;
      setTimeout(function () { try { if (!V._mdbBusy) V.mdbStash(); } catch (er) {} }, 0);
    };
    document.addEventListener('input', live, false);
    document.addEventListener('change', live, false);
    // 19.11.26 (15): 날짜 칸에 전날보다 이른 날짜를 직접 쓰면 → 칸을 벗어날 때 전날 날짜로 바로잡고 알린다
    document.addEventListener('focusout', function (e) {
      var t = e.target;
      if (!t || (t.id !== 'f_date' && t.id !== 'f_pickupDT') || !V.mdbActive()) return;
      setTimeout(function () {
        try {
          var st = V.mdbGet(), mn = V.mdbMinDate(st, st.cur), p = V.parseDateText(t.value);
          if (!mn || !p || V.isoDate(p) >= mn) return;
          t.value = V.formatDateForLang(mn) + V.dateTimeTail(t.value);
          t.dispatchEvent(new Event('input', { bubbles: true }));
          try { toast(mdbx('early', V.formatDateForLang(mn)), 'warn'); } catch (er) {}
          V.mdbRenderSplitter(); V.mdbRenderBar();
          if (typeof updatePreview === 'function') updatePreview();
        } catch (er) {}
      }, 0);
    }, true);
    // 다른 탭에서 묶음이 바뀌면 이 탭의 캐시도 새로 읽는다 (낡은 캐시로 덮어쓰지 않게)
    window.addEventListener('storage', function (e) {
      if (e.key !== V.MDB_KEY) return;
      V._mdb = null;
      try { if (V.mdbActive()) { V.mdbRenderBar(); V.mdbRenderSplitter(); } } catch (er) {}
    });
  };

  /**
   * 18.11.26 (14) 재요청: 결제 정보 금액이 사라지던 원인 — 화면을 다시 그리거나(renderChecklist) Day 를 불러올 때
   * index.html 의 onPaymentChange() 가 결제방식 규칙(예: 결제1 = 현지금·기사비·정산금 없음)대로 "숨김 행"의 금액을
   * 지워 버린다. 그런데 행은 다시 그린 뒤 모두 보이므로 사용자는 그 칸에 금액을 넣고, 다음 복원 때 그 금액이 지워졌다.
   * 복원(다시 그리기 · Day 불러오기) 중에는 이미 들어 있던 금액을 절대 지우지 않고 그 행을 보여 준다.
   * 사용자가 결제방식을 직접 바꿀 때의 동작은 그대로.
   */
  V.PAY_KEEP = [['payLocal', 'payRow11'], ['payFee', 'payRow12'], ['payBooking', 'payRow13'], ['payCvt', 'payRow13'],
    ['payNaver', 'payRow14'], ['payAgencyFee', 'payRowAgency'], ['payAgencyMethod', '']];
  V.installPayKeep = function () {
    if (V._payKeepOn || typeof window.onPaymentChange !== 'function' || typeof window.renderChecklist !== 'function') return;
    V._payKeepOn = true; V._payRestoring = 0;
    var origPay = window.onPaymentChange;
    window.onPaymentChange = function () {
      var keep = V._payRestoring > 0 || V._mdbBusy, before = {};
      if (keep) V.PAY_KEEP.forEach(function (p) { var e = $('f_' + p[0]); if (e && String(e.value || '').trim()) before[p[0]] = e.value; });
      var r = origPay.apply(this, arguments);
      if (keep) {
        var back = false;
        V.PAY_KEEP.forEach(function (p) {
          if (!Object.prototype.hasOwnProperty.call(before, p[0])) return;
          var e = $('f_' + p[0]); if (!e) return;
          if (e.value !== before[p[0]]) { if (e.tagName === 'SELECT') V.ensureOption(e, before[p[0]]); e.value = before[p[0]]; back = true; }
          var row = p[1] && $(p[1]); if (row && row.style.display === 'none') row.style.display = 'flex';
        });
        if (back && !V._mdbBusy) { try { if (typeof updatePreview === 'function') updatePreview(); } catch (e) {} }
      }
      return r;
    };
    var origRender = window.renderChecklist;
    window.renderChecklist = function () {
      V._payRestoring++;
      try { return origRender.apply(this, arguments); } finally { V._payRestoring--; }
    };
  };

  /**
   * 19.11.26 (15): 이력(History)에서 불러와 수정하는 중에는 "Submit" → "Resubmit".
   * 다시 제출하면 submitFromPreview() 가 새 카드를 만들지 않고 불러온 기존 항목을 덮어써서 저장한다 (updateLogEntry).
   */
  var RSB = {
    lbl: ['🔄 재제출', '🔄 Resubmit', '🔄 Gửi lại', '🔄 重新提交', '🔄 再提出'],
    tip: ['이력에서 불러온 예약 — 재제출하면 기존 정보를 덮어써서 저장합니다', 'Loaded from History — Resubmit overwrites the existing record', 'Mở từ Lịch sử — Gửi lại sẽ ghi đè thông tin cũ', '从历史记录载入 — 重新提交将覆盖原有信息', '履歴から読み込み — 再提出で既存の情報を上書き保存します'],
  };
  /**
   * 18.11.26 (17): 상단 제목 — "## … ##" 대신 "# …" 하나 (시스템 전체), "Pickup" → "Pick up",
   * 1-A 공항픽업 · 1-B 공항샌딩은 "Name of the airport" 칸의 공항 이름이 제목에 자동으로 들어간다.
   *  예) ## Airport Pickup (Airport→Hotel) ## → # Narita Airport Pick up (Airport→Hotel)
   */
  V.AIRPORT_HDR_SVCS = ['AP', 'AS'];
  V.airportBaseName = function (v) {
    var s = String(v || '').replace(/\s+/g, ' ').trim();
    if (!s) return '';
    s = s.replace(/\b(?:international\s+)?airports?\b/ig, function (m) { return /international/i.test(m) ? 'International' : ''; })
      .replace(/공항|국제공항|sân\s*bay(?:\s*quốc\s*tế)?|国际机场|机场|国際空港|空港/ig, ' ').replace(/\s+/g, ' ').trim();
    // 영문은 단어 첫 글자만 대문자로 (narita → Narita)
    return s.replace(/(^|[\s\-\/])([a-z])/g, function (m, a, b) { return a + b.toUpperCase(); });
  };
  V.fmtHeader = function (hdr, svc, L) {
    var h = String(hdr || '');
    if (!h) return h;
    h = h.replace(/^\s*#{2,}\s*/, '# ').replace(/\s*#{2,}\s*$/, '');
    if (!/^#\s/.test(h)) return h;
    try {
      if (V.AIRPORT_HDR_SVCS.indexOf(svc) !== -1 && T[svc] && T[svc].hdr) {
        var name = V.airportBaseName(($('f_airport') || {}).value);
        if (name) {
          var base = String(T[svc].hdr[L] || '').replace(/^\s*#{2,}\s*/, '').replace(/\s*#{2,}\s*$/, '');
          var nb = [
            function (x) { return x.replace(/^주요도시\s*/, name + ' '); },
            function (x) { return x.replace(/Airport Pickup/, name + ' Airport Pickup').replace(/Airport Drop-off/, name + ' Airport Drop off'); },
            function (x) { return x.replace(/Sân Bay/, 'Sân Bay ' + name); },
            function (x) { return x.replace(/^机场/, name + '机场'); },
            function (x) { return x.replace(/^空港/, name + '空港'); },
          ][L];
          var named = nb ? nb(base) : base;
          if (named !== base) h = '# ' + named;
        }
      }
    } catch (e) {}
    if (L === 1) h = h.replace(/Pickup/g, 'Pick up').replace(/Drop-off/g, 'Drop off');
    return h;
  };
  V.installHeaderFmt = function () {
    if (V._hdrFmtOn || typeof window.getDynamicHeader !== 'function') return; V._hdrFmtOn = true;
    var orig = window.getDynamicHeader;
    window.getDynamicHeader = function () {
      var r = orig.apply(this, arguments);
      try { return V.fmtHeader(r, curSvc, lang); } catch (e) { return r; }
    };
    // 공항 이름을 바꾸면 제목도 바로 바뀐다 (직접 고친 제목은 그대로)
    document.addEventListener('input', function (e) {
      if (!e.target || e.target.id !== 'f_airport') return;
      try {
        if (typeof _customHeader !== 'undefined' && _customHeader) return;
        var hl = $('headerLabel'); if (hl && typeof _highlightQmarks === 'function') hl.innerHTML = _highlightQmarks(getDynamicHeader());
      } catch (er) {}
    }, true);
  };

  V.installResubmit = function () {
    if (V._resubOn || typeof window._updateToolbarSubmitBtn !== 'function') return; V._resubOn = true;
    var orig = window._updateToolbarSubmitBtn;
    window._updateToolbarSubmitBtn = function () {
      var r = orig.apply(this, arguments);
      try {
        var btn = $('toolbarSubmitBtn');
        if (btn && typeof _restoredEntry !== 'undefined' && _restoredEntry) {
          var L = V.curLang();
          btn.textContent = RSB.lbl[L] || RSB.lbl[1];
          if (btn.style.opacity === '1') btn.title = RSB.tip[L] || RSB.tip[1];
        }
      } catch (e) {}
      return r;
    };
  };

  V.mdbStart = function (entries) {
    if (!entries || !entries.length) { try { toast(mdbx('none'), 'warn'); } catch (e) {} return; }
    var common = V.mdbCommonVals();
    V.mdbSet({ masterNo: V.mdbNewNo(), cur: 0, common: common, days: entries.map(function (e, i) {
      return { seq: i + 1, code: e.code, svc: e.svc, date: e.date, vals: null, dateAuto: e.date ? false : true };
    }) });
    // 첫날은 지금 화면에 입력돼 있던 값을 그대로 이어받는다
    try {
      if (typeof collectCurrentValues === 'function' && typeof curSvc !== 'undefined' && curSvc) {
        var v = collectCurrentValues(); V.MDB_COMMON_IDS.forEach(function (id) { delete v[id]; });
        var st0 = V.mdbGet();
        if (st0.days[0].date) { delete v.date; delete v.pickupDT; }
        else { var p0 = V.parseDateText(v.date || ''); if (p0) st0.days[0].date = V.isoDate(p0); }
        st0.days[0].vals = v;
        if (st0.days[0].date) v.date = V.formatDateForLang(st0.days[0].date);
        V.mdbSet(st0);
      }
    } catch (e) {}
    try { toast(mdbx('made', entries.length), 'ok'); } catch (e) {}
    V.mdbGoto(0, true);
  };

  V.mdbRenumber = function (st) { st.days.forEach(function (d, k) { d.seq = k + 1; }); };

  /** ⧉ — Day i 를 바로 다음 날짜로 복제해 i+1 에 끼워 넣는다 */
  V.mdbDuplicate = function (i) {
    V.mdbStash();
    var st = V.mdbGet(); if (!st || !st.days[i]) return;
    var src = st.days[i];
    var nd = { seq: 0, code: src.code, svc: src.svc, date: src.date ? V.mdbAddDays(src.date, 1) : '', dateAuto: true,
      vals: src.vals ? JSON.parse(JSON.stringify(src.vals)) : null };
    if (nd.vals) nd.auto = JSON.parse(JSON.stringify(nd.vals));
    if (nd.vals) { delete nd.vals.date; delete nd.vals.pickupDT; if (nd.date) nd.vals.date = V.formatDateForLang(nd.date); }
    st.days.splice(i + 1, 0, nd);
    V.mdbRenumber(st); V.mdbSet(st);
    V.mdbGoto(i + 1, true);
  };
  /** ＋ Day — 마지막 Day 다음 날로 한 줄 추가 (서비스·값은 마지막 Day 를 이어받음) */
  V.mdbAddDay = function () {
    V.mdbStash();
    var st = V.mdbGet(); if (!st) return;
    var last = st.days[st.days.length - 1];
    st.days.push({ seq: 0, code: last.code, svc: last.svc, date: last.date ? V.mdbAddDays(last.date, 1) : '', dateAuto: true, vals: null });
    V.mdbRenumber(st); V.mdbSet(st);
    V.mdbGoto(st.days.length - 1, true);
  };

  V.mdbRemove = function (i) {
    var st = V.mdbGet(); if (!st || st.days.length <= 1) { V.mdbExit(); return; }
    V.mdbStash(); st = V.mdbGet();
    var wasCur = i === st.cur;
    st.days.splice(i, 1);
    V.mdbRenumber(st);
    if (i < st.cur || st.cur >= st.days.length) st.cur = Math.max(0, st.cur - 1);
    V.mdbSet(st);
    if (wasCur) V.mdbGoto(st.cur, true);
    else { V.mdbRenderBar(); V.mdbRenderSplitter(); try { updatePreview(); } catch (e) {} }
  };

  /** Day 의 서비스 변경 (표의 드롭다운) */
  V.mdbSetCode = function (i, code) {
    var st = V.mdbGet(); if (!st || !st.days[i] || !V.CODE2SVC[code]) return;
    if (i === st.cur) V.mdbStash();
    st = V.mdbGet();
    var d = st.days[i], oldSvc = d.svc;
    d.code = code; d.svc = V.CODE2SVC[code]; d.tkey = null; d.text = null;
    if (d.vals) d.vals = V.mdbCarry(d.vals, oldSvc, d.svc, true);
    V.mdbSet(st);
    if (i === st.cur) V.mdbGoto(i, true);
    else { V.mdbRenderBar(); V.mdbRenderSplitter(); try { updatePreview(); } catch (e) {} }
  };
  /** Day 의 날짜 변경 (표의 날짜칸) */
  V.mdbSetDate = function (i, iso) {
    var st = V.mdbGet(); if (!st || !st.days[i]) return;
    if (i === st.cur) V.mdbStash();
    st = V.mdbGet();
    var d = st.days[i];
    // 19.11.26 (15): 전날보다 이른 날짜는 받지 않는다 (같은 날은 가능) → 전날 날짜로
    if (iso && iso < V.minBookDate()) { try { toast(dtx('past').replace('{n}', V.formatDateForLang(V.minBookDate())), 'warn'); } catch (e) {} return; }
    var mn = V.mdbMinDate(st, i);
    if (iso && mn && iso < mn) { iso = mn; try { toast(mdbx('early', V.formatDateForLang(mn)), 'warn'); } catch (e) {} }
    d.date = iso || '';
    if (i > 0) d.dateAuto = !iso;          // 지운 날짜는 다시 자동(전날 +1)
    if (d.vals) d.vals.date = iso ? V.formatDateForLang(iso) : '';
    d.tkey = null;
    V.mdbPropagate(st, i + 1);
    V.mdbSet(st);
    if (i === st.cur) { var el = $('f_date'); if (el) el.value = d.vals ? d.vals.date : ''; }
    else if (st.days[st.cur] && st.days[st.cur].vals) { var ce = $('f_date'); if (ce) ce.value = st.days[st.cur].vals.date || ''; }
    V.mdbRenderBar(); V.mdbRenderSplitter();
    try { updatePreview(); } catch (e) {}
  };

  V.mdbPickDate = function (i, anchor) {
    var st = V.mdbGet(); if (!st || !st.days[i]) return;
    try {
      V.dtp.css();
      V.dtp.open({ anchor: anchor, value: { date: V.parseDateText(st.days[i].date) }, time: 'none', min: V.mdbMinDate(st, i), noPast: true,
        onPick: function (r) { setTimeout(function () { V.mdbSetDate(i, r.iso); }, 0); },
        onClear: function () { setTimeout(function () { V.mdbSetDate(i, ''); }, 0); } });
    } catch (e) {}
  };

  /** 이력 카드의 날짜: 여러 날짜면 "첫날 ~ 마지막날 · N일" */
  V.mdbDateVal = function () {
    var st = V.mdbGet(); if (!st || !st.days || st.days.length < 2) return '';
    return V.mdbDateList(st.days.map(function (d) { return d.date; }));
  };
  /**
   * 19.11.26 (15): 여러 날짜는 이력에서 모든 날짜를 한눈에 — "27,28,29,30/11/2026"
   * (달이 바뀌면 "30/11, 01,02/12/2026", 해가 바뀌면 "31/12/2026, 01,02/01/2027")
   */
  V.mdbDateList = function (isos) {
    var seen = {}, ps = [];
    (isos || []).forEach(function (s) {
      var p = V.parseDateText(s); if (!p) return;
      var k = V.isoDate(p); if (seen[k]) return; seen[k] = 1; ps.push(p);
    });
    if (!ps.length) return '';
    ps.sort(function (a, b) { return (a.y - b.y) || (a.mo - b.mo) || (a.d - b.d); });
    var pad = function (n) { return String(n).padStart(2, '0'); }, g = [];
    ps.forEach(function (p) {
      var last = g[g.length - 1];
      if (last && last.y === p.y && last.mo === p.mo) last.ds.push(pad(p.d));
      else g.push({ y: p.y, mo: p.mo, ds: [pad(p.d)] });
    });
    return g.map(function (x, i) {
      var nx = g[i + 1];
      return x.ds.join(',') + '/' + pad(x.mo) + (!nx || nx.y !== x.y ? '/' + x.y : '');
    }).join(', ');
  };
  /** 이력 항목에 저장된 묶음(mdbState)의 모든 Day 날짜 → 날짜 목록 (없으면 '') */
  V.mdbDatesOfEntry = function (entry) {
    try {
      var raw = entry && entry.state && entry.state.fields && entry.state.fields.mdbState;
      var st = raw ? (typeof raw === 'string' ? JSON.parse(raw) : raw) : null;
      if (!st || !st.days || st.days.length < 2) return '';
      return V.mdbDateList(st.days.map(function (d) { return d.date || (d.vals && (d.vals.date || d.vals.pickupDT)) || ''; }));
    } catch (e) { return ''; }
  };
  /** 이력 검색용: 묶음의 각 날짜를 "28/11/2026" 형태로 모두 */
  V.mdbDateSearchText = function (entry) {
    try {
      var raw = entry && entry.state && entry.state.fields && entry.state.fields.mdbState;
      var st = raw ? (typeof raw === 'string' ? JSON.parse(raw) : raw) : null;
      if (!st || !st.days) return '';
      return st.days.map(function (d) { var p = V.parseDateText(d.date || ''); return p ? V.formatDateForLang(V.isoDate(p)) : ''; }).join(' ');
    } catch (e) { return ''; }
  };
  /** 마지막 Day 의 "저장&복사 (전체)" — 화면의 Save & Copy 와 같은 동작 */
  V.mdbSaveAll = function () {
    try { V.mdbStash(); } catch (e) {}
    if (typeof copyChecklist === 'function') return copyChecklist();
  };
  /**
   * 18.11.26 (13): 여러 날짜 묶음의 저장 · 화면 보존
   *  - Save & Copy: Time stamp 가 없으면 먼저 발급해 반드시 이력(History)에 저장 (모든 Day 가 한 카드에)
   *  - 서비스 전환 / 전체 초기화 / 새로고침 뒤에도 지금 Day 의 값이 화면에 다시 올라오고, 빈 화면이 Day 를 덮어쓰지 않는다
   *  - C.Driver Fee / D.Company Fees 행의 밝기 = B.Pay 행
   */
  V.installMdbSave = function () {
    if (V._mdbSaveInstalled) return; V._mdbSaveInstalled = true;
    if (typeof window.copyChecklist === 'function') {
      var _origCopy = window.copyChecklist;
      window.copyChecklist = async function () {
        if (!V.mdbActive()) return _origCopy.apply(this, arguments);
        try { V.mdbStash(); } catch (e) {}
        try {
          if (!_serviceIdSet && typeof setServiceIdNow === 'function') {
            await setServiceIdNow();
            // Time stamp 이력 저장이 끝난 뒤에 묶음 저장 (동시에 부르면 한쪽이 건너뛰어진다)
            if (typeof _saveCopyLogInFlightPromise !== 'undefined' && _saveCopyLogInFlightPromise) await _saveCopyLogInFlightPromise;
          }
        } catch (e) {}
        var saves = false;
        try { saves = (textTpl >= 1 && textTpl <= 7) || textTpl === 9; } catch (e) {}
        var r = await _origCopy.apply(this, arguments);
        try {
          // 원래는 저장하지 않는 템플릿(전체보기·내부리뷰)이어도 여러 날짜 묶음은 이력에 남긴다
          if (!saves && _serviceIdSet) {
            if (_restoredEntry) updateLogEntry(); else saveCopyLog(getChecklistText(), textTpl === 7 ? 'cal' : '');
          }
          if (_serviceIdSet) toast(mdbx('savedAll', V.mdbGet().days.length), 'ok');
        } catch (e) {}
        return r;
      };
    }
    wrap('applyTplHighlight', function () {
      var p1 = $('payRow11');
      ['payRow12', 'payRow13'].forEach(function (id) { var e = $(id); if (e) e.style.opacity = (p1 && p1.style.opacity) || '1'; });
    });
    if (typeof window.selectSvc === 'function') {
      var _origSel = window.selectSvc;
      window.selectSvc = function () {
        var hook = V.mdbActive() && !V._mdbBusy && !V._mdbRestoring;
        if (hook) { try { V.mdbStash(); } catch (e) {} }
        var r = _origSel.apply(this, arguments);
        if (hook) {
          try {
            var st = V.mdbGet(), d = st && st.days[st.cur];
            V._mdbFormFor = null;
            if (d && typeof curSvc !== 'undefined' && curSvc === d.svc) V.mdbGoto(st.cur, true);
          } catch (e) {}
        }
        return r;
      };
    }
    wrap('fullReset', function () { V._mdbFormFor = null; });
    wrap('initApp', function () { setTimeout(V.mdbResume, 400); });
  };

  V.mdbExit = function () {
    V.mdbSet(null); V._mdbFormFor = null;
    document.body.classList.remove('lv2-mdb-on');
    V.mdbRenderSplitter();
    try { if (typeof renderChecklist === 'function') renderChecklist(); } catch (e) {}
    try { V.buildGrid(); } catch (e) {}
  };

  V.mdbCss = function () {
    if ($('lv2-mdb-css')) return;
    var s = document.createElement('style'); s.id = 'lv2-mdb-css';
    s.textContent =
      // 상단 검은 박스
      '.lv2-mdb-bar{margin:5px 0 1px}' +
      '.lv2-mdb-no{font:700 11px/1.3 ui-monospace,Menlo,monospace;letter-spacing:.4px;color:#fbbf24;margin-bottom:4px}' +
      '.lv2-mdb-once{border:1px dashed rgba(251,191,36,.45);border-radius:7px;padding:4px 6px 2px;margin-bottom:5px;background:rgba(255,255,255,.04)}' +
      '.lv2-mdb-once>em{display:block;font-weight:700;font-size:9px;line-height:1.2;font-style:normal;color:#fbbf24;opacity:.85;margin-bottom:2px;letter-spacing:.3px}' +
      '.lv2-mdb-once .cf{margin:0 0 3px}' +
      '.lv2-mdb-once .cf-lbl .flbl{color:#e2e8f0}' +
      // 18.11.26 (13): 예약 플랫폼 행 = 아래 "Name" 행과 똑같은 모양 (라벨 칸 · 입력칸 색/크기/글자)
      '.lv2-mdb-plat .flbl{font-weight:700;font-size:9.5px;line-height:1.25;color:#e2e8f0}' +
      '.lv2-mdb-plat select{flex:1;font-size:11px;padding:2px 7px;border-radius:6px;border:1px solid #7dd3fc;background:#f0f9ff;color:var(--tx,#1e293b)}' +
      '#lv2MdbPlatSlot{flex:1;min-width:0;display:flex;align-items:center}' +
      '#lv2MdbPlatSlot .lv2-cdd-trigger{flex:1 1 auto;width:100%;max-width:none;min-height:19px;box-sizing:border-box;justify-content:space-between;opacity:1!important;' +
        'background:#f0f9ff!important;color:var(--tx,#1e293b)!important;border:1px solid #7dd3fc!important;border-radius:6px!important;padding:2px 7px!important;' +
        'font-size:11px!important;font-weight:400!important;font-family:inherit!important;text-align:left}' +
      '#lv2MdbPlatSlot .lv2-cdd-trigger .lv2-cdd-lbl{color:inherit!important;font-size:11px!important;font-weight:400!important;opacity:1!important}' +
      '#lv2MdbPlatSlot .lv2-cdd-trigger:focus{outline:none;border-color:#2563eb!important;box-shadow:0 0 0 2px rgba(37,99,235,.15)}' +
      '.lv2-mdb-step.s{background:#16a34a;color:#fff;flex:0 1 auto;min-width:0}' +
      // 18.11.26 (13): C.Driver Fee / D.Company Fees 입력 행 = B.Pay 행과 같은 밝기
      '#payRow12,#payRow13{transition:opacity .2s}' +
      '.lv2-mdb-bar.single{margin:5px 0 0}' +
      '.lv2-mdb-bar.single .lv2-mdb-once{margin-bottom:0}' +
      '.lv2-mdb-bar.single .lv2-mdb-once>em,.lv2-mdb-bar.single .lv2-mdb-no{display:none}' +
      '#fieldsContainer #contactDivider{display:none!important}' +
      // 필수/선택 · 입력 안함
      '.lv2-skip-btn{flex:0 0 auto;border:1px dashed #f59e0b;background:#fffbeb;color:#b45309;border-radius:5px;font-size:11px;line-height:1;height:22px;min-width:22px;padding:0 5px;cursor:pointer;font-family:inherit}' +
      '.lv2-skip-btn.on{border-style:solid;background:#e2e8f0;border-color:#94a3b8;color:#334155}' +
      '.fi.lv2-skipped{background:repeating-linear-gradient(135deg,#f8fafc 0 6px,#eef2f7 6px 12px)!important;border:1px dashed #94a3b8!important;box-shadow:none!important}' +
      '.lv2-req-btn{flex:0 0 auto;width:13px;height:13px;border-radius:50%;border:2px solid #fff;background:#ef4444;box-shadow:0 0 0 1px #ef4444;cursor:pointer;padding:0;margin:0 2px}' +
      '.lv2-req-btn.opt{background:#3b82f6;box-shadow:0 0 0 1px #3b82f6}' +
      // 사이드바: 선택 항목 / 여러 날짜 잠금
      '.lv2-nav-card.lv2-nav-on{outline:2px solid #0f172a;outline-offset:1px}' +
      '.lv2-nav-card.lv2-nav-on .lv2-nav-badge{background:#fff!important;color:var(--lv2c,#0f172a)!important}' +
      '.lv2-nav-card.lv2-nav-on .lv2-nav-label{color:#fff!important}' +
      '.lv2-nav-chk{margin-left:auto;color:#fff;font-weight:900;font-size:13px;line-height:1}' +
      '.lv2-nav-card.lv2-nav-lock{opacity:.35;filter:grayscale(.6);cursor:not-allowed!important}' +
      // D. Company Fees — 정산 금액이 잘리지 않게
      '#payRow13 .cf-inp{flex-wrap:wrap!important;row-gap:3px}' +
      '#f_payBooking,#f_payCvt{min-width:86px!important}' +
      '.lv2-mdb-tabs{display:flex;gap:3px;flex-wrap:wrap}' +
      '.lv2-mdb-tab{flex:0 0 auto;font-weight:700;font-size:9.5px;line-height:1;padding:3px 6px;border-radius:5px;cursor:pointer;' +
        'border:1px solid #334155;background:#1e293b;color:#cbd5e1;white-space:nowrap;font-family:inherit}' +
      '.lv2-mdb-tab.on{background:#f59e0b;border-color:#f59e0b;color:#1f2937}' +
      '.lv2-mdb-tab.done::after{content:" ✓";color:#22c55e}' +
      '.lv2-mdb-tab.on.done::after{color:#166534}' +
      '.lv2-mdb-steps{display:flex;align-items:center;justify-content:space-between;gap:6px;margin-top:5px}' +
      '.lv2-mdb-step{font-weight:700;font-size:10.5px;line-height:1;padding:5px 10px;border-radius:7px;cursor:pointer;font-family:inherit;border:none;min-height:26px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:100%}' +
      '.lv2-mdb-step.n{flex:0 1 auto;min-width:0}' +
      '.lv2-mdb-step.p{background:#fff;color:#334155;border:1px solid #cbd5e1}' +
      '.lv2-mdb-step.n{background:#2563eb;color:#fff}' +
      '.lv2-mdb-step:disabled{opacity:.35;cursor:default}' +
      // 왼쪽 Day 표
      '.lv2-mdb-sp{border:1px solid #bfdbfe;border-radius:8px;padding:5px 6px;margin:5px 0;background:#f8fbff;flex:0 0 auto}' +
      '.lv2-mdb-sp h5{margin:0 0 4px;font-weight:800;font-size:10.5px;line-height:1.3;color:#1e3a8a;display:flex;justify-content:space-between;align-items:center;gap:6px}' +
      '.lv2-mdb-sp h5 button{font-weight:700;font-size:9.5px;line-height:1;border:1px solid #93c5fd;background:#fff;color:#1d4ed8;border-radius:5px;padding:3px 6px;cursor:pointer;font-family:inherit}' +
      '.lv2-mdb-list{max-height:112px;overflow-y:auto;scrollbar-width:thin}' +
      '.lv2-mdb-row{display:grid;grid-template-columns:38px 66px minmax(0,1fr) 16px 16px;gap:3px;align-items:center;padding:1px 2px;border-radius:5px}' +
      '.lv2-mdb-row.on{background:#fef3c7}' +
      '.lv2-mdb-row b{font-weight:800;font-size:10px;line-height:1;color:#0f172a;cursor:pointer;white-space:nowrap}' +
      '.lv2-mdb-row.on b{color:#b45309}' +
      '.lv2-mdb-row input,.lv2-mdb-row select{font-size:10px;padding:1px 3px;height:21px;border:1px solid #cbd5e1;border-radius:4px;background:#fff;min-width:0;width:100%;box-sizing:border-box;font-family:inherit}' +
      '.lv2-mdb-row i{font-style:normal;font-size:11px;color:#94a3b8;cursor:pointer;text-align:center;line-height:21px}' +
      '.lv2-mdb-row i:hover{color:#dc2626}' +
      '.lv2-mdb-row .ro{font-size:10px;color:#475569;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}' +
      '.lv2-mdb-go{width:100%;margin-top:4px;padding:6px;border:none;border-radius:7px;background:#2563eb;color:#fff;' +
        'font-weight:800;font-size:10.5px;line-height:1;cursor:pointer;font-family:inherit}' +
      '.lv2-mdb-add{margin:8px 6px 4px;padding:8px;border:2px dashed #60a5fa;border-radius:10px;background:#eff6ff;' +
        'color:#1d4ed8;font-weight:800;font-size:11px;line-height:1.3;text-align:center;cursor:pointer}' +
      '.lv2-mdb-add:hover{background:#dbeafe}' +
      // 묶음 모드: 붙여넣기 칸은 크게, 아래 검은 박스는 작게
      'body.lv2-mdb-on #lcTop{flex-basis:56%}' +
      'body.lv2-mdb-on #rawInput{min-height:110px}' +
      // 투어 시간 선택
      '.lv2-tr-pop{position:fixed;z-index:4000;background:#fff;border:1px solid #cbd5e1;border-radius:10px;box-shadow:0 12px 32px rgba(15,23,42,.25);padding:10px;font-family:inherit;color:#0f172a;min-width:220px}' +
      '.lv2-tr-pop .r{display:flex;align-items:center;gap:6px;margin-bottom:7px;font-weight:700;font-size:11px;line-height:1}' +
      '.lv2-tr-pop .r span{width:44px;color:#475569}' +
      '.lv2-tr-pop select{font-size:13px;padding:3px 4px;border:1px solid #cbd5e1;border-radius:6px}' +
      '.lv2-tr-pop .h{font-weight:700;font-size:11px;line-height:1.2;color:#2563eb;margin:2px 0 8px}' +
      '.lv2-tr-pop .ft{display:flex;justify-content:space-between;gap:6px}' +
      // 최근 입력값
      '.lv2-rc{position:fixed;z-index:4100;background:#fff;border:1px solid #cbd5e1;border-radius:8px;box-shadow:0 10px 28px rgba(15,23,42,.18);' +
        'max-height:200px;overflow-y:auto;padding:3px;font-family:inherit;box-sizing:border-box}' +
      '.lv2-rc div{padding:5px 8px;font-size:12px;border-radius:5px;cursor:pointer;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;color:#0f172a}' +
      '.lv2-rc div.on,.lv2-rc div:hover{background:#eff6ff}' +
      '.lv2-rc div mark{background:#fde68a;color:inherit;padding:0}' +
      '@media (max-width:600px){.lv2-mdb-plat span{min-width:70px}body.lv2-mdb-on #lcTop{flex-basis:auto}}';
    document.head.appendChild(s);
  };

  /**
   * Booking Details 상단 검은 박스: (묶음번호) + 한 번만 입력하는 정보(예약 플랫폼 · 이름 · 연락처 · 메신저)
   * + (Day 칩 · 이전/다음). 18.11.26 (12): "Contact Info" 구역은 폼에서 없애고 항상 이 박스에 둔다 —
   * 여러 날짜가 아닐 때도. 예약 플랫폼은 관리자 편집(+/−/edit) 드롭다운 그대로 옮겨 오고,
   * 캘린더 제목 줄에 있던 같은 드롭다운(중복)은 없앤다.
   */
  V.mdbRenderBar = function () {
    var old = $('lv2MdbBar');
    var st = V.mdbGet(), multi = !!(st && st.days && st.days.length);
    var tid = $('taskId'); if (!tid) return;
    var host = tid.parentElement && tid.parentElement.parentElement; if (!host) return;
    V.mdbCss();
    document.body.classList.toggle('lv2-mdb-on', multi);

    var bar = old || document.createElement('div');
    bar.id = 'lv2MdbBar'; bar.className = 'lv2-mdb-bar';
    if (!old) {
      bar.innerHTML = '<div class="lv2-mdb-no"></div><div class="lv2-mdb-once" id="lv2MdbOnce"><em></em>' +
        '<div class="cf lv2-mdb-plat"><div class="cf-lbl"><span class="flbl"></span></div><div class="cf-inp" id="lv2MdbPlatSlot"></div></div><div id="lv2MdbRows"></div></div>' +
        '<div class="lv2-mdb-tabs"></div><div class="lv2-mdb-steps"></div>';
      host.appendChild(bar);
    } else if (bar.parentElement !== host) host.appendChild(bar);

    bar.classList.toggle('single', !multi);
    bar.querySelector('.lv2-mdb-no').textContent = multi ? mdbx('master') + ': ' + st.masterNo : '';
    bar.querySelector('.lv2-mdb-once>em').textContent = multi ? '✎ ' + mdbx('once') : '';
    bar.querySelector('.lv2-mdb-plat .flbl').textContent = mdbx('plat');
    V.mdbMountCommon();
    if (!multi) {
      bar.querySelector('.lv2-mdb-tabs').innerHTML = '';
      bar.querySelector('.lv2-mdb-steps').innerHTML = '';
      return;
    }

    bar.querySelector('.lv2-mdb-tabs').innerHTML = st.days.map(function (d, i) {
      return '<button type="button" class="lv2-mdb-tab' + (i === st.cur ? ' on' : '') + (d.vals ? ' done' : '') +
        '" title="' + esc(V.mdbTabLabel(d, i) + (d.date ? ' · ' + V.mdbShortDate(d.date) : '')) +
        '" onclick="AppV2.mdbGoto(' + i + ')">D' + (i + 1) + ' ' + esc(d.code) + '</button>';
    }).join('');
    var nx = st.days[st.cur + 1];
    bar.querySelector('.lv2-mdb-steps').innerHTML =
      '<button type="button" class="lv2-mdb-step p" ' + (st.cur === 0 ? 'disabled' : '') +
        ' onclick="AppV2.mdbGoto(' + (st.cur - 1) + ')">' + esc(mdbx('prev')) + '</button>' +
      (nx
        ? '<button type="button" class="lv2-mdb-step n" onclick="AppV2.mdbGoto(' + (st.cur + 1) + ')">' + esc(mdbx('next')) +
          ' (' + esc(mdbx('day', st.cur + 2) + ': ' + nx.code + ' ' + V.mdbSvcName(nx.svc)) + ') →</button>'
        // 18.11.26 (13): 마지막 Day 에서는 "다음" 대신 모든 Day 를 한 번에 저장&복사
        : '<button type="button" class="lv2-mdb-step s" onclick="AppV2.mdbSaveAll()">' + esc(mdbx('saveAll', st.days.length)) + '</button>');
  };

  /**
   * 한 번만 입력하는 행(이름 / 현지 연락처 / 메신저)과 예약 플랫폼 드롭다운을 폼에서 상단 박스로 옮긴다.
   * renderChecklist() 가 매번 새로 그리므로 렌더 후마다 다시 옮긴다 — id 는 그대로라
   * collectCurrentValues / 텍스트 출력 / 저장은 손대지 않아도 같은 칸을 읽는다.
   */
  V.mdbMountCommon = function () {
    var box = $('lv2MdbRows'); if (!box) return;
    var fc = $('fieldsContainer');
    V.MDB_COMMON_ROWS.forEach(function (id) {
      var el = fc ? fc.querySelector('#f_' + id) : null; if (!el) return;
      var row = el.closest('.cf'); if (!row) return;
      var stale = box.querySelector('.cf[data-fid="' + id + '"]');
      if (stale) stale.remove();
      box.appendChild(row);
    });
    // 남은 옛 행(서비스가 바뀌어 더는 없는 칸) 정리 + 순서 (Name → Phone → Messenger)
    Array.prototype.forEach.call(box.querySelectorAll('.cf'), function (r) {
      var fid = r.getAttribute('data-fid');
      if (V.MDB_COMMON_ROWS.indexOf(fid) === -1) r.remove();
    });
    V.MDB_COMMON_ROWS.forEach(function (id) { var r = box.querySelector('.cf[data-fid="' + id + '"]'); if (r) box.appendChild(r); });
    var cd = $('contactDivider'); if (cd) cd.style.display = 'none';
    // 예약 플랫폼 — 관리자 편집 드롭다운(실제 select + 트리거)을 그대로 옮긴다
    var slot = $('lv2MdbPlatSlot');
    var cp = fc ? fc.querySelector('#f_calPlatform') : null;
    if (slot && cp) {
      var oldSel = slot.querySelector('select');
      var keep = oldSel ? oldSel.value : '';
      if (oldSel && oldSel !== cp) oldSel.remove();
      slot.insertBefore(cp, slot.firstChild);
      if (!cp.value && keep && !V._platCleared) { V.ensureOption(cp, keep); cp.value = keep; }
    }
    var trig = $('lv2_cdd_trig_f_calPlatform');
    if (slot && trig && trig.parentElement !== slot) slot.appendChild(trig);
    if (slot && trig && slot.querySelector('select')) V.redecorate('f_calPlatform');
  };

  /** 왼쪽 패널: Day 표 (날짜 · 서비스 · ⧉ · ✕) */
  V.mdbRenderSplitter = function () {
    var old = $('lv2MdbSplit');
    var raw = $('rawInput'); if (!raw) { if (old) old.remove(); return; }
    var host = raw.closest('div'); if (!host || !host.parentElement) return;
    V.mdbCss();
    var st = V.mdbGet(), active = !!(st && st.days.length);
    var entries = active ? st.days : V.mdbParse(raw.value);
    if (!entries.length || (!active && entries.length < 2)) { if (old) old.remove(); return; }

    var opts = function (sel) {
      return V.MDB_CODES.map(function (c) {
        return '<option value="' + c + '"' + (c === sel ? ' selected' : '') + '>' + esc(c + ' ' + V.mdbSvcName(V.CODE2SVC[c])) + '</option>';
      }).join('');
    };
    var rows = entries.map(function (d, i) {
      if (!active) {
        return '<div class="lv2-mdb-row"><b>' + esc(mdbx('day', i + 1)) + '</b><span class="ro">' + esc(d.date ? V.mdbShortDate(d.date) : '—') +
          '</span><span class="ro">' + esc(d.code + ' ' + V.mdbSvcName(d.svc)) + '</span><i></i><i></i></div>';
      }
      return '<div class="lv2-mdb-row' + (i === st.cur ? ' on' : '') + '">' +
        '<b onclick="AppV2.mdbGoto(' + i + ')" title="' + esc(V.mdbTabLabel(d, i)) + '">' + esc(mdbx('day', i + 1)) + '</b>' +
        '<input type="text" readonly value="' + esc(d.date ? V.mdbShortDate(d.date) : '') + '" placeholder="' + esc(mdbx('date')) + '" title="' + esc(mdbx('date')) + '" onclick="AppV2.mdbPickDate(' + i + ',this)" style="cursor:pointer">' +
        '<select title="' + esc(mdbx('svc')) + '" onchange="AppV2.mdbSetCode(' + i + ',this.value)">' + opts(d.code) + '</select>' +
        '<i title="' + esc(mdbx('dup')) + '" onclick="AppV2.mdbDuplicate(' + i + ')">⧉</i>' +
        '<i title="' + esc(mdbx('del')) + '" onclick="AppV2.mdbRemove(' + i + ')">✕</i></div>';
    }).join('');

    var box = old || document.createElement('div');
    box.id = 'lv2MdbSplit'; box.className = 'lv2-mdb-sp';
    box.innerHTML =
      '<h5><span>🧳 ' + esc(active ? mdbx('split') + ' · ' + st.days.length : mdbx('found', entries.length)) + '</span>' +
        (active ? '<button type="button" onclick="AppV2.mdbAddDay()">' + esc(mdbx('addDay')) + '</button>' : '') + '</h5>' +
      '<div class="lv2-mdb-list">' + rows + '</div>' +
      (active
        ? '<button type="button" class="lv2-mdb-go" style="background:#475569" onclick="AppV2.mdbExit()">✕ ' + esc(mdbx('exit')) + '</button>'
        : '<button type="button" class="lv2-mdb-go" onclick="AppV2.mdbApplyPaste()">📅 ' + esc(mdbx('apply', entries.length)) + '</button>');
    if (!old) host.parentElement.insertBefore(box, host.nextSibling);
    // 지금 Day 가 목록 안에 보이도록 (페이지 전체는 스크롤하지 않는다)
    var cur = box.querySelector('.lv2-mdb-row.on'), list = box.querySelector('.lv2-mdb-list');
    if (cur && list) {
      var top = cur.offsetTop - list.offsetTop;
      if (top < list.scrollTop || top + cur.offsetHeight > list.scrollTop + list.clientHeight) list.scrollTop = Math.max(0, top - 4);
    }
  };

  V.mdbApplyPaste = function () {
    var raw = $('rawInput'); if (!raw) return;
    V.mdbStart(V.mdbParse(raw.value));
  };

  // ── 검은 박스: Day 1…N 을 한 번에 ─────────────────────────────────────────
  /** 텍스트가 같은 조건으로 만들어졌는지 — 템플릿 / 언어 / Booking No / 한 번만 입력하는 값 */
  V.mdbTextKey = function () {
    var tid = $('taskId');
    return [typeof textTpl !== 'undefined' ? textTpl : '', typeof transLang !== 'undefined' ? transLang : '',
      typeof lang !== 'undefined' ? lang : '', typeof phase !== 'undefined' ? phase : '',
      tid ? tid.textContent : '', JSON.stringify(V.mdbCommonVals())].join('|');
  };
  /** 다른 Day 의 텍스트가 낡았으면 (템플릿/언어/공통값 변경) 화면을 한 바퀴 돌며 다시 만든다 */
  V.mdbScheduleRefresh = function () {
    clearTimeout(V._mdbRefT);
    V._mdbRefT = setTimeout(V.mdbRefreshTexts, 350);
  };
  V.mdbRefreshTexts = function () {
    var st = V.mdbGet(); if (!st || V._mdbBusy || typeof getChecklistText !== 'function') return;
    var ae = document.activeElement;
    if (ae && ae.id && /^f_/.test(ae.id) && $('fieldsContainer') && $('fieldsContainer').contains(ae)) {
      // 입력 중에는 폼을 다시 그리지 않는다 — 포커스가 빠지면 다시 시도
      return V.mdbScheduleRefresh();
    }
    if (!V.mdbOwns(st)) return;
    V.mdbStash(); st = V.mdbGet();
    var key = V.mdbTextKey(), ci = st.cur, todo = [];
    st.days.forEach(function (d, i) { if (i !== ci && d.vals && d.tkey !== key) todo.push(i); });
    if (!todo.length) return;
    V._mdbBusy = true;
    try {
      todo.forEach(function (i) {
        var d = st.days[i];
        if (curSvc !== d.svc) V.mdbSwitchSvc(d.svc);
        V.mdbApplyVals(d.vals, true);
        V.mdbApplyCommon(st.common);
        d.text = getChecklistText(); d.tkey = key;
      });
      var c = st.days[ci];
      if (curSvc !== c.svc) V.mdbSwitchSvc(c.svc);
      V.mdbApplyVals(c.vals, true);
      V.mdbApplyCommon(st.common);
      V._mdbFormFor = V.mdbOwnKey(st);
    } finally { V._mdbBusy = false; }
    V.mdbSet(st);
    V.mdbRenderBar();
    try { updatePreview(); } catch (e) {}
  };

  /** 금액 문자열 "JPY 56,000" / "VND 162k" → { cur, n, k } */
  V.mdbMoney = function (s) {
    var m = String(s || '').replace(/,/g, '').match(/([A-Za-z]{3})?\s*(-?\d+(?:\.\d+)?)\s*(k|m)?/i);
    if (!m) return null;
    var u = (m[3] || '').toLowerCase();
    return { cur: (m[1] || '').toUpperCase(), n: parseFloat(m[2]) * (u === 'k' ? 1e3 : u === 'm' ? 1e6 : 1), k: u === 'k' };
  };
  V.mdbFmtMoney = function (cur, n, k) {
    var t = k ? (Math.round(n / 100) / 10).toLocaleString('en-US') + 'k' : Math.round(n).toLocaleString('en-US');
    return (cur ? cur + ' ' : '') + t;
  };
  /** 화면 결제 행의 배지·라벨 그대로 ("B.Pay") */
  V.mdbPayLabel = function (id, fb) {
    var el = $('f_' + id), row = el && el.closest('.cf');
    var b = row && row.querySelector('.fn'), l = row && row.querySelector('.flbl');
    var bt = b ? b.textContent.trim() : '', lt = l ? l.textContent.trim().replace(/\s+/g, ' ') : fb;
    return (bt ? bt + '.' : '') + lt;
  };
  /**
   * 여러 날짜 합계 — 맨 아래. 기사 정산금(Company fee)은 Day 마다 기사가 다를 수 있으니 Day 별로 따로.
   */
  V.mdbTotals = function (st, L) {
    // 18.11.26 (13): 손님용 출력에는 기사비(C)·회사 정산금(D)을 절대 넣지 않는다 — 템플릿 설정(TPL_CONFIG)이
    // 그 결제 행을 출력하는 경우에만 합계에도 넣는다 (기사용에는 그대로 보임)
    var cfg = {};
    try { cfg = (typeof TPL_CONFIG !== 'undefined' && TPL_CONFIG[textTpl]) || {}; } catch (e) {}
    var on = function (k) { return cfg[k] !== false; };
    var F = [['payNaver', 'Deposit', 'naver'], ['payLocal', 'Pay', 'p1'], ['payFee', 'Driver Fee', 'p2']].filter(function (f) { return on(f[2]); });
    var out = [], sum = function (id) {
      var acc = {}, any = false;
      st.days.forEach(function (d) {
        var m = V.mdbMoney(d.vals && d.vals[id]); if (!m || !m.n) return;
        any = true; var a = acc[m.cur] = acc[m.cur] || { n: 0, k: false }; a.n += m.n; a.k = a.k || m.k;
      });
      return any ? Object.keys(acc).map(function (c) { return V.mdbFmtMoney(c, acc[c].n, acc[c].k); }).join(' + ') : '';
    };
    F.forEach(function (f) { var t = sum(f[0]); if (t) out.push(V.mdbPayLabel(f[0], f[1]) + ': ' + t); });
    // Company fee — Day 별 (기사 · 금액 → 정산 통화)
    var per = [];
    if (on('p3')) st.days.forEach(function (d, i) {
      var v = d.vals || {}; if (!String(v.payBooking || '').trim()) return;
      per.push('  - ' + mdbx('day', i + 1, L) + (v.driverNick ? ' · ' + v.driverNick : '') + ': ' + v.payBooking +
        (String(v.payCvt || '').trim() ? ' → ' + v.payCvt : ''));
    });
    if (per.length) {
      var t1 = sum('payBooking'), t2 = sum('payCvt');
      out.push(V.mdbPayLabel('payBooking', 'Company Fees') + ' (' + mdbx('perDay', null, L) + ')' + (t1 ? ': ' + t1 + (t2 ? ' → ' + t2 : '') : ''));
      out = out.concat(per);
    }
    return out.length ? ['■ ' + mdbx('total', st.days.length, L)].concat(out) : [];
  };

  /**
   * base = 지금 Day 의 완성된 텍스트. 묶음이면 모든 Day 의 텍스트를 합쳐
   * "모든 Day 에 똑같이 있는 줄"은 위에 한 번만(공통), 나머지는 Day 별로 나열한다.
   *  예) Day 1: AB-1C / Day 2: AB-2C / Day 3: AB-3C → 공통: AC, Day 1: B-1, Day 2: B-2, Day 3: B-3
   * 한 번만 입력하는 연락처 줄은 서비스마다 배지가 달라도(7. / C2.) 같은 줄로 본다.
   * 기사 정산금(Company fee) 줄은 같아도 항상 Day 별로 둔다. 맨 아래에 합계.
   */
  V.mdbCompose = function (base) {
    var st = V.mdbGet();
    if (!st || !st.days || st.days.length < 2 || V._mdbBusy) return base;
    // 지금 Day 의 최신 입력값(금액 등)을 먼저 저장 — 합계에 지금 Day 가 빠지지 않게
    try { if (V.mdbOwns(st)) { V.mdbStash(); st = V.mdbGet(); } } catch (e) {}
    var key = V.mdbTextKey(), L = outLang();
    var cur = st.days[st.cur];
    if (cur) { cur.text = base; cur.tkey = key; }
    // 지금 Day 의 값이 바뀌면 → 뒤 Day 들(자동값) 갱신이 필요
    try {
      var h = JSON.stringify(collectCurrentValues());
      if (V._mdbCurHash !== h) { var first = V._mdbCurHash == null; V._mdbCurHash = h; if (!first) V.mdbScheduleRefresh(); }
    } catch (e) {}
    var stale = false;
    var texts = st.days.map(function (d, i) {
      if (i === st.cur) return base;
      if (!d.vals) return null;
      if (d.tkey !== key || !d.text) { stale = true; return null; }
      return d.text;
    });
    if (stale) V.mdbScheduleRefresh();
    var have = []; texts.forEach(function (t, i) { if (t != null) have.push(i); });
    if (have.length < 1) return base;

    var cvals = {};
    ['engName', 'phone', 'messenger'].forEach(function (id) { var v = String((st.common || {})[id] || '').trim(); if (v) cvals[v] = 1; });
    var fees = {};
    st.days.forEach(function (d) { var v = String((d.vals || {}).payBooking || '').trim(); if (v) fees[v] = 1; });
    var keyOf = function (ln, i) {
      var body = ln.replace(/^\s*[A-Z]{0,2}\d{0,2}\.\s*/, '').trim();
      if (body && cvals[body]) return '§C§' + body;
      for (var f in fees) if (ln.indexOf(f) !== -1) return '§D' + i + '§' + ln;
      return ln;
    };
    var lines = {}, keys = {}, counts = {};
    have.forEach(function (i) {
      lines[i] = String(texts[i]).split('\n');
      keys[i] = lines[i].map(function (ln) { return keyOf(ln, i); });
      var c = counts[i] = {};
      keys[i].forEach(function (k) { c[k] = (c[k] || 0) + 1; });
    });
    var ref = lines[have[0]], rkeys = keys[have[0]], seen = {}, isCommon = [], commonLeft = {};
    rkeys.forEach(function (k, n) {
      var occ = seen[k] = (seen[k] || 0) + 1;
      var ok = have.length > 1 && ref[n].trim() !== '' && have.every(function (i) { return (counts[i][k] || 0) >= occ; });
      isCommon[n] = ok;
      if (ok) commonLeft[k] = (commonLeft[k] || 0) + 1;
    });
    // Day 블록을 끼워 넣을 자리: 처음 달라지는 줄 이후 첫 구분선(───) 또는 마지막 ">>" 앞
    var first = isCommon.indexOf(false), ins = ref.length;
    if (first !== -1) {
      for (var k = first; k < ref.length; k++) {
        if (/^\s*[─—]{2,}\s*$/.test(ref[k]) || /^>>/.test(ref[k])) { ins = k; break; }
      }
    }
    var before = [], after = [];
    ref.forEach(function (ln, n) { if (isCommon[n]) (n < ins ? before : after).push(ln); });
    // 맨 위 "#Booking No" / "## 제목 ##" 다음에 "공통" 표시
    var lead = 0; while (lead < before.length && /^\s*#/.test(before[lead])) lead++;
    if (have.length > 1) before.splice(lead, 0, '■ ' + mdbx('common', st.days.length, L));

    var blocks = [];
    st.days.forEach(function (d, i) {
      var head = '▶ ' + mdbx('day', i + 1, L) + ' · ' + d.code + ' ' + V.mdbSvcName(d.svc, L);
      if (texts[i] == null) {
        blocks.push(head + (d.date ? ' · ' + V.formatDateForLang(d.date) : '') + (d.vals ? '' : ' — ' + mdbx('pend', null, L)));
        return;
      }
      var left = {}; Object.keys(commonLeft).forEach(function (x) { left[x] = commonLeft[x]; });
      var own = lines[i].filter(function (ln, n) {
        var kk = keys[i][n];
        if (left[kk] > 0) { left[kk]--; return false; }
        return !/^\s*[─—]{2,}\s*$/.test(ln) && ln.trim() !== '';
      });
      blocks.push([head].concat(own).join('\n'));
    });
    var tot = V.mdbTotals(st, L);
    var out = before.concat(['───'], [blocks.join('\n\n')], after.length && !/^\s*[─—]{2,}\s*$/.test(after[0]) ? ['───'] : [], after,
      tot.length ? ['───'].concat(tot) : []);
    out = out.filter(function (ln, n) { return !(/^\s*[─—]{2,}\s*$/.test(ln) && n > 0 && /^\s*[─—]{2,}\s*$/.test(out[n - 1])); });
    return out.join('\n').replace(/\n{3,}/g, '\n\n');
  };

  // ── 투어 시간: 시작 ~ 종료 시각 선택 (예: 08:00 – 16:00) ────────────────────
  var TRT = {
    from: ['시작', 'From', 'Từ', '开始', '開始'],
    to:   ['종료', 'To', 'Đến', '结束', '終了'],
    hrs:  ['{n}시간', '{n} hours', '{n} giờ', '{n}小时', '{n}時間'],
    pick: ['투어 시간 선택', 'Pick tour hours', 'Chọn giờ tour', '选择游览时间', 'ツアー時間を選択'],
    ok:   ['확인', 'Done', 'Xong', '确定', '完了'],
    clr:  ['삭제', 'Clear', 'Xóa', '清除', 'クリア'],
  };
  var trx = function (k, n) { var s = TRT[k][V.curLang()] || TRT[k][1]; return n == null ? s : s.replace('{n}', n); };
  V.TOUR_TIME_FIELDS = ['tourHours'];
  V.fmtTourRange = function (a, b) {
    var p = V.formatTime;
    var mins = (b.h * 60 + b.mi) - (a.h * 60 + a.mi); if (mins <= 0) mins += 24 * 60;
    var hrs = Math.round(mins / 6) / 10;
    return p(a) + ' - ' + p(b) + ' (' + trx('hrs', String(hrs).replace(/\.0$/, '')) + ')';
  };
  V.parseTourRange = function (s) {
    var m = String(s || '').match(/(\d{1,2}:\d{2}\s*(?:am|pm|AM|PM|오전|오후)?)\s*(?:-|~|–|to|부터)\s*(\d{1,2}:\d{2}\s*(?:am|pm|AM|PM|오전|오후)?)/);
    if (!m) return null;
    var a = V.parseTimeText(m[1]), b = V.parseTimeText(m[2]);
    // "16:00 PM" 처럼 24시간제 + PM 이 같이 적힌 값도 그대로 읽는다
    if (b && b.h >= 24) b.h -= 12;
    return a && b ? { a: a, b: b } : null;
  };
  V.openTourRange = function (el, anchor) {
    V.closeTourRange();
    V.mdbCss();
    var cur = V.parseTourRange(el.value) || { a: { h: 8, mi: 0 }, b: { h: 16, mi: 0 } };
    var hOpts = function (sel) { var s = ''; for (var h = 0; h < 24; h++) s += '<option' + (h === sel ? ' selected' : '') + ' value="' + h + '">' + String(h).padStart(2, '0') + '</option>'; return s; };
    var mOpts = function (sel) { return [0, 15, 30, 45].map(function (m) { return '<option' + (m === sel ? ' selected' : '') + ' value="' + m + '">' + String(m).padStart(2, '0') + '</option>'; }).join(''); };
    var pop = document.createElement('div');
    pop.className = 'lv2-tr-pop'; pop.id = 'lv2TrPop';
    pop.innerHTML =
      '<div class="r"><span>' + esc(trx('from')) + '</span><select data-k="ah">' + hOpts(cur.a.h) + '</select>:<select data-k="am">' + mOpts(cur.a.mi - cur.a.mi % 15) + '</select></div>' +
      '<div class="r"><span>' + esc(trx('to')) + '</span><select data-k="bh">' + hOpts(cur.b.h) + '</select>:<select data-k="bm">' + mOpts(cur.b.mi - cur.b.mi % 15) + '</select></div>' +
      '<div class="h"></div>' +
      '<div class="ft"><button type="button" class="lv2-dtp-lnk" data-act="clr">' + esc(trx('clr')) + '</button>' +
      '<button type="button" class="lv2-dtp-ok" data-act="ok">' + esc(trx('ok')) + '</button></div>';
    document.body.appendChild(pop);
    var val = function (k) { return +pop.querySelector('[data-k="' + k + '"]').value; };
    var txt = function () { return V.fmtTourRange({ h: val('ah'), mi: val('am') }, { h: val('bh'), mi: val('bm') }); };
    var preview = function () { pop.querySelector('.h').textContent = txt(); };
    preview();
    pop.addEventListener('change', preview);
    pop.addEventListener('click', function (e) {
      var act = e.target && e.target.getAttribute('data-act'); if (!act) return;
      el.value = act === 'ok' ? txt() : '';
      el.dispatchEvent(new Event('input', { bubbles: true }));
      V.closeTourRange();
    });
    var r = (anchor || el).getBoundingClientRect();
    var top = r.bottom + 4, left = Math.min(r.left, window.innerWidth - pop.offsetWidth - 8);
    if (top + pop.offsetHeight > window.innerHeight - 8) top = Math.max(8, r.top - pop.offsetHeight - 4);
    pop.style.top = top + 'px'; pop.style.left = Math.max(8, left) + 'px';
    setTimeout(function () { document.addEventListener('mousedown', V._trOutside, true); }, 0);
  };
  V._trOutside = function (e) { var p = $('lv2TrPop'); if (p && !p.contains(e.target)) V.closeTourRange(); };
  V.closeTourRange = function () {
    var p = $('lv2TrPop'); if (p) p.remove();
    document.removeEventListener('mousedown', V._trOutside, true);
  };
  V.installTourRange = function () {
    V.TOUR_TIME_FIELDS.forEach(function (id) {
      var el = $('f_' + id); if (!el || el._trBound) return;
      el._trBound = true;
      var wrap = el.parentElement; if (!wrap) return;
      wrap.style.display = 'flex'; wrap.style.gap = '4px'; wrap.style.alignItems = 'center';
      el.style.flex = '1 1 0'; el.style.minWidth = '0';
      var b = document.createElement('button');
      b.type = 'button'; b.className = 'lv2-dtp-btn'; b.textContent = '🕒'; b.title = trx('pick');
      b.addEventListener('click', function () { V.openTourRange(el, b); });
      wrap.insertBefore(b, el.nextSibling);
    });
  };

  // ── 19.11.26 (15): 인원수 · 짐양 — 숫자만 골라 간편 입력, 손님에게는 고른 내용이 그대로 보인다 ──────
  //  인원: 5 → "5 Passengers" / 짐: 큰 캐리어·작은 캐리어·골프백·백팩 숫자 + 빈 칸(자유 입력)
  //  → "2 Big Luggage, 3 Small Luggage". 칸에 직접 써도 되고, 다시 열면 지금 값을 읽어 숫자가 채워진다.
  var CPT = {
    pax:   ['인원 선택', 'Passengers', 'Số khách', '选择人数', '人数を選択'],
    lug:   ['짐 선택', 'Luggage', 'Hành lý', '选择行李', '荷物を選択'],
    other: ['기타 (직접 입력)', 'Other (free text)', 'Khác (tự nhập)', '其他（自由输入）', 'その他（自由入力）'],
    otherPh: ['예) 유모차 1', 'e.g. 1 stroller', 'VD: 1 xe đẩy', '例）婴儿车1', '例）ベビーカー1'],
    more:  ['직접 입력', 'Other number', 'Số khác', '其他数字', 'その他の数'],
  };
  var cpx = function (k) { return CPT[k][V.curLang()] || CPT[k][1]; };
  V.PAX_FMT = [function (n) { return '총' + n + '인'; }, function (n) { return n + (n === 1 ? ' Passenger' : ' Passengers'); },
    function (n) { return n + ' khách'; }, function (n) { return n + '人'; }, function (n) { return n + '名'; }];
  V.LUG_ITEMS = [
    { k: 'big', lbl: ['큰 캐리어', 'Big Luggage', 'Vali lớn', '大行李箱', '大型スーツケース'],
      fmt: [function (n) { return '큰 캐리어 ' + n + '개'; }, function (n) { return n + ' Big Luggage'; }, function (n) { return n + ' vali lớn'; }, function (n) { return '大行李箱' + n + '个'; }, function (n) { return '大型スーツケース' + n + '個'; }],
      rx: ['big\\s*(?:luggages?|suitcases?|bags?|carriers?)?', 'large\\s*(?:luggages?|suitcases?|bags?|carriers?)?', '큰\\s*캐(?:리어)?', '대형\\s*캐(?:리어)?', 'vali\\s*lớn', 'hành\\s*lý\\s*lớn', '大行李箱', '大型スーツケース', '大型'] },
    { k: 'small', lbl: ['작은 캐리어', 'Small Luggage', 'Vali nhỏ', '小行李箱', '小型スーツケース'],
      fmt: [function (n) { return '작은 캐리어 ' + n + '개'; }, function (n) { return n + ' Small Luggage'; }, function (n) { return n + ' vali nhỏ'; }, function (n) { return '小行李箱' + n + '个'; }, function (n) { return '小型スーツケース' + n + '個'; }],
      rx: ['small\\s*(?:luggages?|suitcases?|bags?|carriers?)?', 'carry[\\s-]*on', '작은\\s*캐(?:리어)?', '소형\\s*캐(?:리어)?', '기내용(?:\\s*캐리어)?', 'vali\\s*nhỏ', 'hành\\s*lý\\s*nhỏ', '小行李箱', '小型スーツケース', '小型'] },
    { k: 'golf', lbl: ['골프백', 'Golf bags', 'Túi golf', '高尔夫球包', 'ゴルフバッグ'],
      fmt: [function (n) { return '골프백 ' + n + '개'; }, function (n) { return n + (n === 1 ? ' Golf bag' : ' Golf bags'); }, function (n) { return n + ' túi golf'; }, function (n) { return '高尔夫球包' + n + '个'; }, function (n) { return 'ゴルフバッグ' + n + '個'; }],
      rx: ['golf\\s*bags?', 'golf', '골프\\s*(?:백|가방)?', 'túi\\s*golf', '高尔夫(?:球包)?', 'ゴルフ(?:バッグ)?'] },
    { k: 'back', lbl: ['백팩', 'Backpack', 'Ba lô', '背包', 'リュック'],
      fmt: [function (n) { return '백팩 ' + n + '개'; }, function (n) { return n + (n === 1 ? ' Backpack' : ' Backpacks'); }, function (n) { return n + ' ba lô'; }, function (n) { return '背包' + n + '个'; }, function (n) { return 'リュック' + n + '個'; }],
      rx: ['back\\s*packs?', 'rucksacks?', '백팩', '배낭', 'ba\\s*lô', '背包', 'リュック(?:サック)?', 'バックパック'] },
  ];
  /** 짐양 문자열 → { big, small, golf, back, other } (어느 언어로 적혀 있어도) */
  V.parseLuggage = function (s) {
    var rest = ' ' + String(s || '') + ' ', out = { other: '' };
    var numFirst = /^\s*\d/.test(String(s || ''));
    V.LUG_ITEMS.forEach(function (it) {
      out[it.k] = 0;
      for (var i = 0; i < it.rx.length && !out[it.k]; i++) {
        var a = new RegExp('(\\d+)\\s*(?:x|×)?\\s*(?:' + it.rx[i] + ')(?:\\s*(?:개|個|个|件))?', 'i');
        var b = new RegExp('(?:' + it.rx[i] + ')\\s*[:x×]?\\s*(\\d+)\\s*(?:개|個|个|件)?', 'i');
        var order = numFirst ? [a, b] : [b, a];
        for (var j = 0; j < 2; j++) {
          var m = rest.match(order[j]);
          if (m && +m[1] > 0) { out[it.k] = +m[1]; rest = rest.slice(0, m.index) + ' ' + rest.slice(m.index + m[0].length); break; }
        }
      }
    });
    out.other = rest.replace(/^[\s,、，\/+&·]+|[\s,、，\/+&·]+$/g, '').replace(/\s*[,、，]\s*[,、，]+\s*/g, ', ').replace(/\s{2,}/g, ' ');
    return out;
  };
  V.fmtLuggage = function (o, L) {
    L = L == null ? V.curLang() : L;
    var parts = [];
    V.LUG_ITEMS.forEach(function (it) { var n = +o[it.k] || 0; if (n > 0) parts.push((it.fmt[L] || it.fmt[1])(n)); });
    if (String(o.other || '').trim()) parts.push(String(o.other).trim());
    return parts.join(', ');
  };
  V.parsePax = function (s) {
    s = String(s || '');
    var m = s.match(/총\s*(\d+)/) || s.match(/(\d+)\s*(?:pax|passengers?|pessengers?|people|persons?|guests?|adults?|khách|người|명|인|名|人|位)/i) || s.match(/^\s*(\d+)\s*$/);
    return m ? +m[1] : 0;
  };
  V.CP_FIELDS = { pax: 'pax', luggage: 'lug' };
  V.closeCountPick = function () {
    var p = $('lv2CpPop'); if (p) p.remove();
    document.removeEventListener('mousedown', V._cpOutside, true);
    V._cpEl = null; V._cpId = null;
  };
  V._cpOutside = function (e) {
    var p = $('lv2CpPop');
    if (p && !p.contains(e.target) && !(e.target.id && e.target.id === V._cpId) && !(e.target.closest && e.target.closest('.lv2-cp-btn'))) V.closeCountPick();
  };
  V._cpPlace = function (pop, anchor) {
    var r = anchor.getBoundingClientRect();
    var top = r.bottom + 4, left = Math.min(r.left, window.innerWidth - pop.offsetWidth - 8);
    if (top + pop.offsetHeight > window.innerHeight - 8) top = Math.max(8, r.top - pop.offsetHeight - 4);
    pop.style.top = top + 'px'; pop.style.left = Math.max(8, left) + 'px';
  };
  V._cpSet = function (el, v) {
    if (el.value === v) return;
    el.value = v;
    el.dispatchEvent(new Event('input', { bubbles: true }));
    try { if (typeof updatePreview === 'function') updatePreview(); } catch (e) {}
  };
  V.openCountPick = function (el, kind) {
    if (V._cpId === el.id && $('lv2CpPop')) return;
    V.closeCountPick();
    // 여러 날짜 묶음에서는 화면이 다시 그려질 수 있다 — 칸은 항상 id 로 다시 찾는다
    var fid = el.id, E = function () { return $(fid) || el; }; try { V.closeTourRange(); } catch (e) {} try { V.recentClose(); } catch (e) {}
    V.cpCss();
    var pop = document.createElement('div');
    pop.className = 'lv2-tr-pop lv2-cp'; pop.id = 'lv2CpPop';
    if (kind === 'pax') {
      var cur = V.parsePax(E().value), btns = '';
      for (var n = 1; n <= 20; n++) btns += '<button type="button" data-n="' + n + '" class="' + (n === cur ? 'on' : '') + '">' + n + '</button>';
      pop.innerHTML = '<div class="h">' + esc(cpx('pax')) + '</div><div class="lv2-cp-grid">' + btns + '</div>' +
        '<div class="r"><span>' + esc(cpx('more')) + '</span><input class="lv2-cp-n" inputmode="numeric" data-k="more" value="' + (cur > 20 ? cur : '') + '"></div>' +
        '<div class="ft"><button type="button" class="lv2-dtp-lnk" data-act="clr">' + esc(trx('clr')) + '</button>' +
        '<button type="button" class="lv2-dtp-ok" data-act="ok">' + esc(trx('ok')) + '</button></div>';
      var fmt = function (n) { return (V.PAX_FMT[V.curLang()] || V.PAX_FMT[1])(n); };
      pop.addEventListener('click', function (e) {
        var b = e.target.closest && e.target.closest('button'); if (!b) return;
        if (b.getAttribute('data-n')) { V._cpSet(E(), fmt(+b.getAttribute('data-n'))); V.closeCountPick(); return; }
        var act = b.getAttribute('data-act');
        if (act === 'clr') V._cpSet(E(), '');
        if (act) V.closeCountPick();
      });
      pop.addEventListener('input', function (e) {
        if (e.target.getAttribute('data-k') !== 'more') return;
        e.target.value = e.target.value.replace(/\D/g, '');
        var n = +e.target.value; if (n > 0) V._cpSet(E(), fmt(n));
      });
    } else {
      var o = V.parseLuggage(E().value);
      pop.innerHTML = '<div class="h">' + esc(cpx('lug')) + '</div>' +
        V.LUG_ITEMS.map(function (it) {
          return '<div class="r lv2-cp-row"><span>' + esc(V.lt(it.lbl, V.curLang())) + '</span>' +
            '<button type="button" class="lv2-cp-st" data-k="' + it.k + '" data-d="-1">−</button>' +
            '<input class="lv2-cp-n" inputmode="numeric" data-k="' + it.k + '" value="' + (o[it.k] || '') + '" placeholder="0">' +
            '<button type="button" class="lv2-cp-st" data-k="' + it.k + '" data-d="1">+</button></div>';
        }).join('') +
        '<div class="r lv2-cp-row"><span>' + esc(cpx('other')) + '</span><input class="lv2-cp-t" data-k="other" value="' + esc(o.other || '') + '" placeholder="' + esc(cpx('otherPh')) + '"></div>' +
        '<div class="lv2-cp-pv"></div>' +
        '<div class="ft"><button type="button" class="lv2-dtp-lnk" data-act="clr">' + esc(trx('clr')) + '</button>' +
        '<button type="button" class="lv2-dtp-ok" data-act="ok">' + esc(trx('ok')) + '</button></div>';
      var read = function () {
        var r = { other: pop.querySelector('[data-k="other"]').value };
        V.LUG_ITEMS.forEach(function (it) { r[it.k] = +pop.querySelector('input[data-k="' + it.k + '"]').value || 0; });
        return r;
      };
      var sync = function () { var v = V.fmtLuggage(read()); pop.querySelector('.lv2-cp-pv').textContent = v || '—'; V._cpSet(E(), v); };
      pop.querySelector('.lv2-cp-pv').textContent = E().value || '—';
      pop.addEventListener('click', function (e) {
        var b = e.target.closest && e.target.closest('button'); if (!b) return;
        var k = b.getAttribute('data-k'), d = +b.getAttribute('data-d');
        if (k && d) { var inp = pop.querySelector('input[data-k="' + k + '"]'); inp.value = Math.max(0, (+inp.value || 0) + d) || ''; sync(); return; }
        var act = b.getAttribute('data-act');
        if (act === 'clr') { Array.prototype.forEach.call(pop.querySelectorAll('input'), function (i) { i.value = ''; }); sync(); }
        if (act === 'ok') V.closeCountPick();
      });
      pop.addEventListener('input', function (e) {
        if (e.target.classList.contains('lv2-cp-n')) e.target.value = e.target.value.replace(/\D/g, '');
        sync();
      });
    }
    pop.addEventListener('keydown', function (e) { if (e.key === 'Escape') V.closeCountPick(); if (e.key === 'Enter') { e.preventDefault(); V.closeCountPick(); } });
    document.body.appendChild(pop);
    V._cpEl = el; V._cpId = fid;
    V._cpPlace(pop, el);
    setTimeout(function () { document.addEventListener('mousedown', V._cpOutside, true); }, 0);
  };
  V.cpCss = function () {
    if ($('lv2-cp-css')) return;
    var s = document.createElement('style'); s.id = 'lv2-cp-css';
    s.textContent =
      '.lv2-cp{min-width:236px;max-width:calc(100vw - 16px)}' +
      '.lv2-cp .h{margin:0 0 6px}' +
      '.lv2-cp-grid{display:grid;grid-template-columns:repeat(5,1fr);gap:4px;margin-bottom:8px}' +
      '.lv2-cp-grid button{height:28px;border:1px solid #cbd5e1;border-radius:6px;background:#fff;font:700 12px/1 inherit;color:#0f172a;cursor:pointer;font-family:inherit}' +
      '.lv2-cp-grid button:hover{background:#eff6ff;border-color:#93c5fd}' +
      '.lv2-cp-grid button.on{background:#2563eb;border-color:#2563eb;color:#fff}' +
      '.lv2-cp .r span{width:auto;flex:1 1 auto;min-width:0}' +
      '.lv2-cp-row span{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}' +
      '.lv2-cp-st{flex:0 0 26px;height:26px;border:1px solid #cbd5e1;border-radius:6px;background:#f8fafc;font-size:14px;line-height:1;cursor:pointer;color:#334155;font-family:inherit}' +
      '.lv2-cp-st:hover{background:#e2e8f0}' +
      '.lv2-cp-n{flex:0 0 44px;width:44px;height:26px;box-sizing:border-box;text-align:center;font-size:13px;font-weight:700;border:1px solid #cbd5e1;border-radius:6px;font-family:inherit}' +
      '.lv2-cp-t{flex:1 1 120px;min-width:0;height:26px;box-sizing:border-box;font-size:12px;border:1px solid #cbd5e1;border-radius:6px;padding:0 6px;font-family:inherit}' +
      '.lv2-cp-n:focus,.lv2-cp-t:focus{outline:none;border-color:#2563eb;box-shadow:0 0 0 2px rgba(37,99,235,.15)}' +
      '.lv2-cp-pv{font-size:11px;font-weight:700;color:#2563eb;margin:2px 0 8px;line-height:1.3;word-break:break-word}' +
      '.lv2-cp-btn{flex:0 0 auto}';
    document.head.appendChild(s);
  };
  V.installCountPickers = function () {
    Object.keys(V.CP_FIELDS).forEach(function (id) {
      var el = $('f_' + id); if (!el || el._cpBound || el.tagName === 'SELECT') return;
      el._cpBound = true;
      var kind = V.CP_FIELDS[id];
      var wrap = el.parentElement; if (!wrap) return;
      wrap.style.display = 'flex'; wrap.style.gap = '4px'; wrap.style.alignItems = 'center';
      el.style.flex = '1 1 0'; el.style.minWidth = '0';
      var b = document.createElement('button');
      b.type = 'button'; b.className = 'lv2-dtp-btn lv2-cp-btn'; b.textContent = kind === 'pax' ? '👥' : '🧳'; b.title = cpx(kind);
      b.addEventListener('click', function () { if (V._cpId === el.id && $('lv2CpPop')) V.closeCountPick(); else V.openCountPick(el, kind); });
      wrap.insertBefore(b, el.nextSibling);
      // 칸을 클릭하면 바로 열린다. 칸에 직접 쓰기 시작하거나 Tab/Enter/Esc 로 넘어가면 창은 닫힌다 (아래 칸을 가리지 않게)
      el.addEventListener('click', function () { V.openCountPick(el, kind); });
      el.addEventListener('input', function (e) { if (e.isTrusted && V._cpId === el.id) V.closeCountPick(); });
      el.addEventListener('keydown', function (e) { if (V._cpId === el.id && (e.key === 'Tab' || e.key === 'Enter' || e.key === 'Escape')) V.closeCountPick(); });
    });
  };

  // ── 최근 입력값 (빈칸: 최근값 / 입력 중: 입력값이 들어간 최근값) ─────────────
  V.RECENT_KEY = 'app_v2_recent';
  V.RECENT_MAX = 15;
  // 손님마다 다른 값(이름·전화·메신저)과 날짜·금액 칸은 제외
  V.RECENT_SKIP = /^(date|pickupDT|pay|cmpNote|driverNum|driverNick|engName$|guestName$|messenger$|phone$|taskId)/;
  V.recentAll = function () { try { return JSON.parse(localStorage.getItem(V.RECENT_KEY) || '{}') || {}; } catch (e) { return {}; } };
  V.recentGet = function (id) { var a = V.recentAll()[id]; return Array.isArray(a) ? a : []; };
  V.recentPush = function (id, v) {
    v = String(v || '').trim(); if (!v || v.length > 300) return;
    var all = V.recentAll(), a = Array.isArray(all[id]) ? all[id] : [];
    a = [v].concat(a.filter(function (x) { return x !== v; })).slice(0, V.RECENT_MAX);
    all[id] = a;
    try { localStorage.setItem(V.RECENT_KEY, JSON.stringify(all)); } catch (e) {}
  };
  V.recentEligible = function (el) {
    if (!el || !el.id || el.id.indexOf('f_') !== 0) return false;
    if (!(el.tagName === 'TEXTAREA' || (el.tagName === 'INPUT' && (el.type === 'text' || el.type === '')))) return false;
    var id = el.id.slice(2);
    if (V.RECENT_SKIP.test(id)) return false;
    var fc = $('fieldsContainer');
    return !!(fc && fc.contains(el));
  };
  V._rc = { el: null, box: null, items: [], idx: -1 };
  V.recentClose = function () { var r = V._rc; if (r.box) r.box.remove(); r.box = null; r.items = []; r.idx = -1; };
  V.recentShow = function (el) {
    if (el && el._cpBound) return;   // 19.11.26 (15): 인원수·짐양은 숫자 선택 창을 쓴다 (두 창이 겹치지 않게)
    var id = el.id.slice(2), q = String(el.value || '').trim().toLowerCase();
    var list = V.recentGet(id).filter(function (v) {
      return !q || (v.toLowerCase().indexOf(q) !== -1 && v.toLowerCase() !== q);
    }).slice(0, 10);
    if (!list.length) { V.recentClose(); return; }
    V.mdbCss();
    var r = V._rc;
    if (!r.box) { r.box = document.createElement('div'); r.box.className = 'lv2-rc'; document.body.appendChild(r.box); }
    r.el = el; r.items = list; r.idx = -1;
    r.box.innerHTML = list.map(function (v, i) {
      var h = esc(v);
      if (q) { var at = v.toLowerCase().indexOf(q); h = esc(v.slice(0, at)) + '<mark>' + esc(v.slice(at, at + q.length)) + '</mark>' + esc(v.slice(at + q.length)); }
      return '<div data-i="' + i + '">' + h + '</div>';
    }).join('');
    r.box.onmousedown = function (e) {
      e.preventDefault();
      var t = e.target.closest ? e.target.closest('[data-i]') : null; if (!t) return;
      V.recentPick(+t.getAttribute('data-i'));
    };
    var b = el.getBoundingClientRect();
    r.box.style.left = b.left + 'px'; r.box.style.width = Math.max(160, b.width) + 'px';
    var top = b.bottom + 2;
    if (top + 200 > window.innerHeight) top = Math.max(8, b.top - Math.min(200, r.box.offsetHeight) - 2);
    r.box.style.top = top + 'px';
  };
  V.recentPick = function (i) {
    var r = V._rc, el = r.el, v = r.items[i]; if (!el || v == null) return;
    el.value = v;
    el.dispatchEvent(new Event('input', { bubbles: true }));
    V.recentPush(el.id.slice(2), v);
    V.recentClose();
  };
  V.installRecent = function () {
    if (V._rcBound) return; V._rcBound = true;
    document.addEventListener('focusin', function (e) { if (V.recentEligible(e.target)) { e.target.setAttribute('autocomplete', 'off'); V.recentShow(e.target); } });
    document.addEventListener('input', function (e) { if (V.recentEligible(e.target) && e.isTrusted) V.recentShow(e.target); });
    document.addEventListener('focusout', function (e) {
      if (!V.recentEligible(e.target)) return;
      V.recentPush(e.target.id.slice(2), e.target.value);
      setTimeout(function () { if (V._rc.el === e.target) V.recentClose(); }, 120);
    });
    document.addEventListener('keydown', function (e) {
      var r = V._rc; if (!r.box || e.target !== r.el) return;
      var n = r.items.length;
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        r.idx = e.key === 'ArrowDown' ? (r.idx + 1) % n : (r.idx - 1 + n) % n;
        Array.prototype.forEach.call(r.box.children, function (c, k) { c.classList.toggle('on', k === r.idx); });
      } else if (e.key === 'Enter' && r.idx >= 0) { e.preventDefault(); V.recentPick(r.idx); }
      else if (e.key === 'Escape') V.recentClose();
    }, true);
    window.addEventListener('scroll', function () { V.recentClose(); }, true);
  };

  // ═════════════════════════════════════════════════════════════════════════
  //  18.11.26 (12) — 시간 선택 (24시간제) · 필수/선택 (Admin) · "입력 안함"
  // ═════════════════════════════════════════════════════════════════════════
  var TQ = {
    time:   ['시간 선택', 'Pick time', 'Chọn giờ', '选择时间', '時間を選択'],
    hour:   ['시', 'Hour', 'Giờ', '时', '時'],
    min:    ['분', 'Min', 'Phút', '分', '分'],
    skip:   ['입력 안함', 'Skip', 'Bỏ qua', '不填写', '入力しない'],
    unskip: ['다시 입력', 'Fill in', 'Nhập lại', '重新填写', '再入力'],
    skipped:['입력 안함 — 최종 캘린더 등록 전에 입력 필요', 'Skipped — must be filled before adding to the calendar', 'Đã bỏ qua — cần nhập trước khi đưa vào lịch', '已跳过 — 加入日历前必须填写', '未入力 — カレンダー登録前に入力が必要'],
    reqOn:  ['필수 (빨간칸) — 클릭하면 선택 항목으로', 'Required (red) — click to make optional', 'Bắt buộc (đỏ) — nhấn để chuyển tuỳ chọn', '必填（红色）— 点击改为选填', '必須（赤）— クリックで任意に'],
    reqOff: ['선택 (파란칸) — 클릭하면 필수 항목으로', 'Optional (blue) — click to make required', 'Tuỳ chọn (xanh) — nhấn để chuyển bắt buộc', '选填（蓝色）— 点击改为必填', '任意（青）— クリックで必須に'],
    block:  ['캘린더 등록 전에 필수 항목을 모두 입력하세요: ', 'Fill in every required field before adding to the calendar: ', 'Hãy nhập đủ các mục bắt buộc trước khi đưa vào lịch: ', '加入日历前请填写所有必填项: ', 'カレンダー登録前に必須項目をすべて入力してください: '],
  };
  var tqx = function (k) { return TQ[k][V.curLang()] || TQ[k][1]; };

  // ── 단순 시간 (HH:MM) ──
  V.openTimePick = function (el, anchor) {
    V.closeTourRange();
    V.mdbCss();
    var cur = V.parseTimeText(el.value) || { h: 9, mi: 0 };
    var hO = '', mO = '';
    for (var h = 0; h < 24; h++) hO += '<option' + (h === cur.h ? ' selected' : '') + ' value="' + h + '">' + String(h).padStart(2, '0') + '</option>';
    for (var m = 0; m < 60; m += 5) mO += '<option' + (m === cur.mi - cur.mi % 5 ? ' selected' : '') + ' value="' + (m === cur.mi - cur.mi % 5 ? cur.mi : m) + '">' + String(m === cur.mi - cur.mi % 5 ? cur.mi : m).padStart(2, '0') + '</option>';
    var pop = document.createElement('div');
    pop.className = 'lv2-tr-pop'; pop.id = 'lv2TrPop';
    pop.innerHTML =
      '<div class="r"><span>' + esc(tqx('time')) + '</span><select data-k="h" title="' + esc(tqx('hour')) + '">' + hO + '</select>:<select data-k="m" title="' + esc(tqx('min')) + '">' + mO + '</select></div>' +
      '<div class="h"></div>' +
      '<div class="ft"><button type="button" class="lv2-dtp-lnk" data-act="clr">' + esc(trx('clr')) + '</button>' +
      '<button type="button" class="lv2-dtp-ok" data-act="ok">' + esc(trx('ok')) + '</button></div>';
    document.body.appendChild(pop);
    var txt = function () { return V.formatTime({ h: +pop.querySelector('[data-k="h"]').value, mi: +pop.querySelector('[data-k="m"]').value }); };
    var preview = function () { pop.querySelector('.h').textContent = txt(); };
    preview();
    pop.addEventListener('change', preview);
    pop.addEventListener('click', function (e) {
      var act = e.target && e.target.getAttribute('data-act'); if (!act) return;
      el.value = act === 'ok' ? txt() : '';
      el.dispatchEvent(new Event('input', { bubbles: true }));
      V.closeTourRange();
    });
    var r = (anchor || el).getBoundingClientRect();
    var top = r.bottom + 4, left = Math.min(r.left, window.innerWidth - pop.offsetWidth - 8);
    if (top + pop.offsetHeight > window.innerHeight - 8) top = Math.max(8, r.top - pop.offsetHeight - 4);
    pop.style.top = top + 'px'; pop.style.left = Math.max(8, left) + 'px';
    setTimeout(function () { document.addEventListener('mousedown', V._trOutside, true); }, 0);
  };
  V.installTimePickers = function () {
    V.TIME_FIELDS.forEach(function (id) {
      var el = $('f_' + id); if (!el || el._tpBound || el.tagName === 'SELECT') return;
      el._tpBound = true;
      var wrap = el.parentElement; if (!wrap) return;
      wrap.style.display = 'flex'; wrap.style.gap = '4px'; wrap.style.alignItems = 'center';
      el.style.flex = '1 1 0'; el.style.minWidth = '0';
      var b = document.createElement('button');
      b.type = 'button'; b.className = 'lv2-dtp-btn'; b.textContent = '🕒'; b.title = tqx('time');
      b.addEventListener('click', function () { V.openTimePick(el, b); });
      wrap.insertBefore(b, el.nextSibling);
    });
  };
  /** "A+B" 행: 두 번째 칸은 항상 맨 끝 (날짜 📅 / 시간 🕒 버튼 뒤) */
  V.fixJoinedOrder = function () {
    var fc = $('fieldsContainer'); if (!fc) return;
    Array.prototype.forEach.call(fc.querySelectorAll('.cf-inp > .cf-joined'), function (j) {
      var p = j.parentElement; if (!p) return;
      var sb = p.querySelector(':scope > .lv2-skip-btn');
      if (sb) { if (sb.previousElementSibling !== j) p.insertBefore(j, sb); }
      else if (p.lastElementChild !== j) p.appendChild(j);
      // 두 칸이 같은 폭으로 줄어들게 (좁은 화면에서 두 번째 칸이 잘리지 않도록)
      p.style.minWidth = '0';
      Array.prototype.forEach.call(p.querySelectorAll('.fi'), function (x) { x.style.flex = x.id === 'f_date' ? '1.5 1 0' : '1 1 0'; x.style.minWidth = '0'; });
      j.style.display = 'flex'; j.style.gap = '4px'; j.style.alignItems = 'center';
    });
  };

  // ── 필수(빨간칸) / 선택(파란칸) — Admin 이 서비스별로 바꾼다 (field customs .req) ──
  V.reqOf = function (svc) { var c = V.getSvcFieldCustom(svc) || {}; return c.req || {}; };
  /** renderChecklist 전에: T[svc].fields 의 optional(f[4]) 에 Admin 설정을 반영 */
  V.applyReqOverrides = function (svc) {
    if (typeof T === 'undefined' || !svc || !T[svc] || !Array.isArray(T[svc].fields)) return;
    var req = V.reqOf(svc);
    T[svc].fields.forEach(function (f) {
      if (f._opt0 === undefined) f._opt0 = !!f[4];
      f[4] = Object.prototype.hasOwnProperty.call(req, f[0]) ? !req[f[0]] : f._opt0;
    });
  };
  V.toggleReq = function (svc, id) {
    var cfg = V.getSvcFieldCustom(svc);
    var f = (T[svc].fields || []).filter(function (x) { return x[0] === id; })[0]; if (!f) return;
    cfg.req = cfg.req || {};
    cfg.req[id] = !!f[4];            // 지금 선택(true) → 필수로, 지금 필수 → 선택으로
    V.saveSvcFieldCustom(svc, cfg);
    if (V.markCustomizationDirty) { try { V.markCustomizationDirty(); } catch (e) {} }
    try { renderChecklist(); } catch (e) {}
  };

  // ── "입력 안함" — 상담원이 빨간칸을 비운 채 넘어간다 (값: f_skipFields = "id,id") ──
  V._skipVal = '';
  V.skipList = function () { var h = $('f_skipFields'); var v = h ? h.value : V._skipVal; return String(v || '').split(',').filter(Boolean); };
  V.isSkipped = function (id) { return V.skipList().indexOf(id) !== -1; };
  V.setSkipped = function (ids, on) {
    var a = V.skipList();
    ids.forEach(function (id) { var k = a.indexOf(id); if (on && k === -1) a.push(id); if (!on && k !== -1) a.splice(k, 1); });
    V._skipVal = a.join(',');
    var h = $('f_skipFields'); if (h) h.value = V._skipVal;
    V.refreshSkipUi();
    try { updatePreview(); } catch (e) {}
  };
  V.reqFieldsOf = function (svc) {
    return (typeof T !== 'undefined' && T[svc] ? T[svc].fields : []).filter(function (f) { return !f[4] && f[0] !== 'source'; });
  };
  V.refreshSkipUi = function () {
    var fc = $('fieldsContainer'); if (!fc || typeof curSvc === 'undefined' || !curSvc || !T[curSvc]) return;
    var sk = V.skipList();
    V.reqFieldsOf(curSvc).forEach(function (f) {
      var el = $('f_' + f[0]); if (!el) return;
      var on = sk.indexOf(f[0]) !== -1 && !String(el.value || '').trim();
      el.classList.toggle('lv2-skipped', on);
      if (on) { el.classList.remove('missing'); el.title = tqx('skipped'); }
      else if (el.title === tqx('skipped')) el.title = '';
    });
    Array.prototype.forEach.call(fc.querySelectorAll('.lv2-skip-btn'), function (b) {
      var ids = b.getAttribute('data-ids').split(',');
      var empty = ids.filter(function (id) { var e = $('f_' + id); return e && !String(e.value || '').trim(); });
      var allSk = empty.length && empty.every(function (id) { return sk.indexOf(id) !== -1; });
      b.style.display = empty.length ? '' : 'none';
      b.textContent = allSk ? '↺' : '⊘';
      b.title = allSk ? tqx('unskip') : tqx('skip');
      b.classList.toggle('on', !!allSk);
    });
  };
  V.installReqUi = function () {
    var fc = $('fieldsContainer'); if (!fc || typeof curSvc === 'undefined' || !curSvc || !T[curSvc]) return;
    V.mdbCss();
    var svc = curSvc;
    // 숨은 값 칸 — 저장/복원/Day 별 값에 같이 실린다
    if (!$('f_skipFields')) {
      var h = document.createElement('input'); h.type = 'hidden'; h.id = 'f_skipFields'; h.value = V._skipVal || '';
      fc.appendChild(h);
    }
    var byRow = {};
    T[svc].fields.forEach(function (f) {
      var el = $('f_' + f[0]); if (!el) return;
      var row = el.closest('.cf'); if (!row || !fc.contains(row)) return;
      var rid = row.getAttribute('data-fid') || f[0];
      (byRow[rid] = byRow[rid] || { row: row, req: [], all: [] }).all.push(f);
      if (!f[4] && f[0] !== 'source') byRow[rid].req.push(f[0]);
    });
    var canEdit = !!document.querySelector('#fieldsContainer .lv2-field-move-btn');
    Object.keys(byRow).forEach(function (rid) {
      var o = byRow[rid], inp = o.row.querySelector('.cf-inp'), lbl = o.row.querySelector('.cf-lbl');
      // 입력 안함 버튼 (필수 칸이 있는 행만)
      var sb = inp && inp.querySelector('.lv2-skip-btn');
      if (o.req.length && inp && !sb) {
        sb = document.createElement('button'); sb.type = 'button'; sb.className = 'lv2-skip-btn';
        sb.setAttribute('data-ids', o.req.join(','));
        sb.addEventListener('click', function () {
          var ids = this.getAttribute('data-ids').split(',').filter(function (id) { var e = $('f_' + id); return e && !String(e.value || '').trim(); });
          var all = ids.length && ids.every(V.isSkipped);
          V.setSkipped(ids, !all);
        });
        if (getComputedStyle(inp).display !== 'flex') { inp.style.display = 'flex'; inp.style.gap = '4px'; inp.style.alignItems = 'center'; }
        Array.prototype.forEach.call(inp.querySelectorAll('.fi'), function (x) { if (!x.style.flex) { x.style.flex = '1 1 0'; x.style.minWidth = '0'; } });
        inp.appendChild(sb);
      } else if (!o.req.length && sb) sb.remove();
      // Admin: 필수/선택 전환 (편집 모드일 때만 — ▲▼ 버튼이 보일 때)
      var rb = lbl && lbl.querySelector('.lv2-req-btn');
      if (canEdit && lbl) {
        o.all.forEach(function (f, k) {
          var b = lbl.querySelector('.lv2-req-btn[data-id="' + f[0] + '"]');
          if (!b) {
            b = document.createElement('button'); b.type = 'button'; b.className = 'lv2-req-btn'; b.setAttribute('data-id', f[0]);
            b.addEventListener('click', function (e) { e.stopPropagation(); V.toggleReq(svc, this.getAttribute('data-id')); });
            var mv = lbl.querySelector('.lv2-field-move-btn');
            lbl.insertBefore(b, mv || null);
            if (mv && k === 0) { b.style.marginLeft = 'auto'; mv.style.marginLeft = '0'; }
          }
          b.classList.toggle('opt', !!f[4]);
          b.title = (o.all.length > 1 ? (k + 1) + ') ' : '') + (f[4] ? tqx('reqOff') : tqx('reqOn'));
        });
      } else if (rb) Array.prototype.forEach.call(lbl.querySelectorAll('.lv2-req-btn'), function (b) { b.remove(); });
    });
    V.refreshSkipUi();
  };

  /** 최종: 캘린더 등록 전 필수 칸 검사 (여러 날짜면 모든 Day). 빠진 게 있으면 false */
  V.reqCheck = function () {
    var miss = [], L = V.curLang();
    var lbl = function (svc, id) {
      var f = (T[svc].fields || []).filter(function (x) { return x[0] === id; })[0];
      return f ? String(V.lt(f[1], L) || id).replace(/\s*\(.*?\)\s*/g, ' ').trim() : id;
    };
    var st = V.mdbActive() ? V.mdbGet() : null;
    if (st) {
      try { if (typeof curSvc !== 'undefined' && st.days[st.cur] && curSvc === st.days[st.cur].svc) V.mdbStash(); } catch (e) {}
      st = V.mdbGet();
      st.days.forEach(function (d, i) {
        if (!T[d.svc]) return;
        V.applyReqOverrides(d.svc);
        var v = d.vals || {};
        var m = V.reqFieldsOf(d.svc).filter(function (f) { return !String(v[f[0]] || '').trim(); }).map(function (f) { return lbl(d.svc, f[0]); });
        if (m.length) miss.push(mdbx('day', i + 1) + ' (' + d.code + '): ' + m.join(', '));
      });
    } else if (typeof curSvc !== 'undefined' && curSvc && T[curSvc]) {
      var m = V.reqFieldsOf(curSvc).filter(function (f) { var e = $('f_' + f[0]); return e && !String(e.value || '').trim(); }).map(function (f) { return lbl(curSvc, f[0]); });
      if (m.length) miss.push(m.join(', '));
    }
    if (!miss.length) return true;
    try { toast(tqx('block') + miss.join(' / '), 'er'); } catch (e) { alert(tqx('block') + miss.join(' / ')); }
    try { if (typeof highlightMissing === 'function') highlightMissing(); } catch (e) {}
    return false;
  };

  /** renderChecklist 뒤 마무리 (가장 바깥에서 한 번) */
  V.postRender = function () {
    try { V.installTimePickers(); } catch (e) {}
    try { V.installTourRange(); } catch (e) {}
    try { V.installCountPickers(); } catch (e) {}
    try { V.fixJoinedOrder(); } catch (e) {}
    try { V.installReqUi(); } catch (e) {}
    try { V.mdbMountCommon(); } catch (e) {}
  };

  /** 사이드바 '여러 날짜 예약 추가' 버튼 */
  V.mdbAddSidebarBtn = function () {
    var g = $('svcGrid') || $('sidebarGrid') || document.querySelector('.lv2-add-svc-btn');
    var grid = (g && g.id) ? g : (g && g.parentElement);
    if (!grid || $('lv2MdbAdd')) return;
    V.mdbCss();
    var b = document.createElement('div');
    b.id = 'lv2MdbAdd'; b.className = 'lv2-mdb-add';
    b.textContent = mdbx('add');
    b.onclick = function () {
      var raw = $('rawInput');
      var found = raw ? V.mdbParse(raw.value) : [];
      if (found.length) return V.mdbStart(found);
      // 문의글이 없으면 지금 서비스로 Day 1 하나를 만들고, ＋ Day / 표에서 늘려 간다
      var svc = (typeof curSvc !== 'undefined' && curSvc) ? curSvc : 'AP';
      var code = V.mdbCodeOf(svc) || '1-A';
      if (!V.CODE2SVC[code]) svc = V.CODE2SVC['1-A'];
      var p = V.parseDateText(($('f_date') || {}).value || '');
      V.mdbStart([{ code: code, svc: V.CODE2SVC[code] || svc, date: p ? V.isoDate(p) : '' }]);
      setTimeout(function () { var ri = $('rawInput'); if (ri) ri.focus(); }, 0);
    };
    var addGrp = grid.querySelector('.lv2-add-svc-btn');
    if (addGrp) grid.insertBefore(b, addGrp); else grid.appendChild(b);
  };

  V.mdbInstall = function () {
    V.mdbCss();
    V.mdbAddSidebarBtn();
    V.mdbRenderBar();
    V.mdbRenderSplitter();
    V.installRecent();
    V.installTourRange();
    var raw = $('rawInput');
    if (raw && !raw._mdbBound) {
      raw._mdbBound = true;
      raw.addEventListener('input', function () { if (!V.mdbActive()) V.mdbRenderSplitter(); });
    }
  };

  V.install = function () {
    // 데이터 정의 교체 (스크립트가 이미 평가된 뒤이므로 즉시 가능)
    // English: Replace data definitions
    V.patchScheduledTour();

    // 렌더 함수 교체 — buildGrid / initTplBtnBar 는 완전 대체
    // English: Replace renderers
    if (typeof window.buildGrid === 'function') { keep('buildGrid', window.buildGrid); }
    window.buildGrid = V.buildGrid;

    if (typeof window.initTplBtnBar === 'function') { keep('initTplBtnBar', window.initTplBtnBar); }
    window.initTplBtnBar = V.initTplBtnBar;

    // 이력 렌더 후 버튼 덧붙이기 (원본 그대로 두고 뒤에 붙임)
    // English: Decorate history cards after render
    // [📅 캘린더 저장] removed: 📤 Submit now sends to the Calendar dashboard (src/lib/calendarPush.js).

    // Load custom groups & items
    try { V.loadLocalCustomNav(); V.applyNavLabelOverrides(); } catch (e) {}
    try { V.loadHiddenNav(); } catch (e) {}
    try { V.loadTplCustom(); } catch (e) {}
    try { V.loadPhrases(); } catch (e) {}
    try { V._defaultTitle = document.title; } catch (e) {}
    try { V.loadBrand(); V.applyBrand(); } catch (e) {}
    try { V.mountPhraseEditBtn(); } catch (e) {}
    try { V.renderPersonPicker(); } catch (e) {}

    // Setup MutationObserver on checklist container to guarantee auto-decorating
    try { V.setupChecklistObserver(); } catch (e) {}

    // Multi-Date Master Booking — sidebar button, Day tabs, splitter
    try { V.mdbInstall(); } catch (e) { console.warn('[AppV2] mdbInstall', e); }
    wrap('renderChecklist', function () {
      try { V.mdbRenderBar(); } catch (e) {}
      try { if (V.mdbActive()) V.mdbRenderSplitter(); } catch (e) {}
      try { V.installTourRange(); } catch (e) {}
    });

    // Wrap collectCurrentValues to also preserve custom section inputs
    if (typeof window.collectCurrentValues === 'function') {
      var origCollect = window.collectCurrentValues;
      window.collectCurrentValues = function () {
        var vals = origCollect.apply(this, arguments);
        try {
          document.querySelectorAll('[id^="f_cstm_"]').forEach(function (el) {
            vals[el.id.slice(2)] = el.value;
          });
          var md = $('f_' + V.MD_ID);
          vals[V.MD_ID] = md ? md.value : '';
          var sk = $('f_skipFields');
          vals.skipFields = sk ? sk.value : (V._skipVal || '');
        } catch (e) {}
        return vals;
      };
    }

    // Wrap getChecklistText to append filled custom section fields to preview text
    if (typeof window.getChecklistText === 'function') {
      var origGetText = window.getChecklistText;
      window.getChecklistText = function () {
        var text = origGetText.apply(this, arguments);
        // v1's own "───" separators throughout the checklist text (between Contact Info,
        // Vehicle Info, Payment Info, etc.) are kept as-is — do not strip them.
        try {
          if (!curSvc) return text;
          var custom = V.getSvcFieldCustom(curSvc);
          var customSections = custom.sections || [];
          var customFields = custom.added || [];
          if (customSections.length) {
            var L = (typeof lang === 'number' && lang >= 0 && lang <= 4) ? lang : 1;
            // One block per section (not one flat list) — each section's fields are joined
            // with "───" between them, same convention as every other block in this
            // checklist (Contact Info / Vehicle Info / Payment Info all get their own too).
            var sectionBlocks = [];
            customSections.forEach(function (sec) {
              var sFields = customFields.filter(function (f) { return f.sectionId === sec.id; });
              var filled = sFields.filter(function (f) {
                var el = $('f_' + f.id);
                return el && el.value.trim();
              });
              if (filled.length) {
                var lines = filled.map(function (f, idx) {
                  var el = $('f_' + f.id);
                  var fVal = el ? el.value.trim() : '';
                  var fLbl = V.lt(f.labels || f.label, L);
                  return (idx + 1) + '.' + fLbl + ': ' + fVal;
                });
                sectionBlocks.push(lines.join('\n'));
              }
            });
            if (sectionBlocks.length) {
              var appended = '───\n' + sectionBlocks.join('\n───\n');
              // Some templates (e.g. T1 driver quote) end with a closing ">>..." request
              // line — that line has to stay the very last thing in the text, so our
              // section goes in just above it rather than tacked on after it.
              var closingMatch = text.match(/\n(>{2}[^\n]*)[ \t]*$/);
              if (closingMatch) {
                var head = text.slice(0, closingMatch.index);
                var closingLine = closingMatch[1];
                head = head.replace(/[ \t]*───[ \t]*(\r?\n)*$/, '').replace(/\s+$/, '');
                text = head + '\n' + appended + '\n' + closingLine;
              } else {
                // Trim first so a template that already ends in its own "───" doesn't end
                // up with two in a row.
                text = text.replace(/[ \t]*───[ \t]*(\r?\n)*$/, '').replace(/\s+$/, '');
                text += '\n' + appended;
              }
            }
          }
        } catch (e) {}
        return text;
      };
    }

    // Multi-day repeat — outermost so it sees the finished text of one day.
    if (typeof window.getChecklistText === 'function') {
      var _gctBase = window.getChecklistText;
      window.getChecklistText = function () {
        var self = this, args = arguments;
        try { return V.mdBuild(function () { return _gctBase.apply(self, args); }); }
        catch (e) { console.warn('[AppV2] multiDay', e); return _gctBase.apply(self, args); }
      };
    }

    // Multi-Date Master Booking — 검은 박스에 Day 1…N 전체 (공통은 위, 다른 줄만 Day 별)
    if (typeof window.getChecklistText === 'function') {
      var _gctDay = window.getChecklistText;
      window.getChecklistText = function () {
        var t = _gctDay.apply(this, arguments);
        try { return V.mdbCompose(t); } catch (e) { console.warn('[AppV2] mdbCompose', e); return t; }
      };
    }

    // Wrap renderChecklist to always update badge and name
    if (typeof window.renderChecklist === 'function') {
      wrap('renderChecklist', function () {
        if (V.updateActiveBadge) V.updateActiveBadge();
        if (V.decorateChecklistFields) V.decorateChecklistFields();
        if (V.installDatePickers) V.installDatePickers();
      });
      // 18.11.26 (12): 시간 선택 · A+B 칸 순서 · 필수/선택 · 입력 안함 · 상단 박스 (가장 마지막)
      wrap('renderChecklist', function () { V.postRender(); });
      // 그리기 전: Admin 이 정한 필수/선택을 반영하고, "입력 안함" 값을 기억해 둔다
      var _rcInner = window.renderChecklist;
      window.renderChecklist = function () {
        try { var sk = $('f_skipFields'); if (sk) V._skipVal = sk.value; } catch (e) {}
        try { if (typeof curSvc !== 'undefined') V.applyReqOverrides(curSvc); } catch (e) {}
        return _rcInner.apply(this, arguments);
      };
    }
    wrap('highlightMissing', function () { try { V.refreshSkipUi(); } catch (e) {} });
    // 편집 모드(✏️)를 켜고 끌 때도 필수/선택 버튼이 바로 나타나고 사라지게
    if (typeof V.decorateChecklistFields === 'function') {
      var _dcf = V.decorateChecklistFields;
      V.decorateChecklistFields = function () {
        var r = _dcf.apply(this, arguments);
        try { V.installReqUi(); } catch (e) {}
        return r;
      };
    }
    // 1-A: AI·붙여넣기가 "KE402 (07:10am)" 처럼 항공편 칸에 시각까지 넣으면 → 랜딩시간 칸(24시간제)으로 나눈다
    if (typeof window.updatePreview === 'function') {
      var _upInner = window.updatePreview;
      window.updatePreview = function () {
        try {
          var lt = $('f_landTime'), fl = $('f_flight');
          if (lt && fl && !lt.value.trim() && document.activeElement !== fl) {
            var m = fl.value.match(/\(?\s*(\d{1,2}:\d{2}\s*(?:am|pm|AM|PM|오전|오후)?)\s*\)?/);
            var t = m && V.parseTimeText(m[1]);
            if (t) {
              lt.value = V.formatTime(t);
              fl.value = (fl.value.slice(0, m.index) + fl.value.slice(m.index + m[0].length)).replace(/\s{2,}/g, ' ').replace(/(도착|arrival|arr\.?)\s*$/i, '').trim();
            }
          }
        } catch (e) {}
        // 18.11.26 (17): 시간 칸(직접 입력 · AI · 이력 복원 포함)은 24시간제 + AM/PM 으로 (입력 중인 칸은 그대로)
        try { V.normTimeFields(); } catch (e) {}
        return _upInner.apply(this, arguments);
      };
    }
    wrap('resetForm', function () {
      V._skipVal = ''; var sk = $('f_skipFields'); if (sk) sk.value = '';
      V._platCleared = false;
      try { V.refreshSkipUi(); } catch (e) {}
    });
    document.addEventListener('change', function (e) {
      if (e.target && e.target.id === 'f_calPlatform') V._platCleared = !e.target.value;
    }, true);
    // 최종: 필수 칸이 비어 있으면 캘린더에 넣지 않는다 ("입력 안함"으로 넘긴 칸 포함)
    ['addToCalendar', 'submitFromPreview'].forEach(function (fn) {
      if (typeof window[fn] !== 'function') return;
      var orig = window[fn];
      window[fn] = function () {
        if (!V.reqCheck()) return;
        return orig.apply(this, arguments);
      };
    });
    // Save & Copy: 여러 날짜면 모든 Day 를 한 이력에 함께 저장 (복원하면 묶음 전체가 돌아온다)
    if (!$('f_mdbState')) {
      var _ms = document.createElement('input'); _ms.type = 'hidden'; _ms.id = 'f_mdbState';
      document.body.appendChild(_ms);
    }
    if (typeof window._captureState === 'function') {
      var _origCap = window._captureState;
      window._captureState = function () {
        var stt = _origCap.apply(this, arguments);
        try {
          if (V.mdbActive()) {
            V.mdbStash();
            stt.fields = stt.fields || {};
            stt.fields.mdbState = JSON.stringify(V.mdbGet());
          }
        } catch (e) {}
        return stt;
      };
    }
    if (typeof window.restoreFromLog === 'function') {
      var _origRestore = window.restoreFromLog;
      window.restoreFromLog = async function () {
        var ms = $('f_mdbState'); if (ms) ms.value = '';
        // 복원 중에는 화면이 이력 값으로 바뀌므로 지금 Day 에 저장하지 않는다
        try { V.mdbStash(); } catch (e) {}
        V._mdbFormFor = null; V._mdbRestoring = true;
        var r;
        try { r = await _origRestore.apply(this, arguments); } finally { V._mdbRestoring = false; }
        try {
          var raw = ms ? ms.value : '';
          var stt = raw ? JSON.parse(raw) : null;
          if (stt && stt.days && stt.days.length) {
            V.mdbSet(stt);
            V.mdbGoto(stt.cur || 0, true);
          } else if (V.mdbActive()) {
            V.mdbSet(null);
            V.mdbRenderBar(); V.mdbRenderSplitter();
            try { V.buildGrid(); } catch (e) {}
          }
        } catch (e) { console.warn('[AppV2] mdb restore', e); }
        return r;
      };
    }
    V.installMdbSave();
    V.mdbInstallLive();
    V.installPayKeep();
    V.installResubmit();
    V.installHeaderFmt();
    V.installNoPastDates();
    V.installTimeNorm();

    // Wrap onCalPlatformChange to update _customCalTitle dynamically
    if (typeof window.onCalPlatformChange === 'function') {
      var _origOnCalPlatformChange = window.onCalPlatformChange;
      window.onCalPlatformChange = function (sel) {
        var newVal = sel ? sel.value : '';
        if (typeof _customCalTitle !== 'undefined' && _customCalTitle !== null) {
          var segs = _customCalTitle.split('_');
          if (segs.length >= 2) {
            var platformIdx = segs.length - 2;
            segs[platformIdx] = newVal || '???';
            _customCalTitle = segs.join('_');
            var d = $('calTitleDisplay');
            if (d) d.textContent = _customCalTitle;
          }
        }
        _origOnCalPlatformChange.apply(this, arguments);
      };
    }

    // 서비스 선택 시 사이드바 상태 동기화 & 체크리스트 자동 장식
    // English: Synchronize sidebar and checklist fields on service select
    wrap('selectSvc', function (code) {
      setTimeout(function () {
        try {
          if (code && V.syncServiceFields) V.syncServiceFields(code);
          if (V.decorateChecklistFields) V.decorateChecklistFields();
          if (V.installDatePickers) V.installDatePickers();
          V.buildGrid();
          if (V.updateActiveBadge) V.updateActiveBadge();
        } catch (e) {}
      }, 0);
    });

    wrap('setLang', function () {
      setTimeout(function () {
        try {
          if (V.buildGrid) V.buildGrid();
          if (V.updateActiveBadge) V.updateActiveBadge();
          if (V.decorateChecklistFields) V.decorateChecklistFields();
          if (V.installDatePickers) V.installDatePickers();
          if (V.mountPhraseEditBtn) V.mountPhraseEditBtn();
          if (V.applyBrand) V.applyBrand();   // 언어 전환이 시스템 이름을 기본값으로 되돌리므로 다시 적용
          V.onLangChanged();
        } catch (e) {}
      }, 0);
    });

    try { if (V.updateActiveBadge) V.updateActiveBadge(); } catch (e) {}
    try { if (V.installDatePickers) V.installDatePickers(); } catch (e) {}
    wrap('setLang', function () { setTimeout(V.buildGrid, 0); });

    // v3.2: 언어 전환·정적 i18n 재적용은 시스템 이름을 기본 문구로 되돌린다 —
    // 그 직후 관리자가 저장한 브랜드 이름을 다시 덮어쓴다(로그인/헤더/사이드바/탭 제목 전부).
    if (typeof window._applyStaticI18n === 'function') {
      keep('_applyStaticI18n', window._applyStaticI18n);
      window._applyStaticI18n = function () {
        var r = V.originals._applyStaticI18n.apply(this, arguments);
        try { V.applyBrand(); } catch (e) {}
        try { V.mountAuthExtras(); } catch (e) {}
        return r;
      };
    }

    // 이력 복원 시 wechat → zalo 승계
    // English: Migrate wechat -> zalo upon restoring from history
    if (typeof window.restoreFromLog === 'function') {
      keep('restoreFromLog', window.restoreFromLog);
      window.restoreFromLog = function (entry) {
        try { V.mdClear(); } catch (e) {}
        try { if (entry && entry.state) V.migrateContactOnRestore(entry.state); } catch (e) {}
        return V.originals.restoreFromLog.apply(this, arguments);
      };
    }

    // 로그인 화면 분리 + 설정 플로팅 버튼 마운트 (로그인 전에도 안전하게 실행됨)
    // English: Setup login screen split and mount settings buttons
    try { V.setupLoginSplit(); } catch (e) {}
    try { V.mountAuthExtras(); } catch (e) {}
    try { V.mountSettingsFab();
      try { V.mountPhraseEditBtn(); } catch (e) {} } catch (e) {}   // 새로고침으로 이미 관리자 세션이면 즉시 노출

    // 최초 1회 렌더
    // English: Initial render
    try { V.buildGrid(); } catch (e) {}
    try { V.initTplBtnBar(); } catch (e) {}

    console.info('[AppV2] NEW VERSION 3.4 initialized (Item 1 & Item 2 active with Admin Login split)');
  };

  /** 문제 발생 시 v1 동작으로 즉시 복귀 (콘솔에서 AppV2.rollback()) */
  /** English: Rollback to v1 behaviour in console via AppV2.rollback() */
  V.rollback = function () {
    Object.keys(V.originals).forEach(function (k) {
      if (typeof V.originals[k] === 'function') window[k] = V.originals[k];
    });
    if (typeof window.buildGrid === 'function') window.buildGrid();
    console.warn('[AppV2] rolled back to v1 behaviour');
  };

  // 원본 스크립트가 전부 평가된 뒤 실행되도록 한 틱 미룬다
  // English: Delay execution by one tick to ensure original scripts are evaluated
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', function () { setTimeout(V.install, 0); });
  } else {
    setTimeout(V.install, 0);
  }
})();
