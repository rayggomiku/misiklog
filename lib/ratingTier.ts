import { OFFICIAL_MIN_REVIEWERS } from "@/lib/spoonGrade";

/**
 * 별점 단계 (place_stats 의 reviewer_count 기준)
 *  - official:  공식 별점 — 서로 다른 리뷰어 3명 이상
 *  - reference: 참고 별점 — 1~2명 (같은 가중 평균 식으로 계산, 화면에서는 연하게)
 *  - none:      기록 없음 → '평가 중'
 *
 * reference_rating.sql 실행 전 DB 는 1~2명일 때 avg_rating 이 null 이라 자연히 'none' 이 된다.
 */
export type RatingTier = "official" | "reference" | "none";
export type RatingStats = { avg_rating: number | null; reviewer_count: number } | null | undefined;

export function ratingTier(s: RatingStats): RatingTier {
  if (!s || s.avg_rating == null || s.reviewer_count < 1) return "none";
  return s.reviewer_count >= OFFICIAL_MIN_REVIEWERS ? "official" : "reference";
}

export const isOfficial = (s: RatingStats) => ratingTier(s) === "official";

/** 공식 별점까지 남은 리뷰어 수 */
export const reviewersToOfficial = (count: number) => Math.max(0, OFFICIAL_MIN_REVIEWERS - count);

const TIER_RANK: Record<RatingTier, number> = { official: 2, reference: 1, none: 0 };

/**
 * 별점 정렬 비교 (sort 에 그대로): 공식 별점 매장 먼저 → 참고 별점 → 평가 중.
 * 같은 단계 안에서는 별점 높은 순 → 리뷰어 많은 순. 같으면 0 (호출한 쪽에서 거리 등으로 이어서)
 */
export function compareRating(a: RatingStats, b: RatingStats) {
  const ta = ratingTier(a);
  const tb = ratingTier(b);
  if (ta !== tb) return TIER_RANK[tb] - TIER_RANK[ta];
  if (ta === "none") return 0;
  return Number(b!.avg_rating) - Number(a!.avg_rating) || b!.reviewer_count - a!.reviewer_count;
}
