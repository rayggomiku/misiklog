import type { SupabaseClient } from "@supabase/supabase-js";

/** 별점 기준표 (높은 점수부터, 0.5점 단위 10단계) */
export const RATING_GUIDE: { score: string; min: number; label: string }[] = [
  { score: "5.0", min: 5, label: "내 5점 슬롯 헌정, 인생 맛집" },
  { score: "4.5", min: 4.5, label: "5점 줄까 말까 끝까지 고민한 집" },
  { score: "4.0", min: 4, label: "일부러 시간 내서 찾아갈 엄청난 맛집" },
  { score: "3.5", min: 3.5, label: "누구 데려가도 칭찬받는 맛집" },
  { score: "3.0", min: 3, label: "기분 좋게 잘 먹었다! 기본 이상" },
  { score: "2.5", min: 2.5, label: "평범하지만 조금 아쉬운 곳" },
  { score: "2.0", min: 2, label: "기대에 못 미쳤어요" },
  { score: "1.5", min: 1.5, label: "추천하기 어려워요" },
  { score: "1.0", min: 1, label: "실망스러웠어요" },
  { score: "0.5", min: 0.5, label: "최악의 경험" },
];

/** 기준표 팝업 상단 안내 */
export const RATING_GUIDE_INTRO =
  "스푼마크의 3.0점은 '충분히 맛있는 집'이에요. 3.5점이면 맛집, 4.0점이면 엄청난 맛집! 5.0점은 인생 맛집 최대 5곳에만 아껴서 줄 수 있어요.";

/** 선택한 별점에 맞는 한 줄 가이드 (0 = 아직 선택 안 함 → null) */
export function ratingGuideText(rating: number) {
  if (!rating) return null;
  return RATING_GUIDE.find((g) => rating >= g.min)?.label ?? null;
}

/** 5.0점(인생 맛집)으로 지정할 수 있는 최대 매장 수 */
export const FIVE_STAR_LIMIT = 5;
/** 교체할 때 기존 인생 맛집을 내리는 점수 */
export const FIVE_STAR_DEMOTE_TO = 4.5;
/** 기준표에서 [확인했어요]를 눌렀는지 (이 기기) */
const RATING_GUIDE_SEEN_KEY = "spoonmark:rating-guide-seen";
/**
 * 예전 값 "1" 은 첫 방문 팝업을 닫기만 해도 저장돼 확인했다고 믿을 수 없다 → 확인은 이 값으로 구분한다.
 * "1" 인 사람은 아직 기록이 없을 때만 기준표를 보여준다.
 */
const RATING_GUIDE_CONFIRMED = "confirmed";

export function markRatingGuideSeen() {
  try {
    localStorage.setItem(RATING_GUIDE_SEEN_KEY, RATING_GUIDE_CONFIRMED);
  } catch {
    // 사생활 보호 모드 등 저장 불가 → 다음에 또 보여도 문제없음
  }
}

/** 기록하기 화면에서 별점 기준표를 먼저 보여줄지 */
export async function shouldShowRatingGuide(supabase: SupabaseClient, userId: string): Promise<boolean> {
  let seen: string | null;
  try {
    seen = localStorage.getItem(RATING_GUIDE_SEEN_KEY);
  } catch {
    return false; // 저장소를 못 쓰는 환경 → 매번 뜨지 않게 생략 ([?] 로 언제든 볼 수 있음)
  }
  if (seen === RATING_GUIDE_CONFIRMED) return false;
  if (!seen) return true;
  const { count, error } = await supabase
    .from("reviews")
    .select("id", { count: "exact", head: true })
    .eq("user_id", userId);
  return !error && count === 0;
}

export type FiveStarPlace = { placeId: string; placeName: string; reviewId: string };
export type FiveStarSlots = {
  /** 내 '매장별 가장 최근 리뷰'가 5.0점인 매장들 */
  places: FiveStarPlace[];
  /** 매장 id → 그 매장에 남긴 내 가장 최근 리뷰 id */
  latestReviewByPlace: Map<string, string>;
};

