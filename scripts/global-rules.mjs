// 상호명 → '글로벌·아시안' 분류 규칙 (쌀국수 · 베트남 · 팟타이 전문점)
// - 쓰는 곳: scripts/fix-global-categories.mjs (기존 DB 보정), scripts/import-places.mjs (새 CSV 업로드)
// - 화면 이름은 '글로벌·아시안' 이지만 DB 에는 옛 이름 '기타' 로 저장한다 (lib/categories.ts categoryDbValue · update_place_info 와 같음)
//
// 비교 기준: 상호명에서 공백을 모두 지우고 소문자로 (franchise-rules.mjs 의 compactName 과 같음)
//  - keywords: 상호명만 봐도 동남아 음식 전문점인 말 (예: 태풍쌀국수 · 직포요쌀국수 가 '한식' 으로 저장돼 카드에 '한식' 으로 보이던 문제)
//  - excludes: 키워드가 있어도 다른 업종이 주인 가게 (샤브 · 주점 · 치킨 등)

import { compactName } from "./franchise-rules.mjs";

/** DB 에 저장하는 값 (화면에는 '글로벌·아시안') */
export const GLOBAL_DB_VALUE = "기타";

/**
 * 바꿔도 되는 현재 카테고리 (술집 · 카페 · 치킨 · 해산물·회 등 다른 칸으로 이미 나뉜 매장은 건드리지 않음).
 * 중식은 빼 둔다 — '운남쌀국수'(중국 윈난 미셴)나 짬뽕 · 마라탕과 함께 파는 중식당이 많아서.
 */
export const GLOBAL_SOURCE_CATEGORIES = ["한식", "일식", "양식", "분식"];

/** 3글자 이상만 — 2글자(분짜 · 똠얌)는 상호명 검색 인덱스를 못 타 DB 시간 제한에 걸린다 */
export const GLOBAL_RULE_KEYWORDS = ["쌀국수", "베트남", "팟타이"];

export const GLOBAL_RULE_EXCLUDES = [
  // 쌀국수를 곁들이는 다른 주력 메뉴 · 업종
  "샤브", "칼국수", "치킨", "통닭", "피자", "버거", "찐빵",
  // 한식 · 돈까스 · 양식이 주력인 함께 파는 가게 (감자탕&순대국&쌀국수 · 쌀국수앤보쌈 · 돈까스쌀국수 …)
  "감자탕", "순대", "보쌈", "육회", "냉면", "돈까스", "돈가스", "돈카츠", "파스타", "스테이크", "중국",
  // 중식 메뉴와 함께 파는 가게 (중식 · 마라 전문)
  "짬뽕", "짜장", "마라", "탕수육", "양꼬치", "운남",
  // 주점 · 비음식
  "호프", "주점", "포차", "펍", "노래", "마트", "식자재", "유통", "도매",
];

/**
 * 상호명 + 현재 카테고리 → '기타'(= 글로벌·아시안) (바꿀 필요 없으면 null).
 * 현재 카테고리가 한식 · 일식 · 양식 · 분식이 아니면 null.
 */
export function classifyGlobal(name, currentCategory) {
  if (!GLOBAL_SOURCE_CATEGORIES.includes(currentCategory)) return null;
  const n = compactName(name);
  if (!n) return null;
  if (GLOBAL_RULE_EXCLUDES.some((w) => n.includes(w))) return null;
  return GLOBAL_RULE_KEYWORDS.some((w) => n.includes(w)) ? GLOBAL_DB_VALUE : null;
}
