import type { SupabaseClient } from "@supabase/supabase-js";
import { PLACE_COLUMNS, pickPlace, type Place } from "@/lib/places";
import { withOptionalColumns } from "@/lib/optionalColumns";

/**
 * 홈 상단 [5.0] · [요즘 핫] 전용 페이지(/five-star, /hot) 집계.
 * 별점은 언제나 place_stats(가중 평균 공식 별점) 그대로 — 여기서 새로 계산하지 않는다.
 *
 *  5.0: 별점 5.0 리뷰가 있는 매장 → 그 매장 리뷰 전체에서 유저별 '최신' 리뷰(visited_at → created_at 순, place_stats 와 같은 기준)가
 *       5.0 인 서로 다른 유저 수(fiveCount ≥ 1). 4.5 로 내려 교체한 기록은 최신이 4.5 라 빠진다.
 *  요즘 핫: 최근 30일 기록을 한 번 받아 14일 · 30일 점수를 화면에서 고른다 (hotItems).
 *       점수 = 기간 내 서로 다른 리뷰어 ×3 + 북마크 ×1.5 + 리뷰 좋아요 ×1 + 5.0 헌정 ×2, 기간 평균 별점 3.0 미만 제외.
 */

export type RankStats = { avg_rating: number | null; reviewer_count: number };
export type RankPlace = Place & RankStats & { review_count: number };

const DAY = 86_400_000;
const CHUNK = 150;

type ReviewRow = {
  id: string;
  user_id: string;
  place_id: string;
  rating: number;
  visited_at: string;
  created_at: string;
  comment: string | null;
  photo_url: string | null;
  hall_of_fame_note?: string | null;
  hall_of_fame_photo_url?: string | null;
};
const REVIEW_BASE = "id, user_id, place_id, rating, visited_at, created_at, comment, photo_url";
const HOF_COLUMNS = ["hall_of_fame_note", "hall_of_fame_photo_url"];

const chunks = <T,>(list: T[]) => Array.from({ length: Math.ceil(list.length / CHUNK) }, (_, i) => list.slice(i * CHUNK, i * CHUNK + CHUNK));

/** 매장들의 리뷰 전부 (최신순: visited_at → created_at) */
async function fetchPlaceReviews(supabase: SupabaseClient, placeIds: string[]): Promise<ReviewRow[]> {
  const parts = await Promise.all(
    chunks(placeIds).map(async (ids) => {
      const { data, error } = await withOptionalColumns(HOF_COLUMNS, (cols) =>
        supabase
          .from("reviews")
          .select([REVIEW_BASE, ...cols].join(", "))
          .in("place_id", ids)
          .order("visited_at", { ascending: false })
          .order("created_at", { ascending: false })
          .limit(5000)
          .overrideTypes<ReviewRow[], { merge: false }>(),
      );
      if (error) throw error;
      return data ?? [];
    }),
  );
  // 조각마다 정렬돼 있으므로 매장 단위로는 최신순이 유지된다
  return parts.flat();
}

/** 유저 · 매장별 최신 리뷰 1개 (rows 는 최신순) */
function latestByUserPlace(rows: ReviewRow[]) {
  const latest = new Map<string, ReviewRow>();
  for (const r of rows) {
    const key = `${r.user_id}|${r.place_id}`;
    if (!latest.has(key)) latest.set(key, r);
  }
  return [...latest.values()];
}

/** 매장 정보 + 공식 별점(place_stats) */
async function fetchPlacesWithStats(supabase: SupabaseClient, placeIds: string[]) {
  const places = new Map<string, Place>();
  const stats = new Map<string, RankStats>();
  await Promise.all(
    chunks(placeIds).map(async (ids) => {
      const [p, s] = await Promise.all([
        supabase.from("places").select(PLACE_COLUMNS).in("id", ids).overrideTypes<Place[], { merge: false }>(),
        supabase.from("place_stats").select("place_id, reviewer_count, avg_rating").in("place_id", ids),
      ]);
      if (p.error) throw p.error;
      (p.data ?? []).forEach((row) => places.set(row.id, pickPlace(row)));
      (s.data ?? []).forEach((row) => stats.set(row.place_id, { avg_rating: row.avg_rating, reviewer_count: row.reviewer_count }));
    }),
  );
  return { places, stats };
}

