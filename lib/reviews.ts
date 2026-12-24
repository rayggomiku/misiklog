import type { SupabaseClient } from "@supabase/supabase-js";
import { withOptionalColumns } from "@/lib/optionalColumns";
import { reviewPhotosOf } from "@/lib/reviewMedia";
import type { VisitPrecision } from "@/lib/visitDate";

/** 리뷰 사진 버킷 (supabase/storage.sql) */
export const REVIEW_PHOTO_BUCKET = "review-photos";

/** 공개 URL → 버킷 안 경로. 내 폴더({userId}/...) 의 파일일 때만 돌려준다 */
export function reviewPhotoPathOf(url: string, userId: string) {
  const marker = `/${REVIEW_PHOTO_BUCKET}/`;
  const at = url.indexOf(marker);
  if (at < 0) return null;
  const path = decodeURIComponent(url.slice(at + marker.length).split("?")[0]);
  return path.startsWith(`${userId}/`) ? path : null;
}

/**
 * 리뷰에서 빠진 사진 파일 정리.
 * 내 다른 리뷰(사진·명예의 전당 사진)가 같은 파일을 쓰고 있으면 지우지 않는다. 확인이 안 되면 안전하게 남겨 둔다.
 */
export async function removeReviewPhotoIfUnused(
  supabase: SupabaseClient,
  userId: string,
  url: string,
  exceptReviewId: string,
) {
  const path = reviewPhotoPathOf(url, userId);
  if (!path) return;
  const safe = url.replace(/"/g, "");
  let res = await supabase
    .from("reviews")
    .select("id")
    .eq("user_id", userId)
    .neq("id", exceptReviewId)
    .or(`photo_url.eq."${safe}",hall_of_fame_photo_url.eq."${safe}"`)
    .limit(1);
  // hall_of_fame.sql 실행 전이면 사진 칸만 확인
  if (res.error?.message?.includes("hall_of_fame_photo_url")) {
    res = await supabase
      .from("reviews")
      .select("id")
      .eq("user_id", userId)
      .neq("id", exceptReviewId)
      .eq("photo_url", url)
      .limit(1);
  }
  if (res.error) {
    console.error("[reviews] 사진 사용 여부 확인 실패 — 파일을 남겨 둡니다", res.error);
    return;
  }
  if ((res.data ?? []).length > 0) return;
  const { error } = await supabase.storage.from(REVIEW_PHOTO_BUCKET).remove([path]);
  if (error) console.error("[reviews] 사진 정리 실패", error);
}

/** 한 매장에 남긴 내 기록 (최신순 판정에 필요한 칸) */
export type MyPlaceRecord = {
  id: string;
  rating: number;
  comment: string | null;
  photo_url: string | null;
  visited_at: string;
  visited_precision: VisitPrecision;
  /** 빠른 별점을 정식 리뷰로 바꾼 뒤 [되돌리기] 할 때 원래 순서로 돌리는 데 쓴다 */
  created_at: string;
  recommended_menu?: string | null;
  price_range?: string | null;
};

/**
 * 별점만 있는 빠른 별점 (날짜 미지정 · 코멘트 · 사진 · 메뉴 · 가격대 없음).
 * 같은 매장에 정식 리뷰를 쓰면 새로 쌓지 않고 이 기록을 정식 리뷰로 바꾼다 — 방문 횟수로도 세지 않는다.
 */
export const isBareQuickRating = (
  r: Pick<MyPlaceRecord, "visited_precision" | "comment" | "photo_url" | "recommended_menu" | "price_range">,
) =>
  r.visited_precision === "none" && !r.comment?.trim() && !r.photo_url && !r.recommended_menu && !r.price_range;

/** 이 매장에 남긴 내 기록 (최신순: visited_at → created_at) */
export async function fetchMyPlaceRecords(supabase: SupabaseClient, userId: string, placeId: string) {
  const { data, error } = await withOptionalColumns(["recommended_menu", "price_range"], (enabled) =>
    supabase
      .from("reviews")
      .select(["id, rating, comment, photo_url, visited_at, visited_precision, created_at", ...enabled].join(", "))
      .eq("user_id", userId)
      .eq("place_id", placeId)
      .order("visited_at", { ascending: false })
      .order("created_at", { ascending: false })
      .overrideTypes<MyPlaceRecord[], { merge: false }>(),
  );
  if (error) console.error("[reviews] 내 방문 기록 조회 실패", error);
  return data ?? [];
}

/**
 * 날짜를 적은 리뷰를 저장한 뒤: 같은 매장의 '날짜 미지정' 기록이 그보다 최신으로 잡히지 않게 한다.
 * 미지정 기록의 visited_at 은 저장한 날을 넣어 둔 정렬용 값이라(화면에는 안 보임) 방금 적은 날짜로 맞춘다
 * → 날짜가 같으면 나중에 쓴 리뷰가 최신 (place_stats 의 visited_at → created_at 규칙 그대로).
 */
export async function keepUndatedBehind(
  supabase: SupabaseClient,
  userId: string,
  placeId: string,
  visitedAt: string,
) {
  const { error } = await supabase
    .from("reviews")
    .update({ visited_at: visitedAt })
    .eq("user_id", userId)
    .eq("place_id", placeId)
    .eq("visited_precision", "none")
    .gt("visited_at", visitedAt);
  if (error) console.error("[reviews] 날짜 미지정 기록 순서 맞추기 실패", error);
}

/**
 * 내 리뷰 삭제: DB 리뷰 삭제 → 첨부 사진(Storage) 정리.
 * 실패하면 에러를 돌려준다. 사진 정리 실패는 리뷰 삭제 완료로 본다.
 */
export async function deleteMyReview(
  supabase: SupabaseClient,
  userId: string,
  review: { id: string; photo_url: string | null; photo_urls?: string[] | null },
) {
  const { data, error } = await supabase.from("reviews").delete().eq("id", review.id).eq("user_id", userId).select("id");
  // 권한(RLS)에 막히면 에러 없이 0줄만 지워진다 → 실패로 본다 (화면에서만 사라지고 DB 에 남는 일 방지)
  const failed = error ?? ((data ?? []).length === 0 ? new Error("삭제된 리뷰가 없어요") : null);
  if (failed) {
    console.error("[reviews] 리뷰 삭제 실패", failed);
    return failed;
  }
  // 첨부 사진 전체 (photo_urls, 예전 리뷰는 photo_url 한 장)
  for (const url of reviewPhotosOf(review)) await removeReviewPhotoIfUnused(supabase, userId, url, review.id);
  return null;
}
