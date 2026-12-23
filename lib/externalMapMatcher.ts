import {
  addressRegionNames,
  distanceMeters,
  essentialName,
  hasCoords,
  mapSearchQuery,
  placeRegionKeyword,
  stripCompanyMark,
  type Place,
} from "@/lib/places";
import {
  brandAliases,
  brandKey,
  findFranchiseBrands,
  normalizePlaceName,
  stripOperatorPrefix,
  unifyBrandPrefix,
} from "@/lib/searchNormalize";

/**
 * 외부 지도(카카오맵 · 네이버 지도) 매칭 엔진 — 서버(/api/places/external-link)와 브라우저(카카오 지도 SDK)가 함께 쓴다.
 *
 *  1. 상호명 분해 (analyzeName): 공백이 없어도 [운영사][수식어][브랜드][건물·상권][지역·지점]으로 나눈다
 *       "이랜드이츠애슐리퀸즈동아쇼핑 대구점" → 운영사 이랜드이츠 · 브랜드 애슐리퀸즈 · 건물 동아쇼핑 · 지역 대구
 *       "성서맛집적동국수강창역점" → 수식어 성서맛집 · 브랜드 적동국수 · 지점 강창역
 *  2. 검색어 후보 (buildQueryPlan): Tier 1 정제 상호명(+시·군·구) → 2 +행정동·상권 → 3 브랜드+지점·건물·별칭 → 4 브랜드 단독 → 5 원래 이름 변형
 *  3. 같은 가게 판정 (judgeCandidate): 이름 유사도(바이그램 Dice · Levenshtein · Jaro-Winkler · 포함) + 브랜드·지점 일치 + 도로명 주소 + 거리 구간별 기준
 *  4. 파이프라인 (matchExternalPlace): 150m → 300m → 600m → 1200m 로 넓혀 가며 검색, 끝내 없으면 좌표 주변 음식점·카페 전수 비교
 *
 * 화면에 보이는 상호명(places.name)은 바꾸지 않는다. 브랜드 사전·별칭·운영사 목록은 lib/searchNormalize.ts.
 */

export type LinkPlace = Pick<Place, "name" | "road_address" | "address"> & { lat: number | null; lng: number | null };

/** 외부 지도 검색 결과 한 곳 */
export type ExternalCandidate = {
  /** 카카오 매장 id (네이버 공식 API 는 id 를 주지 않아 null) */
  id: string | null;
  name: string;
  roadAddress: string;
  lat: number;
  lng: number;
  /** 음식점·카페로 분류된 곳 */
  isFood: boolean;
};

/* ───────────────────────── 1. 상호명 분해 ───────────────────────── */

/** 띄어쓰기·기호·'앤' 무시한 비교용 글자 ("본죽앤비빔밥" = "본죽&비빔밥") */
export const normalizeName = (s: string) => s.toLowerCase().replace(/앤/g, "").replace(/[^0-9a-z가-힣]/g, "");

/** 비교용: 브랜드 표기 통일(normalizePlaceName) + 별칭을 대표 이름으로 (해저로 → 하이디라오) */
const unified = (s: string) => unifyBrandPrefix(normalizePlaceName(s));

const compactLower = (s: string) => s.toLowerCase().replace(/\s+/g, "");

/** 시·도 줄임 이름 — 붙여 쓴 "대구점" · "서울역점" 판별용 */
const PROVINCES = ["서울", "부산", "대구", "인천", "광주", "대전", "울산", "세종", "경기", "강원", "충북", "충남", "전북", "전남", "경북", "경남", "제주"];

/** 회사 표시와 앞뒤·끝의 한국·코리아를 뺀 이름 ("한국맥도날드㈜" → "맥도날드", "하이디라오대구지점 코리아" → "하이디라오대구지점") */
export function coreName(name: string) {
  const base = stripCompanyMark(name);
  const core = base
    .replace(/^(?:한국|코리아|korea)\s+/i, "")
    .replace(/\s*(?:코리아|korea)$/i, "")
    .replace(/\s+/g, " ")
    .trim();
  return normalizeName(core).length >= 2 ? core : base;
}

/** "법인명㈜매장명"에서 뒤쪽 매장명 ("롯데컬처웍스㈜롯데시네마수원" → "롯데시네마수원"). 그런 모양이 아니면 빈 글자 */
export const nameAfterCompany = (name: string) =>
  name.match(/[^\s](?:㈜|[(（]\s*주\s*[)）]|주식회사)\s*(.{3,})$/)?.[1].trim() ?? "";

/** 주소에서 뽑은 동네 정보 */
export type RegionInfo = {
  /** 시·군·구 ("중구") */
  gu: string;
  /** 읍·면·동 그대로 ("동성로3가") */
  dong: string;
  /** 상권 이름 — 동에서 "3가" 를 뗀 것 ("동성로") */
  area: string;
  /** 상호명 속 지역·지점을 찾을 낱말: 주소의 시·군·구·동 이름, 도로명 앞부분, 상권, 시·도 */
  words: string[];
  /** 그중 시·도·시·군·구 수준의 넓은 지역 이름 (지점명으로는 약하다) */
  wide: string[];
};

