import type { SupabaseClient } from "@supabase/supabase-js";
import { PLACE_COLUMNS, pickPlace, type Place } from "@/lib/places";

/** 홈 '최근 기록이 올라온 매장' 개수 (나머지는 더보기 → /explore) */
export const HOME_LIST_LIMIT = 3;

export type HomeStats = { avg_rating: number | null; reviewer_count: number };
/** place_id → 공식 별점 (서버→브라우저로 넘길 수 있게 Map 대신 일반 객체) */
export type HomeStatsMap = Record<string, HomeStats>;

/** 최근 기록이 올라온 매장 + 그 매장의 가장 최근 기록(작성 시각 · 한 줄 평 · 사진) */
export type RecentPlace = Place & {
  latest: { created_at: string; comment: string | null; photo_url: string | null };
};

/** 최근 기록이 올라온 매장 (최근 리뷰 30개에서 매장 중복을 빼고 앞에서 LIMIT 개, 매장마다 가장 최근 기록 1개) */
export async function fetchRecentPlaces(supabase: SupabaseClient): Promise<RecentPlace[]> {
  const { data, error } = await supabase
    .from("reviews")
    .select(`place_id, created_at, comment, photo_url, place:places(${PLACE_COLUMNS})`)
    .order("created_at", { ascending: false })
    .limit(30)
    .overrideTypes<
      { place_id: string; created_at: string; comment: string | null; photo_url: string | null; place: Place | null }[],
      { merge: false }
    >();
  if (error) throw error;
  const seen = new Map<string, RecentPlace>();
  (data ?? []).forEach((r) => {
    if (!r.place || seen.has(r.place.id)) return;
    seen.set(r.place.id, {
      ...pickPlace(r.place),
      latest: { created_at: r.created_at, comment: r.comment, photo_url: r.photo_url },
    });
  });
  return [...seen.values()].slice(0, HOME_LIST_LIMIT);
}

/** 내 북마크 매장 (최근 순 LIMIT 개) */
export async function fetchBookmarkPlaces(supabase: SupabaseClient, userId: string): Promise<Place[]> {
  const { data, error } = await supabase
    .from("bookmarks")
    .select(`place:places(${PLACE_COLUMNS})`)
    .eq("user_id", userId)
    .order("created_at", { ascending: false })
    .limit(HOME_LIST_LIMIT)
    .overrideTypes<{ place: Place | null }[], { merge: false }>();
  if (error) throw error;
  return (data ?? []).flatMap((r) => (r.place ? [pickPlace(r.place)] : []));
}

/**
 * 지역 안에서 최근 기록이 올라온 매장 (홈 '우리동네' · '다른 지역' 탭).
 * 기준 좌표 ± km 네모 안 매장의 최근 리뷰 120개 → accept(지역 판정)를 통과한 매장만, 매장 중복 빼고 LIMIT 개.
 */
export async function fetchRecentPlacesWithin(
  supabase: SupabaseClient,
  center: { lat: number; lng: number },
  km: number,
  accept: (p: { lat: number; lng: number }) => boolean,
): Promise<RecentPlace[]> {
  const dLat = km / 111;
  const dLng = dLat / Math.cos((center.lat * Math.PI) / 180);
  const { data, error } = await supabase
    .from("reviews")
    .select(`place_id, created_at, comment, photo_url, place:places!inner(${PLACE_COLUMNS})`)
    .gte("place.lat", center.lat - dLat)
    .lte("place.lat", center.lat + dLat)
    .gte("place.lng", center.lng - dLng)
    .lte("place.lng", center.lng + dLng)
    .order("created_at", { ascending: false })
    .limit(120)
    .overrideTypes<
      { place_id: string; created_at: string; comment: string | null; photo_url: string | null; place: Place | null }[],
      { merge: false }
    >();
  if (error) throw error;
  const seen = new Map<string, RecentPlace>();
  for (const r of data ?? []) {
    if (!r.place || seen.has(r.place.id) || !accept(r.place)) continue;
    seen.set(r.place.id, { ...pickPlace(r.place), latest: { created_at: r.created_at, comment: r.comment, photo_url: r.photo_url } });
    if (seen.size >= HOME_LIST_LIMIT) break;
  }
  return [...seen.values()];
}

/** 작성 시각 → "방금 전" / "N분 전" / "N시간 전" / "N일 전" / "2026.11.30" */
export function timeAgo(iso: string) {
  const diff = Date.now() - new Date(iso).getTime();
  const min = Math.floor(diff / 60_000);
  if (min < 1) return "방금 전";
  if (min < 60) return `${min}분 전`;
  const hour = Math.floor(min / 60);
  if (hour < 24) return `${hour}시간 전`;
  const day = Math.floor(hour / 24);
  if (day < 7) return `${day}일 전`;
  return iso.slice(0, 10).replace(/-/g, ".");
}

/** 매장들의 공식 별점 (place_stats) */
export async function fetchHomeStats(supabase: SupabaseClient, placeIds: string[]): Promise<HomeStatsMap> {
  const stats: HomeStatsMap = {};
  if (placeIds.length === 0) return stats;
  const { data, error } = await supabase
    .from("place_stats")
    .select("place_id, reviewer_count, avg_rating")
    .in("place_id", placeIds);
  if (error) throw error;
  (data ?? []).forEach((s) => (stats[s.place_id] = { avg_rating: s.avg_rating, reviewer_count: s.reviewer_count }));
  return stats;
}

/** 전체 기록(리뷰) 수 */
export async function fetchReviewCount(supabase: SupabaseClient): Promise<number> {
  const { count, error } = await supabase.from("reviews").select("id", { count: "exact", head: true });
  if (error) throw error;
  return count ?? 0;
}
