import type { SupabaseClient } from "@supabase/supabase-js";
import type { PinScore } from "@/lib/mapPin";
import { categoryOrFilter } from "@/lib/categories";
import { PLACE_COLUMNS, pickPlace, type Place } from "@/lib/places";
import { OFFICIAL_MIN_REVIEWERS, weightedAverage } from "@/lib/spoonGrade";

/**
 * 지도 핀 점수 계산 — place_stats 뷰(supabase/quick_rating.sql)와 완전히 같은 규칙을 브라우저에서 계산.
 * 뷰 전체를 조회하면 느리므로, 화면 영역 안 매장의 리뷰(fetchBoxScores) 또는
 * 매장 id(최대 50개)의 리뷰(fetchPinScores) + 작성자 trust_weight 만 가져온다.
 *  - 유저마다 그 매장 최신 리뷰 1개만 반영 (visited_at → created_at 순으로 최신)
 *  - 빠른 별점(코멘트 · 사진 없음, reviews.quick_only)은 가중치 × QUICK_RATING_FACTOR
 *  - 서로 다른 리뷰어 3명 이상이면 공식 별점 = 약한 베이지안 가중 평균 (lib/spoonGrade.ts weightedAverage · RATING_PRIOR)
 *  - 1~2명이면: 로그인 유저가 남긴 곳은 '내 별점', 아니면 같은 식의 '참고 별점'(연한 회색 핀)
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
  /** 빠른 별점이면서 코멘트 · 사진이 없는지 (quick_rating.sql 실행 전 DB 에는 없음 → undefined = 일반) */
  quick_only?: boolean | null;
  /** 작성자 가중치 (users.trust_weight, 모르면 null → 0.60) */
  user?: { trust_weight: number | null } | null;
  /** 영역 조회(fetchBoxScores)에서만: 리뷰가 달린 매장 정보 */
  place?: Place | null;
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
    // 1명 이상이면 같은 가중 평균 식으로 계산 (3명 이상 = 공식 / 1~2명 = 참고)
    const average = weightedAverage(
      [...byUser.values()].map((r) => ({
        rating: Number(r.rating),
        weight: r.user?.trust_weight ?? null,
        quickOnly: r.quick_only,
      })),
      1,
    );
    if (average === null) continue;
    if (byUser.size >= OFFICIAL_MIN_REVIEWERS) {
      scores.set(placeId, { kind: "official", rating: average, reviewers: byUser.size });
    } else if (myId && byUser.has(myId)) {
      scores.set(placeId, { kind: "mine", rating: Number(byUser.get(myId)!.rating) });
    } else {
      scores.set(placeId, { kind: "reference", rating: average, reviewers: byUser.size });
    }
  }
  return scores;
}

const BASE_COLUMNS = "id, place_id, user_id, rating, visited_at, created_at";
/** 작성자 가중치 (reviews ↔ users 는 두 갈래라 외래키 이름 지정 필수) */
const WEIGHT_COLUMN = "user:users!reviews_user_id_fkey(trust_weight)";

/**
 * 조회할 칸: 기본 + 빠른 별점 판정(quick_only) + 작성자 가중치.
 * 새 SQL 실행 전이라 칸이 없다는 에러면 그 칸만 빼고 다시 (quick_only → quick_rating.sql, trust_weight → spoon_grade.sql)
 */
type Optional = { quick: boolean; weight: boolean };
const columnsOf = (o: Optional) =>
  [BASE_COLUMNS, o.quick ? "quick_only" : null, o.weight ? WEIGHT_COLUMN : null].filter(Boolean).join(", ");
function dropMissing(o: Optional, message: string | undefined): Optional | null {
  if (o.quick && message?.includes("quick_only")) return { ...o, quick: false };
  if (o.weight && message?.includes("trust_weight")) return { ...o, weight: false };
  return null;
}

/** 매장 id 목록(앞에서 SCORE_LOOKUP_LIMIT 개)의 핀 점수. 실패하면 빈 Map (핀은 기본 물방울로) */
export async function fetchPinScores(supabase: SupabaseClient, placeIds: string[], myId: string | null) {
  const ids = [...new Set(placeIds)].slice(0, SCORE_LOOKUP_LIMIT);
  if (ids.length === 0) return new Map<string, PinScore>();

  let opt: Optional = { quick: true, weight: true };
  const query = (from: number) =>
    supabase.from("reviews").select(columnsOf(opt)).in("place_id", ids).order("id").range(from, from + PAGE - 1);
  const rows: ReviewRow[] = [];
  for (let from = 0; from < MAX_ROWS; from += PAGE) {
    let res = await query(from);
    // 새 SQL 실행 전이라 없는 칸이 있으면 빼고 다시 (가중치 없으면 모두 0.60 · 빠른 별점 판정 없으면 일반)
    for (let next = dropMissing(opt, res.error?.message); res.error && next; next = dropMissing(opt, res.error?.message)) {
      opt = next;
      res = await query(from);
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

export type ScoreBox = { minLat: number; maxLat: number; minLng: number; maxLng: number };

/** 화면 영역 조회용: 매장 위치·카테고리로 거르고, 핀을 그릴 매장 정보도 함께 받는다 (places!inner → 조건에 맞는 매장의 리뷰만) */
const BOX_COLUMNS = (base: string) => `${base}, place:places!inner(${PLACE_COLUMNS})`;

/**
 * 화면 영역(box) 안 모든 매장의 핀 점수 — 줌 레벨 1~5 처럼 영역이 좁을 때 쓴다.
 * 리뷰에 매장 좌표 조건을 걸어 '리뷰가 있는 매장'만 가져오므로, 중심 50곳 제한 없이
 * 화면 전체에서 공식 별점 상위 매장을 고를 수 있다. 실패하면 null (호출한 쪽이 기존 방식으로).
 * places: 별점이 있는 화면 안 매장 정보 — 다시 조회하지 않고 바로 핀으로 쓴다.
 */
export async function fetchBoxScores(
  supabase: SupabaseClient,
  box: ScoreBox,
  category: string | null,
  myId: string | null,
): Promise<{ scores: Map<string, PinScore>; places: Place[] } | null> {
  let opt: Optional = { quick: true, weight: true };
  const query = (from: number) => {
    let q = supabase
      .from("reviews")
      .select(BOX_COLUMNS(columnsOf(opt)))
      .gte("place.lat", box.minLat)
      .lte("place.lat", box.maxLat)
      .gte("place.lng", box.minLng)
      .lte("place.lng", box.maxLng);
    if (category) q = q.or(categoryOrFilter(category), { referencedTable: "place" });
    return q.order("id").range(from, from + PAGE - 1);
  };

  const rows: ReviewRow[] = [];
  for (let from = 0; from < MAX_ROWS; from += PAGE) {
    let res = await query(from);
    for (let next = dropMissing(opt, res.error?.message); res.error && next; next = dropMissing(opt, res.error?.message)) {
      opt = next;
      res = await query(from);
    }
    if (res.error) {
      console.error("[placeScores] 영역 리뷰 조회 실패", res.error);
      return null;
    }
    const page = (res.data ?? []) as unknown as ReviewRow[];
    rows.push(...page);
    if (page.length < PAGE) break;
  }
  const places = new Map<string, Place>();
  rows.forEach((r) => r.place && places.set(r.place_id, pickPlace(r.place)));
  return { scores: computePinScores(rows, myId), places: [...places.values()] };
}
