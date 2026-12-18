import type { SupabaseClient } from "@supabase/supabase-js";
import {
  CAFE_ALIASES,
  CAFE_CATEGORY,
  GLOBAL_ALIASES,
  GLOBAL_CATEGORY,
  categoryOrFilter,
  inCategory,
  toCategory,
  type Category,
} from "@/lib/categories";
import { PLACE_COLUMNS, distanceMeters, pickPlace, type Place } from "@/lib/places";
import { compareRating, isOfficial } from "@/lib/ratingTier";
import { regionAddressFilter, type KoreaRegion } from "@/lib/koreaRegions";
import { isMissingSchema } from "@/lib/placeMenus";
import { nameMatchScore, searchTerms, type SearchTerm } from "@/lib/searchNormalize";

/** 검색 결과 한 줄 (매장 + 공식 별점). PlaceBarList 가 그리는 단위 */
export type PlaceBarItem = Place & {
  avg_rating: number | null;
  reviewer_count: number;
  /** 내 위치에서의 거리(m) — 위치 기반 추천일 때만 */
  distance?: number;
  /** 리뷰 별점 단순 평균 — 공식 별점(3명 이상)이 아직 없는 '평가 중' 매장용 */
  raw_rating?: number | null;
  /** 달린 리뷰 개수 (재방문 포함) — 검색 결과 '리뷰 개수 순' 정렬용 */
  review_count?: number;
};

/** 음식 이름 → 표준 카테고리 ("라멘" 으로 검색하면 일식 매장도 함께 찾는다) */
const FOOD_TO_CATEGORY: Record<string, Category> = {};
(
  [
    ["일식", ["라멘", "초밥", "스시", "돈카츠", "돈까스", "우동", "소바", "오마카세", "이자카야", "텐동", "규동"]],
    ["고깃집", ["고깃집", "고기집", "삼겹살", "갈비", "곱창", "막창", "대창", "한우", "소고기", "돼지고기", "흑돼지", "목살", "차돌", "양꼬치"]],
    ["해산물·회", ["회", "횟집", "해산물", "조개", "조개구이", "대게", "킹크랩", "물회", "사시미", "해물", "활어"]],
    ["중식", ["짜장", "짜장면", "짬뽕", "마라", "마라탕", "딤섬", "탕수육", "훠궈", "중국집"]],
    ["양식", ["파스타", "스테이크", "브런치", "이탈리안", "레스토랑"]],
    [
      "햄버거",
      ["햄버거", "버거", "수제버거", "맥도날드", "맥날", "버거킹", "롯데리아", "맘스터치", "노브랜드버거", "프랭크버거", "쉐이크쉑", "파이브가이즈"],
    ],
    ["치킨", ["치킨", "통닭", "닭강정", "후라이드", "양념치킨", "교촌", "bbq", "bhc", "굽네", "푸라닭", "처갓집", "페리카나"]],
    ["피자", ["피자", "화덕피자", "도미노", "피자헛", "파파존스", "피자알볼로", "피자스쿨"]],
    [CAFE_CATEGORY, ["커피", "디저트", "베이커리", "빵", "빵집", "케이크", "케익", "마카롱", "도넛", "와플", "빙수"]],
    ["분식", ["떡볶이", "김밥", "순대", "튀김", "라면"]],
    ["술집", ["호프", "주점", "포차", "포장마차", "맥주", "막걸리", "와인바", "펍"]],
    [
      "한식",
      ["국밥", "냉면", "찌개", "백반", "한정식", "비빔밥", "밀면", "막국수", "닭갈비", "돼지국밥", "순두부"],
    ],
  ] as const
).forEach(([category, foods]) => foods.forEach((f) => (FOOD_TO_CATEGORY[f] = category)));

/**
 * 지역 단어 → 지번 주소(address)에서 찾을 글자. 지역 단어는 상호명이 아니라 주소로만 찾는다
 * ("강남" 이 춘천 '강남점' 같은 상호명에 걸리지 않게, 그리고 주소 인덱스 하나만 타서 빠르게).
 */
const REGION_TO_ADDRESS: Record<string, string> = {
  서울: "서울", 부산: "부산", 대구: "대구", 인천: "인천", 광주: "광주", 대전: "대전", 울산: "울산", 세종: "세종",
  경기: "경기", 강원: "강원", 충북: "충청북도", 충남: "충청남도", 전북: "전북", 전남: "전라남도", 경북: "경상북도",
  경남: "경상남도", 제주: "제주",
  강남: "강남구", 서초: "서초구", 송파: "송파구", 마포: "마포구", 용산: "용산구", 성동: "성동구",
  성수: "성수동", 을지로: "을지로", 연남: "연남동", 홍대: "서교동", 합정: "합정동", 망원: "망원동",
  이태원: "이태원동", 한남: "한남동", 잠실: "잠실동", 여의도: "여의도동", 종로: "종로", 익선: "익선동",
  해운대: "해운대구", 광안리: "광안동", 서면: "부전동", 전포: "전포동", 남포: "남포동",
  판교: "판교", 분당: "분당구", 일산: "일산", 수원: "수원시", 송도: "송도동", 부평: "부평구",
  동성로: "동성로", 수성: "수성구", 둔산: "둔산동", 충장로: "충장로",
  애월: "애월읍", 서귀포: "서귀포시", 성산: "성산읍", 강릉: "강릉시", 속초: "속초시", 춘천: "춘천시",
};

