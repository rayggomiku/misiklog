import { distanceMeters } from "@/lib/places";
import { KOREA_REGIONS } from "@/lib/koreaRegions";
import { sidoShort, type DongEntry } from "@/lib/myTown";

/**
 * 홈 지역 탭 [다른 지역] — 여행 · 약속용 임시 탐색 지역 (시·도 / 시·군·구 / 인기 상권).
 *  - '우리동네'(lib/myTown.ts, localStorage + users.town_*)와 완전히 따로: 이 탭(sessionStorage)과 /explore 주소에만 둔다.
 *  - 시·도 · 시·군·구 목록과 중심 좌표는 우리동네와 같은 읍·면·동 데이터(public/geo/korea-dong.json)에서 만든다 (2026.10 행정구역).
 *  - 매장이 그 지역인지: 주소 글자가 아니라 좌표로 '가장 가까운 행정동'이 그 시·도 / 시·군·구에 속하는지 본다
 *    (주소 표기 차이 · 행정구역 개편으로 빠지는 매장 없음). 인기 상권은 중심 반경 AREA_KM.
 */

export type OtherRegionKind = "sido" | "sigungu" | "area";
export type OtherRegion = {
  kind: OtherRegionKind;
  sido: string;
  /** 시·군·구 (시·도 전체 · 인기 상권이면 null). 일반구가 있는 시는 '수원시'(시 전체) 또는 '수원시 장안구' */
  sigungu: string | null;
  /** 탭 · 헤더에 보일 이름: "대구" · "수성구" · "성수" */
  name: string;
  lat: number;
  lng: number;
  /** 매장을 모을 반경 (지역 전체를 덮는 거리) */
  km: number;
};

/** 인기 상권 반경 (km) */
const AREA_KM = 1.5;

/** 헤더용 전체 이름: "대구 전체" · "대구 수성구" · "서울 성동구 성수동" */
export function otherFullName(r: OtherRegion) {
  if (r.kind === "sido") return `${sidoShort(r.sido)} 전체`;
  if (r.kind === "area") return AREA_FULL.get(r.name) ?? r.name;
  return `${sidoShort(r.sido)} ${r.sigungu}`;
}

// ── 시·도 → 시·군·구 목록 (동 데이터에서 계산) ─────────────────────

export type SigunguItem = OtherRegion & { kind: "sigungu" };
export type SidoItem = { region: OtherRegion & { kind: "sido" }; sigungus: SigunguItem[] };

function regionFrom(kind: OtherRegionKind, sido: string, sigungu: string | null, name: string, members: DongEntry[], margin: number) {
  const lat = members.reduce((s, e) => s + e.lat, 0) / members.length;
  const lng = members.reduce((s, e) => s + e.lng, 0) / members.length;
  const far = members.reduce((m, e) => Math.max(m, distanceMeters({ lat, lng }, e)), 0) / 1000;
  return { kind, sido, sigungu, name, lat: round(lat), lng: round(lng), km: Math.ceil(far + margin) };
}
const round = (v: number) => Math.round(v * 1e5) / 1e5;

let treeCache: { entries: DongEntry[]; tree: SidoItem[] } | null = null;

/** 시·도 16개(데이터 순서: 서울 → 제주) + 각 시·군·구. 일반구가 있는 시는 '수원시'(시 전체)도 함께 */
export function regionTree(entries: DongEntry[]): SidoItem[] {
  if (treeCache?.entries === entries) return treeCache.tree;
  const bySido = new Map<string, DongEntry[]>();
  for (const e of entries) {
    if (e.group) continue;
    const list = bySido.get(e.sido) ?? [];
    list.push(e);
    bySido.set(e.sido, list);
  }
  const tree: SidoItem[] = [...bySido].map(([sido, dongs]) => {
    const bySgg = new Map<string, DongEntry[]>();
    for (const e of dongs) {
      // 세종처럼 시·군·구가 시·도와 같은 곳은 시·군·구 목록이 없다
      if (!e.sigungu || e.sigungu === sido) continue;
      const keys = [e.sigungu];
      const city = e.sigungu.includes(" ") ? e.sigungu.split(" ")[0] : null; // '수원시 장안구' → '수원시'
      if (city) keys.unshift(city);
      for (const k of keys) {
        const list = bySgg.get(k) ?? [];
        list.push(e);
        bySgg.set(k, list);
      }
    }
    const sigungus = [...bySgg]
      .map(([sgg, members]) => regionFrom("sigungu", sido, sgg, sgg, members, 1.5) as SigunguItem)
      .sort((a, b) => (a.sigungu ?? "").localeCompare(b.sigungu ?? "", "ko"));
    return { region: regionFrom("sido", sido, null, sidoShort(sido), dongs, 3) as SidoItem["region"], sigungus };
  });
  treeCache = { entries, tree };
  return tree;
}

/** 인기 상권 (lib/koreaRegions.ts 의 상권 목록) */
export const AREA_REGIONS: (OtherRegion & { kind: "area"; aliases: string[] })[] = KOREA_REGIONS.filter(
  (r) => r.kind === "area",
).map((r) => ({
  kind: "area",
  sido: "",
  sigungu: null,
  name: r.label,
  lat: r.lat,
  lng: r.lng,
  km: AREA_KM,
  aliases: r.aliases,
}));
const AREA_FULL = new Map(KOREA_REGIONS.filter((r) => r.kind === "area").map((r) => [r.label, r.fullName]));

