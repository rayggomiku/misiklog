"use client";

import { useRef, useState } from "react";
import { Camera } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { compressAvatar } from "@/lib/imageCompress";
import { UserAvatar } from "@/components/UserListItem";

const BUCKET = "review-photos";

/** 우리 버킷의 내 프사 파일이면 저장 경로를 돌려준다 (소셜 로그인 사진 등 외부 URL 이면 null) */
function ownAvatarPath(url: string | null, userId: string) {
  if (!url) return null;
  const marker = `/object/public/${BUCKET}/`;
  const i = url.indexOf(marker);
  if (i < 0) return null;
  const path = decodeURIComponent(url.slice(i + marker.length).split("?")[0]);
  return path.startsWith(`${userId}/avatars/`) ? path : null;
}

/**
 * 프로필 사진 등록·변경·삭제 (마이페이지 수정 화면).
 * 고르면 정사각형으로 줄여 review-photos/{user_id}/avatars/ 에 올리고 users.avatar_url 에 바로 저장한다.
 * (첫 폴더가 본인 id 라 기존 Storage 업로드 정책 그대로 통과)
 */
export default function AvatarEditor({
  userId,
  url,
  onChange,
}: {
  userId: string;
  url: string | null;
  onChange: (url: string | null) => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  /** avatar_url 저장 → 성공하면 이전에 올린 내 프사 파일 정리 */
  async function save(nextUrl: string | null, uploadedPath: string | null) {
    const supabase = createClient();
    const { error: updateError } = await supabase.from("users").update({ avatar_url: nextUrl }).eq("id", userId);
    if (updateError) {
      console.error("[AvatarEditor] avatar_url 저장 실패", updateError);
      if (uploadedPath) await supabase.storage.from(BUCKET).remove([uploadedPath]);
      setError("저장하지 못했어요. 다시 시도해 주세요.");
      return;
    }
    const oldPath = ownAvatarPath(url, userId);
    if (oldPath && oldPath !== uploadedPath) await supabase.storage.from(BUCKET).remove([oldPath]);
    onChange(nextUrl);
  }

  async function pick(file: File | undefined) {
    if (!file) return;
    setBusy(true);
    setError(null);
    try {
      const blob = await compressAvatar(file);
      const supabase = createClient();
      const path = `${userId}/avatars/${crypto.randomUUID()}.jpg`;
      const { error: uploadError } = await supabase.storage
        .from(BUCKET)
        .upload(path, blob, { contentType: "image/jpeg", upsert: false });
      if (uploadError) {
        console.error("[AvatarEditor] 업로드 실패", uploadError);
        setError("사진을 올리지 못했어요. 다시 시도해 주세요.");
        return;
      }
      await save(supabase.storage.from(BUCKET).getPublicUrl(path).data.publicUrl, path);
    } catch {
      setError("이 사진은 사용할 수 없어요. 다른 사진을 골라 주세요.");
    } finally {
      setBusy(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  }

  async function reset() {
    setBusy(true);
    setError(null);
    await save(null, null);
    setBusy(false);
  }

  return (
    <div className="flex items-center gap-4">
      <button
        type="button"
        onClick={() => inputRef.current?.click()}
        disabled={busy}
        aria-label="프로필 사진 변경"
        className="relative shrink-0 rounded-full active:opacity-80"
      >
        <UserAvatar url={url} size={64} />
        <span className="absolute -bottom-0.5 -right-0.5 flex h-6 w-6 items-center justify-center rounded-full border-2 border-white bg-gray-800 text-white">
          <Camera size={12} />
        </span>
        {busy && (
          <span className="absolute inset-0 flex items-center justify-center rounded-full bg-black/40 text-[11px] font-semibold text-white">
            저장 중
          </span>
        )}
      </button>
      <div className="flex min-w-0 flex-col items-start gap-1">
        <div className="flex gap-1.5">
          <button
            type="button"
            onClick={() => inputRef.current?.click()}
            disabled={busy}
            className="h-9 rounded-lg border border-gray-300 px-3 text-sm font-medium text-gray-700 active:bg-gray-50 disabled:opacity-50"
          >
            {url ? "사진 변경" : "사진 등록"}
          </button>
          {url && (
            <button
              type="button"
              onClick={reset}
              disabled={busy}
              className="h-9 rounded-lg px-3 text-sm text-gray-500 active:bg-gray-100 disabled:opacity-50"
            >
              기본 이미지로
            </button>
          )}
        </div>
        {error && <p className="text-xs text-red-500">{error}</p>}
      </div>
      <input ref={inputRef} type="file" accept="image/*" className="hidden" onChange={(e) => pick(e.target.files?.[0])} />
    </div>
  );
}