/**
 * 매장별 전체 찜(북마크) 수 — supabase/hot_bookmarks.sql 의 place_bookmark_counts RPC (bookmarks 는 본인 것만 조회 가능해서).
 * 0 인 매장은 Map 에 없다. available=false 면 RPC 가 없거나 실패 (찜 많은 순은 별점 순으로 대신 정렬).
 */
export async function fetchBookmarkCounts(
  supabase: SupabaseClient,
  placeIds: string[],
): Promise<{ counts: Map<string, number>; available: boolean }> {
  const counts = new Map<string, number>();
  const ids = [...new Set(placeIds)];
  if (ids.length === 0) return { counts, available: true };
  const parts = Array.from({ length: Math.ceil(ids.length / 500) }, (_, i) => ids.slice(i * 500, i * 500 + 500));
  const results = await Promise.all(parts.map((part) => supabase.rpc("place_bookmark_counts", { p_place_ids: part })));
  let available = true;
  for (const { data, error } of results) {
    if (error) {
      available = false;
      continue;
    }
    for (const r of (data ?? []) as { place_id: string; bookmark_count: number }[]) counts.set(r.place_id, Number(r.bookmark_count));
  }
  if (!available) console.warn("[placeRankings] 찜 수 조회 실패 (supabase/hot_bookmarks.sql 실행 여부 확인)");
  return { counts, available };
}

const clean = (s: string | null | undefined) => s?.replace(/\s+/g, " ").trim() || null;

// ───────────────────────── 5.0 ─────────────────────────

export type FiveStarItem = RankPlace & {
  /** 이 매장의 최신 리뷰가 5.0 인 유저들 */
  fiveUsers: string[];
  fiveCount: number;
  /** 가장 최근 5.0 기록 시각 (최근순 정렬) */
  latestFiveAt: string;
  /** 명예의 전당 한 줄 평 → 없으면 5.0 리뷰 한 줄 */
  note: string | null;
  noteIsHallOfFame: boolean;
  /** 금박 액자 사진: 명예의 전당 사진 → 매장 대표 사진 → 5.0 리뷰 사진 */
  framePhoto: string | null;
};

export async function fetchFiveStarRanking(supabase: SupabaseClient): Promise<FiveStarItem[]> {
  const { data, error } = await supabase.from("reviews").select("place_id").eq("rating", 5).limit(10000);
  if (error) throw error;
  const candidateIds = [...new Set((data ?? []).map((r) => r.place_id as string))];
  if (candidateIds.length === 0) return [];

  const rows = await fetchPlaceReviews(supabase, candidateIds);
  const reviewCount = new Map<string, number>();
  rows.forEach((r) => reviewCount.set(r.place_id, (reviewCount.get(r.place_id) ?? 0) + 1));
  // 최신 리뷰가 5.0 인 것만 (작성 시각 최신순으로 — 한 줄 평 · 사진은 가장 최근 것부터 찾는다)
  const fives = latestByUserPlace(rows)
    .filter((r) => Number(r.rating) === 5)
    .sort((a, b) => b.created_at.localeCompare(a.created_at));
  const byPlace = new Map<string, ReviewRow[]>();
  fives.forEach((r) => byPlace.set(r.place_id, [...(byPlace.get(r.place_id) ?? []), r]));
  if (byPlace.size === 0) return [];

  const { places, stats } = await fetchPlacesWithStats(supabase, [...byPlace.keys()]);
  const items: FiveStarItem[] = [];
  for (const [placeId, list] of byPlace) {
    const place = places.get(placeId);
    if (!place) continue;
    const hof = list.find((r) => clean(r.hall_of_fame_note));
    const commented = list.find((r) => clean(r.comment));
    items.push({
      ...place,
      avg_rating: stats.get(placeId)?.avg_rating ?? null,
      reviewer_count: stats.get(placeId)?.reviewer_count ?? 0,
      review_count: reviewCount.get(placeId) ?? 0,
      fiveUsers: list.map((r) => r.user_id),
      fiveCount: list.length,
      latestFiveAt: list[0].created_at,
      note: clean(hof?.hall_of_fame_note) ?? clean(commented?.comment),
      noteIsHallOfFame: !!hof,
      framePhoto:
        list.find((r) => r.hall_of_fame_photo_url)?.hall_of_fame_photo_url ??
        place.image_url ??
        list.find((r) => r.photo_url)?.photo_url ??
        null,
    });
  }
  return items;
}

