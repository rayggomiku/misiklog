import type { SupabaseClient } from "@supabase/supabase-js";
import { withOptionalColumns } from "@/lib/optionalColumns";
import { isOfficial, type RatingStats } from "@/lib/ratingTier";
import { DEFAULT_TRUST_WEIGHT, QUICK_RATING_FACTOR, RATING_PRIOR } from "@/lib/spoonGrade";

/**
 * 예상 평점 — "내가 이 식당에 남길 것 같은 별점" (화면: components/place/PredictedRating.tsx)
 *
 * 도출 조건 (둘 다 만족해야 계산, 아니면 null)
 *  1) 식당이 공식 별점 공개 상태 (서로 다른 리뷰어 3명 이상, lib/ratingTier) — '평가 중'·참고 별점 매장은 절대 계산하지 않음
 *  2) 로그인 유저가 쓴 리뷰가 총 MIN_MY_REVIEWS(20)개 이상
 *
 * 계산식 (0.5~5.0, 소수 첫째 자리 반올림)
 *   기준점  base = (1 − β) × S_place + β × S_trusted
 *     S_place   = 공식 별점 (place_stats.avg_rating — 유저당 최신 리뷰 1개, trust_weight 가중 베이지안 평균)
 *     S_trusted = 그 매장 리뷰어 중 trust_weight ≥ 1.2 인 사람들의 가중 평균 (없으면 β = 0 → S_place 그대로)
 *     β         = 신뢰 리뷰어 1명 0.2 · 2명 이상 0.35
 *   성향 보정 + α × (μ_u − μ_global)
 *     μ_u      = 내 별점 평균 (다른 매장, 매장당 최신 리뷰 1개)
 *     μ_global = 전체 리뷰 별점 평균 (최근 리뷰 최대 1000개 표본 — 표본이 적거나 3초 안에 못 받거나 실패하면 RATING_PRIOR.score)
 *     α        = 0.4 × n / (n + 10)  (n = 내가 평가한 다른 매장 수 → 20곳 0.27 · 50곳 0.33 · 최대 0.4 에 수렴)
 *     보정 폭은 ±0.5 로 제한
 * 폴백: 신뢰 리뷰어 없음 · 매장 리뷰 조회 실패 → β = 0 / 전체 평균 누락 → 기본값 / 다른 매장 기록 없음 → 보정 0
 *       → 조건(공식 별점 + 내 리뷰 20개 이상)만 맞으면 항상 S_place 기반 값이 나온다.
 * 내 리뷰 수(userReviewCount)는 DB 정확한 개수(count: exact)로 센다.
 */

/** 예상 평점을 여는 데 필요한 내 리뷰 수 */
export const MIN_MY_REVIEWS = 20;
/** 신뢰도 높은 리뷰어 기준 (스푼 4단계 골드의 기본 가중치) */
export const TRUSTED_MIN_WEIGHT = 1.2;
const ALPHA_MAX = 0.4;
const ALPHA_HALF = 10;
const MAX_BIAS_SHIFT = 0.5;
const GLOBAL_SAMPLE = 1000;
const GLOBAL_MIN_SAMPLE = 30;
const GLOBAL_TIMEOUT_MS = 3000;

export type PlaceReviewEntry = { rating: number; weight: number | null; quickOnly?: boolean | null };


export type PredictionState =
  | { kind: "hidden" } // 평가 중 · 참고 별점 · 비로그인 · 내 리뷰 조회 실패
  | { kind: "locked"; myReviewCount: number } // 공식 별점 매장이지만 내 리뷰 20개 미만
  | { kind: "ready"; rating: number };

const round1 = (x: number) => Math.round(x * 10) / 10;
const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));
const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;

/** 순수 계산: 조건을 못 채우면 null, 채우면 0.5~5.0 (소수 첫째 자리) */
export function predictRating(input: {
  stats: RatingStats;
  /** 내가 쓴 리뷰 총 개수 */
  userReviewCount: number;
  /** 그 매장 리뷰어별 최신 리뷰 1개 (나 제외 · 조회 실패면 빈 배열 → 공식 별점만으로 계산) */
  placeEntries: PlaceReviewEntry[];
  /** 다른 매장들에 남긴 내 최신 별점 (매장당 1개) */
  myRatings: number[];
  globalMean: number;
}): number | null {
  const { stats, userReviewCount, placeEntries, myRatings } = input;
  if (!isOfficial(stats)) return null;
  if (userReviewCount < MIN_MY_REVIEWS) return null;

  const sPlace = Number(stats!.avg_rating);
  if (!Number.isFinite(sPlace)) return null;
  const globalMean = Number.isFinite(input.globalMean) ? input.globalMean : RATING_PRIOR.score;

  // 신뢰도 높은 소수 리뷰어의 가중 평균
  const trusted = placeEntries.filter((e) => Number(e.weight ?? DEFAULT_TRUST_WEIGHT) >= TRUSTED_MIN_WEIGHT);
  let sTrusted: number | null = null;
  if (trusted.length > 0) {
    let num = 0;
    let den = 0;
    for (const e of trusted) {
      const w = Number(e.weight ?? DEFAULT_TRUST_WEIGHT) * (e.quickOnly ? QUICK_RATING_FACTOR : 1);
      num += w * Number(e.rating);
      den += w;
    }
    if (den > 0 && Number.isFinite(num / den)) sTrusted = num / den;
  }
  const beta = sTrusted === null ? 0 : trusted.length >= 2 ? 0.35 : 0.2;
  const base = (1 - beta) * sPlace + beta * (sTrusted ?? sPlace);

  // 내 성향 보정
  // (다른 매장 기록이 없으면 보정 0 — null 로 떨어뜨리지 않는다)
  const n = myRatings.length;
  const alpha = (ALPHA_MAX * n) / (n + ALPHA_HALF);
  const avgMine = n === 0 ? NaN : mean(myRatings);
  const shift = !Number.isFinite(avgMine) ? 0 : clamp(alpha * (avgMine - globalMean), -MAX_BIAS_SHIFT, MAX_BIAS_SHIFT);

  return clamp(round1(base + shift), 0.5, 5.0);
}