/** 지역 빠른 검색: 시·도(짧은·긴 이름) · 시·군·구 · 인기 상권 */
export function searchOtherRegions(tree: SidoItem[], query: string, limit = 30): OtherRegion[] {
  const q = query.trim().replace(/\s+/g, " ");
  if (!q) return [];
  const tokens = q.split(" ");
  const hit = (hay: string) => tokens.every((t) => hay.includes(t));
  const out: { r: OtherRegion; score: number }[] = [];
  for (const { region, sigungus } of tree) {
    if (hit(`${region.sido} ${region.name}`)) out.push({ r: region, score: region.name === q ? 0 : 1 });
    for (const s of sigungus) {
      if (hit(`${region.sido} ${region.name} ${s.sigungu}`)) out.push({ r: s, score: s.sigungu?.startsWith(tokens.at(-1)!) ? 1 : 2 });
    }
  }
  for (const a of AREA_REGIONS) {
    if (hit(`${a.name} ${a.aliases.join(" ")} ${AREA_FULL.get(a.name) ?? ""}`)) out.push({ r: a, score: a.name === q ? 0 : 1 });
  }
  return out.sort((a, b) => a.score - b.score).slice(0, limit).map((x) => x.r);
}

// ── 매장이 이 지역인지 (좌표 → 가장 가까운 행정동) ─────────────────

/** 지역 안인지 판정하는 함수 (시·도 · 시·군·구는 동 데이터가 필요) */
export function regionMatcher(r: OtherRegion, entries: DongEntry[] | null): ((p: { lat: number; lng: number }) => boolean) | null {
  const center = { lat: r.lat, lng: r.lng };
  if (r.kind === "area") return (p) => distanceMeters(center, p) <= r.km * 1000;
  if (!entries) return null;
  const plain = entries.filter((e) => !e.group);
  const inside = (e: DongEntry) =>
    e.sido === r.sido && (r.sigungu === null || e.sigungu === r.sigungu || e.sigungu.startsWith(`${r.sigungu} `));
  const memo = new Map<string, boolean>(); // 같은 매장 좌표는 한 번만 계산
  return (p) => {
    const key = `${p.lat},${p.lng}`;
    const hit = memo.get(key);
    if (hit !== undefined) return hit;
    const result = test(p);
    memo.set(key, result);
    return result;
  };
  function test(p: { lat: number; lng: number }) {
    if (distanceMeters(center, p) > (r.km + 3) * 1000) return false;
    // 가장 가까운 행정동 중심 (가까운 거리 비교는 평면 근사로 충분)
    const cos = Math.cos((p.lat * Math.PI) / 180);
    let best: DongEntry | null = null;
    let bestD = Infinity;
    for (const e of plain) {
      const dy = e.lat - p.lat;
      const dx = (e.lng - p.lng) * cos;
      const d = dx * dx + dy * dy;
      if (d < bestD) {
        bestD = d;
        best = e;
      }
    }
    return !!best && inside(best);
  }
}

// ── 임시 저장 (sessionStorage — 우리동네 저장소와 별개) ─────────────

const SESSION_KEY = "spoonmark:other-region";

function isRegion(v: unknown): v is OtherRegion {
  const r = v as OtherRegion;
  return (
    !!r &&
    (r.kind === "sido" || r.kind === "sigungu" || r.kind === "area") &&
    typeof r.name === "string" &&
    r.name.length > 0 &&
    typeof r.sido === "string" &&
    (r.sigungu === null || typeof r.sigungu === "string") &&
    Number.isFinite(r.lat) &&
    Number.isFinite(r.lng) &&
    Number.isFinite(r.km) &&
    r.km > 0
  );
}

export function readSessionRegion(): OtherRegion | null {
  try {
    const raw = sessionStorage.getItem(SESSION_KEY);
    const v: unknown = raw ? JSON.parse(raw) : null;
    return isRegion(v) ? v : null;
  } catch {
    return null;
  }
}

export function writeSessionRegion(r: OtherRegion) {
  try {
    const { kind, sido, sigungu, name, lat, lng, km } = r;
    sessionStorage.setItem(SESSION_KEY, JSON.stringify({ kind, sido, sigungu, name, lat, lng, km }));
  } catch {
    // 저장 불가 → 이번 화면에서만
  }
}

// ── /explore 주소 ────────────────────────────────────────────

export function otherParams(r: OtherRegion): Record<string, string> {
  return {
    rk: r.kind,
    rname: r.name,
    ...(r.sido ? { rsido: r.sido } : {}),
    ...(r.sigungu ? { rsgg: r.sigungu } : {}),
    olat: r.lat.toFixed(5),
    olng: r.lng.toFixed(5),
    okm: String(r.km),
  };
}

export function otherFromParams(get: (key: string) => string | null): OtherRegion | null {
  if (!get("olat") || !get("olng") || !get("okm")) return null;
  const r = {
    kind: get("rk") as OtherRegionKind,
    sido: get("rsido") ?? "",
    sigungu: get("rsgg"),
    name: get("rname") ?? "",
    lat: Number(get("olat")),
    lng: Number(get("olng")),
    km: Number(get("okm")),
  };
  return isRegion(r) ? r : null;
}
