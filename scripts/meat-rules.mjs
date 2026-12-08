// 상호명(+ 공공데이터 소분류) → '고깃집' 분류 규칙 (삼겹살 · 소고기 · 갈비 · 구이 · 곱창 중심 매장)
// - 쓰는 곳: scripts/fix-meat-categories.mjs (기존 DB 보정), scripts/import-places.mjs (새 CSV 업로드)
// - 카테고리 이름은 앱과 같은 '고깃집' (lib/categories.ts MEAT_CATEGORY)
//
// 비교 기준: 상호명에서 공백을 모두 지우고 소문자로 (franchise-rules.mjs 의 compactName 과 같음)
//  - keywords: 고기 구이 중심 가게를 가리키는 말
//  - excludes: 키워드가 있어도 탕 · 국밥 · 찜 · 찌개 · 면 · 정식이 주인 가게, 또는 다른 업종
//    (예: 갈비탕 · 소고기국밥 · 곰탕 · 설렁탕 · 삼계탕 · 갈비찜 · 육개장 · 추어탕 · 닭갈비 · 정육점)
//  - 제외어는 소분류(돼지고기 구이/찜 등)보다 우선한다 → '○○갈비탕'은 소분류가 구이여도 한식 그대로

import { compactName } from "./franchise-rules.mjs";

export const MEAT_CATEGORY = "고깃집";

/** 바꿔도 되는 현재 카테고리 (중식 · 일식 · 술집 · 카페 등 다른 칸 매장은 건드리지 않음) */
export const MEAT_SOURCE_CATEGORIES = ["한식", "기타"];

export const MEAT_KEYWORDS = [
  // 돼지
  "삼겹살", "오겹살", "목살", "항정", "갈매기살", "가브리살", "돼지갈비", "흑돼지", "뒷고기", "이베리코", "돼지구이",
  // 소
  "소고기", "쇠고기", "한우", "우대갈비", "차돌", "꽃등심", "안창살", "살치살", "생고기",
  // 갈비 · 구이 일반
  "갈비", "숯불구이", "숯불갈비", "연탄구이", "화로구이", "고기구이", "양갈비",
  // 곱창류
  "곱창", "막창", "대창", "양대창",
  // 가게 형태
  "고깃집", "고기집", "정육식당", "고기뷔페",
];

export const MEAT_EXCLUDES = [
  // 탕 · 국밥 · 찜 · 찌개 위주
  "갈비탕", "갈비찜", "소고기국밥", "국밥", "곰탕", "설렁탕", "삼계탕", "육개장", "추어탕", "해장국", "감자탕",
  "도가니", "내장탕", "꼬리곰탕", "순대국", "순댓국", "찌개", "전골", "수육", "보쌈", "족발", "백반", "한정식",
  // 닭 · 떡갈비 · 면 · 기타 식사류
  "닭갈비", "떡갈비", "비빔밥", "칼국수", "국수", "냉면전문", "짬뽕", "짜장", "돈까스", "돈가스", "돈카츠", "카츠", "도시락", "김밥",
  // 이름이 우연히 겹치는 말 · 고기 구이가 아닌 주력 메뉴 (한우리 · 장어구이 · 곱도리탕 · 게장 · 육회 주점)
  "한우리", "장어", "도리탕", "게장", "육회",
  // 다른 업종 (정육점 · 축산물 유통 · 프랜차이즈 패스트푸드 등)
  "정육점", "축산", "유통", "도매", "마트", "식자재", "치킨", "통닭", "피자", "버거", "스테이크",
];

/** 공공데이터(소상공인) 소분류 중 고기 구이 전문점 — 상호명에 키워드가 없어도 고깃집으로 (제외어가 있으면 그대로) */
export const MEAT_DETAIL_CATEGORIES = ["돼지고기 구이/찜", "소고기 구이/찜", "곱창 전골/구이"];

/**
 * 상호명 + 현재 카테고리 (+ 소분류명) → '고깃집' (바꿀 필요 없으면 null).
 * 현재 카테고리가 한식 · 기타가 아니면 null.
 */
export function classifyMeat(name, currentCategory, detail = "") {
  if (!MEAT_SOURCE_CATEGORIES.includes(currentCategory)) return null;
  const n = compactName(name);
  if (!n) return null;
  if (MEAT_EXCLUDES.some((w) => n.includes(w))) return null;
  if (MEAT_KEYWORDS.some((w) => n.includes(w))) return MEAT_CATEGORY;
  if (MEAT_DETAIL_CATEGORIES.includes(String(detail).trim())) return MEAT_CATEGORY;
  return null;
}
