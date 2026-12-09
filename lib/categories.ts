/**
 * places.category 표준 카테고리 — 화면에 보이는 이름 (술집은 supabase/bar_category.sql 로 기타에서 옮겨 옴, 세부 분류 없음)
 *
 * '글로벌·아시안' = 주요 업종 외 음식(베트남·인도·태국·멕시칸 등)을 묶은 칸.
 * DB 에는 예전처럼 '기타' 로 저장한다 (update_place_info RPC · 공공데이터 가져오기 · 보정 스크립트와 그대로 호환).
 *  - 화면 표시: categoryLabel('기타') → '글로벌·아시안'
 *  - 저장:     categoryDbValue('글로벌·아시안') → '기타'
 *  - 조회:     상호명에 이국 음식 키워드가 있는 매장만 ('기타' 에 섞인 호프 · 노래방 · 당구장 · PC방 · 치킨 등은 제외)
 *              + 앞으로 '글로벌·아시안' 으로 직접 저장된 매장 (categoryOrFilter · inCategory)
 */
export const GLOBAL_CATEGORY = "글로벌·아시안";
/** DB 에 저장되는 값 (옛 이름) */
export const LEGACY_OTHER = "기타";

/** 고깃집 · 해산물·회 는 supabase/meat_seafood_categories.sql 로 상호명 키워드 기준 일괄 분류 (홈 그리드에는 고깃집만) */
export const MEAT_CATEGORY = "고깃집";
export const SEAFOOD_CATEGORY = "해산물·회";

/**
 * '카페/디저트' = 카페 · 베이커리 · 디저트 가게. '글로벌·아시안' 과 같은 방식으로 DB 에는 예전처럼 '카페' 로 저장한다
 * (update_place_info RPC · 공공데이터 가져오기 · 분류 SQL 과 그대로 호환 — SQL 변경 없음).
 *  - 화면 표시: categoryLabel('카페') → '카페/디저트'
 *  - 저장:     categoryDbValue('카페/디저트') → '카페'
 *  - 조회:     categoryOrFilter · inCategory 가 '카페/디저트' · 옛 '카페'(링크·쿼리 파라미터) 모두 '카페' 행으로 찾는다
 */
export const CAFE_CATEGORY = "카페/디저트";
/** DB 에 저장되는 값 (옛 이름) */
export const LEGACY_CAFE = "카페";

/** 대표 메뉴형 업종 — supabase/menu_categories_chicken_burger_pizza.sql 로 상호명 기준 일괄 분류 (양식 · 기타 · 분식 등에서 분리) */
export const CHICKEN_CATEGORY = "치킨";
export const BURGER_CATEGORY = "햄버거";
export const PIZZA_CATEGORY = "피자";

export const CATEGORIES = [
  "한식",
  MEAT_CATEGORY,
  "중식",
  "일식",
  SEAFOOD_CATEGORY,
  "양식",
  CHICKEN_CATEGORY,
  BURGER_CATEGORY,
  PIZZA_CATEGORY,
  "분식",
  CAFE_CATEGORY,
  "술집",
  GLOBAL_CATEGORY,
] as const;
export type Category = (typeof CATEGORIES)[number];

/** 상호명에 있으면 '글로벌·아시안' 목록에 보여 주는 이국 음식 키워드 (베트남 · 태국 · 인도 · 중동 · 지중해 · 멕시칸 등) */
export const GLOBAL_KEYWORDS = [
  "쌀국수", "베트남", "분짜", "반미", "월남쌈",
  "태국", "타이음식", "팟타이", "똠얌",
  "인도요리", "인도음식", "인도식", "인디아", "인디안", "커리", "탄두리", "네팔", "스리랑카", "파키스탄",
  "중동", "케밥", "터키", "튀르키예", "할랄", "레바논", "팔라펠", "후무스", "모로코",
  "지중해", "그리스",
  "멕시칸", "멕시코", "타코", "부리또", "브리또", "퀘사디아",
  "나시고랭", "말레이", "싱가포르", "필리핀", "몽골", "우즈벡", "카자흐", "아시안",
];
/**
 * 키워드에 걸려도 제외: 키워드가 우연히 들어간 다른 음식 (베이커리의 '커리' · 황태국의 '태국' · 타코야끼 · 멕시칸치킨 …)
 * + 글로벌·아시안 음식점이 아닌 업소 (호프 · 주점 · 포차 · 펍 · 노래방 · 당구장 · PC방 · 마트 등)
 */