// ───────────────────────── 요즘 핫 ─────────────────────────

/** 급상승 점수 가중치 */
export const HOT_WEIGHTS = { reviewer: 3, bookmark: 1.5, like: 1, five: 2 } as const;
/** 기간 평균 별점이 이보다 낮으면 제외 (악평 급증 방지) */
export const HOT_MIN_AVG = 3.0;
export type HotWindow = 14 | 30;

type PeriodReview = Pick<ReviewRow, "id" | "user_id" | "place_id" | "rating" | "created_at" | "comment" | "photo_url">;

export type HotData = {
  now: number;
  reviews: PeriodReview[];
  likes: { place_id: string; created_at: string }[];
  bookmarks: Record<HotWindow, Map<string, number>>;
  /** recent_bookmark_counts RPC 가 있는지 (hot_bookmarks.sql) */
  bookmarksAvailable: boolean;
  /** 기간 안에 '최신 5.0'이 된 리뷰 id (5.0 헌정) */
  fiveReviewIds: Set<string>;
  /** 보강용: 최근 기록이 올라온 매장 (최신순) */
  recentPlaceIds: string[];
  /** 보강 매장의 최근 평균 별점: 최근 30일 기록 평균, 30일 안에 기록이 없으면 받아 온 최신 기록들의 평균 */
  recentAvg: Map<string, number>;
  places: Map<string, Place>;
  stats: Map<string, RankStats>;
  reviewCount: Map<string, number>;
  /** 매장별 전체 찜 수 (찜 많은 순 · "찜 N") */
  bookmarkTotals: Map<string, number>;
  bookmarkTotalsAvailable: boolean;
  /** 매장의 가장 최근 기록 (보강 매장 포함) */
  latest: Map<string, PeriodReview>;
};

const averageRating = (list: { rating: number }[]) => list.reduce((s, r) => s + Number(r.rating), 0) / list.length;

/** 매장별 평균 별점 */
function averageByPlace(rows: PeriodReview[]) {
  const groups = new Map<string, PeriodReview[]>();
  for (const r of rows) groups.set(r.place_id, [...(groups.get(r.place_id) ?? []), r]);
  return new Map([...groups].map(([id, list]) => [id, averageRating(list)]));
}

