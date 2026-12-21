// ═══════════════════════════════════════════════════════════════════════════
//  v2/src/config/navigation.v2.js   —  NEW VERSION 2.0
//  좌측 사이드바 / 세부항목 탭 / 견적 메뉴의 새 구조.  React 컴포넌트와
//  patches/v2.0-inject.js(기존 index.html 용)가 같은 정의를 공유한다.
//
//  ── v1 → v2 매핑 ──────────────────────────────────────────────────────────
//   1 공항픽업(AP)        ┐
//   2 공항샌딩(AS)        ┘→ 1. 공항 Airport      (1-A 픽업 / 1-B 샌딩)
//   3 차량대절(TT)        ┐
//   4 픽업→대절(SP)       ├→ 2. 차량투어 Car Tour (2-A 숙소 / 2-B 공항→숙소 / 2-C 숙소→공항)
//   5 대절→샌딩(SPR)      ┘
//   6 택시 편도(TX)       ┐
//   7 택시 왕복(RT)       ┘→ 3. 택시 Taxi         (3-A 편도 / 3-B 왕복)
//   8 골프장왕복(GF)      → 삭제
//   9 렌트카(RC)          → 삭제
//  10 시드니공항+동부(AE) → 4. 정기투어 Scheduled Tour
//
//  ★ 삭제한 GF/RC 와 이미 잠겨 있던 GT 는 RETIRED_SERVICES 로 남긴다.
//    사이드바에서는 사라지지만 템플릿 정의(T.GF / T.RC / T.GT)는 그대로 두어야
//    과거 이력 카드 복원(restoreFromLog → selectSvc('GF'))이 계속 동작한다.
//    이것이 "기존 기능 100% 유지"의 핵심 조건이다.
// ═══════════════════════════════════════════════════════════════════════════

export const RETIRED_SERVICES = ['GF', 'RC', 'GT'];

/** i18n 순서는 v1 과 동일: [ko, en, vi, zh, ja] */
export const NAV_V2 = [
  {
    id: 'airport', no: '1', icon: '✈️', perm: 'svc.airport.view',
    label: ['1. 공항', '1. Airport', '1. Sân bay', '1. 机场', '1. 空港'],
    color: { c: '#0A84FF', bg: '#dbeeff', bd: '#90c8ff' },
    children: [
      { id: '1-A', svc: 'AP', icon: '🛬',
        label: ['1-A 픽업 (공항→숙소)', '1-A Pickup (Airport→Hotel)', '1-A Đón (SB→KS)', '1-A 接机（机场→酒店）', '1-A 送迎（空港→宿）'],
        color: { c: '#0A84FF', bg: '#dbeeff', bd: '#90c8ff' } },
      { id: '1-B', svc: 'AS', icon: '🛫',
        label: ['1-B 샌딩 (숙소→공항)', '1-B Sending (Hotel→Airport)', '1-B Tiễn (KS→SB)', '1-B 送机（酒店→机场）', '1-B 送迎（宿→空港）'],
        color: { c: '#00B4D8', bg: '#cff4fc', bd: '#7de8f9' } },
    ],
  },
  {
    id: 'cartour', no: '2', icon: '🚗', perm: 'svc.cartour.view',
    label: ['2. 차량투어', '2. Car Tour', '2. Tour xe', '2. 包车游览', '2. 車両ツアー'],
    color: { c: '#34C759', bg: '#d4f8e0', bd: '#86e8a0' },
    children: [
      { id: '2-A', svc: 'TT', icon: '🏨',
        label: ['2-A 숙소', '2-A Accommodation', '2-A Khách sạn', '2-A 酒店', '2-A 宿泊先'],
        color: { c: '#34C759', bg: '#d4f8e0', bd: '#86e8a0' } },
      { id: '2-B', svc: 'SP', icon: '✈️🏨',
        label: ['2-B 공항→숙소', '2-B Airport→Hotel', '2-B SB→KS', '2-B 机场→酒店', '2-B 空港→宿'],
        color: { c: '#5E5CE6', bg: '#e6e5ff', bd: '#b0aef5' } },
      { id: '2-C', svc: 'SPR', icon: '🏨✈️',
        label: ['2-C 숙소→공항', '2-C Hotel→Airport', '2-C KS→SB', '2-C 酒店→机场', '2-C 宿→空港'],
        color: { c: '#BF5AF2', bg: '#f3e5ff', bd: '#d9a8f8' } },
    ],
  },
  {
    id: 'taxi', no: '3', icon: '🚖', perm: 'svc.taxi.view',
    label: ['3. 택시', '3. Taxi', '3. Taxi', '3. 出租车', '3. タクシー'],
    color: { c: '#FF9F0A', bg: '#fff2d6', bd: '#ffd07a' },
    children: [
      { id: '3-A', svc: 'TX', icon: '➡️',
        label: ['3-A 편도', '3-A One-way', '3-A Một chiều', '3-A 单程', '3-A 片道'],
        color: { c: '#FF9F0A', bg: '#fff2d6', bd: '#ffd07a' } },
      { id: '3-B', svc: 'RT', icon: '🔁',
        label: ['3-B 왕복', '3-B Round-trip', '3-B Khứ hồi', '3-B 往返', '3-B 往復'],
        color: { c: '#FF453A', bg: '#ffe4e2', bd: '#ff9d99' } },
    ],
  },
  {
    id: 'scheduled', no: '4', icon: '🗓️', perm: 'svc.scheduled.view',
    label: ['4. 정기투어', '4. Scheduled Tour', '4. Tour định kỳ', '4. 定期游览', '4. 定期ツアー'],
    color: { c: '#FF375F', bg: '#ffe2e8', bd: '#ff9ab0' },
    // 하위가 하나뿐이라 클릭 즉시 선택된다(펼침 없음)
    children: [
      { id: '4', svc: 'AE', icon: '🗓️',
        label: ['4. 정기투어', '4. Scheduled Tour', '4. Tour định kỳ', '4. 定期游览', '4. 定期ツアー'],
        color: { c: '#FF375F', bg: '#ffe2e8', bd: '#ff9ab0' } },
    ],
  },
];