const GLOBAL_EXCLUDES = [
  "이커리", "커리어", "황태", "타코야", "타코비", "치킨", "통닭", "버거", "피자", "켄터키", "터키친", "그리스도", "중동점", "중동역",
  // 회 · 참치 전문점은 '해산물·회' (예: '지중해참치' 의 '지중해')
  "참치", "횟집", "활어", "회센터",
  "조합", "협회", "협의회", "인베스트", "무역", "식품", "음악",
  "호프", "주점", "포차", "펍", "맥주", "비어", "술집", "노래", "당구", "pc", "피씨", "피시",
  "볼링", "코인", "마트", "마켓", "식자재", "편의점", "마사지", "사우나",
];
/** 목록에서 빼는 업종 (술집 · 카페 · 치킨 · 햄버거 · 피자 · 해산물·회는 각자 탭에서) */
const GLOBAL_EXCLUDED_CATEGORIES = ["술집", LEGACY_CAFE, CHICKEN_CATEGORY, BURGER_CATEGORY, PIZZA_CATEGORY, SEAFOOD_CATEGORY];

/** 검색어로 '글로벌·아시안' 을 가리키는 말 */
export const GLOBAL_ALIASES = [GLOBAL_CATEGORY, LEGACY_OTHER, "글로벌", "아시안", "세계음식"];

/** 검색어로 '카페/디저트' 를 가리키는 말 */
export const CAFE_ALIASES = [CAFE_CATEGORY, LEGACY_CAFE, "카페디저트", "카페·디저트", "디저트카페"];

/** DB 값 → 화면 이름 ('기타' → '글로벌·아시안', '카페' → '카페/디저트') */
export function categoryLabel(value: string | null | undefined): string {
  if (!value) return "";
  if (value === LEGACY_OTHER) return GLOBAL_CATEGORY;
  if (value === LEGACY_CAFE) return CAFE_CATEGORY;
  return value;
}

/** 주소 값 등 아무 문자열 → 표준 카테고리 (옛 '기타' 도 받아 준다), 아니면 null */
export function toCategory(value: string | null | undefined): Category | null {
  const label = categoryLabel(value);
  return (CATEGORIES as readonly string[]).includes(label) ? (label as Category) : null;
}

/** 화면 카테고리 → DB 에 저장할 값 ('글로벌·아시안' → '기타', '카페/디저트' → '카페') */
export function categoryDbValue(category: string): string {
  if (category === GLOBAL_CATEGORY) return LEGACY_OTHER;
  if (category === CAFE_CATEGORY) return LEGACY_CAFE;
  return category;
}

function hasGlobalKeyword(name: string) {
  const n = name.toLowerCase();
  return !GLOBAL_EXCLUDES.some((w) => n.includes(w)) && GLOBAL_KEYWORDS.some((w) => n.includes(w));
}

/**
 * 매장이 이 카테고리 목록에 들어가는지 — 화면에서 한 번 더 거를 때 (categoryOrFilter 와 같은 기준).
 * 글로벌·아시안: '글로벌·아시안' 으로 저장된 매장 + (술집이 아니고) 상호명에 이국 음식 키워드가 있는 매장.
 * 옛 '기타' 라는 이유만으로는 넣지 않는다 (호프 · 노래방 · 치킨 등이 섞여 있어서).
 */
export function inCategory(place: { name: string; category: string }, category: string): boolean {
  // 옛 이름('카페' · '기타')으로 들어와도 화면 이름 기준으로 비교 ('카페' 행 = '카페/디저트')
  category = categoryLabel(category);
  if (category !== GLOBAL_CATEGORY) return categoryLabel(place.category) === category;
  if (place.category === GLOBAL_CATEGORY) return true;
  return !GLOBAL_EXCLUDED_CATEGORIES.includes(place.category) && hasGlobalKeyword(place.name);
}

/**
 * PostgREST .or() 조건 (inCategory 와 같은 기준). 다른 or 조건 목록 안에 끼워 넣어도 된다.
 * 상호명 조건은 지도 영역 · 주소 · 상호명처럼 범위를 좁히는 다른 조건과 함께 쓴다 (전체 매장에 단독으로 쓰면 느릴 수 있음).
 */
export function categoryOrFilter(category: string): string {
  category = categoryLabel(category);
  // '카페/디저트' → DB 값 '카페' (슬래시가 든 화면 이름을 쿼리에 그대로 넣지 않는다)
  if (category !== GLOBAL_CATEGORY) return `category.eq.${categoryDbValue(category)}`;
  // 키워드 40여 개를 ilike 로 따로 걸면 매장마다 40번 비교해 넓은 지도 영역에서 시간 초과 → 정규식 한 번으로 (imatch = ~*)
  return [
    `category.eq.${GLOBAL_CATEGORY}`,
    `and(name.imatch.${GLOBAL_KEYWORDS.join("|")},name.not.imatch.${GLOBAL_EXCLUDES.join("|")},category.not.in.(${GLOBAL_EXCLUDED_CATEGORIES.join(",")}))`,
  ].join(",");
}