export function regionInfo(p: Pick<Place, "address" | "road_address">): RegionInfo {
  const [gu = "", dong = ""] = placeRegionKeyword(p).split(" ");
  const area = dong.replace(/\d+가$/, "");
  const tokens = `${p.address ?? ""} ${p.road_address ?? ""}`.split(/\s+/).filter(Boolean);
  // 도로명 앞부분 ("알파시티2로" → 알파시티, "달구벌대로203길" → 달구벌, "동성로1길" → 동성)
  const roads = tokens.map((t) => t.match(/^([가-힣]{2,}?)\d*(?:대로|로|길)(?:\d+(?:번)?길)?$/)?.[1] ?? "").filter(Boolean);
  // 동성로3가 → 동성로 (상권 이름이 곧 지점명인 경우가 많다)
  const areas = tokens.map((t) => t.match(/^([가-힣]{2,}?)\d+가$/)?.[1] ?? "").filter((t) => t.length >= 2);
  const wideNames = tokens
    .map((t) => t.match(/^([가-힣]{2,}?)(?:특별자치시|특별자치도|특별시|광역시|시|군|구|도)$/)?.[1] ?? "")
    .filter(Boolean);
  const wide = [...new Set([...PROVINCES, ...wideNames])];
  const words = [...new Set([...addressRegionNames({ name: "", ...p }), ...roads, ...areas, area, ...wide])].filter((w) => w.length >= 2);
  return { gu, dong, area, words, wide };
}

/** 상호명을 나눈 결과 */
export type NameParts = {
  original: string;
  /** 떼어 낸 운영사·법인명 ("이랜드이츠") */
  operator: string;
  /** 떼어 낸 앞 수식어 ("성서맛집", "원조") */
  modifier: string;
  /** 운영사·수식어·코리아를 뗀 이름 ("애슐리퀸즈동아쇼핑 대구점") */
  body: string;
  /** 브랜드 ("애슐리퀸즈", "하이디라오", "적동국수") */
  brand: string;
  /** 사전에 있는 프랜차이즈 브랜드, 긴 것부터 */
  dictBrands: string[];
  /** 대표 지점·건물 ("동아쇼핑", "강창역", "알파시티", "대구") — 없으면 빈 글자 */
  branch: string;
  /** 대표 지점 말고 함께 적힌 지역 ("대구") */
  branchExtra: string;
  /** 대표 지점이 시·도·구 같은 넓은 지역 이름뿐인지 ("하이디라오대구지점") */
  branchIsWide: boolean;
  /** 브랜드 뒤에 붙어 있던 글자 전체 ("동아쇼핑대구", "대구동성로") */
  rest: string;
  /** 지도에 흔히 등록되는 모양 ("애슐리퀸즈 동아쇼핑점", "적동국수 강창역점") */
  canonical: string;
  /** 브랜드와 지점을 나눴는지 */
  split: boolean;
};

/** 앞에 붙는 수식어: 띄어 썼으면 모두, 붙여 썼으면 앞 넷만 뗀다 ("할매순대국" 의 할매는 이름의 일부) */
const SPACED_MODIFIER = /^(?:원조|진짜|소문난|유명한|전통|할매|명가)\s+(.{3,})$/;
const GLUED_MODIFIER = /^(?:원조|진짜|소문난|유명한)(.{3,})$/;

/** 음식점 이름 끝에 흔한 말 — 붙여 쓴 역 이름의 경계를 고를 때 브랜드가 이 말로 끝나는 쪽을 고른다 */
const FOOD_TAIL =
  /(?:국수|국밥|치킨|통닭|커피|식당|반점|갈비|곱창|막창|족발|보쌈|피자|버거|김밥|분식|카페|베이커리|떡볶이|냉면|해장국|순대|돈까스|돈가스|초밥|스시|라멘|우동|짬뽕|마라탕|훠궈|샤브|삼겹살|고기|정육|포차|호프|주점|다방|제과|빵|탕|찜|면|집|당)$/;

/** 지점 이름 정리: 끝의 "지점·점·1호점" 을 떼고, 직영·본·전문처럼 지점이 아닌 말은 빈 글자로 */
function cleanBranch(s: string) {
  const b = s.replace(/\s+/g, "").replace(/(?:\d+호)?(?:지점|점)$/, "");
  return /^(?:직영|본|전문|체인|가맹)?$/.test(b) ? "" : b;
}

/**
 * 붙여 쓴 이름에서 브랜드 끝 찾기. 찾으면 [브랜드, 나머지], 못 찾으면 null.
 *  - 사전 브랜드가 맨 앞에 있으면 그 뒤
 *  - 아니면 이름이 '점'으로 끝날 때(또는 띄어 쓴 지점이 따로 있을 때) 주소의 지역·도로·상권 이름, "○○역" 이 끝까지 이어지는 자리
 */
function splitGlued(h: string, dictBrands: string[], region: RegionInfo, hasTail: boolean): [string, string] | null {
  const lower = h.toLowerCase();
  // 긴 표기부터 ("애슐리퀸즈" 를 "애슐리" + "퀸즈" 로 자르지 않게). 이름이 브랜드와 똑같으면 나머지 없음
  const forms = [...new Set(dictBrands.flatMap((b) => [b, ...brandAliases(b)]).map(compactLower))]
    .filter((f) => f.length >= 2)
    .sort((a, b) => b.length - a.length);
  for (const f of forms) {
    if (lower === f) return [h, ""];
    if (lower.startsWith(f)) return [h.slice(0, f.length), h.slice(f.length)];
  }
  const glued = /점$/.test(h);
  if (!glued && !hasTail) return null;
  const core = h.replace(/(?:\d+호)?(?:지점|점)$/, "");
  const cuts: number[] = [];
  for (const w of region.words) {
    const i = core.lastIndexOf(w);
    if (i >= 2 && i + w.length === core.length) cuts.push(i);
  }
  // "○○역" — 역 이름 길이는 2~4자: 브랜드가 음식 이름으로 끝나는 쪽, 없으면 두 글자
  const stations = [2, 3, 4]
    .map((n) => core.length - n - 1)
    .filter((i) => i >= 2 && core.endsWith("역") && /^[가-힣]+$/.test(core.slice(i)));
  const station = stations.find((i) => FOOD_TAIL.test(core.slice(0, i))) ?? stations[0];
  if (station !== undefined) cuts.push(station);
  // 띄어 쓴 지점("직영점")이 따로 있고 앞이 "○○로" 로 끝나면 거리 이름 ("적동국수북성로 직영점")
  if (hasTail && core.length >= 6 && /[가-힣](?:로|길)$/.test(core)) {
    const road = [2, 3].map((n) => core.length - n - 1).find((i) => i >= 2 && FOOD_TAIL.test(core.slice(0, i)));
    if (road !== undefined) cuts.push(road);
  }
  if (!cuts.length) return null;
  const cut = Math.min(...cuts);
  return [h.slice(0, cut), h.slice(cut)];
}

