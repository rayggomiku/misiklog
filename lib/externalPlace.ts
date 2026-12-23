import {
  addressRegionNames,
  distanceMeters,
  essentialName,
  hasCoords,
  kakaoMapAppUrl,
  kakaoMapUrl,
  mapSearchQuery,
  naverMapAppUrl,
  naverMapUrl,
  placeRegionKeyword,
  stripCompanyMark,
  type Place,
} from "@/lib/places";
import { findFranchiseBrands, normalizePlaceName, stripOperatorPrefix } from "@/lib/searchNormalize";

/**
 * 우리 매장 ↔ 카카오맵·네이버 지도에 등록된 매장 짝 찾기 + 상세 화면 링크 만들기.
 * 서버(/api/places/external-link)와 브라우저(카카오 지도 SDK 검색)가 함께 쓴다.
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

export type MapLink = { appUrl: string | null; webUrl: string };
export type ExternalLinks = {
  kakao: MapLink;
  naver: MapLink;
  /** 같은 가게를 찾아 상세로 바로 가는 링크인지 (false = 상호명 + 동네 검색 링크) */
  matched: { kakao: boolean; naver: boolean };
  /** 서버가 카카오 검색을 끝까지 해 봤는지 (true 면 브라우저에서 같은 검색을 되풀이하지 않는다) */
  kakaoSearched?: boolean;
};

/** 매장 좌표에서 이 거리(m) 안을 먼저 찾는다 */
export const MATCH_RADIUS_M = 150;
/** 못 찾으면 한 번 더 넓혀 본다 — 좌표가 어긋난 매장용이라 도로명 주소까지 같은 곳만 인정 */
const WIDE_RADIUS_M = 300;

/** 비교용 이름: 띄어쓰기·기호·'앤' 무시 ("본죽앤비빔밥" = "본죽&비빔밥") */
const normalizeName = (s: string) => s.toLowerCase().replace(/앤/g, "").replace(/[^0-9a-z가-힣]/g, "");

/** 회사 표시와 앞뒤의 한국·코리아를 뺀 이름 ("한국맥도날드㈜" → "맥도날드", "하이디라오 코리아" → "하이디라오"). 너무 짧아지면 그대로 */
function coreName(name: string) {
  const base = stripCompanyMark(name);
  const core = base.replace(/^(?:한국|코리아|korea)\s*/i, "").replace(/\s*(?:코리아|korea)$/i, "").trim();
  return normalizeName(core).length >= 2 ? core : base;
}

/**
 * 지점·지역명을 뗀 이름: 주소에 나오는 지역 이름부터 뒤를 자르고, 마지막 "○○점"도 뗀다
 * ("남다른썬치킨초전 1호점" + 진주시 초전동 → "남다른썬치킨"). 검색어로만 쓰고 같은 가게 판정에는 쓰지 않는다.
 */
function branchlessName(place: LinkPlace, name = coreName(essentialName(place))) {
  const cuts = addressRegionNames(place).map((r) => name.indexOf(r)).filter((i) => i >= 2);
  // 붙여 쓴 끝의 "대구점" · "서울역점" 같은 시·도 지점명 (주소에 "대구광역시" 없이 "대구" 로만 적혀 있어도)
  const province = name.search(/(?:서울|부산|대구|인천|광주|대전|울산|세종|경기|강원|충북|충남|전북|전남|경북|경남|제주)역?점$/);
  if (province >= 2) cuts.push(province);
  const cut = cuts.length ? name.slice(0, Math.min(...cuts)) : name.replace(/\s+\S*점$/, "");
  return cut.trim();
}

const compactLower = (s: string) => s.toLowerCase().replace(/\s+/g, "");

