import type { SupabaseClient } from "@supabase/supabase-js";
import type { MenuPhotoBonus } from "@/lib/spoonGrade";

/** 메뉴판 사진 제보 (place_menu_photos, supabase/menu_photos.sql) */
export type MenuPhoto = {
  id: string;
  place_id: string;
  user_id: string | null;
  photo_url: string;
  bonus_type: MenuPhotoBonus;
  created_at: string;
  user: { nickname: string | null } | null;
};

const PHOTO_BUCKET = "review-photos";
const COLUMNS = "id, place_id, user_id, photo_url, bonus_type, created_at, user:users!place_menu_photos_user_id_fkey(nickname)";

/** AI 메뉴 추출 결과 한 줄 */
export type ExtractedMenu = { name: string; price: number | null };

/**
 * 매장의 메뉴판 사진 (최신순).
 * menu_photos.sql 실행 전이라 테이블이 없으면 null → 화면에서 메뉴판 영역을 숨긴다.
 */
export async function fetchMenuPhotos(supabase: SupabaseClient, placeId: string): Promise<MenuPhoto[] | null> {
  const { data, error } = await supabase
    .from("place_menu_photos")
    .select(COLUMNS)
    .eq("place_id", placeId)
    .order("created_at", { ascending: false })
    .limit(30)
    .overrideTypes<MenuPhoto[], { merge: false }>();
  if (error) {
    if (error.code !== "PGRST205" && error.code !== "42P01") console.error("[menuPhotos] 조회 실패", error);
    return null;
  }
  return data ?? [];
}

/** 이 매장에 메뉴판 사진이 한 장이라도 있는지 (테이블이 없으면 null) */
export async function hasMenuPhoto(supabase: SupabaseClient, placeId: string): Promise<boolean | null> {
  const { count, error } = await supabase
    .from("place_menu_photos")
    .select("id", { count: "exact", head: true })
    .eq("place_id", placeId);
  if (error) return null;
  return (count ?? 0) > 0;
}

/**
 * 메뉴판 사진 올리기: 스토리지(review-photos/{내 id}/menus/...) 업로드 → place_menu_photos 저장.
 * 보너스 종류(first/refresh/none)는 DB 가 정해서 돌려준다.
 */
export async function uploadMenuPhoto(
  supabase: SupabaseClient,
  userId: string,
  placeId: string,
  blob: Blob,
): Promise<MenuPhoto> {
  const path = `${userId}/menus/${crypto.randomUUID()}.jpg`;
  const { error: uploadError } = await supabase.storage
    .from(PHOTO_BUCKET)
    .upload(path, blob, { contentType: "image/jpeg", upsert: false });
  if (uploadError) throw uploadError;
  const photoUrl = supabase.storage.from(PHOTO_BUCKET).getPublicUrl(path).data.publicUrl;

  const { data, error } = await supabase
    .from("place_menu_photos")
    .insert({ place_id: placeId, user_id: userId, photo_url: photoUrl })
    .select(COLUMNS)
    .single()
    .overrideTypes<MenuPhoto, { merge: false }>();
  if (error || !data) {
    await supabase.storage.from(PHOTO_BUCKET).remove([path]); // 올린 파일 정리
    throw error ?? new Error("메뉴판 사진을 저장하지 못했어요.");
  }
  return data;
}

/** 내가 올린 메뉴판 사진 삭제 (DB 행 + 스토리지 파일) */
export async function deleteMenuPhoto(supabase: SupabaseClient, photo: MenuPhoto, userId: string) {
  const { error } = await supabase.from("place_menu_photos").delete().eq("id", photo.id).eq("user_id", userId);
  if (error) throw error;
  const marker = `/object/public/${PHOTO_BUCKET}/`;
  const i = photo.photo_url.indexOf(marker);
  const path = i >= 0 ? decodeURIComponent(photo.photo_url.slice(i + marker.length)) : "";
  if (path.startsWith(`${userId}/menus/`)) await supabase.storage.from(PHOTO_BUCKET).remove([path]);
}

/** 명예 크레딧: "2026.12 · @미식가_ab12 님 제보" */
export function menuPhotoCredit(photo: MenuPhoto) {
  const d = new Date(photo.created_at);
  const ym = `${d.getFullYear()}.${String(d.getMonth() + 1).padStart(2, "0")}`;
  return photo.user?.nickname ? `${ym} · @${photo.user.nickname} 님 제보` : `${ym} · 탈퇴한 회원 제보`;
}

/** 업로드 직후 안내 문구 (신뢰도 점수 숫자는 비공개라 보여주지 않는다) */
export function bonusMessage(bonus: MenuPhotoBonus) {
  if (bonus === "first") return "첫 메뉴판 제보 감사해요! 스푼 등급 보너스를 받았어요";
  if (bonus === "refresh") return "최신 메뉴판으로 갱신해 주셨어요! 스푼 등급 보너스를 받았어요";
  return "메뉴판 사진을 올렸어요";
}

/** 서버(/api/extract-menu)에 메뉴판 이미지를 보내 메뉴·가격을 읽어 온다. 실패하면 error 메시지와 빈 목록. */
export async function requestMenuExtraction(blob: Blob): Promise<{ menus: ExtractedMenu[]; error: string | null }> {
  try {
    const form = new FormData();
    form.append("image", blob, "menu.jpg");
    const res = await fetch("/api/extract-menu", { method: "POST", body: form });
    const body = (await res.json().catch(() => null)) as { menus?: ExtractedMenu[]; error?: string } | null;
    if (!res.ok) return { menus: [], error: body?.error ?? "메뉴를 읽지 못했어요." };
    return { menus: body?.menus ?? [], error: null };
  } catch {
    return { menus: [], error: "메뉴를 읽지 못했어요. 네트워크를 확인해 주세요." };
  }
}