/** 서비스 코드 → { group, sub } 역인덱스 (이력 복원 시 사이드바 상태 복구용) */
export const SVC_TO_NAV = NAV_V2.reduce((acc, g) => {
  g.children.forEach((c) => { acc[c.svc] = { group: g.id, sub: c.id }; });
  return acc;
}, {});

// ───────────────────────────────────────────────────────────────────────────
//  세부항목 탭 — v1 textTpl 인덱스는 절대 바꾸지 않는다.
//  (TPL_CONFIG / TPL_LABELS 배열 인덱스이자 저장된 이력의 식별자이므로,
//   번호를 재배치하면 과거 이력 카드가 전부 어긋난다)
//  v1 3(견적B) / 9(견적C) 는 UI 에서만 제거하고 정의는 남긴다 → 과거 이력 복원 OK.
// ───────────────────────────────────────────────────────────────────────────
export const DETAIL_TABS_V2 = [
  {
    id: 'driver', no: '1', kind: 'driver', perm: 'tab.driver.view',
    label: ['1. 기사', '1. Driver', '1. Tài xế', '1. 司机', '1. ドライバー'],
    children: [
      { id: '1-A', tpl: 1, label: ['1-A 견적요청', '1-A Request Quote', '1-A Y/c báo giá', '1-A 请求报价', '1-A 見積依頼'] },
      { id: '1-B', tpl: 4, label: ['1-B 견적발송', '1-B Send Quote', '1-B Gửi báo giá', '1-B 发送报价', '1-B 見積送付'] },
      { id: '1-C', tpl: 6, label: ['1-C 기사확정', '1-C Driver Confirmation', '1-C XN tài xế', '1-C 司机确认', '1-C ドライバー確定'] },
    ],
  },
  {
    id: 'guest', no: '2', kind: 'guest', perm: 'tab.guest.view',
    label: ['2. 손님', '2. Guest', '2. Khách', '2. 客户', '2. お客様'],
    children: [
      { id: '2-A', tpl: 2, label: ['2-A 견적안내', '2-A Quote Guide', '2-A HD báo giá', '2-A 报价指南', '2-A 見積案内'] },
      { id: '2-B', tpl: 5, label: ['2-B 손님확정', '2-B Guest Confirmation', '2-B XN của khách', '2-B 客户确认', '2-B お客様確定'] },
    ],
  },
];

