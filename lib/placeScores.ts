import type { SupabaseClient } from "@supabase/supabase-js";
import type { PinScore } from "@/lib/mapPin";
import { OFFICIAL_MIN_REVIEWERS, weightedAverage } from "@/lib/spoonGrade";

/**
 * 지도 핀 점수 계산 — place_stats 뷰(supabase/spoon_grade.sql)와 완전히 같은 규칙을 브라우저에서 계산.
 * 뷰 전체를 조회하면 느리므로, 화면에 보일 매장 id(최대 50개)의 리뷰 + 작성자 trust_weight 만 가져온다.
 *  - 유저마다 그 매장 최신 리뷰 1개만 반영 (visited_at → created_at 순으로 최신)
 *  - 서로 다른 리뷰어 3명 이상이면 공식 별점 = 가중 평균 (lib/spoonGrade.ts weightedAverage)
 *  - 공식 별점 전이면, 로그인 유저가 남긴 최신 별점을 '내 별점'으로
 */

export { OFFICIAL_MIN_REVIEWERS };
export const SCORE_LOOKUP_LIMIT = 50;
/** PostgREST 가 한 번에 돌려주는 최대 행 수 (넘으면 나눠 받는다) */
const PAGE = 1000;
const MAX_ROWS = 10_000;

export type { PinScore };

type ReviewRow = {
  place_id: string;
  user_id: string;
  rating: number;
  visited_at: string;
  created_at: string;
  /** 작성자 가중치 (users.trust_weight, 모르면 null → 0.60) */
  user?: { trust_weight: number | null } | null;
};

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
    const official = weightedAverage(
      [...byUser.values()].map((r) => ({ rating: Number(r.rating), weight: r.user?.trust_weight ?? null })),
    );
    if (official !== null) {
      scores.set(placeId, { kind: "official", rating: official, reviewers: byUser.size });
    } else if (myId && byUser.has(myId)) {
      scores.set(placeId, { kind: "mine", rating: Number(byUser.get(myId)!.rating) });
    }
  }
  return scores;
}

const BASE_COLUMNS = "id, place_id, user_id, rating, visited_at, created_at";
/** 작성자 가중치만 가볍게 함께 (reviews ↔ users 는 두 갈래라 외래키 이름 지정 필수) */
const WITH_WEIGHT = `${BASE_COLUMNS}, user:users!reviews_user_id_fkey(trust_weight)`;

/** 매장 id 목록(앞에서 SCORE_LOOKUP_LIMIT 개)의 핀 점수. 실패하면 빈 Map (핀은 기본 물방울로) */
export async function fetchPinScores(supabase: SupabaseClient, placeIds: string[], myId: string | null) {
  const ids = [...new Set(placeIds)].slice(0, SCORE_LOOKUP_LIMIT);
  if (ids.length === 0) return new Map<string, PinScore>();

  let columns = WITH_WEIGHT;
  const rows: ReviewRow[] = [];
  for (let from = 0; from < MAX_ROWS; from += PAGE) {
    let res = await supabase.from("reviews").select(columns).in("place_id", ids).order("id").range(from, from + PAGE - 1);
    // spoon_grade.sql 실행 전이라 trust_weight 칸이 없으면 가중치 없이 (모두 0.60 → 뷰도 단순 평균과 같음)
    if (res.error && columns === WITH_WEIGHT && res.error.message?.includes("trust_weight")) {
      columns = BASE_COLUMNS;
      res = await supabase.from("reviews").select(columns).in("place_id", ids).order("id").range(from, from + PAGE - 1);
    }
    if (res.error) {
      console.error("[placeScores] reviews 조회 실패", res.error);
      return new Map<string, PinScore>();
    }
    const page = (res.data ?? []) as unknown as ReviewRow[];
    rows.push(...page);
    if (page.length < PAGE) break;
  }
  return computePinScores(rows, myId);
}
