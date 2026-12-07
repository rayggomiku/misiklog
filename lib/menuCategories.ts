/**
 * 홈 [메뉴별] 카테고리 — 상호명 키워드로 매장을 찾는다 (places 에 메뉴 분류 칸이 없으므로).
 *  - keywords: 상호명(name)에 들어 있으면 해당 (대소문자 무시 부분 일치)
 *  - exclude:  상호명에 들어 있으면 제외 (예: 고기·구이에서 족발집 빼기)
 *  - categories: 이 업종(places.category)이면 이름과 상관없이 포함 (예: 카페·디저트 ← '카페')
 */
export type MenuCategory = {
  key: string;
  label: string;
  emoji: string;
  keywords: string[];
  exclude?: string[];
  categories?: string[];
};

export const MENU_CATEGORIES: MenuCategory[] = [
  {
    key: "meat",
    label: "고기·구이",
    emoji: "🥩",
    keywords: ["삼겹살", "갈비", "곱창", "막창", "한우", "정육", "고기", "구이", "숯불"],
    exclude: ["족발"],
  },
  { key: "chicken", label: "치킨", emoji: "🍗", keywords: ["치킨", "통닭", "닭강정", "훈제"], categories: ["치킨"] },
  {
    key: "pizza",
    label: "피자·버거",
    emoji: "🍔",
    keywords: ["피자", "버거", "햄버거", "샌드위치", "서브웨이"],
    categories: ["피자", "햄버거"],
  },
  {
    key: "katsu",
    label: "돈까스·회",
    emoji: "🍣",
    keywords: ["돈까스", "돈카츠", "카츠", "초밥", "스시", "횟집", "사시미", "연어"],
  },
  {
    key: "stew",
    label: "찜·탕·찌개",
    emoji: "🍲",
    keywords: ["찌개", "감자탕", "해장국", "아구찜", "닭볶음탕", "샤브", "전골", "마라탕", "부대찌개"],
  },
  {
    key: "noodle",
    label: "국밥·국수",
    emoji: "🍜",
    keywords: ["국밥", "순대국", "설렁탕", "곰탕", "칼국수", "냉면", "국수", "라멘", "우동", "쌀국수"],
  },
  { key: "jokbal", label: "족발·보쌈", emoji: "🐷", keywords: ["족발", "보쌈"] },
  {
    key: "snack",
    label: "떡볶이·분식",
    emoji: "🍢",
    keywords: ["떡볶이", "김밥", "분식", "순대", "라볶이", "만두"],
    categories: ["분식"],
  },
  {
    key: "asian",
    label: "아시안",
    emoji: "🍛",
    keywords: ["쌀국수", "마라", "훠궈", "카레", "커리", "태국", "베트남", "인도", "타코"],
  },
  {
    key: "dessert",
    label: "카페·디저트",
    emoji: "🍰",
    keywords: ["카페", "커피", "베이커리", "빵", "케이크", "도넛", "디저트", "아이스크림"],
    categories: ["카페"],
  },
];

export const menuCategoryByKey = (key: string) => MENU_CATEGORIES.find((m) => m.key === key) ?? null;

/** 매장이 메뉴 카테고리에 해당하는지 (화면에서 한 번 더 거를 때) */
export function matchesMenu(place: { name: string; category: string }, menu: MenuCategory) {
  const name = place.name.toLowerCase();
  if (menu.exclude?.some((w) => name.includes(w.toLowerCase()))) return false;
  if (menu.categories?.includes(place.category)) return true;
  return menu.keywords.some((w) => name.includes(w.toLowerCase()));
}

/** PostgREST .or() 조건: 상호명 키워드 ilike + 업종 일치 */
export function menuOrFilter(menu: MenuCategory) {
  const parts = menu.keywords.map((w) => `name.ilike.*${w}*`);
  menu.categories?.forEach((c) => parts.push(`category.eq.${c}`));
  return parts.join(",");
}