export async function fetchHotData(supabase: SupabaseClient): Promise<HotData> {
  const now = Date.now();
  const since = (days: number) => new Date(now - days * DAY).toISOString();

  const [rev, likeRes, bm14, bm30, recentRes] = await Promise.all([
    supabase
      .from("reviews")
      .select("id, user_id, place_id, rating, created_at, comment, photo_url")
      .gte("created_at", since(30))
      .order("created_at", { ascending: false })
      .limit(5000)
      .overrideTypes<PeriodReview[], { merge: false }>(),
    supabase
      .from("review_likes")
      .select("created_at, review:reviews!inner(place_id)")
      .gte("created_at", since(30))
      .limit(10000)
      .overrideTypes<{ created_at: string; review: { place_id: string } | null }[], { merge: false }>(),
    supabase.rpc("recent_bookmark_counts", { p_since: since(14) }),
    supabase.rpc("recent_bookmark_counts", { p_since: since(30) }),
    supabase
      .from("reviews")
      .select("id, user_id, place_id, rating, created_at, comment, photo_url")
      .order("created_at", { ascending: false })
      .limit(200)
      .overrideTypes<PeriodReview[], { merge: false }>(),
  ]);
  if (rev.error) throw rev.error;
  if (likeRes.error) console.warn("[placeRankings] 좋아요 집계 실패", likeRes.error.message);
  const bookmarksAvailable = !bm14.error && !bm30.error;
  if (!bookmarksAvailable) console.warn("[placeRankings] 북마크 집계 없음 (supabase/hot_bookmarks.sql 실행 여부 확인)");
  const toMap = (rows: unknown) =>
    new Map(((rows ?? []) as { place_id: string; bookmark_count: number }[]).map((r) => [r.place_id, Number(r.bookmark_count)]));

  const reviews = rev.data ?? [];
  const recent = recentRes.data ?? [];
  const periodPlaceIds = [...new Set(reviews.map((r) => r.place_id))];
  const recentPlaceIds = [...new Set(recent.map((r) => r.place_id))];
  const allIds = [...new Set([...periodPlaceIds, ...recentPlaceIds])];

  const [allRows, { places, stats }, totals] = await Promise.all([
    allIds.length ? fetchPlaceReviews(supabase, allIds) : Promise.resolve([] as ReviewRow[]),
    allIds.length ? fetchPlacesWithStats(supabase, allIds) : Promise.resolve({ places: new Map(), stats: new Map() }),
    fetchBookmarkCounts(supabase, allIds),
  ]);
  const periodIds = new Set(reviews.map((r) => r.id));
  const fiveReviewIds = new Set(
    latestByUserPlace(allRows)
      .filter((r) => Number(r.rating) === 5 && periodIds.has(r.id))
      .map((r) => r.id),
  );
  const reviewCount = new Map<string, number>();
  allRows.forEach((r) => reviewCount.set(r.place_id, (reviewCount.get(r.place_id) ?? 0) + 1));
  const latest = new Map<string, PeriodReview>();
  [...reviews, ...recent]
    .sort((a, b) => b.created_at.localeCompare(a.created_at))
    .forEach((r) => !latest.has(r.place_id) && latest.set(r.place_id, r));

  return {
    now,
    reviews,
    likes: (likeRes.data ?? []).flatMap((l) => (l.review ? [{ place_id: l.review.place_id, created_at: l.created_at }] : [])),
    bookmarks: { 14: bookmarksAvailable ? toMap(bm14.data) : new Map(), 30: bookmarksAvailable ? toMap(bm30.data) : new Map() },
    bookmarksAvailable,
    fiveReviewIds,
    recentPlaceIds,
    recentAvg: new Map([...averageByPlace(recent), ...averageByPlace(reviews)]), // 30일 평균이 있으면 그것으로
    places,
    stats,
    reviewCount,
    bookmarkTotals: totals.counts,
    bookmarkTotalsAvailable: totals.available,
    latest,
  };
}

export type HotItem = RankPlace & {
  score: number;
  /** 전체 찜 수 */
  bookmarkTotal: number;
  /** 기간 내 서로 다른 리뷰어 · 리뷰 수 · 북마크 · 좋아요 · 5.0 헌정 */
  periodReviewers: number;
  periodReviews: number;
  bookmarks: number;
  likes: number;
  fiveStars: number;
  periodAvg: number | null;
  latestAt: string;
  latestComment: string | null;
  photo: string | null;
  /** 기간 집계가 아니라 '최신 기록 순'으로 보강한 매장 */
  supplemented: boolean;
};

function basePlace(d: HotData, id: string): RankPlace | null {
  const p = d.places.get(id);
  if (!p) return null;
  return {
    ...p,
    avg_rating: d.stats.get(id)?.avg_rating ?? null,
    reviewer_count: d.stats.get(id)?.reviewer_count ?? 0,
    review_count: d.reviewCount.get(id) ?? 0,
  };
}
const totalOf = (d: HotData, id: string) => d.bookmarkTotals.get(id) ?? 0;