type Row = { id: string; place_id: string; rating: number; place: { name: string } | null };

/**
 * 내 5.0점 슬롯 조회.
 * 매장마다 가장 최근 리뷰(visited_at → created_at 순, place_stats 와 같은 기준) 1개만 보고,
 * 그 별점이 5.0인 서로 다른 매장 수를 센다.
 */
export async function fetchFiveStarSlots(supabase: SupabaseClient, userId: string): Promise<FiveStarSlots> {
  const { data, error } = await supabase
    .from("reviews")
    .select("id, place_id, rating, place:places(name)")
    .eq("user_id", userId)
    .order("visited_at", { ascending: false })
    .order("created_at", { ascending: false })
    .limit(5000)
    .overrideTypes<Row[], { merge: false }>();
  if (error) throw error;

  const latestReviewByPlace = new Map<string, string>();
  const places: FiveStarPlace[] = [];
  for (const r of data ?? []) {
    if (latestReviewByPlace.has(r.place_id)) continue; // 정렬상 처음 나온 것이 최신
    latestReviewByPlace.set(r.place_id, r.id);
    if (Number(r.rating) === 5) places.push({ placeId: r.place_id, placeName: r.place?.name ?? "삭제된 식당", reviewId: r.id });
  }
  return { places, latestReviewByPlace };
}

/**
 * 이 매장에 5.0점을 저장하면 슬롯을 새로 쓰는지.
 * - 이미 5.0점 매장(재방문) → 기존 슬롯 유지
 * - 기존 리뷰를 수정하는데 그 리뷰가 이 매장의 최신 리뷰가 아니면 → 슬롯과 무관
 */
export function usesNewSlot(slots: FiveStarSlots, placeId: string, editingReviewId?: string) {
  if (slots.places.some((p) => p.placeId === placeId)) return false;
  if (editingReviewId && slots.latestReviewByPlace.get(placeId) !== editingReviewId) return false;
  return true;
}

/** 5곳이 다 차서 교체(밀어내기)가 필요한지 */
export function needsSwap(slots: FiveStarSlots, placeId: string, editingReviewId?: string) {
  return usesNewSlot(slots, placeId, editingReviewId) && slots.places.length >= FIVE_STAR_LIMIT;
}

/** 5.0점을 골랐을 때 가이드 옆에 붙는 슬롯 안내 */
export function fiveStarSlotText(slots: FiveStarSlots | null, placeId: string | null, editingReviewId?: string) {
  if (!slots) return "남은 슬롯 확인 중…";
  const remaining = Math.max(0, FIVE_STAR_LIMIT - slots.places.length);
  if (placeId && !usesNewSlot(slots, placeId, editingReviewId)) return "이미 쓰고 있는 슬롯이 그대로 유지돼요";
  if (remaining > 0) return `남은 슬롯 ${remaining}/${FIVE_STAR_LIMIT}`;
  return "5곳이 모두 찼어요 · 저장할 때 한 곳을 교체해요";
}

/** 내 리뷰 1개의 별점만 바꾼다 (교체: 기존 인생 맛집 → 4.5, 실패 시 되돌리기 → 5.0) */
export async function setMyReviewRating(supabase: SupabaseClient, userId: string, reviewId: string, rating: number) {
  const { data, error } = await supabase
    .from("reviews")
    .update({ rating })
    .eq("id", reviewId)
    .eq("user_id", userId)
    .select("id");
  // 권한(RLS)에 막히면 에러 없이 0줄만 바뀐다 → 실패로 본다
  const failed = error ?? ((data ?? []).length === 0 ? new Error("바뀐 리뷰가 없어요") : null);
  if (failed) console.error("[ratingGuide] 별점 변경 실패", failed);
  return failed;
}
