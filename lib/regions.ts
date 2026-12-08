/**
 * 9-2단계 미식 정복 지도: 식당 주소 → 시/도 · 시/군/구 판정과 집계.
 * 경계 데이터는 public/geo/*.json (scripts/build-geo.mjs 로 만든 정적 파일, 외부 네트워크 사용 안 함).
 */

export type GeoRegion = { code: string; name: string; d: string; bbox: [number, number, number, number] };
export type SidoRegion = GeoRegion & { short: string };
export type SigunguRegion = GeoRegion & { sido: string };
export type SidoGeo = {
  width: number;
  height: number;
  projection: { lonMin: number; latMax: number; cos: number; k: number };
  regions: SidoRegion[];
  /** 독도 (경상북도 울릉군): 동도 · 서도 위치(투영 좌표). 실제 크기로는 안 보여 화면에서 따로 그린다 */
  dokdo?: { sido: string; sigungu: string | null; east: [number, number]; west: [number, number] };
};
export type SigunguGeo = { regions: SigunguRegion[] };

/** 판정에 쓰는 식당 정보 (places 의 일부 컬럼) */
export type PlaceLocation = { address: string | null; road_address: string | null; lat: number; lng: number };
export type ResolvedRegion = { sido: string; sigungu: string | null };

/**
 * 2026년 12월 기준 16개 광역자치단체 (전남광주통합특별시 2026.7.1 출범).
 * 코드는 경계 데이터(행정안전부 행정동 코드 앞 2자리, scripts/build-geo.mjs)와 같다.
 */
export const SIDO_COUNT = 16;

/** 주소 첫 단어 → 시/도 코드 (정식 명칭 · 줄임말 · 바뀌기 전 명칭 모두) */
const SIDO_ALIASES: Record<string, string> = {};
/** 시/도 코드 → 짧은 이름 (서울 · 경기 · 전남광주 …) */
const SIDO_SHORT: Record<string, string> = {};
(
  [
    ["11", "서울", "서울특별시", "서울시"],
    ["26", "부산", "부산광역시", "부산시"],
    ["27", "대구", "대구광역시", "대구시"],
    ["28", "인천", "인천광역시", "인천시"],
    // 광주광역시 + 전라남도 → 전남광주통합특별시 (2026.7.1). 옛 주소도 모두 여기로 집계
    ["12", "전남광주", "전남광주통합특별시", "전남광주특별시", "광주광역시", "광주시", "광주", "전라남도", "전남"],
    ["30", "대전", "대전광역시", "대전시"],
    ["31", "울산", "울산광역시", "울산시"],
    ["36", "세종", "세종특별자치시", "세종시"],
    ["41", "경기", "경기도"],
    ["51", "강원", "강원특별자치도", "강원도"],
    ["43", "충북", "충청북도"],
    ["44", "충남", "충청남도"],
    ["52", "전북", "전북특별자치도", "전라북도"],
    ["47", "경북", "경상북도"],
    ["48", "경남", "경상남도"],
    ["50", "제주", "제주특별자치도", "제주도"],
  ] as const
).forEach(([code, short, ...names]) => {
  SIDO_SHORT[code] = short;
  [short, ...names].forEach((n) => (SIDO_ALIASES[n] = code));
});

/**
 * 없어지거나 나뉜 시·군·구 (옛 주소 → 새 시·군·구). 키 = "시도코드:옛 이름".
 *  - byDong: 읍·면·동(리) · 도로명 앞부분으로 새 구를 고른다 (지번 주소의 법정동 · 행정동 이름, 영종대로 같은 도로명)
 *  - fallback: 동으로 못 고르고 좌표로도 못 찾으면 쓰는 대표 구 (시청·구청 소재지 기준)
 *  - keepCityInText: 글자만으로 판정할 때(regionTextOf) 동을 못 고르면 대표 구 대신 시 이름 그대로 둔다
 */