// ── 조회 ─────────────────────────────────────────

type Row = {
  user_id: string;
  place_id?: string;
  rating: number;
  visited_at: string;
  created_at: string;
  quick_only?: boolean | null;
  user?: { trust_weight: number | null } | null;
};

const isNewer = (a: Row, b: Row) =>
  a.visited_at !== b.visited_at ? a.visited_at > b.visited_at : a.created_at > b.created_at;

/** key 별 최신 리뷰 1개 */
function latestBy(rows: Row[], key: (r: Row) => string) {
  const m = new Map<string, Row>();
  for (const r of rows) {
    const k = key(r);
    const prev = m.get(k);
    if (!prev || isNewer(r, prev)) m.set(k, r);
  }
  return [...m.values()];
}

let globalMeanCache: Promise<number> | null = null;

/** 전체 리뷰 평균 별점 (최근 리뷰 표본, 세션 동안 한 번만 조회). 실패해도 reject 하지 않는다 */
function fetchGlobalMean(supabase: SupabaseClient): Promise<number> {
  if (!globalMeanCache) {
    globalMeanCache = Promise.resolve(
      supabase.from("reviews").select("rating").order("created_at", { ascending: false }).limit(GLOBAL_SAMPLE),
    ).then(
      ({ data, error }) => {
        if (error) globalMeanCache = null; // 실패면 다음에 다시
        if (error || !data || data.length < GLOBAL_MIN_SAMPLE) return RATING_PRIOR.score;
        const m = mean(data.map((r) => Number(r.rating)));
        return Number.isFinite(m) ? m : RATING_PRIOR.score;
      },
      () => {
        globalMeanCache = null;
        return RATING_PRIOR.score;
      },
    );
  }
  // 늦어지면 기본값으로 먼저 계산 (조회는 계속돼 다음 번엔 캐시 값 사용)
  return Promise.race([
    globalMeanCache,
    new Promise<number>((resolve) => setTimeout(() => resolve(RATING_PRIOR.score), GLOBAL_TIMEOUT_MS)),
  ]);
}

/**
 * 화면용: 로그인 유저 · 매장 별점 상태를 보고 예상 평점을 조회 · 계산.
 * 공식 별점이 아니거나 비로그인이면 DB 조회 없이 hidden.
 */
export async function fetchPrediction(
  supabase: SupabaseClient,
  placeId: string,
  stats: RatingStats,
  myId: string | null,
): Promise<PredictionState> {
  if (!myId || !isOfficial(stats)) return { kind: "hidden" };

  const [mineRes, placeRes, globalMean] = await Promise.all([
    // count: exact → 내 리뷰 총 개수는 행 제한(최대 1000행)과 무관하게 정확히
    supabase
      .from("reviews")
      .select("user_id, place_id, rating, visited_at, created_at", { count: "exact" })
      .eq("user_id", myId)
      .order("created_at", { ascending: false })
      .limit(1000)
      .overrideTypes<Row[], { merge: false }>(),
    withOptionalColumns(["quick_only"], (enabled) =>
      supabase
        .from("reviews")
        .select(
          ["user_id, rating, visited_at, created_at", ...enabled, "user:users!reviews_user_id_fkey(trust_weight)"].join(", "),
        )
        .eq("place_id", placeId)
        .limit(1000)
        .overrideTypes<Row[], { merge: false }>(),
    ).catch((e: unknown) => ({ data: null, error: { message: String(e) } })),
    fetchGlobalMean(supabase),
  ]);
  // 내 리뷰 수를 모르면 판단할 수 없으니 숨김
  if (mineRes.error) {
    console.error("[predictedRating] 내 리뷰 조회 실패", mineRes.error);
    return { kind: "hidden" };
  }
  // 매장 리뷰어 조회 실패는 숨기지 않고 신뢰 리뷰어 블렌딩만 건너뛴다 (공식 별점 + 내 성향만으로 계산)
  if (placeRes.error) console.error("[predictedRating] 매장 리뷰 조회 실패 — 공식 별점만으로 계산", placeRes.error);

  const myRows = mineRes.data ?? [];
  const userReviewCount = Math.max(mineRes.count ?? 0, myRows.length);
  if (userReviewCount < MIN_MY_REVIEWS) return { kind: "locked", myReviewCount: userReviewCount };

  // 이미 평가한 매장이어도 예상 평점은 보여준다 — 내 성향은 이 매장을 뺀 다른 매장 기록으로,
  // 신뢰 리뷰어 그룹에서도 나는 뺀다 (내 별점이 예상에 그대로 섞이지 않게)
  const myRatings = latestBy(
    myRows.filter((r) => r.place_id !== placeId),
    (r) => r.place_id ?? "",
  ).map((r) => Number(r.rating));
  const placeRows = placeRes.error ? [] : (placeRes.data ?? []);
  const placeEntries = latestBy(
    placeRows.filter((r) => r.user_id !== myId),
    (r) => r.user_id,
  ).map((r) => ({
    rating: Number(r.rating),
    weight: r.user?.trust_weight ?? null,
    quickOnly: r.quick_only,
  }));

  const rating = predictRating({ stats, userReviewCount, placeEntries, myRatings, globalMean });
  return rating === null ? { kind: "hidden" } : { kind: "ready", rating };
}