/** 브랜드 뒤 글자를 건물·상권과 넓은 지역으로 나누기 ("동아쇼핑대구" → 동아쇼핑 + 대구, "대구동성로" → 동성로 + 대구) */
function splitRest(rest: string, region: RegionInfo): { primary: string; extra: string } {
  const core = cleanBranch(rest);
  if (!core) return { primary: "", extra: "" };
  const cuts = new Set<number>([0]);
  for (const w of region.words) {
    const i = core.indexOf(w);
    if (i >= 2) cuts.add(i);
    if (i === 0 && w.length < core.length) cuts.add(w.length);
  }
  const marks = [...cuts].sort((a, b) => a - b);
  const parts = marks.map((m, i) => core.slice(m, marks[i + 1])).filter((p) => p.length >= 2);
  if (parts.length <= 1) return { primary: core, extra: "" };
  const isWide = (p: string) => region.wide.includes(p);
  const primary = parts.find((p) => !isWide(p)) ?? parts[0];
  return { primary, extra: parts.filter((p) => p !== primary).join(" ") };
}

export function analyzeName(place: Pick<Place, "name" | "address" | "road_address">): NameParts {
  const original = (place.name ?? "").replace(/\s+/g, " ").trim();
  const region = regionInfo(place);
  const base = coreName(original);
  const afterOp = stripOperatorPrefix(base);
  const operator = afterOp !== base && base.endsWith(afterOp) ? base.slice(0, base.length - afterOp.length).trim() : "";

  // 앞 수식어: "○○맛집" (essentialName 규칙), 원조·진짜 등
  let body = essentialName({ ...place, name: afterOp });
  let modifier = body !== afterOp && afterOp.endsWith(body) ? afterOp.slice(0, afterOp.length - body.length).trim() : "";
  const mod = body.match(SPACED_MODIFIER) ?? body.match(GLUED_MODIFIER);
  if (mod) {
    modifier = `${modifier} ${body.slice(0, body.length - mod[1].length)}`.trim();
    body = mod[1].trim();
  }

  // 띄어 쓴 마지막 "○○점" 은 지점
  const tokens = body.split(" ");
  const hasTail = tokens.length >= 2 && /점$/.test(tokens[tokens.length - 1]);
  const tail = hasTail ? cleanBranch(tokens[tokens.length - 1]) : "";
  const head = hasTail ? tokens.slice(0, -1).join(" ") : body;
  const dictBrands = findFranchiseBrands(head);

  const glued = splitGlued(head.replace(/\s+/g, ""), dictBrands, region, hasTail);
  let brand = head;
  let rest = "";
  if (glued) [brand, rest] = glued;
  const { primary, extra } = splitRest(rest, region);
  const branch = primary || tail;
  const branchExtra = [primary ? tail : "", extra].filter(Boolean).join(" ");
  const restCore = cleanBranch(rest);
  return {
    original,
    operator,
    modifier,
    body,
    brand,
    dictBrands,
    branch,
    branchExtra,
    branchIsWide: branch !== "" && region.wide.includes(branch),
    rest: restCore,
    canonical: branch ? `${brand} ${branch}점` : brand,
    split: branch !== "" || glued !== null,
  };
}

/* ───────────────────────── 2. 검색어 후보 ───────────────────────── */

export type QueryTier = 1 | 2 | 3 | 4 | 5;
export type QueryCandidate = { q: string; tier: QueryTier };

/** 앞에 붙은 지역명·수식어를 뗀 이름 ("대구적동국수" → "적동국수"). 검색어로만 쓴다 */
function prefixlessName(place: LinkPlace) {
  const name = coreName(essentialName(place));
  const prefixes = [...addressRegionNames(place), "원조", "소문난", "유명한", "전통"];
  const prefix = prefixes.filter((p) => name.startsWith(p)).sort((a, b) => b.length - a.length)[0];
  const rest = prefix ? name.slice(prefix.length).trim() : "";
  return rest.length >= 3 && !/^\S{1,3}점$/.test(rest) ? rest : "";
}

/** 첫 어절을 뗀 이름 ("성서명물 적동국수 강창역점" → "적동국수 강창역점"). 지점명만 남으면 빈 글자 */
function withoutFirstWord(place: LinkPlace) {
  const rest = coreName(essentialName(place)).split(" ").slice(1);
  return rest.length === 0 || (rest.length === 1 && /점$/.test(rest[0])) ? "" : rest.join(" ");
}

