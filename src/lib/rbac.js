// ═══════════════════════════════════════════════════════════════════════════
//  v2/src/lib/rbac.js   —  NEW VERSION 2.0
//  서버/클라이언트 공용. 프론트는 "화면을 숨기기" 위해, 서버는 "실제로 막기" 위해
//  같은 파일을 쓴다. 최종 권한 판정은 항상 서버(_middleware.js) 쪽이 정본.
// ═══════════════════════════════════════════════════════════════════════════

export const ROLES = Object.freeze({ ADMIN: 'ADMIN', MANAGER: 'MANAGER', STAFF: 'STAFF' });

/** 마스터(Admin)는 어떤 권한 코드에도 무조건 통과 — 요구사항 2번 "무제한 CRUD" */
export const isMaster = (user) => !!user && user.role === ROLES.ADMIN;

/**
 * @param {{role:string, perms?:string[], denies?:string[]}} user
 * @param {string} code  permissions.code
 */
export function can(user, code) {
  if (!user) return false;
  if (isMaster(user)) return true;
  if (Array.isArray(user.denies) && user.denies.includes(code)) return false;  // 개별 차단이 최우선
  return Array.isArray(user.perms) && user.perms.includes(code);
}

export const canAny = (user, codes) => codes.some((c) => can(user, c));
export const canAll = (user, codes) => codes.every((c) => can(user, c));

/**
 * 유효 권한 계산: 역할 기본권한 ∪ user_permissions(allow=1) − user_permissions(allow=0)
 * @param {string} role
 * @param {Array<{code:string, allow:number}>} overrides
 * @param {Array<{role:string, code:string}>} rolePerms
 */
export function resolvePermissions(role, rolePerms, overrides = []) {
  const set = new Set(rolePerms.filter((r) => r.role === role).map((r) => r.code));
  const denies = [];
  for (const o of overrides) {
    if (o.allow === 1 || o.allow === true) set.add(o.code);
    else { set.delete(o.code); denies.push(o.code); }
  }
  return { perms: [...set], denies };
}

/** 사이드바 그룹 ↔ 권한 코드 매핑 (Sidebar.jsx / patches 가 함께 참조) */
export const NAV_PERMISSION = Object.freeze({
  airport:   { view: 'svc.airport.view',   edit: 'svc.airport.edit' },
  cartour:   { view: 'svc.cartour.view',   edit: 'svc.cartour.edit' },
  taxi:      { view: 'svc.taxi.view',      edit: 'svc.taxi.edit' },
  scheduled: { view: 'svc.scheduled.view', edit: 'svc.scheduled.edit' },
  legacy:    { view: 'svc.legacy.view',    edit: null },
});

/** 세부항목 탭(textTpl 인덱스) ↔ 권한 코드 */
export const TAB_PERMISSION = Object.freeze({
  1: 'tab.driver.view',    // 1-A 견적요청
  4: 'tab.driver.view',    // 1-B 견적발송
  6: 'tab.driver.view',    // 1-C 기사확정
  2: 'tab.guest.view',     // 2-A 견적안내
  5: 'tab.guest.view',     // 2-B 손님확정
  7: 'tab.calendar.view',  // G. 캘린더용
});