type LegacyRule = { byDong: [RegExp, string][]; fallback: string; keepCityInText?: boolean };
const LEGACY_SIGUNGU: Record<string, LegacyRule> = {
  // 인천 2군 9구 개편 (2026.7.1): 중구 → 영종구(영종도·용유도·무의도) / 제물포구(내륙), 동구 → 제물포구
  "28:중구": {
    byDong: [[/^(영종|운서|운남|운북|중산|을왕|남북|덕교|무의|용유|공항|하늘)/, "영종구"]],
    fallback: "제물포구",
  },
  "28:동구": { byDong: [], fallback: "제물포구" },
  // 서구 → 경인아라뱃길 북쪽 검단구 / 남쪽 서해구
  "28:서구": {
    byDong: [[/^(검단|마전|당하|원당|불로|대곡|오류|왕길|금곡|아라)/, "검단구"]],
    fallback: "서해구",
  },
  // 인천 남구 → 미추홀구 (2018.7.1 명칭 변경)
  "28:남구": { byDong: [], fallback: "미추홀구" },
  // 화성시 일반구 신설 (2026.2.1). 대표 구 = 시청 소재지(남양읍) 만세구
  "41:화성시": {
    byDong: [
      [/^동탄/, "화성시동탄구"],
      [/^(봉담|매송|비봉|정남|기배)/, "화성시효행구"],
      [/^(진안|병점|반월|화산)/, "화성시병점구"],
      [/^(우정|향남|남양|마도|송산|서신|팔탄|장안|양감|새솔)/, "화성시만세구"],
    ],
    fallback: "화성시만세구",
    keepCityInText: true,
  },
  // 부천시 일반구 부활 (2024.1.1). 대표 구 = 시청 소재지(중동) 원미구
  "41:부천시": {
    byDong: [
      [/^(소사|송내|범박|괴안|옥길|심곡본)/, "부천시소사구"],
      [/^(오정|고강|원종|성곡|신흥|삼정|내동|여월|작동|대장)/, "부천시오정구"],
      [/^(원미|심곡|춘의|도당|약대|중동|상동|신중|부천동)/, "부천시원미구"],
    ],
    fallback: "부천시원미구",
    keepCityInText: true,
  },
};

/** 주소 속 읍·면·동·리 이름과 도로명(영종대로 · 동탄대로 …) — 번지 숫자 · 괄호는 뺀다 */
const dongTokens = (tokens: string[]) => tokens.map((t) => t.replace(/[(),]/g, "")).filter((t) => /^[가-힣]/.test(t));

/** 옛 시·군·구를 읍·면·동 이름으로 새 이름으로 (못 고르면 null) */
function legacyByDong(rule: LegacyRule, dongs: string[]) {
  return rule.byDong.find(([re]) => dongs.some((d) => re.test(d)))?.[1] ?? null;
}

/** "경기 수원시 영통구 ..." → { sido: "41", keys: ["수원시영통구", "수원시"], dongs: [...] } (앞쪽 후보부터 시도) */
function parseAddress(address: string | null) {
  if (!address) return null;
  const tokens = address.trim().split(/\s+/);
  const sido = SIDO_ALIASES[tokens[0]];
  if (!sido) return null;
  const keys: string[] = [];
  const [t1, t2] = [tokens[1], tokens[2]];
  if (t1 && t2 && /시$/.test(t1) && /구$/.test(t2)) keys.push(t1 + t2); // 일반구가 있는 시 (예: 수원시 영통구)
  if (t1 && /[시군구]$/.test(t1)) keys.push(t1);
  return { sido, keys, dongs: dongTokens(tokens.slice(2)) };
}

/**
 * 지도 경계 데이터 없이 주소 글자만으로 판정하는 가벼운 지역 정보 (입맛 분석 · 뱃지 집계용).
 * "서울특별시 성북구 …" → { sido: "11", sidoName: "서울", sigunguKey: "11:성북구", label: "서울 성북구" }
 * 옛 주소(광주광역시 · 전라남도 · 인천 중구 등)도 2026년 현재 행정구역 이름으로 바꿔 돌려준다.
 */