/** 붙여 쓴 긴 상호명을 나눈 결과 ("이랜드이츠애슐리퀸즈동아쇼핑대구점") */
type RefinedName = {
  /** 운영사·법인명을 뗀 이름 ("애슐리퀸즈동아쇼핑대구점") */
  stripped: string;
  /** + 뒤쪽 지역·지점을 뗀 이름 ("애슐리퀸즈동아쇼핑") */
  trimmed: string;
  /** 사전에 있는 프랜차이즈 브랜드, 긴 것부터 (["애슐리퀸즈", "애슐리"]) */
  brands: string[];
  /** 대표 브랜드 — 사전에 없으면 trimmed */
  brand: string;
  /** 브랜드 뒤 건물·상권 이름 ("동아쇼핑"), 없으면 빈 글자 */
  building: string;
  /** 뗀 지점 이름 ("대구", "강남역"), 없으면 빈 글자 */
  branch: string;
};

function refineName(place: LinkPlace): RefinedName {
  const stripped = stripOperatorPrefix(coreName(essentialName(place)));
  let trimmed = branchlessName(place, stripped);
  if (normalizeName(trimmed).length < 2) trimmed = stripped;
  const brands = findFranchiseBrands(stripped);
  const brand = brands[0] ?? trimmed;
  const t = compactLower(trimmed);
  const b = compactLower(brand);
  const building = brands[0] && t.startsWith(b) ? t.slice(b.length).replace(/점$/, "") : "";
  const branch = compactLower(stripped).slice(t.length).replace(/점$/, "");
  return {
    stripped,
    trimmed,
    brands,
    brand,
    building: normalizeName(building).length >= 2 ? building : "",
    branch: normalizeName(branch).length >= 2 ? branch : "",
  };
}

/** "법인명㈜매장명"에서 뒤쪽 매장명 ("롯데컬처웍스㈜롯데시네마수원" → "롯데시네마수원"). 그런 모양이 아니면 빈 글자 */
const nameAfterCompany = (name: string) => name.match(/[^\s](?:㈜|[(（]\s*주\s*[)）]|주식회사)\s*(.{3,})$/)?.[1].trim() ?? "";

/** 앞에 붙은 지역명·수식어를 뗀 이름 ("대구적동국수" → "적동국수", "원조마포갈비" → "마포갈비"). 검색어로만 쓴다 */
function prefixlessName(place: LinkPlace) {
  const name = coreName(essentialName(place));
  const prefixes = [...addressRegionNames(place), "원조", "소문난", "유명한", "전통"];
  const prefix = prefixes.filter((p) => name.startsWith(p)).sort((a, b) => b.length - a.length)[0];
  const rest = prefix ? name.slice(prefix.length).trim() : "";
  return rest.length >= 3 && !/^\S{1,3}점$/.test(rest) ? rest : "";
}

/** 첫 어절을 뗀 이름 ("성서명물 적동국수 강창역점" → "적동국수 강창역점"). 지점명만 남으면 빈 글자 */
function withoutFirstWord(place: LinkPlace) {
  const rest = essentialName(place).split(" ").slice(1);
  return rest.length === 0 || (rest.length === 1 && /점$/.test(rest[0])) ? "" : rest.join(" ");
}

/** 운영사를 떼거나 지점·브랜드를 나눌 수 있는 이름인지 (그냥 가게 이름이면 false) */
const isSplittable = (place: LinkPlace, r: RefinedName) =>
  r.brands.length > 0 || normalizeName(r.trimmed) !== normalizeName(coreName(essentialName(place)));

/**
 * 프랜차이즈 지점 검색어 — 붙여 쓴 긴 이름, 외부 지도의 지점명이 우리와 다를 때("강남역점" ↔ "강남R점")를 위해:
 * 운영사 뗀 이름 → 지역·지점 뗀 이름 → 브랜드 + 건물·역·동·지점·구 → 브랜드 단독 → (상위 브랜드 "애슐리" 도 건물·동과 함께).
 * 브랜드 표기가 여럿이면(써브웨이/서브웨이, 비비큐/BBQ) 통일한 영문 표기로도 한 번 더. 나눌 수 없는 이름이면 빈 배열.
 */