/** 기간(14 · 30일) 급상승 목록 — 점수 높은 순 */
export function hotItems(d: HotData, days: HotWindow): HotItem[] {
  const since = new Date(d.now - days * DAY).toISOString();
  const groups = new Map<string, PeriodReview[]>();
  for (const r of d.reviews) if (r.created_at >= since) groups.set(r.place_id, [...(groups.get(r.place_id) ?? []), r]);
  const likes = new Map<string, number>();
  for (const l of d.likes) if (l.created_at >= since) likes.set(l.place_id, (likes.get(l.place_id) ?? 0) + 1);

  const items: HotItem[] = [];
  for (const [id, list] of groups) {
    const base = basePlace(d, id);
    if (!base) continue;
    const periodAvg = averageRating(list);
    if (periodAvg < HOT_MIN_AVG) continue;
    const periodReviewers = new Set(list.map((r) => r.user_id)).size;
    const bookmarks = d.bookmarks[days].get(id) ?? 0;
    const likeCount = likes.get(id) ?? 0;
    const fiveStars = new Set(list.filter((r) => d.fiveReviewIds.has(r.id)).map((r) => r.user_id)).size;
    const latest = list[0]; // 최신순으로 받았다
    items.push({
      ...base,
      bookmarkTotal: totalOf(d, id),
      score:
        periodReviewers * HOT_WEIGHTS.reviewer +
        bookmarks * HOT_WEIGHTS.bookmark +
        likeCount * HOT_WEIGHTS.like +
        fiveStars * HOT_WEIGHTS.five,
      periodReviewers,
      periodReviews: list.length,
      bookmarks,
      likes: likeCount,
      fiveStars,
      periodAvg,
      latestAt: latest.created_at,
      latestComment: clean(list.find((r) => clean(r.comment))?.comment),
      photo: base.image_url ?? list.find((r) => r.photo_url)?.photo_url ?? null,
      supplemented: false,
    });
  }
  return items.sort((a, b) => b.score - a.score || b.latestAt.localeCompare(a.latestAt));
}

/** 보강용: 최신 기록이 올라온 매장 (exclude 에 든 매장 · 최근 평균 별점 3.0 미만 제외, 최신순) */
export function recentSupplement(d: HotData, exclude: Set<string>): HotItem[] {
  const out: HotItem[] = [];
  for (const id of d.recentPlaceIds) {
    if (exclude.has(id)) continue;
    // hotItems 에서 악평으로 빠진 매장이 보강으로 다시 들어오지 않게 같은 기준으로 거른다
    if ((d.recentAvg.get(id) ?? 0) < HOT_MIN_AVG) continue;
    const base = basePlace(d, id);
    const latest = d.latest.get(id);
    if (!base || !latest) continue;
    out.push({
      ...base,
      bookmarkTotal: totalOf(d, id),
      score: 0,
      periodReviewers: 0,
      periodReviews: 0,
      bookmarks: 0,
      likes: 0,
      fiveStars: 0,
      periodAvg: null,
      latestAt: latest.created_at,
      latestComment: clean(latest.comment),
      photo: base.image_url ?? latest.photo_url ?? null,
      supplemented: true,
    });
  }
  return out;
}

/** "방금 전" / "N분 전" / "N시간 전" / "N일 전" / "2026.11.30" */
export function agoText(iso: string, now = Date.now()) {
  const min = Math.floor((now - new Date(iso).getTime()) / 60_000);
  if (min < 1) return "방금 전";
  if (min < 60) return `${min}분 전`;
  const hour = Math.floor(min / 60);
  if (hour < 24) return `${hour}시간 전`;
  const day = Math.floor(hour / 24);
  if (day < 7) return `${day}일 전`;
  return iso.slice(0, 10).replace(/-/g, ".");
}