/** UI 에서 감춘 레거시 탭 — 이력 복원 시에만 렌더된다 */
export const HIDDEN_TPL_SLOTS = [3, 8, 9];   // 견적B / 배정리뷰(내부) / 견적C
export const CALENDAR_TPL_SLOT = 7;

/** 견적 메뉴 — '견적 b' / '견적 c' 삭제, '견적 비교' 신설 */
export const QUOTE_MENU_V2 = [
  {
    id: 'compare', perm: 'quote.compare.view',
    label: ['견적 비교', 'Quote Comparison', 'So sánh báo giá', '报价比较', '見積比較'],
    icon: '📊',
    // 클릭 즉시 기사 운행요금 DB 를 불러온다
    endpoint: '/api/v2/quotes/compare',
  },
];

// ───────────────────────────────────────────────────────────────────────────
//  '4. 정기투어' 상세 내용 템플릿 (요구사항 1번 지정 포맷)
//  v1 T.AE 를 대체한다. 필드 id 는 v1 GT 템플릿의 것을 재사용해
//  getChecklistText() / FIELD_SHORT_LABELS / 이력 복원 경로가 그대로 동작한다.
// ───────────────────────────────────────────────────────────────────────────
export const SCHEDULED_TOUR_TEMPLATE = {
  code: 'SAE',                 // v1 과 동일 — 저장된 이력의 code 값을 깨지 않는다
  icon: '🗓️',
  cal: '2.시드니 가이드투어',   // v1 CAL_IDS 키 그대로
  name: ['정기투어', 'Scheduled Tour', 'Tour định kỳ', '定期游览', '定期ツアー'],
  longName: [
    '시드니 전문가이드 투어',
    'Sydney Expert Guide Tour',
    'Tour Hướng Dẫn Sydney',
    '悉尼专业导游游览',
    'シドニー専門ガイドツアー',
  ],
  hdr: [
    '## 시드니 전문가이드 투어, 예시 ##',
    '## Sydney Expert Guide Tour, Example ##',
    '## Tour Hướng Dẫn Viên Sydney, Ví dụ ##',
    '## 悉尼专业导游游览，示例 ##',
    '## シドニー専門ガイドツアー、例 ##',
  ],
  timeField: 'pickupDrop',
  fields: [
    ['date',
      ['1. 일자', '1. Date', '1. Ngày', '1. 日期', '1. 日付'],
      ['12/24 (화)', '12/24 (Tue)', '24/12 (T3)', '12/24 (周二)', '12/24 (火)']],
    ['tourName',
      ['2. 투어명', '2. Tour Name', '2. Tên tour', '2. 游览名称', '2. ツアー名'],
      ['시드니 포트스테판 사막투어', 'Sydney Port Stephens Desert Tour',
       'Tour sa mạc Port Stephens Sydney', '悉尼史蒂芬斯港沙漠游', 'シドニー・ポートスティーブンス砂漠ツアー']],
    ['options',
      ['3. 옵션 (해당시)', '3. Options (if applicable)', '3. Tùy chọn (nếu có)', '3. 可选项目（如适用）', '3. オプション（該当時）'],
      ['모래썰매 + 오크베일팜 + 쿼드바이크', 'Sandboarding + Oakvale Farm + Quad Bike',
       'Trượt cát + Nông trại Oakvale + Quad Bike', '滑沙 + 橡树谷农场 + 四驱越野车',
       'サンドボード + オークベールファーム + クワッドバイク']],
    ['pickupDrop',
      ['4. 픽업/드랍 (숙소+영문주소)', '4. Pickup/Drop-off (Accommodation + English Address)',
       '4. Đón/Trả (KS + địa chỉ tiếng Anh)', '4. 接送（酒店+英文地址）', '4. 送迎（宿泊先+英語住所）'],
      ['**픽업/드랍 장소가 상이할 경우 각각 기재',
       '**If pickup/drop-off locations differ, list each respectively',
       '**Nếu điểm đón/trả khác nhau, ghi riêng từng nơi',
       '**如接送地点不同，请分别填写',
       '**送迎場所が異なる場合はそれぞれ記入'],
      'textarea'],
    ['pax',
      ['5. 인원수', '5. No. of Passengers', '5. Số hành khách', '5. 人数', '5. 人数'],
      ['총 4인 (성인2 아이2) **만 3세, 6세', 'Total 4 pax (2 Adults, 2 Children) **Ages 3, 6',
       'Tổng 4 khách (2 NL, 2 trẻ) **3, 6 tuổi', '共4人（成人2 儿童2）**3岁、6岁',
       '合計4名（大人2 子供2）**3歳、6歳']],
    ['luggage',
      ['6. 짐양', '6. Luggage', '6. Hành lý', '6. 行李量', '6. 荷物量'],
      ['큰 캐리어 1, 작은 캐리어 1', '1 Large carrier, 1 Small carrier',
       '1 vali lớn, 1 vali nhỏ', '大行李箱1，小行李箱1', '大型スーツケース1、小型1']],
    ['memo',
      ['메모', 'Special Requests', 'Yêu cầu đặc biệt', '特殊要求', 'その他リクエスト'],
      ['유아용 카시트 필요', 'infant car seat needed', 'cần ghế trẻ em', '需要婴儿座椅', 'チャイルドシート'],
      'text', true],
    ['source',
      ['*유입경로', '*Referral', '*Nguồn', '*信息来源', '*流入経路'],
      ['네이버/블로그', 'Naver/Blog', 'Naver/Blog', 'Naver/博客', 'Naver/ブログ'],
      'text', true],
  ],
};

