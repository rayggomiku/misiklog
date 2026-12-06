"use client";

import { useEffect, useState } from "react";
import { Camera, Plus, Sparkles, X } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { deleteMenuPhoto, fetchMenuPhotos, menuPhotoCredit, type MenuPhoto } from "@/lib/menuPhotos";
import type { PlaceMenu } from "@/lib/placeMenus";
import { useMenuPhotoUpload } from "@/components/place/useMenuPhotoUpload";

/**
 * [메뉴] 탭 최상단: 메뉴판 사진 제보.
 * 0장 → 첫 제보 보너스 안내 카드 / 1장 이상 → 가로 스크롤 썸네일 + 명예 크레딧 + [+ 최신 메뉴판 추가]
 */
export default function MenuPhotoStrip({
  placeId,
  myId,
  menus,
  onMenusAdded,
  onRequireLogin,
  onToast,
}: {
  placeId: string;
  myId: string | null | undefined;
  menus: PlaceMenu[];
  onMenusAdded: (added: PlaceMenu[]) => void;
  onRequireLogin: (message: string) => void;
  onToast: (message: string) => void;
}) {
  /** null = 불러오는 중, "off" = menu_photos.sql 실행 전 (영역 숨김) */
  const [photos, setPhotos] = useState<MenuPhoto[] | "off" | null>(null);
  const [viewing, setViewing] = useState<MenuPhoto | null>(null);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    let cancelled = false;
    fetchMenuPhotos(createClient(), placeId).then((list) => !cancelled && setPhotos(list ?? "off"));
    return () => {
      cancelled = true;
    };
  }, [placeId]);

  const upload = useMenuPhotoUpload({
    placeId,
    userId: myId,
    menus,
    onUploaded: (photo) => setPhotos((list) => [photo, ...(Array.isArray(list) ? list : [])]),
    onMenusAdded,
    onToast,
    onRequireLogin,
  });

  async function remove(photo: MenuPhoto) {
    if (!myId) return;
    setDeleting(true);
    try {
      await deleteMenuPhoto(createClient(), photo, myId);
      setPhotos((list) => (Array.isArray(list) ? list.filter((p) => p.id !== photo.id) : list));
      setViewing(null);
      onToast("메뉴판 사진을 삭제했어요");
    } catch (e) {
      console.error("[MenuPhotoStrip] 삭제 실패", e);
      onToast("삭제하지 못했어요. 다시 시도해 주세요.");
    } finally {
      setDeleting(false);
    }
  }

  if (photos === "off") return null;
  if (photos === null) return <div className="mb-5 h-[132px] animate-pulse rounded-2xl bg-gray-50" />;

  return (
    <section className="mb-6" aria-label="메뉴판 사진">
      {photos.length === 0 ? (
        <div className="rounded-2xl border border-orange-100 bg-orange-50/60 px-4 py-4">
          <p className="flex items-start gap-2 text-sm leading-relaxed text-gray-700">
            <Camera size={18} className="mt-0.5 shrink-0 text-orange-500" />
            아직 메뉴판 사진이 없어요. 첫 메뉴판을 올려주시면 스푼 등급 보너스를 드려요!
          </p>
          <button
            type="button"
            onClick={upload.pick}
            disabled={upload.busy}
            className="mt-3 flex h-11 w-full items-center justify-center gap-1 rounded-xl bg-orange-500 text-sm font-semibold text-white active:bg-orange-600 disabled:opacity-60"
          >
            <Camera size={16} /> {upload.busy ? "사진 준비 중…" : "메뉴판 사진 올리기"}
          </button>
        </div>
      ) : (
        <>
          <div className="flex items-center justify-between">
            <h3 className="text-base font-bold">
              메뉴판 <span className="text-sm font-medium text-gray-400">{photos.length}</span>
            </h3>
            <button
              type="button"
              onClick={upload.pick}
              disabled={upload.busy}
              className="flex h-8 items-center gap-0.5 rounded-full px-2.5 text-xs font-medium text-orange-600 active:bg-orange-50 disabled:opacity-60"
            >
              <Plus size={14} /> {upload.busy ? "사진 준비 중…" : "최신 메뉴판 추가"}
            </button>
          </div>
          <ul className="-mx-5 mt-2 flex gap-2.5 overflow-x-auto px-5 pb-1 [scrollbar-width:none]">
            {photos.map((p) => (
              <li key={p.id} className="w-[112px] shrink-0">
                <button type="button" onClick={() => setViewing(p)} aria-label="메뉴판 크게 보기" className="block w-full">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={p.photo_url} alt="메뉴판 사진" loading="lazy" className="h-[112px] w-[112px] rounded-xl bg-gray-100 object-cover" />
                </button>
                <p className="mt-1 line-clamp-2 text-[11px] leading-snug text-gray-500">{menuPhotoCredit(p)}</p>
              </li>
            ))}
          </ul>
        </>
      )}

      {viewing && (
        <div className="fixed inset-0 z-[70] mx-auto flex max-w-[430px] flex-col bg-black" role="dialog" aria-modal aria-label="메뉴판 사진">
          <div className="flex h-14 shrink-0 items-center justify-between px-2 text-white">
            {myId && viewing.user_id === myId ? (
              <button
                type="button"
                onClick={() => remove(viewing)}
                disabled={deleting}
                className="h-10 rounded-lg px-3 text-sm text-white/80 active:bg-white/10 disabled:opacity-50"
              >
                {deleting ? "삭제 중…" : "삭제"}
              </button>
            ) : (
              <span />
            )}
            <button type="button" onClick={() => setViewing(null)} aria-label="닫기" className="flex h-11 w-11 items-center justify-center rounded-full active:bg-white/10">
              <X size={24} />
            </button>
          </div>
          <div className="flex min-h-0 flex-1 items-center justify-center overflow-auto">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={viewing.photo_url} alt="메뉴판 사진" className="max-h-full w-full object-contain" />
          </div>
          <div className="shrink-0 px-5 pb-[calc(1rem+env(safe-area-inset-bottom))] pt-3 text-center">
            <p className="text-sm text-white/80">{menuPhotoCredit(viewing)}</p>
            {/* AI 가 실패했던 사진도 다시 읽어 메뉴 등록 (새로 올리지 않으니 보너스 없음) */}
            <button
              type="button"
              onClick={() => {
                const photo = viewing;
                setViewing(null);
                upload.reread(photo);
              }}
              disabled={upload.busy}
              className="mx-auto mt-3 flex h-11 items-center gap-1.5 rounded-full bg-white px-5 text-sm font-semibold text-gray-900 active:bg-gray-100 disabled:opacity-60"
            >
              <Sparkles size={16} className="text-orange-500" />
              {upload.busy ? "불러오는 중…" : "AI로 메뉴 다시 읽기"}
            </button>
          </div>
        </div>
      )}

      {upload.element}
    </section>
  );
}
