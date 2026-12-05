import type { SupabaseClient } from "@supabase/supabase-js";
import type { PinScore } from "@/lib/mapPin";

/**
 * 지도 핀 점수 계산 (place_stats 뷰와 같은 규칙을 브라우저에서 계산).
 * 뷰 전체를 조회하면 느리므로, 화면에 보일 매장 id(최대 50개)의 리뷰만 필요한 컬럼으로 가져온다.
 *  - 유저마다 최신 리뷰 1개만 반영 (visited_at → created_at 순으로 최신)
 *  - 서로 다른 리뷰어 3명 이상이면 공식 별점 = 그 평균(소수 둘째 자리 반올림)
 *  - 공식 별점 전이면, 로그인 유저가 남긴 최신 별점을 '내 별점'으로
 */

export const OFFICIAL_MIN_REVIEWERS = 3;
export const SCORE_LOOKUP_LIMIT = 50;

export type { PinScore };

type ReviewRow = { place_id: string; user_id: string; rating: number; visited_at: string; created_at: string };

/** a 가 b 보다 최신 리뷰인지 (방문일 → 작성 시각) */
const isNewer = (a: ReviewRow, b: ReviewRow) =>
  a.visited_at !== b.visited_at ? a.visited_at > b.visited_at : a.created_at > b.created_at;

export function computePinScores(rows: ReviewRow[], myId: string | null) {
  // place_id → (user_id → 그 유저의 최신 리뷰)
  const latest = new Map<string, Map<string, ReviewRow>>();
  for (const row of rows) {
    let byUser = latest.get(row.place_id);
    if (!byUser) latest.set(row.place_id, (byUser = new Map()));
    const prev = byUser.get(row.user_id);
    if (!prev || isNewer(row, prev)) byUser.set(row.user_id, row);
  }

  const scores = new Map<string, PinScore>();
  for (const [placeId, byUser] of latest) {
    if (byUser.size >= OFFICIAL_MIN_REVIEWERS) {
      let sum = 0;
      byUser.forEach((r) => (sum += Number(r.rating)));
      scores.set(placeId, { kind: "official", rating: Math.round((sum / byUser.size) * 100) / 100 });
    } else if (myId && byUser.has(myId)) {
      scores.set(placeId, { kind: "mine", rating: Number(byUser.get(myId)!.rating) });
    }
  }
  return scores;
}

/** 매장 id 목록(앞에서 SCORE_LOOKUP_LIMIT 개)의 핀 점수. 실패하면 빈 Map (핀은 기본 물방울로) */
export async function fetchPinScores(supabase: SupabaseClient, placeIds: string[], myId: string | null) {
  const ids = [...new Set(placeIds)].slice(0, SCORE_LOOKUP_LIMIT);
  if (ids.length === 0) return new Map<string, PinScore>();
  const { data, error } = await supabase
    .from("reviews")
    .select("place_id, user_id, rating, visited_at, created_at")
    .in("place_id", ids)
    .limit(5000);
  if (error) {
    console.error("[placeScores] reviews 조회 실패", error);
    return new Map<string, PinScore>();
  }
  return computePinScores(data as ReviewRow[], myId);
}