/**
 * 외부 지도에서 시도할 검색어, 우선순위 순 (같은 글자는 한 번만):
 *  Tier 1 정제 상호명 · +시·군·구 · 브랜드+지점  ("애슐리퀸즈 동아쇼핑점", "애슐리퀸즈 동아쇼핑점 중구")
 *  Tier 2 +행정동·상권                             ("하이디라오 동성로", "적동국수 강창역점 호산동")
 *  Tier 3 브랜드+함께 적힌 지역 · 별칭 · 상위 브랜드  ("하이디라오 대구", "해저로 동성로", "애슐리 동아쇼핑")
 *  Tier 4 브랜드 단독 (반경·거리 기준으로만 판정)     ("애슐리퀸즈", "애슐리퀸즈 중구")
 *  Tier 5 원래 이름 변형 (원래 상호명+동네, 원래 상호명, 운영사만 뗀 이름, 첫 어절 뗀 이름 …)
 */
export function buildQueryPlan(place: LinkPlace): QueryCandidate[] {
  const original = place.name.replace(/\s+/g, " ").trim();
  if (!original) return [];
  const p = analyzeName(place);
  const r = regionInfo(place);
  const strongBranch = p.branch && !p.branchIsWide ? p.branch : "";
  const aliases = brandAliases(p.brand).filter((a) => !/\s/.test(a));
  const parents = p.dictBrands.filter((b) => brandKey(b) !== brandKey(p.brand));
  const lead = coreName(essentialName(place)).replace(/\s/g, "");
  const list: [string, QueryTier][] = [
    [p.split && strongBranch ? p.canonical : "", 1],
    [p.split && p.rest && p.rest !== p.branch ? `${p.brand} ${p.rest}점` : "", 1],
    [p.split && strongBranch && r.gu ? `${p.canonical} ${r.gu}` : "", 1],
    [p.split && strongBranch ? `${p.brand} ${strongBranch}` : "", 1],
    [!p.split ? p.body : "", 1],
    [!p.split && r.gu ? `${p.body} ${r.gu}` : "", 1],
    [p.split && r.area ? `${p.brand} ${r.area}` : "", 2],
    [p.split && strongBranch && r.dong ? `${p.canonical} ${r.dong}` : "", 2],
    [p.split && p.branchIsWide ? `${p.brand} ${p.branch}` : "", 3],
    [p.split && p.branchExtra ? `${p.brand} ${p.branchExtra}` : "", 3],
    ...aliases.flatMap((a): [string, QueryTier][] => [
      [strongBranch ? `${a} ${strongBranch}` : "", 3],
      [r.area ? `${a} ${r.area}` : "", 3],
    ]),
    ...parents.map((b): [string, QueryTier] => [strongBranch ? `${b} ${strongBranch}` : r.area ? `${b} ${r.area}` : "", 3]),
    [p.split ? p.brand : "", 4],
    [p.split && r.gu ? `${p.brand} ${r.gu}` : "", 4],
    ...aliases.map((a): [string, QueryTier] => [p.split ? a : "", 4]),
    ...parents.map((b): [string, QueryTier] => [b, 4]),
    [mapSearchQuery(place), 5],
    [original, 5],
    [essentialName(place), 5],
    [coreName(original), 5],
    [stripOperatorPrefix(coreName(original)), 5],
    [nameAfterCompany(original), 5],
    [prefixlessName(place), 5],
    [withoutFirstWord(place), 5],
    [coreName(essentialName(place)).split(" ")[0], 5],
    // "청궁염소탕조암맛집 장안점" → "청궁염소탕" (맛집 앞 두 글자는 대개 동네 이름)
    [essentialName(place).match(/^(\S{3,})\S{2}맛집/)?.[1] ?? "", 5],
    [lead.length >= 6 ? lead.slice(0, 4) : "", 5],
  ];
  const regionOnly = placeRegionKeyword(place);
  const seen = new Set<string>();
  const out: QueryCandidate[] = [];
  for (const [raw, tier] of list) {
    const q = raw.replace(/\s+/g, " ").trim();
    const key = q.toLowerCase();
    if (!q || seen.has(key) || q === regionOnly) continue;
    if (q !== original && normalizeName(q).length < 2) continue;
    seen.add(key);
    out.push({ q, tier });
  }
  return out;
}

/** 검색어만 (우선순위 순) */
export const searchKeywords = (place: LinkPlace) => buildQueryPlan(place).map((c) => c.q);

/**
 * 네이버 지역 검색용 검색어: 네이버 API 는 좌표로 좁힐 수 없어(전국 5건) 지역 이름이 없는 검색어에는 시·군·구를 붙인다. 최대 8개.
 */
export function naverQueryPlan(place: LinkPlace): string[] {
  const r = regionInfo(place);
  const regional = (q: string) => r.words.some((w) => q.includes(w)) || (r.gu && q.includes(r.gu));
  const out = buildQueryPlan(place).map(({ q }) => (regional(q) || !r.gu ? q : `${q} ${r.gu}`));
  return [...new Set(out)].slice(0, 8);
}

/**
 * 끝내 상세를 못 찾았을 때 검색 링크에 쓸 짧은 검색어 — 원래 긴 공공데이터 이름이 아니라 지도에 등록된 모양으로:
 *  "애슐리퀸즈 동아쇼핑점" · "적동국수 강창역점" · "팔도국밥 알파시티점" · "하이디라오 동성로"(지점이 시·도 이름뿐이면 브랜드 + 상권)
 * 나눌 게 없는 평범한 이름은 원래 규칙(핵심 상호명 + 구 + 동).
 */