function franchiseKeywords(place: LinkPlace): string[] {
  const r = refineName(place);
  if (!isSplittable(place, r) || normalizeName(r.brand).length < 2) return [];
  const station = r.branch.match(/(\S{2,}역)/)?.[1] ?? "";
  const [gu = "", dong = ""] = placeRegionKeyword(place).split(" ");
  const unified = normalizePlaceName(r.brand);
  const mains = [r.brand, /^[a-z0-9]{2,}$/.test(unified) ? unified.toUpperCase() : ""].filter(Boolean);
  const keywords = mains.flatMap((b) => [
    r.building && `${b} ${r.building}`,
    r.building && `${b} ${r.building}점`,
    station && `${b} ${station}`,
    dong && `${b} ${dong}`,
    r.branch && `${b} ${r.branch}`,
    gu && `${b} ${gu}`,
    b,
  ]);
  const parents = r.brands.slice(1).flatMap((b) => [r.building && `${b} ${r.building}`, dong && `${b} ${dong}`, b]);
  return [r.stripped, r.trimmed, ...keywords, ...parents].filter((k): k is string => !!k);
}

/** 300m 재검색에 쓸 검색어 3개: 브랜드+건물 → 브랜드 → 핵심 상호명 */
function wideKeywords(place: LinkPlace): string[] {
  const r = refineName(place);
  const split = isSplittable(place, r);
  const list = [
    split && r.building ? `${r.brand} ${r.building}` : "",
    split ? r.brand : "",
    essentialName(place),
    place.name.trim(),
  ];
  return [...new Set(list.filter((k) => normalizeName(k).length >= 2))].slice(0, 3);
}

/**
 * 끝내 상세를 못 찾았을 때 검색 링크에 쓸 짧은 검색어 ("애슐리퀸즈 동아쇼핑점" · "애슐리퀸즈 덕산동").
 * 운영사가 붙었거나 브랜드 뒤에 건물명이 붙은 긴 이름일 때만 — 그 밖에는 null (원래 상호명 + 동네 검색)
 */
export function shortSearchQuery(place: LinkPlace): string | null {
  const r = refineName(place);
  const glued = r.stripped !== coreName(essentialName(place)) || r.building !== "";
  if (!glued || normalizeName(r.brand).length < 2) return null;
  if (r.building) return `${r.brand} ${r.building}점`;
  const [gu = "", dong = ""] = placeRegionKeyword(place).split(" ");
  return [r.brand, dong || gu].filter(Boolean).join(" ");
}

/**
 * 외부 지도에서 차례로 시도할 검색어 (중복 제거):
 * 핵심명+동네 → 핵심명(○○맛집·㈜ 뗌) → 원래 상호명 → 한국·코리아 뗀 이름 → 프랜차이즈 브랜드+역·동·지점·구 → ㈜ 뒤 매장명 → 지역명·수식어 뗀 이름 → 첫 어절 뗀 이름 → 지점 뗀 이름 → 첫 단어 → 맛집 앞 이름 → 앞 네 글자
 */
export function searchKeywords(place: LinkPlace): string[] {
  const name = place.name.replace(/\s+/g, " ").trim();
  if (!name) return [];
  const essential = essentialName(place);
  const core = coreName(essential);
  const lead = core.replace(/\s/g, "");
  const region = placeRegionKeyword(place);
  const variants = [
    mapSearchQuery(place),
    essential,
    name,
    core,
    ...franchiseKeywords(place),
    nameAfterCompany(name),
    prefixlessName(place),
    withoutFirstWord(place),
    branchlessName(place),
    core.split(" ")[0],
    // "청궁염소탕조암맛집 장안점" → "청궁염소탕" (맛집 앞 두 글자는 대개 동네 이름)
    essential.match(/^(\S{3,})\S{2}맛집/)?.[1] ?? "",
    lead.length >= 6 ? lead.slice(0, 4) : "",
  ];
  return [...new Set(variants)].filter((k) => k === name || (normalizeName(k).length >= 2 && k !== region));
}

