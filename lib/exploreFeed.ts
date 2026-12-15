import { createClient } from "@/lib/supabase/client";
import { PLACE_COLUMNS, distanceMeters, pickPlace, type Place } from "@/lib/places";
import type { PlaceBarItem } from "@/lib/placeSearch";
import { matchesMenu, menuOrFilter, type MenuCategory } from "@/lib/menuCategories";
import { categoryOrFilter, inCategory } from "@/lib/categories";

/** 위치를 모를 때 기준 좌표 */
export const FALLBACK = { lat: 37.5666, lng: 126.9784, label: "서울시청" };
/** 가까운 매장을 모을 때 넓혀 가는 반경 (위도 ±도 ≈ 170m → 0.45km → 1.1km → 2.8km → 6.7km) */
const STEPS_DEG = [0.0015, 0.004, 0.01, 0.025, 0.06];
/** 별점·리뷰 순 정렬용으로 함께 모으는 '리뷰가 있는 매장' 기본 반경 (≈ 5.5km) */
const REVIEWED_DEG = 0.05;
/** 위도 1도 ≈ 111km */
const KM_PER_DEG = 111;
/** 리뷰 있는 매장을 모을 때 읽는 리뷰 행 최대 수 */
const REVIEWED_MAX_ROWS = 20000;
/** 가까운 순으로 모으는 매장 수 */
const POOL = 40;
/** 카드 미리보기 사진 최대 장수 */
const MAX_PHOTOS = 2;

/** 업종(places.category) 또는 메뉴(상호명 키워드) */
export type FeedFilter = { kind: "type"; category: string } | { kind: "menu"; menu: MenuCategory };
export type Point = { lat: number; lng: number };
/** 리스트 카드 한 장: 매장 + 별점 + 리뷰 수 + 미리보기 사진(대표 사진 → 최신 리뷰 사진) */
export type FeedItem = PlaceBarItem & { review_count: number; photos: string[] };

export const filterKey = (f: FeedFilter) => (f.kind === "type" ? `t:${f.category}` : `m:${f.menu.key}`);

/** '내 주변' 거리순 페이지 크기 (DB 한 번 요청 최대 1000 행보다 작게) */
export const NEARBY_PAGE = 100;

/** 업종·메뉴 조건을 PostgREST or 필터 문자열로 ('전체' 면 null) */
export const orFilterOf = (f: FeedFilter) =>
  f.kind === "menu" ? menuOrFilter(f.menu) : f.category !== "전체" ? categoryOrFilter(f.category) : null;

/** 매장 → 별점·리뷰 정보가 아직 없는 카드 */
export const toFeedItem = (p: Place): FeedItem => ({
  ...pickPlace(p),
  avg_rating: null,
  reviewer_count: 0,
  review_count: 0,
  photos: p.image_url ? [p.image_url] : [],
});

/** nearby_places RPC 가 없는 DB (nearby_places.sql 미실행) */
const isNearbyMissing = (error: { code?: string } | null) => error?.code === "PGRST202" || error?.code === "42883";

export type NearbyPage = {
  /** 이번 페이지 매장 (업종 조건까지 거른 뒤, 별점·리뷰 정보 없음 = 평가 전으로 표시) */
  items: (FeedItem & { distance: number })[];
  /** DB 에서 받은 행 수 (다음 페이지 시작 위치 계산용 — 앱 쪽 업종 검사로 빠진 행 포함) */
  raw: number;
  /** 더 받을 매장이 없음 */
  done: boolean;
  /** nearby_places.sql 미실행 → 예전 방식(가까운 40곳)만 */
  unsupported: boolean;
  /** 이번 페이지 마지막 행의 거리(m) — 여기까지는 빠짐없이 받았다 */
  lastDistance: number;
};

/**
 * 반경 안 매장을 가까운 순으로 한 페이지 (supabase/nearby_places.sql).
 * 리뷰 있는 매장은 fetchFeed 가 별점·사진과 함께 따로 모으므로, 여기서는 '그 밖의 매장'을 채우는 용도.
 * minMeters: 이 거리(m)까지는 이미 받았으니 건너뛴다 ('전국' — lib/nationFeed.ts)
 */
