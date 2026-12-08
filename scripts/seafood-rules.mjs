// 상호명 → '해산물·회' 분류 규칙 (횟집 · 활어 · 회/해산물 전문점)
// - 쓰는 곳: scripts/fix-seafood-categories.mjs (기존 DB 보정), scripts/import-places.mjs (새 CSV 업로드)
// - 카테고리 이름은 앱과 같은 '해산물·회' (lib/categories.ts SEAFOOD_CATEGORY)
//
// 비교 기준: 상호명에서 공백을 모두 지우고 소문자로 (franchise-rules.mjs 의 compactName 과 같음)
//  - keywords: 회 · 해산물 중심 가게를 가리키는 말
//  - excludes: 키워드가 있어도 회와 무관한 탕 · 찜 · 볶음 · 식사류가 주인 가게, 또는 다른 업종
//    (예: 해물탕 · 아구찜 · 낙지볶음 · 백반 · 국밥 · 칼국수 · 초밥집 · 참치김밥)
//  - neutral: 지명 · 시장 이름에 키워드가 우연히 들어간 말은 키워드 판정에서만 지운다 (방어진 · 농어촌 · 수산시장)

import { compactName } from "./franchise-rules.mjs";

export const SEAFOOD_CATEGORY = "해산물·회";

/**
 * 바꿔도 되는 현재 카테고리 (고깃집 · 카페 · 치킨 등 다른 칸으로 이미 나뉜 매장은 건드리지 않음).
 * '기타' 는 화면의 '글로벌·아시안' — 그 이름으로 직접 저장된 매장도 함께 (예: '지중해참치' 처럼 지명 때문에 섞인 참치집)
 */
export const SEAFOOD_SOURCE_CATEGORIES = ["한식", "일식", "기타", "글로벌·아시안"];

export const SEAFOOD_KEYWORDS = [
  // 회 · 횟집
  "횟집", "활어", "물회", "회센터", "회센타", "회수산", "생선회", "회직판", "회타운", "횟감", "자연산회", "세꼬시",
  // 횟감 생선
  "광어", "도다리", "방어", "참치", "우럭", "농어", "전어", "숭어", "줄돔", "돌돔", "참돔", "감성돔", "민어", "쥐치", "과메기",
  // 해산물 전문
  "대게", "킹크랩", "랍스터", "랍스타", "해산물", "조개구이", "멍게", "해삼", "개불", "수산",
];

export const SEAFOOD_EXCLUDES = [
  // 회와 무관한 탕 · 찜 · 볶음 · 식사류
  "해물탕", "해물찜", "해물칼국수", "해물짬뽕", "해물파전", "아구찜", "아귀찜", "아구탕", "아귀탕", "낙지볶음",
  "백반", "국밥", "칼국수", "국수", "짬뽕", "짜장", "라면", "우동", "해장국", "감자탕", "김밥", "도시락", "전복죽", "죽전문",
  // 스시 · 초밥 · 일본식 주점 등 일식집은 일식 그대로 (횟집과 구분)
  "초밥", "스시", "sushi", "오마카세", "사시미", "일식", "이자카야", "갓포", "로바다", "스시야",
  // 다른 업종 (정육점 · 고기집 · 수산물 유통업체 등)
  "정육", "막창", "곱창", "고기", "삼겹", "갈비", "유통", "물류", "도매",
  "마트", "식자재", "치킨", "피자", "버거", "돈까스", "돈가스",
];

/**
 * 키워드 판정 전에 상호명에서 지우는 말 — 지명 · 시장 이름에 키워드가 우연히 들어간 경우.
 * 매장을 막지는 않는다: "방어진수산" → "수산" 이 남아 해산물·회, "방어진식당" → 남는 키워드가 없어 그대로.
 */
export const SEAFOOD_NEUTRAL_WORDS = [
  "방어진", "방어동", "농어촌", "수산시장", "수산물도매", "수산업", "수산식품",
  // 지명 뒤 글자와 붙어 생선 이름이 되는 경우 ("김해삼계" → 해삼, "대전어은" → 전어)
  "김해", "대전",
];

/**
 * 두 글자 생선 이름은 띄어쓰기 경계를 넘어 우연히 생기기 쉬워 (예: "대전 어은점" → 전어),
 * 공백을 지운 전체가 아니라 띄어쓰기 단위 낱말 안에서만 찾는다.
 */
const WORD_ONLY_KEYWORDS = new Set(["방어", "우럭", "농어", "전어", "숭어", "민어", "쥐치", "멍게", "해삼", "개불", "수산"]);

/**
 * 상호명 + 현재 카테고리 → '해산물·회' (바꿀 필요 없으면 null).
 * 현재 카테고리가 한식 · 일식 · 기타가 아니면 null.
 */
export function classifySeafood(name, currentCategory) {
  if (!SEAFOOD_SOURCE_CATEGORIES.includes(currentCategory)) return null;
  const n = compactName(name);
  if (!n) return null;
  if (SEAFOOD_EXCLUDES.some((w) => n.includes(w))) return null;
  const strip = (s) => SEAFOOD_NEUTRAL_WORDS.reduce((acc, w) => acc.replaceAll(w, ""), s);
  const core = strip(n);
  const words = String(name).toLowerCase().split(/\s+/).map(strip).filter(Boolean);
  const hit = SEAFOOD_KEYWORDS.some((w) =>
    WORD_ONLY_KEYWORDS.has(w) ? words.some((t) => t.includes(w)) : core.includes(w),
  );
  return hit ? SEAFOOD_CATEGORY : null;
}
