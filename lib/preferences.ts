/**
 * 개인 설정 (이 기기 localStorage 에만 저장 — 로그인 계정과 무관).
 * 마이페이지 ⚙️ 설정 → [개인 설정] 에서 바꾼다.
 */

/** 리뷰 남길 때 방문 날짜를 '월' 단위로 기본 설정 ("1" = 켬) */
export const MONTH_VISIT_DEFAULT_KEY = "spoonmark:pref-month-visit-default";

/** 새 리뷰 작성 시 방문 날짜를 '월까지만'으로 시작할지 */
export function prefersMonthVisit(): boolean {
  try {
    return localStorage.getItem(MONTH_VISIT_DEFAULT_KEY) === "1";
  } catch {
    return false; // 저장소를 못 쓰는 환경 → 기본(일 단위)
  }
}

export function setPrefersMonthVisit(on: boolean) {
  try {
    if (on) localStorage.setItem(MONTH_VISIT_DEFAULT_KEY, "1");
    else localStorage.removeItem(MONTH_VISIT_DEFAULT_KEY);
  } catch {
    // 저장 불가 → 무시
  }
}