export function regionTextOf(place: { address: string | null; road_address: string | null }) {
  // 옛 구를 동 이름으로 고를 때는 두 주소의 동 이름을 함께 본다 (도로명 주소에는 동이 없을 때가 많다)
  const allDongs = [place.address, place.road_address].flatMap((a) => parseAddress(a)?.dongs ?? []);
  for (const address of [place.road_address, place.address]) {
    const parsed = parseAddress(address);
    if (!parsed) continue;
    const sidoName = SIDO_SHORT[parsed.sido] ?? "";
    let sigungu = parsed.keys[0] ?? null;
    const legacy = sigungu ? LEGACY_SIGUNGU[`${parsed.sido}:${sigungu}`] : undefined;
    if (legacy) sigungu = legacyByDong(legacy, allDongs) ?? (legacy.keepCityInText ? sigungu : legacy.fallback);
    // 군위군: 경북 → 대구 (2023.7.1)
    const sido = parsed.sido === "47" && sigungu === "군위군" ? "27" : parsed.sido;
    const name = sido === parsed.sido ? sidoName : SIDO_SHORT[sido];
    return {
      sido,
      sidoName: name,
      sigunguKey: sigungu ? `${sido}:${sigungu}` : null,
      label: sigungu ? `${name} ${sigungu}` : name,
    };
  }
  return null;
}

/** 경계 데이터에서 만든 조회표: (시/도, 이름) → 시/군/구 코드 */
export function buildSigunguIndex(sigungu: SigunguGeo) {
  const bySido = new Map<string, Map<string, string>>();
  const byName = new Map<string, string[]>();
  for (const r of sigungu.regions) {
    if (!bySido.has(r.sido)) bySido.set(r.sido, new Map());
    bySido.get(r.sido)!.set(r.name, r.code);
    byName.set(r.name, [...(byName.get(r.name) ?? []), r.code]);
  }
  return { bySido, byName, sidoOf: new Map(sigungu.regions.map((r) => [r.code, r.sido])) };
}
type SigunguIndex = ReturnType<typeof buildSigunguIndex>;

/**
 * 식당 하나의 지역 판정.
 * 1) 지번 → 도로명 주소 순으로 글자로 판정
 *    - 없어지거나 나뉜 옛 시·군·구(인천 중구·동구·서구, 구 없는 화성시·부천시 등)는
 *      동 이름 → 좌표(경계 안) → 대표 구 순으로 새 시·군·구를 고른다 (기존 방문 기록이 빠지지 않게)
 * 2) 주소가 없거나 못 읽으면 좌표가 들어 있는 경계로 판정
 */
export function resolveRegion(
  place: PlaceLocation,
  index: SigunguIndex,
  sido: SidoGeo,
  sigungu: SigunguGeo,
): ResolvedRegion | null {
  const allDongs = [place.address, place.road_address].flatMap((a) => parseAddress(a)?.dongs ?? []);
  for (const address of [place.address, place.road_address]) {
    const parsed = parseAddress(address);
    if (!parsed) continue;
    const local = index.bySido.get(parsed.sido);
    // 세종처럼 시/군/구가 하나뿐인 곳
    if (local && local.size === 1) return { sido: parsed.sido, sigungu: [...local.values()][0] };
    for (const key of parsed.keys) {
      const code = local?.get(key);
      if (code) return { sido: parsed.sido, sigungu: code };
      const legacy = LEGACY_SIGUNGU[`${parsed.sido}:${key}`];
      if (legacy && local) {
        const byDong = legacyByDong(legacy, allDongs);
        if (byDong && local.get(byDong)) return { sido: parsed.sido, sigungu: local.get(byDong)! };
        const byPoint = locateByPoint(place, sido, sigungu, parsed.sido);
        if (byPoint?.sigungu) return byPoint;
        const fallback = local.get(legacy.fallback);
        if (fallback) return { sido: parsed.sido, sigungu: fallback };
      }
      // 시/도가 바뀐 곳 (예: 옛 주소 '경북 군위군' → 대구) — 이름이 전국에서 하나뿐일 때만
      const others = index.byName.get(key);
      if (others?.length === 1) return { sido: index.sidoOf.get(others[0])!, sigungu: others[0] };
    }
    // 시/도는 확실하지만 시/군/구 이름이 경계 데이터와 다를 때 → 좌표로 시/군/구만 다시 찾는다
    const byPoint = locateByPoint(place, sido, sigungu, parsed.sido);
    return { sido: parsed.sido, sigungu: byPoint?.sigungu ?? null };
  }
  return locateByPoint(place, sido, sigungu);
}