/** 이름 비슷한 정도 0~1: 같음 1 · 한쪽이 포함 0.9 · 그 외 두 글자씩 겹치는 비율 */
function nameSimilarity(a: string, b: string) {
  const x = normalizeName(a);
  const y = normalizeName(b);
  if (!x || !y) return 0;
  if (x === y) return 1;
  // 이름이 회사 표시뿐이면("주식회사") 다른 회사 이름에 포함돼도 같은 가게로 보지 않는다
  const onlyMark = /^(?:주식|유한|합자|합명)회사$/;
  if (onlyMark.test(x) || onlyMark.test(y)) return 0;
  if (Math.min(x.length, y.length) >= 2 && (x.includes(y) || y.includes(x))) return 0.9;
  const pairs = (s: string) => Array.from({ length: Math.max(0, s.length - 1) }, (_, i) => s.slice(i, i + 2));
  const rest = pairs(y);
  const total = pairs(x).length + rest.length;
  let hit = 0;
  for (const p of pairs(x)) {
    const i = rest.indexOf(p);
    if (i >= 0) {
      hit++;
      rest.splice(i, 1);
    }
  }
  return total ? (2 * hit) / total : 0;
}

const ROAD = /([0-9A-Za-z가-힣·.]+(?:로|길))\s*(?:지하\s*)?(\d+(?:-\d+)?)/;
/** 도로명 + 건물 번호 ("경기 수원시 … 효원로292번길 33-4 1층" → "효원로292번길33-4") */
const roadKey = (s: string | null) => {
  const m = (s ?? "").match(ROAD);
  return m ? m[1] + m[2] : null;
};
/** 층·호수를 뗀 도로명 주소 (네이버는 층·호수가 붙으면 못 찾는 경우가 있다) */
const roadBase = (s: string) => {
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
  const first = normalizeName(words[0] ?? "");
  if (words.length < 2 || first.length < 2) return false;
  const mine = normalizeName(ours);
  return !Array.from({ length: first.length - 1 }, (_, i) => first.slice(i, i + 2)).some((p) => mine.includes(p));
}

/** 이름 끝 지점명 ("스타벅스 강창역점" → "강창역"). 띄어 쓰지 않았거나 본점·직영점이면 빈 글자 */
const branchOf = (name: string) => name.match(/\s(\S{2,})점$/)?.[1].replace(/^직영$|^전문$/, "") ?? "";

/** 주소가 다른데 지점명도 서로 겹치지 않으면 같은 브랜드의 옆 지점 */
function isOtherBranch(ours: string, candidate: string) {
  const branch = normalizeName(branchOf(candidate));
  if (branch.length < 2 || !/점$/.test(ours)) return false;
  const mine = normalizeName(ours);
  return !Array.from({ length: branch.length - 1 }, (_, i) => branch.slice(i, i + 2)).some((p) => mine.includes(p));
}

/** 핵심 상호명(○○맛집 뗌)끼리, 그리고 한국·㈜ 등을 뺀 이름끼리 비교해 더 비슷한 쪽. 정리한 이름이 짧으면(예: 한국횟집 → 횟집) 다른 가게와 헷갈려 쓰지 않는다 */
function placeSimilarity(place: LinkPlace, b: string) {
  const a = essentialName(place);
  // "법인명㈜매장명"이면 매장명끼리 비교
  const raw = nameSimilarity(nameAfterCompany(a) || a, nameAfterCompany(b) || b);
  const [x, y] = [coreName(a), coreName(b)];
  const core = Math.min(normalizeName(x).length, normalizeName(y).length) >= 4 ? Math.max(raw, nameSimilarity(x, y)) : raw;
  // 브랜드 표기를 통일해서도 비교 (써브웨이 = 서브웨이, 비비큐 = BBQ, 한국맥도날드 = 맥도날드 — lib/searchNormalize.ts)
  const [nx, ny] = [normalizePlaceName(a), normalizePlaceName(b)];
  const unified = Math.min(nx.length, ny.length) >= 3 ? Math.max(core, nameSimilarity(nx, ny)) : core;
  // 붙어 있던 운영사명을 떼고도 비교 ("이랜드이츠애슐리퀸즈동아쇼핑대구점" ↔ "애슐리퀸즈 동아쇼핑점")
  const s = stripOperatorPrefix(x);
  return s !== x && normalizeName(s).length >= 3 ? Math.max(unified, nameSimilarity(normalizePlaceName(s), ny)) : unified;
}

