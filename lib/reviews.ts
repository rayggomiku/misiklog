import type { SupabaseClient } from "@supabase/supabase-js";
import { reviewPhotosOf } from "@/lib/reviewMedia";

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

/**
 * 내 리뷰 삭제: DB 리뷰 삭제 → 첨부 사진(Storage) 정리.
 * 실패하면 에러를 돌려준다. 사진 정리 실패는 리뷰 삭제 완료로 본다.
 */
export async function deleteMyReview(
  supabase: SupabaseClient,
  userId: string,
  review: { id: string; photo_url: string | null; photo_urls?: string[] | null },
) {
  const { error } = await supabase.from("reviews").delete().eq("id", review.id).eq("user_id", userId);
  if (error) {
    console.error("[reviews] 리뷰 삭제 실패", error);
    return error;
  }
  // 첨부 사진 전체 (photo_urls, 예전 리뷰는 photo_url 한 장)
  for (const url of reviewPhotosOf(review)) await removeReviewPhotoIfUnused(supabase, userId, url, review.id);
  return null;
}