export async function fetchNearbyPage(
  center: Point,
  f: FeedFilter,
  radiusKm: number,
  offset: number,
  limit = NEARBY_PAGE,
  minMeters: number | null = null,
  or: string | null = orFilterOf(f),
): Promise<NearbyPage> {
  let q = createClient()
    .rpc("nearby_places", { p_lat: center.lat, p_lng: center.lng, p_radius_km: radiusKm })
    .select(`${PLACE_COLUMNS}, distance_m`)
    .lte("distance_m", radiusKm * 1000);
  if (minMeters !== null) q = q.gt("distance_m", minMeters);
  if (or) q = q.or(or);
  const { data, error } = await q
    .order("distance_m", { ascending: true })
    .order("id", { ascending: true })
    .range(offset, offset + limit - 1);
  if (error) {
    if (isNearbyMissing(error)) return { items: [], raw: 0, done: true, unsupported: true, lastDistance: 0 };
    throw error;
  }
  // 타입 정의가 없는 RPC 라 결과 모양을 직접 알려 준다 (select 한 칸 그대로)
  const rows = (data ?? []) as unknown as (Place & { distance_m: number })[];
  return {
    items: rows.filter((p) => matchesFilter(p, f)).map((p) => ({ ...toFeedItem(p), distance: p.distance_m })),
    raw: rows.length,
    done: rows.length < limit,
    unsupported: false,
    lastDistance: rows.at(-1)?.distance_m ?? radiusKm * 1000,
  };
}

/** 반경 안 매장 수 (업종·메뉴 조건 포함). RPC 가 없거나 실패하면 null */
export async function fetchNearbyCount(center: Point, f: FeedFilter, radiusKm: number): Promise<number | null> {
  let q = createClient()
    .rpc(
      "nearby_places",
      { p_lat: center.lat, p_lng: center.lng, p_radius_km: radiusKm },
      { head: true, count: "exact" },
    )
    .lte("distance_m", radiusKm * 1000);
  const or = orFilterOf(f);
  if (or) q = q.or(or);
  const { count, error } = await q;
  if (error) {
    if (!isNearbyMissing(error)) console.warn("[exploreFeed] 반경 매장 수 조회 실패", error.message);
    return null;
  }
  return count;
}

export function matchesFilter(p: Place, f: FeedFilter) {
  if (f.kind === "menu") return matchesMenu(p, f.menu);
  return f.category === "전체" || inCategory(p, f.category);
}

/**
 * 기준 좌표 주변 매장 목록.
 *  ① 가까운 매장 POOL 개 (작은 반경부터 넓혀 가며) + ② 반경 안 리뷰 있는 매장 (별점·리뷰 순이 의미 있게)
 *  + 별점(place_stats) · 리뷰 수 · 리뷰 사진
 * reviewedKm: ② 리뷰 있는 매장을 모을 반경(km). 생략하면 ≈5.5km, null 이면 반경 제한 없음 (내 주변 '전체' · 전국)
 * withNearest: false 면 ① 생략 (전국 — 리뷰 없는 매장은 nationFeed 가 따로 이어 받는다)
 */