export function fallbackSearchQuery(place: LinkPlace): string {
  const p = analyzeName(place);
  const r = regionInfo(place);
  if (p.split && p.branch && !p.branchIsWide) return p.canonical;
  if (p.split && normalizeName(p.brand).length >= 2) return [p.brand, r.area || r.gu].filter(Boolean).join(" ");
  if (p.operator || p.modifier) return [p.body, r.gu].filter(Boolean).join(" ");
  return mapSearchQuery(place);
}

/* ───────────────────────── 3. 같은 가게 판정 ───────────────────────── */

const pairsOf = (s: string) => Array.from({ length: Math.max(0, s.length - 1) }, (_, i) => s.slice(i, i + 2));

/** 두 글자씩 겹치는 비율 (Dice 계수) */
export function bigramDice(x: string, y: string) {
  const a = pairsOf(x);
  const rest = pairsOf(y);
  const total = a.length + rest.length;
  let hit = 0;
  for (const p of a) {
    const i = rest.indexOf(p);
    if (i >= 0) {
      hit++;
      rest.splice(i, 1);
    }
  }
  return total ? (2 * hit) / total : 0;
}

/** 1 − 편집 거리 / 긴 쪽 길이 */
export function levenshteinRatio(x: string, y: string) {
  if (!x.length || !y.length) return 0;
  let prev = Array.from({ length: y.length + 1 }, (_, i) => i);
  for (let i = 1; i <= x.length; i++) {
    const cur = [i];
    for (let j = 1; j <= y.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (x[i - 1] === y[j - 1] ? 0 : 1));
    }
    prev = cur;
  }
  return 1 - prev[y.length] / Math.max(x.length, y.length);
}

/** Jaro-Winkler (앞 글자가 같을수록 높다) */
export function jaroWinkler(x: string, y: string) {
  if (!x.length || !y.length) return 0;
  if (x === y) return 1;
  const range = Math.max(0, Math.floor(Math.max(x.length, y.length) / 2) - 1);
  const xm = new Array<boolean>(x.length).fill(false);
  const ym = new Array<boolean>(y.length).fill(false);
  let matches = 0;
  for (let i = 0; i < x.length; i++) {
    for (let j = Math.max(0, i - range); j < Math.min(y.length, i + range + 1); j++) {
      if (ym[j] || x[i] !== y[j]) continue;
      xm[i] = ym[j] = true;
      matches++;
      break;
    }
  }
  if (!matches) return 0;
  let k = 0;
  let transpositions = 0;
  for (let i = 0; i < x.length; i++) {
    if (!xm[i]) continue;
    while (!ym[k]) k++;
    if (x[i] !== y[k]) transpositions++;
    k++;
  }
  const jaro = (matches / x.length + matches / y.length + (matches - transpositions / 2) / matches) / 3;
  let prefix = 0;
  while (prefix < 4 && x[prefix] === y[prefix]) prefix++;
  return jaro + prefix * 0.1 * (1 - jaro);
}

/**
 * 이름 유사도 0~1 (정규화한 글자끼리): 같음 1 · 한쪽이 다른 쪽에 들어 있음 0.6~0.95(겹친 길이 비율) ·
 * 그 밖에는 Dice 0.5 + Levenshtein 0.25 + Jaro-Winkler 0.25 의 가중 평균 — 셋 중 하나만 높아서는 넘지 않게
 */
export function nameSimilarity(x: string, y: string) {
  if (!x || !y) return 0;
  if (x === y) return 1;
  // 이름이 회사 표시뿐이면("주식회사") 다른 회사 이름에 포함돼도 같은 가게로 보지 않는다
  const onlyMark = /^(?:주식|유한|합자|합명)회사$/;
  if (onlyMark.test(x) || onlyMark.test(y)) return 0;
  const [short, long] = x.length <= y.length ? [x, y] : [y, x];
  const contained = short.length >= 2 && long.includes(short) ? 0.6 + 0.35 * (short.length / long.length) : 0;
  const fuzzy = 0.5 * bigramDice(x, y) + 0.25 * levenshteinRatio(x, y) + 0.25 * jaroWinkler(x, y);
  return Math.max(contained, fuzzy);
}

const ROAD = /([0-9A-Za-z가-힣·.]+(?:로|길))\s*(?:지하\s*)?(\d+(?:-\d+)?)/;
/** 도로명 + 건물 번호 ("경기 수원시 … 효원로292번길 33-4 1층" → "효원로292번길33-4") */
export const roadKey = (s: string | null) => {
  const m = (s ?? "").match(ROAD);
  return m ? m[1] + m[2] : null;
};
/** 층·호수를 뗀 도로명 주소 (네이버는 층·호수가 붙으면 못 찾는 경우가 있다) */
export const roadBase = (s: string) => {
  const m = s.match(ROAD);
  return m ? s.slice(0, m.index! + m[0].length).trim() : s.trim();
};

/** 가게 이름이 들어가지만 가게가 아닌 부속 시설 ("롯데ATM 롯데시네마 율하", "○○식당 주차장") */
const FACILITY = /ATM|주차장|충전소|정류장|화장실/i;

/**
 * 같은 건물에 입점한 다른 가게인지: 후보의 첫 단어가 우리 상호명과 한 군데도 겹치지 않음
 * ("롯데시네마율하" 를 찾는데 "폰스타일 롯데시네마 율하점"). "카페 ○○", "원조 ○○" 처럼 흔히 붙는 말은 건너뛴다
 */
