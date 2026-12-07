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
};
export type SigunguGeo = { regions: SigunguRegion[] };

/** 판정에 쓰는 식당 정보 (places 의 일부 컬럼) */
export type PlaceLocation = { address: string | null; road_address: string | null; lat: number; lng: number };
export type ResolvedRegion = { sido: string; sigungu: string | null };

export const SIDO_COUNT = 17;

/** 주소 첫 단어 → 시/도 코드 (정식 명칭 · 줄임말 · 바뀐 명칭 모두) */
const SIDO_ALIASES: Record<string, string> = {};
(
  [
    ["11", "서울특별시", "서울", "서울시"],
    ["21", "부산광역시", "부산", "부산시"],
    ["22", "대구광역시", "대구", "대구시"],
    ["23", "인천광역시", "인천", "인천시"],
    ["24", "광주광역시", "광주"],
    ["25", "대전광역시", "대전", "대전시"],
    ["26", "울산광역시", "울산", "울산시"],
    ["29", "세종특별자치시", "세종", "세종시"],
    ["31", "경기도", "경기"],
    ["32", "강원특별자치도", "강원도", "강원"],
    ["33", "충청북도", "충북"],
    ["34", "충청남도", "충남"],
    ["35", "전북특별자치도", "전라북도", "전북"],
    ["36", "전라남도", "전남"],
    ["37", "경상북도", "경북"],
    ["38", "경상남도", "경남"],
    ["39", "제주특별자치도", "제주도", "제주"],
  ] as const
).forEach(([code, ...names]) => names.forEach((n) => (SIDO_ALIASES[n] = code)));

/** 시/도 코드 → 두 글자 이름 (서울 · 경기 · 강원 …) */
const SIDO_SHORT: Record<string, string> = {};
Object.entries(SIDO_ALIASES).forEach(([name, code]) => {
  if (name.length === 2) SIDO_SHORT[code] = name;
});

/** "경기 수원시 영통구 ..." → { sido: "31", keys: ["수원시영통구", "수원시"] } (앞쪽 후보부터 시도) */
function parseAddress(address: string | null) {
  if (!address) return null;
  const tokens = address.trim().split(/\s+/);
  const sido = SIDO_ALIASES[tokens[0]];
  if (!sido) return null;
  const keys: string[] = [];
  const [t1, t2] = [tokens[1], tokens[2]];
  if (t1 && t2 && /시$/.test(t1) && /구$/.test(t2)) keys.push(t1 + t2); // 일반구가 있는 시 (예: 수원시 영통구)
  if (t1 && /[시군구]$/.test(t1)) keys.push(t1);
  return { sido, keys };
}

/**
 * 지도 경계 데이터 없이 주소 글자만으로 판정하는 가벼운 지역 정보 (입맛 분석 · 뱃지 집계용).
 * "서울특별시 성북구 …" → { sido: "11", sidoName: "서울", sigunguKey: "11:성북구", label: "서울 성북구" }
 */
export function regionTextOf(place: { address: string | null; road_address: string | null }) {
  for (const address of [place.road_address, place.address]) {
    const parsed = parseAddress(address);
    if (!parsed) continue;
    const sidoName = SIDO_SHORT[parsed.sido] ?? "";
    const sigungu = parsed.keys[0] ?? null;
    return {
      sido: parsed.sido,
      sidoName,
      sigunguKey: sigungu ? `${parsed.sido}:${sigungu}` : null,
      label: sigungu ? `${sidoName} ${sigungu}` : sidoName,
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
 * 1) 지번 → 도로명 주소 순으로 글자로 판정 2) 주소가 없거나 못 읽으면 좌표가 들어 있는 경계로 판정
 */
export function resolveRegion(
  place: PlaceLocation,
  index: SigunguIndex,
  sido: SidoGeo,
  sigungu: SigunguGeo,
): ResolvedRegion | null {
  for (const address of [place.address, place.road_address]) {
    const parsed = parseAddress(address);
    if (!parsed) continue;
    const local = index.bySido.get(parsed.sido);
    // 세종처럼 시/군/구가 하나뿐인 곳
    if (local && local.size === 1) return { sido: parsed.sido, sigungu: [...local.values()][0] };
    for (const key of parsed.keys) {
      const code = local?.get(key);
      if (code) return { sido: parsed.sido, sigungu: code };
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