/** 지점명이 달라도 같은 가게로 볼 만큼 가까운 거리(m) — 같은 브랜드 두 지점이 이 안에 붙어 있는 일은 드물다 */
const SAME_SPOT_M = 60;

/** 우리 브랜드(사전에 있으면 그 브랜드들, 없으면 지점 뗀 이름) — 정규화한 글자 */
const brandKeys = (r: RefinedName) =>
  (r.brands.length ? r.brands : [r.brand]).map(normalizePlaceName).filter((b) => b.length >= 2);

/** 후보 이름이 우리 브랜드로 시작하는지 ("스타벅스 강남역점" ↔ "스타벅스 강남R점") */
function sameBrand(r: RefinedName, candidate: string) {
  const n = normalizePlaceName(candidate);
  // 두 글자 브랜드는 일반 낱말("국수" → "국수나무")과 헷갈려 쓰지 않는다
  return brandKeys(r).some((b) => b.length >= 3 && n.startsWith(b));
}

/**
 * 백화점·쇼핑몰 입점처럼 좌표가 150m 넘게 어긋날 때(300m 안): 같은 브랜드이고 우리 건물명·지점명까지 후보 이름에 있으면 같은 가게
 * ("애슐리퀸즈 동아쇼핑점" 에 "동아쇼핑"). 브랜드만 같은 옆 지점은 인정하지 않는다.
 */
function sameBrandAndSpot(r: RefinedName, candidate: string) {
  const n = normalizePlaceName(candidate);
  const spots = [r.building, r.branch].map(normalizePlaceName).filter((s) => s.length >= 2);
  return sameBrand(r, candidate) && spots.some((s) => n.includes(s));
}

/**
 * 후보 중 같은 가게. 주소가 같으면 이름이 조금 달라도, 주소가 다르면 아주 가깝고 이름이 비슷해야 인정. 없으면 null.
 * 우리 매장에 좌표가 없으면 거리를 알 수 없으니 주소가 같은 곳만 인정한다.
 */
export function pickSamePlace(place: LinkPlace, candidates: ExternalCandidate[]): ExternalCandidate | null {
  const myRoad = roadKey(place.road_address);
  const r = refineName(place);
  // 사전에 있는 프랜차이즈면 그 브랜드가 이름에 없는 후보(입점한 건물 자체 "동아쇼핑", 옆 가게)는 같은 가게가 아니다
  const dictBrands = r.brands.map(normalizePlaceName);
  let best: { c: ExternalCandidate; score: number } | null = null;
  for (const c of candidates) {
    if (FACILITY.test(c.name) && !FACILITY.test(place.name)) continue;
    if (isTenantOf(r.stripped, c.name) && isTenantOf(place.name, c.name)) continue;
    if (dictBrands.length && !dictBrands.some((b) => normalizePlaceName(c.name).includes(b))) continue;
    const distance = hasCoords(place) ? distanceMeters(place, c) : WIDE_RADIUS_M;
    if (!(distance <= WIDE_RADIUS_M)) continue;
    // 프랜차이즈: 지점명 표기가 달라도 같은 브랜드가 바로 그 자리(60m 안)에 있으면,
    // 또는 300m 안이라도 같은 브랜드에 우리 건물명·지점명까지 있으면 같은 가게로 본다
    const brandHere = hasCoords(place) && distance <= SAME_SPOT_M && sameBrand(r, c.name);
    const brandSpot = hasCoords(place) && sameBrandAndSpot(r, c.name);
    const similarity = Math.max(placeSimilarity(place, c.name), brandSpot ? 0.75 : brandHere ? 0.7 : 0);
    const sameRoad = myRoad !== null && myRoad === roadKey(c.roadAddress);
    const otherBranch = !brandHere && !brandSpot && isOtherBranch(place.name, c.name);
    const tooFar = distance > MATCH_RADIUS_M && !brandSpot;
    if (!sameRoad && (similarity < 0.6 || tooFar || otherBranch)) continue;
    if (similarity < 0.4) continue;
    const score = similarity + (sameRoad ? 0.5 : 0) + (c.isFood ? 0.2 : 0) - distance / 1000;
    if (!best || score > best.score) best = { c, score };
  }
  return best?.c ?? null;
}