function isTenantOf(ours: string, candidate: string) {
  const words = coreName(candidate).split(" ").filter((w) => !/^(?:카페|원조|더|the|cafe)$/i.test(w));
  // 브랜드 별칭은 대표 이름으로 ("해저로 동성로점" 의 해저로 = 하이디라오)
  const first = unified(words[0] ?? "");
  if (words.length < 2 || first.length < 2) return false;
  const mine = unified(ours);
  return !pairsOf(first).some((p) => mine.includes(p));
}

const sharesBigram = (a: string, b: string) => a.includes(b) || b.includes(a) || pairsOf(a).some((p) => b.includes(p));

/** 판정에 쓸 우리 매장 정보 (후보마다 다시 계산하지 않게 한 번만) */
export type MatchContext = {
  place: LinkPlace;
  parts: NameParts;
  region: RegionInfo;
  /** 비교할 우리 이름들 (정규화) */
  variants: string[];
  /** 브랜드 대표 글자 (정규화·별칭 통일, 3자 이상일 때만 브랜드로 판정) */
  brandKeys: string[];
  /** 사전 브랜드 — 있으면 이 글자가 없는 후보는 다른 가게 */
  dictKeys: string[];
  /** 지점·건물 글자들 (정규화) */
  branchKeys: string[];
  roadKey: string | null;
};

export function matchContext(place: LinkPlace): MatchContext {
  const parts = analyzeName(place);
  const region = regionInfo(place);
  const forms = [
    parts.original,
    essentialName(place),
    coreName(parts.original),
    parts.body,
    parts.canonical,
    parts.rest ? `${parts.brand}${parts.rest}점` : "",
    nameAfterCompany(parts.original),
  ];
  const variants = [...new Set(forms.map(unified).filter((v) => v.length >= 2))];
  const brandKeys = [...new Set([parts.brand, ...parts.dictBrands].map(unified))].filter((b) => b.length >= 3);
  const dictKeys = [...new Set(parts.dictBrands.flatMap((b) => [b, ...brandAliases(b)]).map(unified))].filter(Boolean);
  const branchKeys = [parts.branch, parts.rest, ...parts.branchExtra.split(" ")]
    .map(normalizePlaceName)
    .filter((b) => b.length >= 2);
  return { place, parts, region, variants, brandKeys, dictKeys, branchKeys: [...new Set(branchKeys)], roadKey: roadKey(place.road_address) };
}

/** 후보 한 곳을 판정한 결과 */
export type Judgement = {
  candidate: ExternalCandidate;
  /** 이름 유사도 0~1 */
  similarity: number;
  /** 우리 매장과의 거리(m). 우리 좌표가 없으면 null */
  distance: number | null;
  /** 같은 가게로 볼 근거 */
  rule: "same-road" | "same-spot-brand" | "near-name" | "brand-branch" | "strong-name" | "exact-branch-far";
  /** 여럿일 때 고르는 점수 (높을수록) */
  score: number;
};

/** 반경 구간 (m) */
export const RADII = [150, 300, 600, 1200] as const;
const SAME_SPOT_M = 60;

/**
 * 후보가 같은 가게인지. 아니면 null.
 *  - 도로명+건물 번호가 같으면 1.2km 안·유사도 0.4 이상
 *  - 60m 안: 같은 브랜드(지점명 표기 차이 허용)
 *  - 150m 안: 유사도 0.6 이상
 *  - 300m 안: 같은 브랜드 + 우리 지점·건물명이 후보에 있음, 또는 유사도 0.85 이상
 *  - 600m 안: 같은 브랜드 + 지점·건물·상권 이름이 후보에 있고 유사도 0.6 이상
 *  - 1.2km 안: 같은 브랜드 + 지점명까지 똑같고 유사도 0.75 이상 (상가·쇼핑몰 좌표 오차)
 * 모든 구간 공통: 지점명이 서로 겹치지 않는 옆 지점, 부속 시설, 같은 건물의 다른 가게, (사전 브랜드면) 그 브랜드가 없는 곳은 제외.
 * 우리 좌표가 없으면 거리를 알 수 없어 도로명 주소가 같은 곳만 인정한다.
 */
