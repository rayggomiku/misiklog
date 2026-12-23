/**
 * 상호명 검색용 정규화 규칙 모음 (화면에 보이는 places.name 은 절대 바꾸지 않는다).
 *
 * - normalizePlaceName: 매장 이름 → 검색용 이름. DB 함수 normalize_place_name (supabase/search_normalized.sql) 과
 *   규칙·순서가 같아야 한다 → NAME_RULES 를 바꾸면 SQL 도 고치고 백필을 다시 실행한다.
 * - searchTerms: 검색어 단어 → 비교할 단어. 줄임말 · 업종 꼬리말 · 지점명 '점' 처리는 검색어에만 적용한다 (DB 와 무관).
 * - 지점명(○○점 · ○○역점)은 매장 이름에서 지우지 않는다 → 지점 구분은 nameMatchScore 의 점수로.
 */

/** 띄어쓰기 · 기호 (SQL 과 같은 목록. 한자·일본어 등 글자는 남긴다) */
const SYMBOLS = /[\s!"#$%&'()*+,\-./:;<=>?@[\\\]^_`{|}~·•ㆍ・…‘’“”、。，．（）［］＆／～－–—®™©★☆♡♥]+/g;

/** 법인 표시 (기호를 지우기 전에) */
const COMPANY_MARKS = /㈜|㈕|\([주유]\)|주식회사|유한회사/g;

/** 상호명 앞에 붙은 운영사 이름 + 바로 뒤에 브랜드가 올 때만 뗀다 ("한국맥도날드" → "맥도날드", "한국관" 은 그대로) */
const OPERATOR_PREFIX =
  /^(?:한국|비케이알|에이치에프앤비|제너시스|롯데지알에스|씨제이푸드빌|cj푸드빌|신세계푸드|빅바이트컴퍼니|파리크라상|엠즈씨드|비알코리아|비알|앤하우스)(?=맥도날드|파파존스|버거킹|비비큐|bbq|롯데리아|엔제리너스|크리스피크림|뚜레쥬르|뚜레주르|투썸|노브랜드버거|쉐이크쉑|파스쿠|파리바게|폴바셋|던킨|배스킨|베스킨|메가)/;

/** 같은 브랜드의 다른 표기 → 한 가지로. "케이에프씨KFC" 처럼 두 표기가 겹친 이름도 하나로 줄인다 */
const NAME_RULES: [RegExp, string][] = [
  [/(?:케이에프씨|kfc)+/g, "kfc"],
  [/(?:비에이치씨|bhc)+/g, "bhc"],
  [/(?:비비큐|bbq)+/g, "bbq"],
  [/메가(?:엠지씨|mgc)(?:커피)?/g, "메가커피"],
  [/베스킨라빈스/g, "배스킨라빈스"],
  [/써브웨이/g, "서브웨이"],
  [/파리바게트/g, "파리바게뜨"],
  [/뚜레주르/g, "뚜레쥬르"],
  [/파스쿠치/g, "파스쿠찌"],
  [/엔젤리너스|앤제리너스/g, "엔제리너스"],
  [/던킨(?:도너츠|도넛츠)/g, "던킨도넛"],
  [/본죽[앤엔]비빔밥/g, "본죽비빔밥"],
];

/** 공백·기호만 지운 소문자 이름 */
const compact = (s: string) => s.toLowerCase().replace(SYMBOLS, "");

export function normalizePlaceName(name: string): string {
  let n = compact(name.toLowerCase().replace(COMPANY_MARKS, "")).replace(OPERATOR_PREFIX, "");
  for (const [from, to] of NAME_RULES) n = n.replace(from, to);
  return n || compact(name);
}

/* ───────── 외부 지도 매칭 전용 (lib/externalPlace.ts). DB 의 normalize_place_name 과 무관 — 바꿔도 SQL·백필 불필요 ───────── */

/** 유명 프랜차이즈 브랜드 (화면 표기). 긴 이름이 먼저 맞도록 정렬해서 쓴다. 4자 미만은 이름 맨 앞에 있을 때만 인정 */
export const FRANCHISE_BRANDS = [...new Set([
  // 이랜드이츠
  "애슐리퀸즈", "애슐리", "자연별곡", "피자몰", "로운샤브샤브",
  // CJ푸드빌 · 신세계푸드 · 아워홈 · 더본코리아 · SPC · 롯데GRS 등
  "빕스", "계절밥상", "제일제면소", "더플레이스", "뚜레쥬르", "노브랜드버거", "데블스도어", "보노보노",
  "한일관", "손수헌", "새마을식당", "홍콩반점0410", "빽다방", "한신포차", "역전우동0410", "롤링파스타", "백스비어",
  "파리바게뜨", "배스킨라빈스", "던킨도넛", "던킨", "파스쿠찌", "쉐이크쉑", "롯데리아", "엔제리너스", "크리스피크림",
  "맥도날드", "버거킹", "맘스터치", "서브웨이", "kfc", "bhc", "bbq", "교촌치킨", "굽네치킨", "도미노피자", "파파존스", "피자헛",
  "스타벅스", "투썸플레이스", "이디야커피", "이디야", "메가커피", "컴포즈커피", "할리스", "폴바셋", "본죽비빔밥", "본죽", "아웃백스테이크하우스",
  "하이디라오", "공차", "교촌", "굽네", "60계치킨", "푸라닭", "노랑통닭", "가마치통닭", "맘스터치", "프랭크버거", "명랑핫도그",
  "신전떡볶이", "엽기떡볶이", "청년다방", "빽보이피자", "피자스쿨", "고피자", "본도시락", "한솥도시락", "김밥천국", "역전할머니맥주",
])].sort((a, b) => b.length - a.length);

/**
 * 같은 브랜드의 다른 이름 (국문·영문·정식명·줄임) — 첫 번째가 대표. 외부 지도 검색어를 양방향으로 넓힐 때 쓴다.
 * 정규화(normalizePlaceName)한 글자로 비교하므로 띄어쓰기·대소문자는 상관없다.
 */
const BRAND_ALIAS_GROUPS: string[][] = [
  ["하이디라오", "해저로", "haidilao"],
  ["bbq", "비비큐", "제너시스비비큐", "bbq치킨"],
  ["메가커피", "메가mgc커피", "메가엠지씨커피"],
  ["서브웨이", "써브웨이", "subway"],
  ["맥도날드", "mcdonalds"],
  ["스타벅스", "starbucks"],
  ["공차", "gongcha"],
  ["이디야커피", "이디야", "ediya"],
  ["kfc", "케이에프씨"],
  ["bhc", "비에이치씨", "bhc치킨"],
  ["투썸플레이스", "투썸", "a twosome place"],
  ["파리바게뜨", "파리바게트", "paris baguette"],
  ["배스킨라빈스", "베스킨라빈스", "배스킨라빈스31"],
  ["던킨", "던킨도넛", "던킨도너츠"],
  ["교촌치킨", "교촌"],
  ["굽네치킨", "굽네"],
  ["애슐리퀸즈", "애슐리"],
];

/** 브랜드의 다른 이름들 (자기 자신 제외, 화면 표기 그대로). 모르는 브랜드면 빈 배열 */
export function brandAliases(brand: string): string[] {
  const key = normalizePlaceName(brand);
  const group = BRAND_ALIAS_GROUPS.find((g) => g.some((b) => normalizePlaceName(b) === key));
  // 보이는 표기로 비교 — 정규화하면 "비비큐" 와 "bbq" 가 같은 글자가 되어 서로 빠진다
  const shown = (s: string) => s.toLowerCase().replace(/\s+/g, "");
  return group ? group.filter((b) => shown(b) !== shown(brand)) : [];
}

/** 정규화한 이름 앞의 브랜드 별칭을 대표 이름으로 ("해저로대구점" → "하이디라오대구점"). 비교용 */
export function unifyBrandPrefix(normalized: string): string {
  for (const group of BRAND_ALIAS_GROUPS) {
    const key = normalizePlaceName(group[0]);
    const alias = group
      .map(normalizePlaceName)
      .filter((a) => a !== key && normalized.startsWith(a))
      .sort((a, b) => b.length - a.length)[0];
    if (alias && !normalized.startsWith(key)) return key + normalized.slice(alias.length);
  }
  return normalized;
}

/** 브랜드 대표 이름(정규화) — 별칭이면 대표로 ("해저로" → "하이디라오", "비비큐" → "bbq"). 모르면 정규화한 그대로 */
export function brandKey(brand: string): string {
  const key = normalizePlaceName(brand);
  const group = BRAND_ALIAS_GROUPS.find((g) => g.some((b) => normalizePlaceName(b) === key));
  return group ? normalizePlaceName(group[0]) : key;
}

/**
 * 상호명 앞에 붙는 외식 운영사·법인명 — 뒤에 3자 이상 남으면 뗀다 (소문자).
 * 브랜드가 들어 있는 법인명(한국맥도날드 · 제너시스비비큐 · 한국피자헛 …)은 통째로 떼면 브랜드까지 사라지므로 넣지 않는다 —
 * 앞의 "한국" · "제너시스" 만 떼진다 (OPERATORS_BEFORE_BRAND · 제너시스).
 */
const OPERATORS = [
  "이랜드이츠", "이랜드파크", "신세계푸드", "아워홈", "씨제이푸드빌", "cj푸드빌", "더본코리아", "에스피씨씨", "한화푸드테크",
  "롯데grs", "롯데지알에스", "동원홈푸드", "제너시스", "비케이알", "에이치에프앤비",
  "빅바이트컴퍼니", "파리크라상", "엠즈씨드", "비알코리아", "앤하우스", "교촌에프앤비",
].sort((a, b) => b.length - a.length);

/** 흔한 낱말이기도 한 운영사명 — 바로 뒤에 프랜차이즈 브랜드가 올 때만 뗀다 ("대교횟집" · "한국관" 은 그대로) */
const OPERATORS_BEFORE_BRAND = ["에스피씨", "spc", "이랜드", "대교", "롯데", "cj", "씨제이", "한국"].sort((a, b) => b.length - a.length);

/** 브랜드가 이름 맨 앞(4자 미만은 맨 앞만) 또는 안쪽(4자 이상)에 있는지 */
const brandIn = (normalized: string, brand: string) => {
  const b = normalizePlaceName(brand);
  return b.length >= 4 ? normalized.includes(b) : normalized.startsWith(b);
};

/**
 * 상호명 앞의 운영사·법인명 떼기 (띄어 쓰지 않아도): "이랜드이츠애슐리퀸즈동아쇼핑대구점" → "애슐리퀸즈동아쇼핑대구점",
 * "㈜신세계푸드 노브랜드버거" → "노브랜드버거". 뗄 게 없으면 회사 표시만 정리한 이름.
 */
export function stripOperatorPrefix(name: string): string {
  const s = name.replace(COMPANY_MARKS, " ").replace(/\s+/g, " ").trim();
  const lower = s.toLowerCase();
  for (const op of OPERATORS) {
    if (!lower.startsWith(op)) continue;
    const rest = s.slice(op.length).trim();
    if (compact(rest).length >= 3) return rest;
  }
  for (const op of OPERATORS_BEFORE_BRAND) {
    if (!lower.startsWith(op)) continue;
    const rest = s.slice(op.length).trim();
    if (FRANCHISE_BRANDS.some((b) => normalizePlaceName(rest).startsWith(normalizePlaceName(b)))) return rest;
  }
  return s;
}

/** 이름에 들어 있는 프랜차이즈 브랜드들, 긴 것부터 ("애슐리퀸즈동아쇼핑" → ["애슐리퀸즈", "애슐리"]) */
export function findFranchiseBrands(name: string): string[] {
  const n = normalizePlaceName(stripOperatorPrefix(name));
  return FRANCHISE_BRANDS.filter((b) => brandIn(n, b));
}

/** 많이 쓰는 줄임말 (단어 전체가 같을 때만) */
const QUERY_ALIASES: Record<string, string> = {
  스벅: "스타벅스",
  맥날: "맥도날드",
  베라: "배스킨라빈스",
  파바: "파리바게뜨",
  투썸: "투썸플레이스",
};

/** 매장마다 붙기도, 안 붙기도 하는 꼬리말 ("BHC치킨 ○○점" / "BHC ○○점") → 검색어에서는 뗀다 */
const QUERY_SUFFIX =
  /^(이디야|컴포즈|할리스)커피$|^(bhc|bbq|60계|푸라닭|지코바)치킨$|^(도미노|파파존스)피자$|^(배스킨라빈스)31$/;

function normalizeQueryWord(word: string): string {
  const n = normalizePlaceName(word);
  const alias = Object.hasOwn(QUERY_ALIASES, n) ? QUERY_ALIASES[n] : n;
  const m = alias.match(QUERY_SUFFIX);
  return m?.slice(1).find(Boolean) ?? alias;
}

/** 지점명이 아니라 업종을 뜻하는 '점' */
const NOT_BRANCH = /(?:음식|전문|백화|편의|주|본|직영|제과|분식|할인|면세|반)점$/;

/** 비교할 검색 단어 하나 */
export type SearchTerm = {
  /** 정규화한 이름에서 찾을 글자 (지점명이면 끝의 '점' 을 뗀 것) */
  text: string;
  /** '점' 까지 적은 원래 글자 — 적은 그대로의 지점을 앞세울 때 */
  full: string;
  /** 사용자가 적은 글자 (공백·기호만 뺌) — 정규화 칸이 없는 DB · 표기가 바뀌는 중간 입력용 */
  raw: string;
};

/**
 * 검색어 단어들 → 비교할 단어.
 *  - 붙여 써야 규칙에 맞는 브랜드는 합친다: "메가엠지씨 커피" → 메가커피, "BHC 치킨" → bhc ("메가 커피"는 두 단어 그대로)
 *  - "강남역점" → 강남역 (스타벅스처럼 '점' 없이 등록된 지점도 찾게. 남는 글자가 3자 이상일 때만)
 */
export function searchTerms(tokens: string[]): SearchTerm[] {
  const words = [...tokens];
  for (let i = 0; i < words.length - 1; ) {
    const joined = words[i] + words[i + 1];
    if (normalizeQueryWord(joined) !== normalizePlaceName(words[i]) + normalizePlaceName(words[i + 1])) {
      words.splice(i, 2, joined);
    } else i++;
  }
  return words.flatMap((w) => {
    const full = normalizeQueryWord(w);
    if (!full) return [];
    const isBranch = full.length >= 4 && full.endsWith("점") && !NOT_BRANCH.test(full);
    return [{ text: isBranch ? full.slice(0, -1) : full, full, raw: compact(w) }];
  });
}

/** needle 글자들이 순서대로 haystack 안에 있는지 (사이에 다른 글자가 있어도 됨) */
function isSubsequence(needle: string, haystack: string) {
  let i = 0;
  for (const ch of haystack) if (ch === needle[i] && ++i === needle.length) return true;
  return needle.length === 0;
}

const matchTier = (name: string, word: string) =>
  name.startsWith(word) ? 3 : name.includes(word) ? 2 : word.length >= 3 && isSubsequence(word, name) ? 1 : 0;

/**
 * 상호명 일치도. 단어마다 3 시작 일치 · 2 포함 · 1 순서대로 흩어져 포함 · 0 없음을 더하고, 지점까지 적었으면 그 지점을 앞세운다:
 *  +1 여러 단어를 붙인 글자가 그대로 있음 / +0.5 '○○점' 까지 그대로 있음 / +1 이름 전체가 같음
 * 브랜드만 적었으면("이디야") 이름이 똑같은 곳과 지점들은 같은 점수 → 거리·인기도로 정해진다 (먼 '이디야' 가 근처 지점을 앞서지 않게).
 */
export function nameMatchScore(name: string, terms: SearchTerm[]): number {
  const n = normalizePlaceName(name);
  const rawName = compact(name);
  let score = 0;
  for (const t of terms) {
    score += Math.max(matchTier(n, t.text), matchTier(rawName, t.raw));
    if (t.full !== t.text && n.includes(t.full)) score += 0.5;
  }
  const joined = terms.map((t) => t.text).join("");
  if (terms.length > 1 && n.includes(joined)) score += 1;
  const namesBranch = terms.length > 1 || terms.some((t) => t.full !== t.text);
  if (namesBranch && (n === joined || n === `${joined}점`)) score += 1;
  return score;
}
