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

function matches(p: Place, f: FeedFilter) {
  if (f.kind === "menu") return matchesMenu(p, f.menu);
  return f.category === "전체" || inCategory(p, f.category);
}

/**
 * 기준 좌표 주변 매장 목록.
 *  ① 가까운 매장 POOL 개 (작은 반경부터 넓혀 가며) + ② 반경 안 리뷰 있는 매장 (별점·리뷰 순이 의미 있게)
 *  + 별점(place_stats) · 리뷰 수 · 리뷰 사진
 * reviewedKm: ② 리뷰 있는 매장을 모을 반경(km). 생략하면 ≈5.5km, null 이면 반경 제한 없음 (내 주변 '전체')
 */
export async function fetchFeed(center: Point, f: FeedFilter, reviewedKm?: number | null): Promise<FeedItem[]> {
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
  const reviewed = async () => {
    let q = supabase.from("reviews").select(`place:places!inner(${PLACE_COLUMNS})`);
    if (reviewedDeg !== null) {
      q = q
        .gte("place.lat", center.lat - reviewedDeg)
        .lte("place.lat", center.lat + reviewedDeg)
        .gte("place.lng", center.lng - lngOf(reviewedDeg))
        .lte("place.lng", center.lng + lngOf(reviewedDeg));
    }
    const { data, error } = await q.limit(1000).overrideTypes<{ place: Place }[], { merge: false }>();
    if (error) {
      console.error("[exploreFeed] 리뷰 매장 조회 실패", error);
      return [];
    }
    return (data ?? []).map((r) => r.place);
  };

  const [near, rated] = await Promise.all([nearest(), reviewed()]);
  const byId = new Map<string, Place>();
  near
    .map((p) => pickPlace(p))
    .sort((a, b) => distanceMeters(center, a) - distanceMeters(center, b))
    .slice(0, POOL)
    .forEach((p) => byId.set(p.id, p));
  rated.forEach((p) => !byId.has(p.id) && byId.set(p.id, pickPlace(p)));
  const places = [...byId.values()].filter((p) => matches(p, f));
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
