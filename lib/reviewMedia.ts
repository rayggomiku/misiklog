/**
 * 리뷰 사진 여러 장 · 추천 메뉴 2개 (supabase/review_multi.sql).
 * 예전 칸(photo_url · recommended_menu)에는 '첫 번째' 값이 들어 있고, 새 칸이 없는 예전 리뷰도 같은 함수로 읽는다.
 */

/** 리뷰 한 개에 붙일 수 있는 사진 수 */
export const REVIEW_PHOTO_MAX = 10;
/** 리뷰 한 개에 고를 수 있는 추천 메뉴 수 */
export const RECOMMENDED_MENU_MAX = 2;

/** 새 SQL 실행 전 DB 에는 없을 수 있는 칸 (withOptionalColumns 로 빼고 다시 조회) */
export const REVIEW_MEDIA_COLUMNS = ["photo_urls", "recommended_menu_2"];

export type ReviewPhotoFields = { photo_url?: string | null; photo_urls?: string[] | null };
export type ReviewMenuFields = { recommended_menu?: string | null; recommended_menu_2?: string | null };

/** 리뷰 사진 전체 (photo_urls → 없으면 photo_url 한 장) */
export function reviewPhotosOf(r: ReviewPhotoFields): string[] {
  const list = (r.photo_urls ?? []).filter(Boolean);
  if (list.length > 0) return list;
  return r.photo_url ? [r.photo_url] : [];
}

/** 리뷰 추천 메뉴 (최대 2개, 빈 값 제외) */
export function reviewMenusOf(r: ReviewMenuFields): string[] {
  return [r.recommended_menu, r.recommended_menu_2].map((m) => m?.trim() ?? "").filter(Boolean);
}