export function judgeCandidate(ctx: MatchContext, c: ExternalCandidate): Judgement | null {
  const { parts } = ctx;
  if (FACILITY.test(c.name) && !FACILITY.test(parts.original)) return null;
  if (isTenantOf(parts.body, c.name) && isTenantOf(parts.original, c.name)) return null;
  const cn = unified(c.name);
  const cVariants = [...new Set([c.name, essentialName({ name: c.name, address: null, road_address: c.roadAddress }), coreName(c.name), nameAfterCompany(c.name)].map(unified))].filter(
    (v) => v.length >= 2,
  );
  if (ctx.dictKeys.length && !ctx.dictKeys.some((b) => cVariants.some((v) => v.includes(b)))) return null;

  const located = hasCoords(ctx.place) && Number.isFinite(c.lat) && Number.isFinite(c.lng);
  const distance = located ? distanceMeters(ctx.place as { lat: number; lng: number }, c) : null;
  const d = distance ?? Infinity;
  const sameRoad = ctx.roadKey !== null && ctx.roadKey === roadKey(c.roadAddress);

  let similarity = 0;
  for (const a of ctx.variants) for (const b of cVariants) similarity = Math.max(similarity, nameSimilarity(a, b));

  const brand = ctx.brandKeys.some((b) => cVariants.some((v) => v.startsWith(b)));
  // 후보의 지점 ("하이디라오 대구동성로점" → 대구동성로)
  const cParts = analyzeName({ name: c.name, address: null, road_address: c.roadAddress });
  const cBranch = normalizePlaceName(cParts.branch);
  const cBranchKeys = [cBranch, normalizePlaceName(cParts.rest)].filter((b) => b.length >= 2);
  // 우리 주소의 동네 이름이 후보 지점명이면 표기만 다른 같은 지점일 수 있다 ("알파시티점" ↔ "시지점")
  const localWords = ctx.region.words.filter((w) => !ctx.region.wide.includes(w)).map(normalizePlaceName);
  const cBranchIsLocal = cBranchKeys.some((b) => localWords.some((w) => b.includes(w) || w.includes(b)));
  // 시·도 같은 넓은 지역 이름("대구")은 어느 지점과도 어긋나지 않는다
  const oursStrong = ctx.branchKeys.filter((b) => !ctx.region.wide.includes(b));
  const conflict =
    !parts.branchIsWide &&
    oursStrong.length > 0 &&
    cBranchKeys.length > 0 &&
    !cBranchIsLocal &&
    !oursStrong.some((o) => cBranchKeys.some((b) => sharesBigram(o, b)));
  if (conflict) similarity = Math.min(similarity, 0.5);
  const branchHit =
    ctx.branchKeys.some((b) => cn.includes(b)) ||
    cBranchKeys.some((b) => ctx.variants.some((v) => v.includes(b))) ||
    (parts.branchIsWide && [ctx.region.area, ctx.region.dong].some((w) => w.length >= 2 && cn.includes(normalizePlaceName(w))));
  const exactBranch = cBranchKeys.some((b) => ctx.branchKeys.includes(b)) || ctx.variants.includes(cn);

  let rule: Judgement["rule"] | null = null;
  if (sameRoad && similarity >= 0.4 && (distance === null || d <= RADII[3])) rule = "same-road";
  else if (distance === null) rule = null;
  else if (d <= SAME_SPOT_M && brand && !conflict) rule = "same-spot-brand";
  else if (d <= RADII[0] && similarity >= 0.6 && !conflict) rule = "near-name";
  else if (d <= RADII[1] && brand && branchHit && !conflict) rule = "brand-branch";
  else if (d <= RADII[1] && similarity >= 0.85 && !conflict) rule = "strong-name";
  // 600m: 같은 브랜드 + 지점·상권 이름까지 들어 있고 이름도 꽤 비슷할 때 (번화가·상가 좌표 오차)
  else if (d <= RADII[2] && brand && branchHit && similarity >= 0.6 && !conflict) rule = "brand-branch";
  else if (d <= RADII[3] && brand && exactBranch && similarity >= 0.75 && !conflict) rule = "exact-branch-far";
  if (!rule) return null;
  if (rule === "same-spot-brand") similarity = Math.max(similarity, 0.7);
  if (rule === "brand-branch") similarity = Math.max(similarity, 0.75);

  const near = distance === null ? 0 : 0.3 * (1 - Math.exp(-distance / 250));
  const score =
    similarity + (sameRoad ? 0.5 : 0) + (c.isFood ? 0.15 : 0) + (brand ? 0.1 : 0) + (branchHit ? 0.15 : 0) - near;
  return { candidate: c, similarity, distance, rule, score };
}

