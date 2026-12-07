// 상호명 → 대표 메뉴형 업종(햄버거 · 피자 · 치킨) + '기타'에 섞인 유명 프랜차이즈(술집 · 분식 · 카페) 분류 규칙
// - 쓰는 곳: scripts/fix-franchise-categories.mjs (기존 DB 재분류), scripts/import-places.mjs (새 CSV 업로드)
// - 같은 규칙의 SQL 판: supabase/menu_categories_chicken_burger_pizza.sql (classify_menu_types)
//   → 키워드를 바꿀 땐 세 곳을 함께 맞춘다.
//
// 비교 기준: 상호명에서 공백을 모두 지우고 소문자로 ("갓튀긴 후라이드" → "갓튀긴후라이드", "KFC" → "kfc")
// 우선순위: ① 햄버거 → ② 피자 → ③ 치킨 → ④ (지금 '기타'인 매장만) 술집 → 분식 → 카페
//  - brands:   걸리면 무조건 그 업종 (브랜드명)
//  - keywords: 걸려도 excludes 표현이 같이 있으면 제외 (예: 닭갈비 · 삼계탕은 치킨이 아님)
//  - blockers: brands · keywords 모두에 적용 — 다른 음식이 주인 가게 (예: 처갓집해물칼국수 · 갓튀긴탕수육 · 파닭김밥)

/** ①~③ 을 바꿔도 되는 현재 카테고리 (카페 · 고깃집 · 해산물·회 · 이미 햄버거/피자/치킨인 매장은 건드리지 않음) */
export const MENU_SOURCE_CATEGORIES = ["양식", "기타", "분식", "한식", "술집", "일식", "중식"];
/** ④ 는 지금 '기타'(화면의 글로벌·아시안)인 매장만 */
export const FRANCHISE_SOURCE_CATEGORY = "기타";

export const MENU_RULES = [
  {
    category: "햄버거",
    brands: [
      "맥도날드", "롯데리아", "버거킹", "맘스터치", "노브랜드버거", "프랭크버거", "kfc", "케이에프씨",
      "쉐이크쉑", "쉑쉑", "파이브가이즈", "파파이스", "모스버거", "크라이치즈버거", "다운타우너", "바스버거",
      "버거리", "버거운버거", "왓더버거", "뉴욕버거", "브루클린더버거",
    ],
    keywords: ["버거", "햄버거", "burger", "수제버거"],
    // 봉구스밥버거 같은 밥버거는 주먹밥 분식
    excludes: ["밥버거"],
    blockers: [],
  },
  {
    category: "피자",
    brands: [
      "피나치공", "도미노", "반올림피자", "오구피자", "59쌀피자", "피자헛", "파파존스", "알볼로", "빽보이",
      "7번가피자", "노모어피자", "프레드피자", "피자에땅", "미스터피자", "빅스타피자", "고피자", "gopizza",
      "선명희피자", "난타5000", "서오릉피자", "유로코피자", "번쩍피자", "이재모피자", "잭슨피자",
    ],
    keywords: ["피자", "pizza", "피제리아", "pizzeria"],
    excludes: [],
    blockers: [],
  },
  {
    category: "치킨",
    brands: [
      "bbq치킨", "비비큐", "bhc", "비에이치씨", "교촌", "처갓집", "굽네", "페리카나", "네네치킨", "가마치통닭",
      "노랑통닭", "지코바", "멕시카나", "멕시칸치킨", "호식이", "푸라닭", "자담치킨", "60계", "또래오래", "또봉이",
      "훌랄라", "후참잘", "갓튀긴", "누구나홀딱반한닭", "부어치킨", "꾸브라꼬", "기영이숯불", "보드람치킨", "바른치킨",
      "땅땅치킨", "동근이", "화락바베큐", "깐부치킨", "아웃닭", "썬더치킨", "오븐마루", "쌀통닭", "티바두마리",
      "디디치킨", "충만치킨", "효도치킨",
    ],
    // 프라이드는 살롱프라이드 · 피셔프라이드처럼 다른 업소에 많이 걸려 제외 (후라이드 · 프라이드치킨은 그대로 잡힘)
    keywords: ["치킨", "통닭", "닭강정", "후라이드", "파닭", "치맥", "bbq"],
    // 치킨집이 아닌 닭 요리 · 바베큐 전문점
    excludes: [
      "닭갈비", "닭한마리", "삼계탕", "백숙", "찜닭", "닭볶음탕", "닭도리탕", "닭곰탕", "닭개장", "닭발",
      "닭칼국수", "칼국수", "바베큐", "바비큐", "포차", "갈비", "도리탕", "돼지",
    ],
    // 분식 · 중식 · 돈까스 · 칼국수가 주인 가게는 브랜드명이 있어도 그대로 둔다
    blockers: ["칼국수", "탕수육", "떡볶이", "김밥", "분식", "돈까스", "돈가스"],
  },
];

export const FRANCHISE_RULES = [
  {
    category: "술집",
    brands: ["역전할머니맥주", "크라운호프", "금별맥주", "투다리", "생활맥주", "한신포차", "짝태앤노가리", "인쌩맥주", "봉구비어"],
    keywords: ["호프"],
    excludes: ["베이커리", "제과", "카페", "커피"],
    blockers: [],
  },
  {
    category: "분식",
    brands: [
      "엽기떡볶이", "신전떡볶이", "배떡", "죠스떡볶이", "두끼", "청년다방", "김밥천국", "고봉민김밥",
      "바르다김선생", "이삭토스트", "에그드랍",
    ],
    keywords: [],
    excludes: [],
    // 두끼한식뷔페 · 한끼두끼 는 떡볶이 뷔페 두끼가 아님
    blockers: ["한식", "한끼두끼"],
  },
  {
    category: "카페",
    brands: [
      "스타벅스", "메가커피", "메가엠지씨", "컴포즈", "빽다방", "투썸", "이디야", "할리스", "폴바셋", "공차",
      "설빙", "배스킨라빈스", "던킨", "크리스피크림", "파리바게뜨", "뚜레쥬르",
    ],
    keywords: [],
    excludes: [],
    blockers: [],
  },
];

/** 비교용 상호명: 공백 제거 + 소문자 */
export const compactName = (name) => String(name ?? "").replace(/\s+/g, "").toLowerCase();

function matches(rule, n) {
  if (rule.blockers.some((w) => n.includes(w))) return false;
  if (rule.brands.some((w) => n.includes(w))) return true;
  return rule.keywords.some((w) => n.includes(w)) && !rule.excludes.some((w) => n.includes(w));
}

/**
 * 상호명 + 현재 카테고리 → 바꿀 카테고리 (바꿀 필요 없으면 null).
 * 현재 카테고리가 대상이 아니거나, 이미 목표와 같으면 null.
 */
export function classifyFranchise(name, currentCategory) {
  const n = compactName(name);
  if (!n) return null;
  if (MENU_SOURCE_CATEGORIES.includes(currentCategory)) {
    for (const rule of MENU_RULES) if (matches(rule, n)) return rule.category !== currentCategory ? rule.category : null;
  }
  if (currentCategory === FRANCHISE_SOURCE_CATEGORY) {
    for (const rule of FRANCHISE_RULES) if (matches(rule, n)) return rule.category;
  }
  return null;
}