/**
 * 버튼에 넣을 링크. 찾은 가게가 없으면 핵심 상호명 + 동네 검색.
 * - 카카오: 매장 id → 상세 화면
 * - 네이버: 공식 API 에 매장 id 가 없어 "정식 상호명(○○맛집 뗌) + 도로명 주소"로 검색한다 — 결과가 한 곳이면 네이버가 상세를 바로 연다.
 *   네이버에서 못 찾았으면(키 없음 포함) 카카오에서 찾은 정식 상호명을 쓴다.
 */
export function buildExternalLinks(
  place: LinkPlace,
  match: { kakao: ExternalCandidate | null; naver: ExternalCandidate | null },
  appname: string,
): ExternalLinks {
  const kakaoId = match.kakao?.id ?? null;
  const named = match.naver ?? match.kakao;
  // 두 주소가 다르면 지도에 등록된 주소로 (우리 주소로는 네이버가 못 찾는다)
  const sameRoad = named !== null && roadKey(place.road_address) === roadKey(named.roadAddress);
  const road = named ? roadBase((sameRoad && place.road_address?.trim()) || named.roadAddress || place.road_address || "") : "";
  // 등록명에 "○○맛집"이 붙어 있으면 떼야 상세가 열린다 ("성서맛집 적동국수 강창역점" 은 목록만 나옴)
  const naverQuery = named && road ? `${essentialName({ ...place, name: named.name })} ${road}` : null;
  // 카카오 상세를 못 찾았어도 네이버에 등록된 정식 상호명이 있으면 그 이름 + 동네로 검색 (지점명 표기 차이로 빠지지 않게)
  // 그것도 없고 운영사·건물명이 붙은 긴 이름이면 정리한 짧은 검색어로 ("이랜드이츠애슐리퀸즈동아쇼핑대구점" → "애슐리퀸즈 동아쇼핑점")
  const short = shortSearchQuery(place);
  const kakaoQuery = match.naver ? mapSearchQuery({ ...place, name: match.naver.name }) : short;
  const naverSearch = naverQuery ?? short;
  return {
    kakao: kakaoId
      ? { appUrl: `kakaomap://place?id=${kakaoId}`, webUrl: `https://place.map.kakao.com/${kakaoId}` }
      : { appUrl: kakaoMapAppUrl(place, kakaoQuery), webUrl: kakaoMapUrl(place, kakaoQuery) },
    naver: {
      appUrl: naverMapAppUrl(place, appname, naverSearch),
      webUrl: naverMapUrl(place, naverSearch),
    },
    matched: { kakao: kakaoId !== null, naver: naverQuery !== null },
  };
}

/** 카카오 장소 검색 결과(REST API · 지도 SDK 같은 모양) */
export type KakaoPlaceDoc = {
  id: string;
  place_name: string;
  road_address_name: string;
  category_group_code: string;
  x: string;
  y: string;
};

export const fromKakaoDoc = (d: KakaoPlaceDoc): ExternalCandidate => ({
  id: /^\d+$/.test(d.id) ? d.id : null,
  name: d.place_name,
  roadAddress: d.road_address_name,
  lat: Number(d.y),
  lng: Number(d.x),
  isFood: d.category_group_code === "FD6" || d.category_group_code === "CE7",
});