/** 같은 가게로 볼 수 있는 후보들, 점수 높은 순 */
export function rankCandidates(place: LinkPlace | MatchContext, candidates: ExternalCandidate[]): Judgement[] {
  const ctx = "parts" in place ? place : matchContext(place);
  const seen = new Set<string>();
  const out: Judgement[] = [];
  for (const c of candidates) {
    const key = c.id ?? `${c.name}|${c.lat}|${c.lng}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const j = judgeCandidate(ctx, c);
    if (j) out.push(j);
  }
  return out.sort((a, b) => b.score - a.score);
}

/** 후보 중 같은 가게 한 곳 (없으면 null) */
export const pickSamePlace = (place: LinkPlace, candidates: ExternalCandidate[]) =>
  rankCandidates(place, candidates)[0]?.candidate ?? null;

/* ───────────────────────── 4. 파이프라인 ───────────────────────── */

/** 외부 지도 검색 한 번: 검색어 + 반경(m) → 후보. 네이버처럼 반경을 못 쓰는 곳은 무시한다 */
export type SearchFn = (keyword: string, radius: number) => Promise<ExternalCandidate[]>;
/** 좌표 주변 음식점·카페 전체 (거리순) */
export type NearbyFn = (radius: number) => Promise<ExternalCandidate[]>;

/** 어떤 단계에서 찾았는지·왜 못 찾았는지 (응답 meta · 디버그용) */
export type MatchMeta = {
  /** "keyword@150m:tier1" · "nearby-scan@300m" · null(못 찾음) */
  matchedBy: string | null;
  /** 찾은 검색어 */
  query: string | null;
  /** 0~1 — 이름 유사도 × 거리 */
  confidence: number;
  rule: Judgement["rule"] | null;
  distanceM: number | null;
  /** 실행한 검색 수 (주변 전수 조회 포함) */
  candidatesTried: number;
  /** 모은 후보 수 */
  candidatesSeen: number;
  /** 못 찾은 이유: no-coords · no-candidates · below-threshold · api-error · budget-exceeded · not-configured */
  fallbackReason: string | null;
};
export type MatchResult = { match: ExternalCandidate | null; meta: MatchMeta };

export type MatchOptions = {
  search: SearchFn;
  nearby?: NearbyFn | null;
  /** kakao: 반경을 넓혀 가며 · naver: 지역을 붙인 검색어로 한 번씩 */
  mode?: "kakao" | "naver";
  /** 전체 제한 시간 (기본 6초) */
  budgetMs?: number;
  /** 동시에 보내는 검색 수 (기본 3) */
  concurrency?: number;
  /** 이 이상이면 더 찾지 않고 확정 (기본 0.85) */
  sureSimilarity?: number;
};

const confidenceOf = (j: Judgement) =>
  Math.round(Math.min(1, j.similarity * (j.distance === null ? 0.9 : Math.exp(-j.distance / 1500))) * 100) / 100;

/**
 * 검색어 후보를 우선순위대로(동시 3개씩) 검색해 같은 가게 찾기.
 *  kakao: 모든 검색어 150m → 상위 3개 300m → 상위 2개 600m → 정제 상호명·브랜드 1200m → 좌표 주변 음식점·카페 전수 비교(300m → 800m)
 *  naver: 지역을 붙인 검색어 최대 8개 (API 가 좌표 반경을 지원하지 않는다)
 * 검색이 실패해도 멈추지 않고 다음 검색어로 넘어간다. 아주 비슷한 곳이 나오면 바로 멈춘다.
 */
export async function matchExternalPlace(place: LinkPlace, options: MatchOptions): Promise<MatchResult> {
  const { search, nearby, mode = "kakao", budgetMs = 6000, concurrency = 3, sureSimilarity = 0.85 } = options;
  const ctx = matchContext(place);
  const deadline = Date.now() + budgetMs;
  const pool: ExternalCandidate[] = [];
  let tried = 0;
  let errors = 0;
  type Best = { j: Judgement; by: string; query: string | null };
  // 선언 때 null 로 좁혀지지 않게 (반복문 안에서 바뀐다)
  let best = null as Best | null;

  const plan = buildQueryPlan(place);
  const primary = plan.filter((c) => c.tier <= 4).map((c) => c.q);
  const wide = [...primary, ...plan.map((c) => c.q)].filter((q, i, a) => a.indexOf(q) === i);
  const steps: { q: string; radius: number; tier: QueryTier | 0 }[] =
    mode === "naver"
      ? naverQueryPlan(place).map((q) => ({ q, radius: 0, tier: 0 as const }))
      : [
          ...plan.map((c) => ({ q: c.q, radius: RADII[0], tier: c.tier })),
          ...wide.slice(0, 3).map((q) => ({ q, radius: RADII[1], tier: 0 as const })),
          ...wide.slice(0, 2).map((q) => ({ q, radius: RADII[2], tier: 0 as const })),
          ...wide.slice(0, 1).map((q) => ({ q, radius: RADII[3], tier: 0 as const })),
        ];

  const done = (fallbackReason: string | null): MatchResult => ({
    match: best?.j.candidate ?? null,
    meta: {
      matchedBy: best?.by ?? null,
      query: best?.query ?? null,
      confidence: best ? confidenceOf(best.j) : 0,
      rule: best?.j.rule ?? null,
      distanceM: best?.j.distance == null ? null : Math.round(best.j.distance),
      candidatesTried: tried,
      candidatesSeen: pool.length,
      fallbackReason: best ? null : fallbackReason,
    },
  });

  for (let i = 0; i < steps.length; ) {
    if (Date.now() > deadline) return done("budget-exceeded");
    // 반경이 바뀌는 곳에서 끊어 같은 반경끼리만 함께 보낸다 (좁은 반경에서 찾으면 넓히지 않게)
    const radius = steps[i].radius;
    const batch: typeof steps = [];
    while (i < steps.length && steps[i].radius === radius && batch.length < concurrency) batch.push(steps[i++]);
    if (best && radius > RADII[0]) break;
    const results = await Promise.all(
      batch.map((s) =>
        search(s.q, s.radius).then(
          (r) => r,
          () => {
            errors++;
            return [] as ExternalCandidate[];
          },
        ),
      ),
    );
    tried += batch.length;
    for (let k = 0; k < batch.length; k++) {
      const s = batch[k];
      pool.push(...results[k]);
      const top = rankCandidates(ctx, results[k])[0];
      const label = mode === "naver" ? "keyword:naver" : `keyword@${s.radius}m${s.tier ? `:tier${s.tier}` : ""}`;
      if (top && (!best || top.score > best.j.score)) best = { j: top, by: label, query: s.q };
    }
    // 여러 검색어에서 모인 후보를 함께 다시 비교 (한 검색어로는 애매해도 합치면 가려지는 경우)
    const overall = rankCandidates(ctx, pool)[0];
    if (overall && best && overall.candidate !== best.j.candidate && overall.score > best.j.score) best = { ...best, j: overall };
    if (best && best.j.similarity >= sureSimilarity) return done(null);
  }
  if (best) return done(null);
  if (errors > 0 && errors === tried) return done("api-error");

  if (mode === "kakao" && nearby && hasCoords(place)) {
    for (const radius of [300, 800]) {
      if (Date.now() > deadline + 2000) return done("budget-exceeded");
      const list = await nearby(radius).catch(() => {
        errors++;
        return [] as ExternalCandidate[];
      });
      tried++;
      pool.push(...list);
      const top = rankCandidates(ctx, list)[0];
      if (top) {
        best = { j: top, by: `nearby-scan@${radius}m`, query: null };
        return done(null);
      }
    }
  }
  if (!hasCoords(place) && pool.length === 0) return done("no-coords");
  return done(pool.length === 0 ? (errors ? "api-error" : "no-candidates") : "below-threshold");
}
