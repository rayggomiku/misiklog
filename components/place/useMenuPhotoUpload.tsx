"use client";

import { useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { compressImage } from "@/lib/imageCompress";
import { bonusMessage, uploadMenuPhoto, type MenuPhoto } from "@/lib/menuPhotos";
import type { PlaceMenu } from "@/lib/placeMenus";
import MenuExtractReviewModal from "@/components/MenuExtractReviewModal";

/**
 * 메뉴판 사진 올리기 (가게 [메뉴] 탭 · 기록하기 화면 공용).
 * 사진 고르기 → 압축 → 업로드·저장(보너스는 DB 가 판정) → AI 메뉴 검토 창.
 * AI 가 실패해도 사진 업로드는 이미 끝난 상태다.
 *
 * 사용: const up = useMenuPhotoUpload(...); <button onClick={up.pick}/> … {up.element}
 */
export function useMenuPhotoUpload({
  placeId,
  userId,
  menus,
  onUploaded,
  onMenusAdded,
  onToast,
  onRequireLogin,
}: {
  placeId: string;
  /** undefined = 로그인 확인 중, null = 비로그인 */
  userId: string | null | undefined;
  /** 이미 등록된 메뉴 (AI 검토에서 중복 건너뛰기용) */
  menus: PlaceMenu[];
  onUploaded: (photo: MenuPhoto) => void;
  onMenusAdded: (added: PlaceMenu[]) => void;
  onToast: (message: string) => void;
  onRequireLogin?: (message: string) => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [review, setReview] = useState<Blob | null>(null);

  function pick() {
    if (userId === undefined || busy) return;
    if (userId === null) return onRequireLogin?.("메뉴판 사진을 올리려면 로그인해 주세요.");
    inputRef.current?.click();
  }

  async function onFile(file: File | undefined) {
    if (inputRef.current) inputRef.current.value = ""; // 같은 사진을 다시 골라도 동작하게
    if (!file || !userId) return;
    if (!file.type.startsWith("image/")) return onToast("사진 파일만 올릴 수 있어요.");
    setBusy(true);
    try {
      const blob = await compressImage(file);
      const photo = await uploadMenuPhoto(createClient(), userId, placeId, blob);
      onUploaded(photo);
      onToast(bonusMessage(photo.bonus_type));
      setReview(blob); // 이어서 AI 메뉴 검토
    } catch (e) {
      console.error("[menuPhoto] 업로드 실패", e);
      onToast("메뉴판 사진을 올리지 못했어요. 다시 시도해 주세요.");
    } finally {
      setBusy(false);
    }
  }

  const element = (
    <>
      <input ref={inputRef} type="file" accept="image/*" className="hidden" onChange={(e) => onFile(e.target.files?.[0])} />
      {review && (
        <MenuExtractReviewModal
          placeId={placeId}
          image={review}
          existingMenus={menus}
          onClose={() => setReview(null)}
          onSaved={(added, skipped) => {
            setReview(null);
            if (added.length) onMenusAdded(added);
            onToast(
              added.length
                ? `메뉴 ${added.length}개를 등록했어요${skipped ? ` (중복 ${skipped}개 건너뜀)` : ""}`
                : "새로 등록할 메뉴가 없었어요",
            );
          }}
        />
      )}
    </>
  );

  return { pick, busy, element };
}