export async function fetchFeed(
  center: Point,
  f: FeedFilter,
  reviewedKm?: number | null,
  withNearest = true,
): Promise<FeedItem[]> {
  const supabase = createClient();
  const lngOf = (deg: number) => deg / Math.cos((center.lat * Math.PI) / 180);
  // 네모 범위가 원(반경)을 다 덮도록 살짝 여유를 둔다
  const reviewedDeg =
    reviewedKm === undefined ? REVIEWED_DEG : reviewedKm === null ? null : (reviewedKm / KM_PER_DEG) * 1.05;

  const nearest = async () => {
    let rows: Place[] = [];
    let lastError: unknown = null;
    for (const deg of STEPS_DEG) {
      let q = supabase
        .from("places")
        .select(PLACE_COLUMNS)
        .gte("lat", center.lat - deg)
        .lte("lat", center.lat + deg)
        .gte("lng", center.lng - lngOf(deg))
        .lte("lng", center.lng + lngOf(deg));
      if (f.kind === "type" && f.category !== "전체") q = q.or(categoryOrFilter(f.category));
      if (f.kind === "menu") q = q.or(menuOrFilter(f.menu));
      const { data, error } = await q.limit(300).overrideTypes<Place[], { merge: false }>();
      if (error) {
        // 넓은 반경 + 상호명 검색이 가끔 DB 시간 제한에 걸린다 → 그때까지 모은 결과로 (하나도 없으면 다음 반경)
        console.warn("[exploreFeed] 반경 조회 실패", deg, error.message);
        lastError = error;
        if (rows.length > 0) break;
        continue;
      }
      rows = data ?? [];
      if (rows.length >= POOL) break;
    }
    if (rows.length === 0 && lastError) throw lastError;
    return rows;
  };
  // 리뷰 행으로 매장을 모은다 — 리뷰가 1000개를 넘어도 빠지지 않게 1000개씩 나눠 받는다
  const reviewed = async () => {
    const out: Place[] = [];
    const or = orFilterOf(f);
    for (let from = 0; from < REVIEWED_MAX_ROWS; from += 1000) {
      let q = supabase.from("reviews").select(`place:places!inner(${PLACE_COLUMNS})`);
      if (reviewedDeg !== null) {
        q = q
          .gte("place.lat", center.lat - reviewedDeg)
          .lte("place.lat", center.lat + reviewedDeg)
          .gte("place.lng", center.lng - lngOf(reviewedDeg))
          .lte("place.lng", center.lng + lngOf(reviewedDeg));
      }
      // 업종·메뉴 조건도 DB 에서 먼저 거른다 (전국 리뷰를 모두 받아 화면에서 버리지 않게)
      if (or) q = q.or(or, { referencedTable: "place" });
      const { data, error } = await q
        .order("id", { ascending: true })
        .range(from, from + 999)
        .overrideTypes<{ place: Place }[], { merge: false }>();
      if (error) {
        console.error("[exploreFeed] 리뷰 매장 조회 실패", error);
        break;
      }
      const rows = data ?? [];
      rows.forEach((r) => out.push(r.place));
      if (rows.length < 1000) break;
    }
    return out;
  };

  const [near, rated] = await Promise.all([withNearest ? nearest() : [], reviewed()]);
  const byId = new Map<string, Place>();
  near
    .map((p) => pickPlace(p))
    .sort((a, b) => distanceMeters(center, a) - distanceMeters(center, b))
    .slice(0, POOL)
    .forEach((p) => byId.set(p.id, p));
  rated.forEach((p) => !byId.has(p.id) && byId.set(p.id, pickPlace(p)));
  const places = [...byId.values()].filter((p) => matchesFilter(p, f));
  if (places.length === 0) return [];

  // 별점 · 리뷰 수 · 리뷰 사진(최신순) — 매장 id 로 나눠 조회
  const ids = places.map((p) => p.id);
  const stats = new Map<string, { avg_rating: number | null; reviewer_count: number }>();
  const reviewCounts = new Map<string, number>();
  const reviewPhotos = new Map<string, string[]>();
  const chunks = Array.from({ length: Math.ceil(ids.length / 150) }, (_, i) => ids.slice(i * 150, i * 150 + 150));
  await Promise.all(
    chunks.map(async (chunk) => {
      const [s, r] = await Promise.all([
        supabase.from("place_stats").select("place_id, reviewer_count, avg_rating").in("place_id", chunk),
        supabase
          .from("reviews")
          .select("place_id, photo_url")
          .in("place_id", chunk)
          .order("created_at", { ascending: false })
          .limit(5000),
      ]);
      (s.data ?? []).forEach((row) => stats.set(row.place_id, row));
      (r.data ?? []).forEach((row) => {
        reviewCounts.set(row.place_id, (reviewCounts.get(row.place_id) ?? 0) + 1);
        if (row.photo_url) {
          const list = reviewPhotos.get(row.place_id) ?? [];
          if (list.length < MAX_PHOTOS) reviewPhotos.set(row.place_id, [...list, row.photo_url]);
        }
      });
    }),
  );
  return places.map((p) => ({
    ...p,
    avg_rating: stats.get(p.id)?.avg_rating ?? null,
    reviewer_count: stats.get(p.id)?.reviewer_count ?? 0,
    review_count: reviewCounts.get(p.id) ?? 0,
    photos: [...(p.image_url ? [p.image_url] : []), ...(reviewPhotos.get(p.id) ?? [])].slice(0, MAX_PHOTOS),
  }));
}