/**
 * '4. 정기투어' 텍스트 출력 골격 (요구사항 1번의 지정 포맷).
 * 실제 값 주입은 v1 getChecklistText() 가 그대로 수행한다 —
 * 이 상수는 미리보기 placeholder 와 문서화용이다.
 */
export const SCHEDULED_TOUR_SKELETON = `## Sydney Expert Guide Tour, Example ##
1. 일자: 12/24 (화)
2. 투어명: 시드니 포트스테판 사막투어
3. 옵션 (해당시): 모래썰매 + 오크베일팜 + 쿼드바이크
4. 픽업/드랍 (숙소 + 영문주소):
**픽업/드랍 장소가 상이할 경우 각각 기재
5. 총 4인 (성인2, 아이2) **만 3세, 6세
6. 큰 캐리어 1, 작은 캐리어 1
───
C1. 탑승자: ???
C2. 연락처: ???
C3. 메신저: ???
───
V1. 차종 (인승): ???
V2. 배정업체 (기사): ???
───
P1. 현지금 ??? (기사에게 전달)
───
N. 네이버 결제금액 ??? 결제대기
───
T.??_???_Eastern?_Z-???_???_???_++`;

/**
 * ★ 연락처 코드 매핑 (갱신) — 왓츠앱/위챗/카톡/잘로 4개 필드를 C3 "메신저" 하나로 통합.
 *   앱 종류(messengerType: whatsapp|kakao|wechat|zalo)를 고르고 값(messenger) 하나를 입력한다.
 *   C4/C5 는 더 이상 존재하지 않는다(결번이 아니라 애초에 자리 자체가 없다).
 *   (과거 이력에 남아 있는 개별 whatsapp/zalo/kakao/wechat 값은 읽기 전용으로 표시되며,
 *    복원 시 우선순위 whatsapp > zalo > kakao > wechat 로 messenger/messengerType 에 승계된다)
 */
export const MESSENGER_APPS = ['whatsapp', 'kakao', 'wechat', 'zalo'];

export const CONTACT_CODES_V2 = [
  { code: 'C1', field: 'engName',  label: ['탑승자', 'Passenger', 'Hành khách', '乘客', '搭乗者'] },
  { code: 'C2', field: 'phone',    label: ['연락처', 'Contact', 'Liên hệ', '联系方式', '連絡先'] },
  { code: 'C3', field: 'messenger', typeField: 'messengerType',
    label: ['메신저', 'Messenger', 'Messenger', '通讯软件', 'メッセンジャー'] },
];

/** 과거 이력에만 존재하는 필드 — 폼에는 없지만 이력 카드에서는 보여준다 */
export const LEGACY_CONTACT_FIELDS = ['whatsapp', 'wechat', 'kakao', 'zalo'];