/** 검색어를 바꿔 가며 찾는 전체 제한 시간 (버튼 링크가 너무 늦게 준비되지 않게) */
const SEARCH_BUDGET_MS = 5000;

/** 이 이상 비슷하면 더 찾지 않고 확정 */
const SURE_SIMILARITY = 0.8;

/**
 * 검색어를 차례로 바꿔 가며 같은 가게 찾기 (searchKeywords 순서). 끝까지 없으면 null.
 * 이름이 아주 비슷한 곳이 나오면 바로 멈추고, 애매하면 나머지 검색어 결과까지 모아 가장 비슷한 곳을 고른다.
 * search 는 외부 지도 검색 한 번 — 서버는 카카오 REST·네이버 API, 브라우저는 카카오 지도 SDK.
 */
export async function findSamePlace(
  place: LinkPlace,
  search: (keyword: string, radius: number) => Promise<ExternalCandidate[]>,
  /** 좌표 주변 음식점·카페 전체(거리순) — 검색어로 못 찾았을 때 마지막으로 하나씩 비교한다. 없으면 건너뜀 */
  nearby?: (radius: number) => Promise<ExternalCandidate[]>,
): Promise<ExternalCandidate | null> {
  const deadline = Date.now() + SEARCH_BUDGET_MS;
  const keywords = searchKeywords(place);
  // 1단계 150m → 못 찾으면 2단계 300m (백화점·쇼핑몰 입점 매장은 좌표가 크게 어긋난다)
  const steps = [
    ...keywords.map((k) => ({ k, radius: MATCH_RADIUS_M })),
    ...wideKeywords(place).map((k) => ({ k, radius: WIDE_RADIUS_M })),
  ];
  const pool: ExternalCandidate[] = [];
  let best: ExternalCandidate | null = null;
  for (const { k, radius } of steps) {
    if (Date.now() > deadline || (best && radius > MATCH_RADIUS_M)) break;
    pool.push(...(await search(k, radius)));
    best = pickSamePlace(place, pool);
    if (best && placeSimilarity(place, best.name) >= SURE_SIMILARITY) return best;
  }
  if (best || !nearby || !hasCoords(place)) return best;
  return pickNearbyPlace(place, await nearby(WIDE_RADIUS_M));
}

/** 주변 전수 비교에서 같은 가게로 볼 최소 이름 유사도 (브랜드가 들어 있지 않을 때) */
const NEARBY_SIMILARITY = 0.7;

/**
 * 좌표 주변 음식점·카페 중 같은 가게: 우리 브랜드로 시작하거나(같은 브랜드에 건물·지점명까지 있으면 더 앞) 이름이 아주 비슷한 곳,
 * 그중 점수가 가장 높은(같으면 가까운) 한 곳. 키워드 검색이 0건이어도 지도에는 다른 이름으로 올라 있는 경우용.
 */
export function pickNearbyPlace(place: LinkPlace, candidates: ExternalCandidate[]): ExternalCandidate | null {
  if (!hasCoords(place)) return null;
  const r = refineName(place);
  let best: { c: ExternalCandidate; score: number } | null = null;
  for (const c of candidates) {
    const distance = distanceMeters(place, c);
    if (!(distance <= WIDE_RADIUS_M) || (FACILITY.test(c.name) && !FACILITY.test(place.name))) continue;
    const similarity = placeSimilarity(place, c.name);
    const brand = sameBrandAndSpot(r, c.name) ? 1 : sameBrand(r, c.name) ? 0.8 : 0;
    if (brand === 0 && similarity < NEARBY_SIMILARITY) continue;
    // 건물명 없이 브랜드만 같으면 옆 지점일 수 있어 아주 가까울 때(150m)만
    if (brand === 0.8 && similarity < NEARBY_SIMILARITY && distance > MATCH_RADIUS_M) continue;
    const score = Math.max(similarity, brand) - distance / 1000;
    if (!best || score > best.score) best = { c, score };
  }
  return best?.c ?? null;
}