// ───────── 좌표 판정 (주소가 없을 때) ─────────

const ringCache = new Map<string, number[][][]>();
/** "M x y x y ...Z M ...Z" → 고리 목록 */
function ringsOf(d: string) {
  let rings = ringCache.get(d);
  if (!rings) {
    rings = d
      .split("M")
      .filter(Boolean)
      .map((part) => {
        const nums = part.replace("Z", "").trim().split(/\s+/).map(Number);
        const ring: number[][] = [];
        for (let i = 0; i + 1 < nums.length; i += 2) ring.push([nums[i], nums[i + 1]]);
        return ring;
      });
    ringCache.set(d, rings);
  }
  return rings;
}

function contains(region: GeoRegion, x: number, y: number) {
  const [x0, y0, x1, y1] = region.bbox;
  if (x < x0 || x > x1 || y < y0 || y > y1) return false;
  let inside = false;
  for (const ring of ringsOf(region.d)) {
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [xi, yi] = ring[i], [xj, yj] = ring[j];
      if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
    }
  }
  return inside;
}

function locateByPoint(place: PlaceLocation, sido: SidoGeo, sigungu: SigunguGeo, knownSido?: string): ResolvedRegion | null {
  if (!Number.isFinite(place.lat) || !Number.isFinite(place.lng)) return null;
  const { lonMin, latMax, cos, k } = sido.projection;
  const x = (place.lng - lonMin) * cos * k;
  const y = (latMax - place.lat) * k;
  const candidates = knownSido ? sigungu.regions.filter((r) => r.sido === knownSido) : sigungu.regions;
  const hit = candidates.find((r) => contains(r, x, y));
  if (hit) return { sido: hit.sido, sigungu: hit.code };
  if (knownSido) return null;
  const sidoHit = sido.regions.find((r) => contains(r, x, y));
  return sidoHit ? { sido: sidoHit.code, sigungu: null } : null;
}

// ───────── 정복 단계 (서로 다른 방문 식당 수 → 0~5단계) ─────────

/** 지도 범위: 전국(시·도) 은 가파른 고난도 구간, 시·군·구는 생활권 기준 */
export type ConquestScale = "sido" | "sigungu";

/** 단계별 최소 식당 수 (index = 단계) */
export const CONQUEST_THRESHOLDS: Record<ConquestScale, readonly number[]> = {
  sido: [0, 1, 10, 30, 100, 300],
  sigungu: [0, 1, 3, 10, 25, 50],
};

/** 0단계 회색 + 1~5단계 오렌지 (5단계는 가장 진한 딥 오렌지) */
export const CONQUEST_FILLS = ["#f3f4f6", "#ffedd5", "#fdba74", "#f97316", "#c2410c", "#7c2d12"] as const;

export const MAX_CONQUEST_LEVEL = CONQUEST_FILLS.length - 1;

export function conquestLevel(count: number, scale: ConquestScale) {
  const t = CONQUEST_THRESHOLDS[scale];
  let level = 0;
  for (let i = 0; i < t.length; i++) if (count >= t[i]) level = i;
  return level;
}

export const conquestFill = (count: number, scale: ConquestScale) => CONQUEST_FILLS[conquestLevel(count, scale)];

/** 다음 단계까지 남은 식당 수 (5단계면 null) */
export function remainingToNext(count: number, scale: ConquestScale) {
  const level = conquestLevel(count, scale);
  return level >= MAX_CONQUEST_LEVEL ? null : CONQUEST_THRESHOLDS[scale][level + 1] - count;
}

/** 범례: 0 · 1+ · 10+ … */
export const conquestLegend = (scale: ConquestScale) =>
  CONQUEST_THRESHOLDS[scale].map((min, i) => ({ label: i === 0 ? "0" : `${min}+`, fill: CONQUEST_FILLS[i] }));

/** 개수 Map → 많은 순 [code, count][] */
export const rankCounts = (counts: Map<string, number>) =>
  [...counts.entries()].filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1]);