/**
 * 지역 단어면 주소에서 찾을 글자, 아니면 null. "OO동 / OO구 / OO군 / OO읍 / 을지로3가" 도 지역으로 본다.
 * ('시'·'면'으로 끝나는 단어는 스시·쫄면 같은 음식과 헷갈려 제외)
 */
export function addressOfKeyword(token: string): string | null {
  if (REGION_TO_ADDRESS[token]) return REGION_TO_ADDRESS[token];
  if (/^[가-힣]{1,}(동|구|군|읍)$/.test(token) || /\d가$/.test(token)) return token;
  return null;
}

/** 검색어 한 단어가 가리키는 카테고리 (없으면 null) */
export function categoryOfKeyword(token: string): Category | null {
  if (GLOBAL_ALIASES.includes(token)) return GLOBAL_CATEGORY;
  if (CAFE_ALIASES.includes(token)) return CAFE_CATEGORY;
  const category = toCategory(token);
  if (category) return category;
  return FOOD_TO_CATEGORY[token] ?? null;
}

/** PostgREST or() 문법을 깨뜨리는 문자 제거 */
const sanitize = (s: string) => s.replace(/[,()"\\*%:]/g, "").trim();

export const SEARCH_RESULT_LIMIT = 50;
/** 띄어쓰기 · 중간 글자 무시 검색 · 주변 검색에서 각각 가져오는 최대 행 수 */
const FLEX_FETCH_LIMIT = 30;
/**
 * 주변 '시작 일치' 후보를 받는 최대 행 수. 도심에는 5km 안에 같은 브랜드가 200곳 넘게 있어,
 * 넉넉히 받아 가까운 순으로 추려야 바로 앞 지점이 빠지지 않는다
 */
const NEAR_CANDIDATES = 300;
/** 주변 매장을 이미 찾았을 때, 순위가 뒤인 '포함' 보충 검색을 기다려 주는 최대 시간(ms) */
const NEAR_EXTRA_WAIT_MS = 500;
/** 주변 상호명 검색 반경 (위도 ±0.05° ≈ 5.5km) */
const NEAR_SEARCH_DEG = 0.05;

/** 검색어 → 단어 목록 (공백으로 쪼개고 특수문자 제거 · 중복 제거 · 최대 4개) */
export function searchTokens(query: string): string[] {
  return [...new Set(query.split(/\s+/).map(sanitize).filter(Boolean))].slice(0, 4);
}

/** 상호명 비교용: 공백 제거 + 소문자 ("장안 사거리점" = "장안사거리점") */
export const compactText = (s: string) => s.replace(/\s+/g, "").toLowerCase();

/**
 * 중간 글자 묶음을 무시하는 상호명 조건 (PostgREST .or() 문자열, 4글자 이상 단어만 — 아니면 null).
 * 단어를 한 군데서 둘로 나눠 "앞부분 … 뒷부분" 순서로 들어 있으면 일치:
 *  "등촌칼국수" → 등촌*칼국수 · 등촌칼*국수 … (등촌샤브칼국수 ✓)
 * 나눈 조각 중 하나는 3글자 이상이 되게만 만든다 → trigram 인덱스를 타서 수십만 건에서도 빠르다
 * (글자마다 쪼갠 %등%촌%칼%… 패턴은 인덱스를 못 타 전체를 훑다가 시간 초과).
 */
function flexibleNameFilter(word: string, column: "name.ilike" | "normalized_name.like"): string | null {
  const chars = [...word].slice(0, 12);
  const parts: string[] = [];
  for (let k = 1; k < chars.length; k++) {
    const head = chars.slice(0, k).join("");
    const tail = chars.slice(k).join("");
    if (head.length >= 3 || tail.length >= 3) parts.push(`${column}.*${head}*${tail}*`);
  }
  return chars.length >= 4 && parts.length > 0 ? parts.join(",") : null;
}

/** places.normalized_name 칸이 있는지 (supabase/search_normalized.sql 실행 전이면 첫 검색에서 false 로 바뀐다) */
let hasNormalizedName = true;

/**
 * 상호명으로 매장 찾기 (모든 단어 AND). /search 와 지도 검색이 함께 쓴다. 정렬은 하지 않는다 → nameMatchScore.
 *  - 주변: near 주변(≈5km)에서 시작 일치 → 모자라면 포함 — 프랜차이즈 근처 지점이 빠지지 않게
 *  - 시작 일치: 붙여 쓴 검색어로 시작, 이름순이라 똑같은 이름이 맨 앞 — 2글자 브랜드(교촌·공차)도 인덱스를 탄다
 *  - 포함 / 중간 글자 무시
 * 2글자 이하 단어뿐이면 '포함' 은 trigram 을 못 타 시간 초과가 나기 쉬우므로, 시작 일치로 limit 을 채웠으면 건너뛴다 (full).
 */
export async function fetchPlacesByName(
  supabase: SupabaseClient,
  tokens: string[],
  options: {
    limit: number;
    nearLimit: number;
    flexLimit: number;
    near?: { lat: number; lng: number } | null;
    /** 주소에 들어 있어야 하는 글자들 (지역 단어) */
    areas?: string[];
    region?: KoreaRegion | null;
    category?: Category | null;
    signal?: AbortSignal;
  }
): Promise<{ places: Place[]; full: boolean }> {
  const terms = searchTerms(tokens);
  if (terms.length === 0) return { places: [], full: false };
  const { near, areas = [], region, category, signal } = options;

  const base = () => {
    let q = supabase.from("places").select(PLACE_COLUMNS);
    if (region) q = q.or(regionAddressFilter(region));
    for (const area of areas) q = q.ilike("address", `%${area}%`);
    if (category) q = q.or(categoryOrFilter(category));
    return q;
  };
  type Query = ReturnType<typeof base>;
  const contains = (normalized: boolean, flex = false): Query => {
    const words = normalized ? terms.map((t) => t.text) : tokens;
    return words.reduce((q, w) => {
      const loose = flex ? flexibleNameFilter(w, normalized ? "normalized_name.like" : "name.ilike") : null;
      if (loose) return q.or(loose);
      return normalized ? q.like("normalized_name", `%${w}%`) : q.ilike("name", `%${w}%`);
    }, base());
  };
  const inNearBox = (q: Query, c: { lat: number; lng: number }): Query => {
    const lngDeg = NEAR_SEARCH_DEG / Math.cos((c.lat * Math.PI) / 180);
    return q
      .gte("lat", c.lat - NEAR_SEARCH_DEG)
      .lte("lat", c.lat + NEAR_SEARCH_DEG)
      .gte("lng", c.lng - lngDeg)
      .lte("lng", c.lng + lngDeg);
  };
  /** build(정규화 칸 사용 여부). 칸이 아직 없는 DB 면 예전처럼 name 으로 다시 찾는다 */
  const run = async (
    build: (normalized: boolean) => Query | null,
    rows: number,
    { onFail, stop = signal }: { onFail?: () => void; stop?: AbortSignal } = {}
  ): Promise<Place[]> => {
    const normalized = hasNormalizedName;
    const query = build(normalized)?.limit(rows);
    if (!query) return [];
    const { data, error } = await (stop ? query.abortSignal(stop) : query).overrideTypes<Place[], { merge: false }>();
    if (normalized && isMissingSchema(error)) {
      hasNormalizedName = false;
      return run(build, rows, { onFail, stop });
    }
    // 보조 검색이 실패(시간 초과 등)해도 나머지 결과는 보여 준다
    if (error) {
      onFail?.();
      if (!stop?.aborted) console.warn("[placeSearch] 상호명 검색 실패", error.message);
    }
    return (data ?? []).map(pickPlace);
  };

  const joined = terms.map((t) => t.text).join("");
  // 주변: 첫 단어로 시작하는 매장부터 — (normalized_name, lat, lng) 인덱스 안에서 위치까지 걸러 첫 검색도 빠르다.
  // 모자랄 때만 포함으로 더 찾는다 (전국의 그 브랜드를 다 읽어 캐시에 없으면 몇 초 걸릴 수 있다)
  const findNearby = async (c: { lat: number; lng: number }) => {
    let failed = false;
    const startsWithFirst = (n: boolean) => {
      if (!n) return null;
      const q = base().like("normalized_name", `${terms[0].text}%`);
      return inNearBox(terms.slice(1).reduce((acc, t) => acc.like("normalized_name", `%${t.text}%`), q), c)
        // 이름순 정렬 = 위 인덱스의 순서 → DB 가 위치 인덱스로 주변 매장을 다 훑는 느린 길 대신 이 인덱스를 고르게
        .order("normalized_name");
    };
    const candidates = await run(startsWithFirst, NEAR_CANDIDATES, { onFail: () => (failed = true) });
    const first = candidates
      .map((p) => ({ p, d: distanceMeters(c, p) }))
      .sort((a, b) => a.d - b.d)
      .slice(0, options.nearLimit)
      .map(({ p }) => p);
    // 시간 초과였다면 더 무거운 포함 검색으로 또 기다리게 하지 않는다
    if (failed || first.length >= options.nearLimit || signal?.aborted) return first;
    const extra = new AbortController();
    const stop = () => extra.abort();
    signal?.addEventListener("abort", stop);
    // 앞세울 주변 매장이 이미 있으면 보충 검색은 잠깐만 기다린다 (없으면 끝까지)
    const timer = first.length > 0 ? setTimeout(stop, NEAR_EXTRA_WAIT_MS) : undefined;
    const more = await run((n) => inNearBox(contains(n), c), options.nearLimit, { stop: extra.signal });
    clearTimeout(timer);
    signal?.removeEventListener("abort", stop);
    return [...first, ...more];
  };
  const nearby = near ? findNearby(near) : [];
  const prefixed = run(
    (n) => (n ? base().like("normalized_name", `${joined}%`).order("normalized_name") : null),
    options.limit
  );
  const shortOnly = terms.every((t) => t.text.length <= 2) && areas.length === 0 && !region;
  const full = shortOnly && (await prefixed).length >= options.limit;
  const needsFlex = terms.some((t) => t.text.length >= 4);
  const lists = await Promise.all([
    nearby,
    prefixed,
    full ? [] : run((n) => contains(n), options.limit),
    // 주변 검색에는 쓰지 않는다 (위치 범위 + 나눠 찾기 조합은 DB 가 느린 계획을 골라 시간 초과가 날 수 있음)
    needsFlex ? run((n) => contains(n, true), options.flexLimit) : [],
  ]);
  let places = lists.flat();
  // 브랜드 이름을 쓰는 중("메가엠지", "던킨도너")에는 정규화한 이름과 어긋날 수 있다 → 원래 이름에서 한 번 더
  if (places.length === 0 && hasNormalizedName && !signal?.aborted) places = await run(() => contains(false), options.limit);
  return { places: [...new Map(places.map((p) => [p.id, p])).values()], full };
}

/** 검색 결과 거리 구간(m) — 같은 구간 안에서는 별점 순 */
const DISTANCE_BANDS = [1000, 3000, 10_000, 30_000, Infinity];
const bandOf = (m: number | undefined) =>
  m === undefined ? DISTANCE_BANDS.length : DISTANCE_BANDS.findIndex((limit) => m <= limit);

/**
 * 통합 검색: 검색어를 공백으로 쪼개 단어마다 조건을 걸고, 모든 단어를 만족하는 매장만 (AND).
 *  - 음식·카테고리 단어 → 상호명에 포함 또는 그 카테고리   ("라멘" → 이름에 '라멘' 또는 일식)
 *  - 지역 단어        → 지번 주소에 포함                ("성수" → 주소에 '성수동')
 *  - 그 밖의 단어      → 상호명 또는 주소에 포함
 * 상호명은 따로 한 번 더 찾는다 (카테고리 매장에 묻히지 않게):
 *  - 정규화한 이름(lib/searchNormalize.ts)으로 시작 일치 · 포함("bbq" → 비비큐…) · 중간 글자 무시("등촌칼국수" → 등촌샤브칼국수)
 *  - near(내 위치 · 지도 중심)가 있으면 그 주변(≈5km)에서도 상호명 포함으로 찾아 프랜차이즈 근처 지점이 빠지지 않게
 * 정렬: 상호명 일치도(시작 > 포함 > 흩어져 포함) → 거리 구간(near 있을 때) → 공식 · 참고 별점 → 리뷰어 수 → 리뷰 수
 * 예) "성수 라멘" → 주소 '성수동' + (이름 '라멘' 또는 일식) / "강남 카페" → 주소 '강남구' + 카페
 */
export async function searchPlaces(
  supabase: SupabaseClient,
  query: string,
  options: {
    category?: Category | null;
    signal?: AbortSignal;
    limit?: number;
    /**
     * '지역만 보기' 모드: 상호명 대신 주소(places.address)가 이 지역인 매장만.
     * 이때 query 는 지명을 뺀 나머지 단어(restQuery) — 상호명·카테고리 조건으로 AND 결합 (비어 있으면 지역 전체)
     */
    region?: KoreaRegion | null;
    /** 내 위치(또는 지도 중심) — 주변 매장을 함께 찾고 가까운 구간을 먼저 */
    near?: { lat: number; lng: number } | null;
    /**
     * 지역 단어를 상호명에서도 찾는다 (기록하기 매장 선택용 — "스타벅스 강남" → 강남구의 스타벅스 + 서초구의 '스타벅스 강남역점').
     * 기본은 주소로만 (위 REGION_TO_ADDRESS 설명)
     */
    areaInName?: boolean;
  } = {}
): Promise<PlaceBarItem[]> {
  const tokens = searchTokens(query);
  const region = options.region ?? null;
  const near = options.near ?? null;
  if (tokens.length === 0 && !region) return [];
  const limit = options.limit ?? SEARCH_RESULT_LIMIT;
  const withSignal = <T extends { abortSignal: (s: AbortSignal) => T }>(b: T) =>
    options.signal ? b.abortSignal(options.signal) : b;

  let q = supabase.from("places").select(PLACE_COLUMNS);
  if (region) q = q.or(regionAddressFilter(region));
  for (const t of tokens) {
    const cat = categoryOfKeyword(t); // 음식 이름이 먼저 (스시·라면 등)
    if (region) {
      // 지역 모드의 나머지 단어는 상호명 · 카테고리로만 (주소로 다른 동네가 섞이지 않게)
      q = cat ? q.or(`name.ilike.*${t}*,${categoryOrFilter(cat)}`) : q.ilike("name", `%${t}%`);
      continue;
    }
    const area = cat ? null : addressOfKeyword(t);
    if (cat) q = q.or(`name.ilike.*${t}*,${categoryOrFilter(cat)}`);
    else if (area) q = q.ilike("address", `%${area}%`);
    else q = q.or(`name.ilike.*${t}*,address.ilike.*${t}*`);
  }
  // 카테고리 필터 (글로벌·아시안 = 옛 기타 + 이국 음식 상호명)
  if (options.category) q = q.or(categoryOrFilter(options.category));
  q = withSignal(q.limit(limit));

  // 상호명으로 찾을 단어 (지역 모드가 아니면 '지역 단어'는 주소 조건으로 남긴다)
  const areaOf = (t: string) => (region || categoryOfKeyword(t) ? null : addressOfKeyword(t));
  const nameTokens = tokens.filter((t) => areaOf(t) === null);
  const areaTokens = tokens.filter((t) => areaOf(t) !== null);
  // 3글자 이상 단어가 있을 때만: 2글자 단어만으로는 상호명 trigram 인덱스를 못 타 전체를 훑는다
  const searchAreaInName = !!options.areaInName && areaTokens.length > 0 && tokens.some((t) => t.length >= 3);
  const findByName = (words: string[], areas: string[], around: typeof near) =>
    fetchPlacesByName(supabase, words, {
      limit,
      nearLimit: FLEX_FETCH_LIMIT,
      flexLimit: FLEX_FETCH_LIMIT,
      near: around,
      areas,
      region,
      category: options.category,
      signal: options.signal,
    });
  const namedSearch = findByName(nameTokens, areaTokens.map((t) => areaOf(t)!), near);
  // 2글자 브랜드("공차")는 이름 검색만으로 목록이 차면 느린 기본 검색(전체 훑기)을 생략한다. 음식·카테고리 단어는 그대로
  const maySkipBase =
    !region && areaTokens.length === 0 && tokens.every((t) => t.length <= 2 && categoryOfKeyword(t) === null);
  const skipBase = maySkipBase && (await namedSearch).full;

  // 지역 모드: 그 지역에서 리뷰가 달린 매장도 함께 (주소만으로 50곳을 뽑으면 기록 없는 곳만 나올 수 있어서)
  const reviewedQuery = region
    ? withSignal(
        supabase
          .from("reviews")
          .select(`place:places!inner(${PLACE_COLUMNS})`)
          .or(regionAddressFilter(region), { referencedTable: "place" })
          .limit(500)
      )
    : null;

  const [{ data, error }, reviewed, named, areaNamed] = await Promise.all([
    skipBase ? { data: [] as Place[], error: null } : q.overrideTypes<Place[], { merge: false }>(),
    reviewedQuery
      ? reviewedQuery.overrideTypes<{ place: Place }[], { merge: false }>().then(({ data: rows, error: e }) => {
          if (e) console.warn("[placeSearch] 지역 리뷰 매장 조회 실패", e.message);
          return (rows ?? []).map((r) => pickPlace(r.place));
        })
      : Promise.resolve([] as Place[]),
    namedSearch,
    searchAreaInName ? findByName(tokens, [], null) : { places: [] as Place[], full: false },
  ]);
  // 기본 검색이 시간 초과여도 상호명으로 찾은 곳이 있으면 보여 준다
  if (error) {
    if (options.signal?.aborted || named.places.length + areaNamed.places.length === 0) throw error;
    console.warn("[placeSearch] 기본 검색 실패", error.message);
  }

  const byId = new Map<string, Place>();
  // 리뷰 있는 지역 매장 중 나머지 조건(단어 · 카테고리 필터)도 맞는 곳 → 주변 · 상호명 일치 → 기본 검색 결과 순으로 모은다
  const reviewedIds = new Set<string>();
  reviewed
    .filter(
      (p) =>
        (!options.category || inCategory(p, options.category)) &&
        tokens.every((t) => {
          const cat = categoryOfKeyword(t);
          return nameMatchScore(p.name, searchTerms([t])) > 0 || (cat !== null && inCategory(p, cat));
        })
    )
    .forEach((p) => {
      byId.set(p.id, p);
      reviewedIds.add(p.id);
    });
  [...named.places, ...areaNamed.places, ...(data ?? []).map(pickPlace)].forEach((p) => !byId.has(p.id) && byId.set(p.id, p));
  if (byId.size === 0) return [];

  // 별점 조회 전 1차 순위: 상호명 일치도 → (지역 모드) 리뷰 있는 매장 → 가까운 순 → 상위 limit 개만
  const nameTerms: SearchTerm[] = searchTerms(nameTokens);
  const score = new Map<string, number>();
  const dist = new Map<string, number>();
  byId.forEach((p) => {
    // areaInName: 지역 단어는 주소 · 상호명 어느 쪽에 있어도 같은 점수, 둘 다 있으면 조금 더
    const areaScore = options.areaInName
      ? areaTokens.reduce((sum, t) => {
          const inName = compactText(p.name).includes(compactText(t));
          const inAddress = (p.address ?? "").includes(areaOf(t)!);
          return sum + (inName && inAddress ? 3 : inName || inAddress ? 2 : 0);
        }, 0)
      : 0;
    score.set(p.id, nameMatchScore(p.name, nameTerms) + areaScore);
    if (near) dist.set(p.id, distanceMeters(near, p));
  });
  const places = [...byId.values()]
    .sort(
      (a, b) =>
        score.get(b.id)! - score.get(a.id)! ||
        Number(reviewedIds.has(b.id)) - Number(reviewedIds.has(a.id)) ||
        (dist.get(a.id) ?? 0) - (dist.get(b.id) ?? 0)
    )
    .slice(0, limit);

  // 별점(place_stats: 가중 평균 · 리뷰어 수) + 리뷰 개수(reviews 행 수)
  const ids = places.map((p) => p.id);
  const [{ data: statRows }, { data: reviewRows }] = await Promise.all([
    withSignal(supabase.from("place_stats").select("place_id, reviewer_count, avg_rating").in("place_id", ids)),
    withSignal(supabase.from("reviews").select("place_id").in("place_id", ids).limit(5000)),
  ]);
  const stats = new Map<string, { avg_rating: number | null; reviewer_count: number }>();
  (statRows ?? []).forEach((s) => stats.set(s.place_id, { avg_rating: s.avg_rating, reviewer_count: s.reviewer_count }));
  const reviewCounts = new Map<string, number>();
  (reviewRows ?? []).forEach((r) => reviewCounts.set(r.place_id, (reviewCounts.get(r.place_id) ?? 0) + 1));

  // 정렬: ① 상호명 일치도 ② 거리 구간(near 있을 때) ③ 공식 별점 → 참고 별점(1~2명) 높은 순 ④ 리뷰어 수 ⑤ 리뷰 수 ⑥ 가까운 순
  return places
    .map((p): PlaceBarItem => {
      const s = stats.get(p.id);
      return {
        ...p,
        avg_rating: s?.avg_rating ?? null,
        reviewer_count: s?.reviewer_count ?? 0,
        review_count: reviewCounts.get(p.id) ?? 0,
      };
    })
    .sort(
      (a, b) =>
        score.get(b.id)! - score.get(a.id)! ||
        bandOf(dist.get(a.id)) - bandOf(dist.get(b.id)) ||
        compareRating(a, b) ||
        b.reviewer_count - a.reviewer_count ||
        (b.review_count ?? 0) - (a.review_count ?? 0) ||
        (dist.get(a.id) ?? 0) - (dist.get(b.id) ?? 0)
    );
}

/** 인기 매장이 모자랄 때 채우는 주요 지역 (지번 주소 기준) */
const FEATURED_AREAS = ["성수동", "강남구", "연남동", "해운대구", "을지로", "제주시"];

/**
 * 검색어 없이 보여줄 기본 매장 목록: 리뷰가 많이 달린 매장 → 모자라면 주요 지역 대표 매장으로 채운다.
 */
export async function fetchPopularPlaces(supabase: SupabaseClient, limit = 30): Promise<PlaceBarItem[]> {
  const { data: statRows, error } = await supabase
    .from("place_stats")
    .select("place_id, reviewer_count, avg_rating")
    .order("reviewer_count", { ascending: false })
    .limit(limit);
  if (error) throw error;
  const stats = new Map<string, { avg_rating: number | null; reviewer_count: number }>();
  (statRows ?? []).forEach((s) => stats.set(s.place_id, { avg_rating: s.avg_rating, reviewer_count: s.reviewer_count }));

  const popular: Place[] = [];
  if (stats.size > 0) {
    const { data } = await supabase
      .from("places")
      .select(PLACE_COLUMNS)
      .in("id", [...stats.keys()])
      .overrideTypes<Place[], { merge: false }>();
    popular.push(...(data ?? []).map(pickPlace));
    popular.sort((a, b) => stats.get(b.id)!.reviewer_count - stats.get(a.id)!.reviewer_count);
  }

  // 주요 지역 대표 매장으로 채우기 (지역마다 고르게)
  const missing = limit - popular.length;
  if (missing > 0) {
    const per = Math.ceil(missing / FEATURED_AREAS.length);
    const lists = await Promise.all(
      FEATURED_AREAS.map((area) =>
        supabase
          .from("places")
          .select(PLACE_COLUMNS)
          .ilike("address", `%${area}%`)
          .neq("category", "기타")
          .limit(per + 2)
          .overrideTypes<Place[], { merge: false }>()
          .then(({ data }) => (data ?? []).map(pickPlace))
      )
    );
    const seen = new Set(popular.map((p) => p.id));
    for (let i = 0; popular.length < limit && lists.some((l) => i < l.length); i++) {
      for (const list of lists) {
        const p = list[i];
        if (p && !seen.has(p.id) && popular.length < limit) {
          seen.add(p.id);
          popular.push(p);
        }
      }
    }
  }

  return popular.map((p) => {
    const s = stats.get(p.id);
    return { ...p, avg_rating: s?.avg_rating ?? null, reviewer_count: s?.reviewer_count ?? 0 };
  });
}

/** 위치 기반 추천에서 '별점 있는 매장'을 찾는 반경 (위도 ±0.05° ≈ 5.5km) */
const NEARBY_RATED_DEG = 0.05;
/** 가까운 매장을 찾을 때 넓혀 가는 반경 (≈ 0.5km → 1.5km → 4.5km) */
const NEARBY_STEPS_DEG = [0.005, 0.015, 0.04];

type Center = { lat: number; lng: number };

/** 중심 주변 박스 (경도는 위도에 따라 보정) */
function boxQuery(supabase: SupabaseClient, center: Center, deg: number, columns: string) {
  const lngDeg = deg / Math.cos((center.lat * Math.PI) / 180);
  return supabase
    .from("places")
    .select(columns)
    .gte("lat", center.lat - deg)
    .lte("lat", center.lat + deg)
    .gte("lng", center.lng - lngDeg)
    .lte("lng", center.lng + lngDeg);
}

/**
 * 내 위치 기반 추천 (빠른 별점 기본 목록). 세 종류를 번갈아 섞는다:
 *  ① 근처(≈5km) 공식 평균 별점(3명 이상) 높은 곳
 *  ② 근처 '평가 중' 매장 중 받은 별점이 높은 곳
 *  ③ 가장 가까운 곳 (가봤을 가능성이 큰 곳)
 */
export async function fetchNearbyRecommendations(
  supabase: SupabaseClient,
  center: Center,
  limit = 30
): Promise<PlaceBarItem[]> {
  // 1) 근처 매장에 달린 리뷰 (places 가 80만 행이라 places→reviews 조인은 느림 → 작은 reviews 쪽에서 시작)
  const lngDeg = NEARBY_RATED_DEG / Math.cos((center.lat * Math.PI) / 180);
  const { data: reviewRows, error } = await supabase
    .from("reviews")
    .select(`place_id, user_id, rating, visited_at, created_at, place:places!inner(${PLACE_COLUMNS})`)
    .gte("place.lat", center.lat - NEARBY_RATED_DEG)
    .lte("place.lat", center.lat + NEARBY_RATED_DEG)
    .gte("place.lng", center.lng - lngDeg)
    .lte("place.lng", center.lng + lngDeg)
    .limit(2000)
    .overrideTypes<
      { place_id: string; user_id: string; rating: number; visited_at: string; created_at: string; place: Place }[],
      { merge: false }
    >();
  if (error) throw error;
  const reviewed = new Map<string, Place>();
  // 작성자마다 그 매장 최신 리뷰 1개만 (place_stats 와 같은 규칙: visited_at → created_at 순으로 최신)
  const latest = new Map<string, { rating: number; visited_at: string; created_at: string }>();
  (reviewRows ?? []).forEach((r) => {
    reviewed.set(r.place_id, pickPlace(r.place));
    const key = `${r.place_id}:${r.user_id}`;
    const prev = latest.get(key);
    const newer =
      !prev || (r.visited_at !== prev.visited_at ? r.visited_at > prev.visited_at : r.created_at > prev.created_at);
    if (newer) latest.set(key, r);
  });
  const sums = new Map<string, { sum: number; n: number }>();
  latest.forEach((r, key) => {
    const placeId = key.slice(0, key.indexOf(":"));
    const s = sums.get(placeId) ?? { sum: 0, n: 0 };
    sums.set(placeId, { sum: s.sum + Number(r.rating), n: s.n + 1 });
  });
  // 작성자별 최신 별점의 단순 평균 (place_stats 에 아직 값이 없는 매장용 — reference_rating.sql 실행 전 DB)
  const raw = new Map<string, number>();
  sums.forEach(({ sum, n }, id) => raw.set(id, Math.round((sum / n) * 10) / 10));

  // 2) 공식 별점 (3명 이상)
  const stats = new Map<string, { avg_rating: number | null; reviewer_count: number }>();
  if (reviewed.size > 0) {
    const { data } = await supabase
      .from("place_stats")
      .select("place_id, reviewer_count, avg_rating")
      .in("place_id", [...reviewed.keys()]);
    (data ?? []).forEach((s) => stats.set(s.place_id, { avg_rating: s.avg_rating, reviewer_count: s.reviewer_count }));
  }

  const toItem = (p: Place): PlaceBarItem => {
    const s = stats.get(p.id);
    return {
      ...p,
      avg_rating: s?.avg_rating ?? null,
      reviewer_count: s?.reviewer_count ?? 0,
      distance: distanceMeters(center, p),
      raw_rating: raw.get(p.id) ?? null,
    };
  };
  const reviewedItems = [...reviewed.values()].map(toItem);
  // ① 공식 별점 높은 순 (같으면 가까운 순)
  const official = reviewedItems
    .filter((p) => isOfficial(p))
    .sort((a, b) => Number(b.avg_rating) - Number(a.avg_rating) || a.distance! - b.distance!);
  // ② 공식 별점 전(1~2명) 매장: 참고 별점(없으면 단순 평균) 높은 순
  const early = (p: PlaceBarItem) => (p.avg_rating !== null ? Number(p.avg_rating) : p.raw_rating!);
  const rising = reviewedItems
    .filter((p) => !isOfficial(p) && (p.avg_rating !== null || p.raw_rating !== null))
    .sort((a, b) => early(b) - early(a) || a.distance! - b.distance!);

  // 3) ③ 가장 가까운 매장: 작은 반경부터 넓혀 가며 충분히 모이면 거리순
  let nearRows: Place[] = [];
  for (const deg of NEARBY_STEPS_DEG) {
    const { data } = await boxQuery(supabase, center, deg, PLACE_COLUMNS)
      .limit(200)
      .overrideTypes<Place[], { merge: false }>();
    nearRows = data ?? [];
    if (nearRows.length >= limit) break;
  }
  const nearest = nearRows
    .map(pickPlace)
    .filter((p) => !reviewed.has(p.id))
    .map(toItem)
    .sort((a, b) => a.distance! - b.distance!);

  // ①②③ 을 번갈아 섞기 (어느 한쪽이 떨어지면 남은 쪽으로 채움)
  const lists = [official, rising, nearest];
  const result: PlaceBarItem[] = [];
  const seen = new Set<string>();
  for (let i = 0; result.length < limit && lists.some((l) => i < l.length); i++) {
    for (const list of lists) {
      const p = list[i];
      if (p && !seen.has(p.id) && result.length < limit) {
        seen.add(p.id);
        result.push(p);
      }
    }
  }
  return result;
}

/**
 * 결과를 지도에서 볼 때의 중심: 첫 번째(가장 관련 높은) 매장 주변 5km 안 매장들의 평균 좌표.
 * (전국에 흩어진 결과를 그냥 평균 내면 엉뚱한 바다 한가운데가 될 수 있어서)
 */
export function resultsCenter(items: Place[]) {
  if (items.length === 0) return null;
  const first = items[0];
  const near = items.filter((p) => Math.abs(p.lat - first.lat) < 0.045 && Math.abs(p.lng - first.lng) < 0.057);
  const lat = near.reduce((sum, p) => sum + p.lat, 0) / near.length;
  const lng = near.reduce((sum, p) => sum + p.lng, 0) / near.length;
  return { lat: Number(lat.toFixed(6)), lng: Number(lng.toFixed(6)) };
}

/** 주소 요약: "서울 성동구 성수동2가 273" → "성동구 성수동2가" */
export function shortAddress(p: Pick<Place, "address" | "road_address">) {
  const address = p.address ?? p.road_address;
  if (!address) return "";
  return address.split(/\s+/).slice(1, 3).join(" ");
}
