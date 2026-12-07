import type { SupabaseClient } from "@supabase/supabase-js";
import { PLACE_COLUMNS, pickPlace, type Place } from "@/lib/places";
import { categoryOrFilter } from "@/lib/categories";

/** 한 번에 보여줄 매장 수 */
export const RECENT_PAGE = 30;
/** 리뷰를 한 번에 훑는 양 / 한 페이지를 채우려고 최대 몇 번까지 훑을지 */
const SCAN_BATCH = 200;
const MAX_SCANS = 4;

/** 최근 기록이 올라온 매장 한 장: 매장 + 별점(place_stats 가중 평균) + 리뷰 수 + 가장 최근 기록 */
export type RecentPlaceItem = Place & {
  avg_rating: number | null;
  reviewer_count: number;
  review_count: number;
  latest: { created_at: string; comment: string | null; photo_url: string | null };
};

export type RecentPage = {
  items: RecentPlaceItem[];
  /** 다음 페이지를 이어서 훑을 기준 시각 (이 시각보다 이전 리뷰부터). 더 없으면 null */
  nextBefore: string | null;
};

type ReviewRow = {
  place_id: string;
  created_at: string;
  comment: string | null;
  photo_url: string | null;
  place: Place;
};

/**
 * 최근 기록이 올라온 매장 (/explore?mode=recent).
 * reviews 를 created_at 최신순으로 훑어 place_id 중복을 빼고(매장마다 가장 최근 기록 1개) RECENT_PAGE 곳을 모은다.
 * 리뷰가 없는 매장은 애초에 섞이지 않는다. seen: 앞 페이지에서 이미 보여준 매장 id (다음 페이지에서 빼려고)
 */
export async function fetchRecentPlacePage(
  supabase: SupabaseClient,
  options: { category: string | null; before: string | null; seen: Set<string> },
): Promise<RecentPage> {
  const found = new Map<string, Omit<RecentPlaceItem, "avg_rating" | "reviewer_count" | "review_count">>();
  let before = options.before;
  let exhausted = false;

  for (let scan = 0; scan < MAX_SCANS && found.size < RECENT_PAGE; scan++) {
    let q = supabase
      .from("reviews")
      .select(`place_id, created_at, comment, photo_url, place:places!inner(${PLACE_COLUMNS})`)
      .order("created_at", { ascending: false })
      .limit(SCAN_BATCH);
    // 글로벌·아시안은 옛 '기타' + 이국 음식 상호명까지 (lib/categories.ts)
    if (options.category) q = q.or(categoryOrFilter(options.category), { referencedTable: "place" });
    if (before) q = q.lt("created_at", before);
    const { data, error } = await q.overrideTypes<ReviewRow[], { merge: false }>();
    if (error) throw error;
    const rows = data ?? [];
    let stoppedEarly = false;
    for (const r of rows) {
      if (found.size >= RECENT_PAGE) {
        stoppedEarly = true;
        break;
      }
      before = r.created_at; // 여기까지 훑었다 → 다음 페이지는 이보다 이전 리뷰부터
      if (options.seen.has(r.place_id) || found.has(r.place_id)) continue;
      found.set(r.place_id, {
        ...pickPlace(r.place),
        latest: { created_at: r.created_at, comment: r.comment, photo_url: r.photo_url },
      });
    }
    if (rows.length < SCAN_BATCH) {
      // DB 에 더 이전 리뷰가 없다. 이번 배치를 끝까지 다 훑었다면 더 불러올 것도 없다
      exhausted = !stoppedEarly;
      break;
    }
  }

  const places = [...found.values()];
  if (places.length === 0) return { items: [], nextBefore: exhausted ? null : before };

  // 별점(가중 평균 · 리뷰어 수) + 리뷰 개수
  const ids = places.map((p) => p.id);
  const [statsRes, countRes] = await Promise.all([
    supabase.from("place_stats").select("place_id, reviewer_count, avg_rating").in("place_id", ids),
    supabase.from("reviews").select("place_id").in("place_id", ids).limit(5000),
  ]);
  const stats = new Map<string, { avg_rating: number | null; reviewer_count: number }>();
  (statsRes.data ?? []).forEach((s) => stats.set(s.place_id, s));
  const counts = new Map<string, number>();
  (countRes.data ?? []).forEach((r) => counts.set(r.place_id, (counts.get(r.place_id) ?? 0) + 1));

  return {
    items: places.map((p) => ({
      ...p,
      avg_rating: stats.get(p.id)?.avg_rating ?? null,
      reviewer_count: stats.get(p.id)?.reviewer_count ?? 0,
      review_count: counts.get(p.id) ?? 1,
    })),
    nextBefore: exhausted ? null : before,
  };
}

/** 기록 시점: "방금 전" / "N분 전" / "N시간 전" / "N일 전" / "12월 6일" / (해가 다르면) "2025년 12월 6일" */
export function recordedAgo(iso: string, now = Date.now()) {
  const at = new Date(iso);
  const min = Math.floor((now - at.getTime()) / 60_000);
  if (min < 1) return "방금 전";
  if (min < 60) return `${min}분 전`;
  const hour = Math.floor(min / 60);
  if (hour < 24) return `${hour}시간 전`;
  const day = Math.floor(hour / 24);
  if (day < 7) return `${day}일 전`;
  const md = `${at.getMonth() + 1}월 ${at.getDate()}일`;
  return at.getFullYear() === new Date(now).getFullYear() ? md : `${at.getFullYear()}년 ${md}`;
}
