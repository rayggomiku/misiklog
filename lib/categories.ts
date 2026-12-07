/**
 * places.category 표준 카테고리 — 화면에 보이는 이름 (술집은 supabase/bar_category.sql 로 기타에서 옮겨 옴, 세부 분류 없음)
 *
 * '글로벌·아시안' = 주요 업종 외 음식(베트남·인도·태국·멕시칸 등)을 묶은 칸.
 * DB 에는 예전처럼 '기타' 로 저장한다 (update_place_info RPC · 공공데이터 가져오기 · 보정 스크립트와 그대로 호환).
 *  - 화면 표시: categoryLabel('기타') → '글로벌·아시안'
 *  - 저장:     categoryDbValue('글로벌·아시안') → '기타'
 *  - 조회:     '기타' · '글로벌·아시안' 둘 다 + 상호명에 이국 음식 키워드가 있는 매장 (categoryOrFilter · inCategory)
 */
export const GLOBAL_CATEGORY = "글로벌·아시안";
/** DB 에 저장되는 값 (옛 이름) */
export const LEGACY_OTHER = "기타";

export const CATEGORIES = ["한식", "중식", "일식", "양식", "분식", "카페", "술집", GLOBAL_CATEGORY] as const;
export type Category = (typeof CATEGORIES)[number];

/** '글로벌·아시안' 으로 함께 묶는 DB 값 */
const GLOBAL_DB_VALUES = [LEGACY_OTHER, GLOBAL_CATEGORY];

/** 상호명에 있으면 '글로벌·아시안' 목록에도 함께 보여 주는 이국 음식 키워드 */
export const GLOBAL_KEYWORDS = [
  "쌀국수", "베트남", "분짜", "반미", "월남쌈",
  "태국", "팟타이", "똠얌",
  "인도", "커리", "탄두리", "네팔", "스리랑카",
  "멕시칸", "멕시코", "타코", "부리또", "브리또", "퀘사디아",
  "케밥", "터키", "할랄", "나시고랭", "몽골", "우즈벡", "아시안",
];
/** 키워드에 걸려도 제외 (타코야끼는 일식 · 인도어는 실내) */
const GLOBAL_EXCLUDES = ["타코야", "인도어"];

/** 검색어로 '글로벌·아시안' 을 가리키는 말 */
export const GLOBAL_ALIASES = [GLOBAL_CATEGORY, LEGACY_OTHER, "글로벌", "아시안", "세계음식"];

/** DB 값 → 화면 이름 ('기타' → '글로벌·아시안') */
export function categoryLabel(value: string | null | undefined): string {
  if (!value) return "";
  return value === LEGACY_OTHER ? GLOBAL_CATEGORY : value;
}

/** 주소 값 등 아무 문자열 → 표준 카테고리 (옛 '기타' 도 받아 준다), 아니면 null */
export function toCategory(value: string | null | undefined): Category | null {
  const label = categoryLabel(value);
  return (CATEGORIES as readonly string[]).includes(label) ? (label as Category) : null;
}

/** 화면 카테고리 → DB 에 저장할 값 ('글로벌·아시안' → '기타') */
export function categoryDbValue(category: string): string {
  return category === GLOBAL_CATEGORY ? LEGACY_OTHER : category;
}

/** DB 값이 이 화면 카테고리에 속하는지 ('기타' · '글로벌·아시안' 은 같은 칸) */
export function isCategory(dbValue: string | null | undefined, category: string): boolean {
  if (!dbValue) return false;
  return category === GLOBAL_CATEGORY ? GLOBAL_DB_VALUES.includes(dbValue) : dbValue === category;
}

function hasGlobalKeyword(name: string) {
  const n = name.toLowerCase();
  return !GLOBAL_EXCLUDES.some((w) => n.includes(w)) && GLOBAL_KEYWORDS.some((w) => n.includes(w));
}

/** 매장이 이 카테고리 목록에 들어가는지 (글로벌·아시안은 이국 음식 상호명도 포함) — 화면에서 한 번 더 거를 때 */
export function inCategory(place: { name: string; category: string }, category: string): boolean {
  if (isCategory(place.category, category)) return true;
  return category === GLOBAL_CATEGORY && hasGlobalKeyword(place.name);
}

/** PostgREST 조건: 카테고리 칸만 (`category.eq.한식` / `category.in.(기타,글로벌·아시안)`) */
export function categoryCondition(category: string): string {
  return category === GLOBAL_CATEGORY ? `category.in.(${GLOBAL_DB_VALUES.join(",")})` : `category.eq.${category}`;
}

/**
 * PostgREST .or() 조건: inCategory 와 같은 기준.
 * 글로벌·아시안 = 카테고리('기타'·'글로벌·아시안') 또는 (상호명 이국 음식 키워드 and 제외어 없음).
 * 상호명 조건은 지도 영역·주소처럼 범위를 좁히는 다른 조건과 함께 쓴다 (전체 매장에 단독으로 쓰면 느릴 수 있음).
 */
export function categoryOrFilter(category: string): string {
  if (category !== GLOBAL_CATEGORY) return categoryCondition(category);
  const keywords = GLOBAL_KEYWORDS.map((w) => `name.ilike.*${w}*`).join(",");
  const excludes = GLOBAL_EXCLUDES.map((w) => `name.not.ilike.*${w}*`).join(",");
  return `${categoryCondition(category)},and(or(${keywords}),${excludes})`;
}
