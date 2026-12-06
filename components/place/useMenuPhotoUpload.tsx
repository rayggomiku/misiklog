"use client";

import { useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { compressImage } from "@/lib/imageCompress";
import { bonusMessage, uploadMenuPhoto, type MenuPhoto } from "@/lib/menuPhotos";
import type { PlaceMenu } from "@/lib/placeMenus";
import MenuExtractReviewModal from "@/components/MenuExtractReviewModal";

/**
 * 메뉴판 사진 올리기 (가게 [메뉴] 탭 · 기록하기 화면 공용).
 * 사진 고르기 → 압축 → AI 메뉴 검토 창 → [선택한 메뉴 등록하기]·[메뉴판 사진만 올리기] 를 눌러야
 * 그때 업로드·저장(보너스는 DB 가 판정). 창을 그냥 닫으면 아무것도 올라가지 않는다.
 * AI 가 실패해도 사진은 올릴 수 있다.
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
  /** 검토 중인 (아직 올리지 않은) 사진 */
  const [review, setReview] = useState<Blob | null>(null);
  /** 이번 검토 창에서 이미 올린 사진 — 메뉴 등록을 다시 시도해도 사진은 한 번만 올라가게 */
  const committedRef = useRef<MenuPhoto | null>(null);
  /** 이미 올라간 사진을 다시 읽는 중 (새 업로드·보너스 없음) */
  const [rereading, setRereading] = useState(false);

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
      committedRef.current = null;
      setReview(await compressImage(file)); // 업로드는 검토 창에서 확인을 누를 때
    } catch (e) {
      console.error("[menuPhoto] 사진 처리 실패", e);
      onToast("사진을 불러오지 못했어요. 다른 사진으로 시도해 주세요.");
    } finally {
      setBusy(false);
    }
  }

  /** 이미 올라간 메뉴판 사진으로 AI 메뉴 읽기를 다시 (AI 실패했던 사진 재시도용) */
  async function reread(photo: MenuPhoto) {
    if (userId === undefined || busy) return;
    if (userId === null) return onRequireLogin?.("메뉴를 등록하려면 로그인해 주세요.");
    setBusy(true);
    try {
      const res = await fetch(photo.photo_url);
      if (!res.ok) throw new Error(`사진 다운로드 실패 ${res.status}`);
      committedRef.current = photo; // 이미 저장된 사진 → 다시 올리지 않는다
      setRereading(true);
      setReview(await res.blob());
    } catch (e) {
      console.error("[menuPhoto] 기존 사진 불러오기 실패", e);
      onToast("사진을 불러오지 못했어요. 다시 시도해 주세요.");
    } finally {
      setBusy(false);
    }
  }

  async function commitPhoto() {
    if (committedRef.current) return true;
    if (!review || !userId) return false;
    try {
      const photo = await uploadMenuPhoto(createClient(), userId, placeId, review);
      committedRef.current = photo;
      onUploaded(photo);
      return true;
    } catch (e) {
      console.error("[menuPhoto] 업로드 실패", e);
      return false;
    }
  }

  function close() {
    setReview(null);
    setRereading(false);
    committedRef.current = null;
  }

  const element = (
    <>
      <input ref={inputRef} type="file" accept="image/*" className="hidden" onChange={(e) => onFile(e.target.files?.[0])} />
      {review && (
        <MenuExtractReviewModal
          placeId={placeId}
          image={review}
          existingMenus={menus}
          onCommitPhoto={commitPhoto}
          alreadyUploaded={rereading}
          onCancel={close}
          onDone={(added, skipped) => {
            const photo = committedRef.current;
            const wasRereading = rereading;
            close();
            if (added.length) onMenusAdded(added);
            const menuText = added.length
              ? ` · 메뉴 ${added.length}개 등록${skipped ? ` (중복 ${skipped}개 건너뜀)` : ""}`
              : "";
            if (wasRereading) {
              onToast(added.length ? menuText.slice(3) : "새로 등록한 메뉴가 없어요");
              return;
            }
            onToast((photo ? bonusMessage(photo.bonus_type) : "메뉴판 사진을 올렸어요") + menuText);
          }}
        />
      )}
    </>
  );

  return { pick, reread, busy, element };
}
