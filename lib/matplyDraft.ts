import type { Visibility } from "@/lib/matply";
import type { Place } from "@/lib/places";

/** 만들기 화면의 가게 한 곳 */
export type DraftPlace = {
  place: Place;
  memo: string;
  /** 직접 고른 대표 사진 (비우면 내 최근 리뷰 사진) */
  photo: string | null;
  /** 내 최근 리뷰 사진 */
  reviewPhoto: string | null;
  /** 화면에서 묻지 않는다. 예전에 협찬으로 표시한 가게의 값만 그대로 지킨다 */
  sponsored: boolean | null;
  /** 이미 남긴 내 별점 */
  rating: number | null;
  menu: string | null;
  /** 여기서 새로 매긴 별점 · 메뉴 → 저장할 때 첫 리뷰가 된다 */
  newRating: number | null;
  newMenu: string;
};
export type Draft = { title: string; description: string; visibility: Visibility; places: DraftPlace[] };
export const EMPTY_DRAFT: Draft = { title: "", description: "", visibility: "public", places: [] };

export const toDraftPlace = (place: Place, extra: Partial<DraftPlace> = {}): DraftPlace => ({
  place,
  memo: "",
  photo: null,
  reviewPhoto: null,
  sponsored: null,
  rating: null,
  menu: null,
  newRating: null,
  newMenu: "",
  ...extra,
});

/** 아직 저장하지 않은 새 맛플리를 이 기기에 보관 (비로그인 제작 → 로그인하고 돌아와도 이어서) */
const KEY = "spoonmark:matply-draft";
export function readDraft(userId: string | null): Draft | null {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? "null") as (Draft & { userId: string | null }) | null;
    if (!saved || !Array.isArray(saved.places) || (saved.userId && saved.userId !== userId)) return null;
    if (!saved.places.every((p) => p?.place?.id && p.place.name)) return null;
    return { title: saved.title ?? "", description: saved.description ?? "", visibility: saved.visibility ?? "public", places: saved.places };
  } catch {
    return null;
  }
}
export function writeDraft(draft: Draft, userId: string | null) {
  try {
    if (draft.places.length === 0 && !draft.title && !draft.description) localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, JSON.stringify({ ...draft, userId }));
  } catch {
    // 저장이 막힌 브라우저 → 이 화면에서만 유지
  }
}
export function clearDraft() {
  try {
    localStorage.removeItem(KEY);
  } catch {}
}
