"use client";

import { useRef, useState } from "react";
import { Camera, X } from "lucide-react";
import { CATEGORIES, type Category } from "@/lib/categories";
import { compressImage } from "@/lib/imageCompress";

export type NewPlaceInput = {
  name: string;
  category: Category;
  address: string;
  /** 매장 대표 사진 (선택, 이미 압축된 JPEG) */
  photo: Blob | null;
};

type Props = {
  initialName: string;
  onCancel: () => void;
  /** 저장 실패 시 에러 문구를 돌려준다 */
  onSubmit: (input: NewPlaceInput) => Promise<string | null>;
};

/**
 * 장소 직접 등록 패널. 지도 가운데 고정 핀(MapView 가 그림)이 등록 위치가 된다.
 */
export default function AddPlacePanel({ initialName, onCancel, onSubmit }: Props) {
  const [name, setName] = useState(initialName);
  const [category, setCategory] = useState<Category | null>(null);
  const [address, setAddress] = useState("");
  const [photo, setPhoto] = useState<{ blob: Blob; previewUrl: string } | null>(null);
  const [photoBusy, setPhotoBusy] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const trimmed = name.trim();
  const canSubmit = trimmed.length > 0 && category !== null && !saving && !photoBusy;

  async function onPickPhoto(file: File | undefined) {
    if (!file) return;
    setPhotoBusy(true);
    setError(null);
    try {
      const blob = await compressImage(file);
      if (photo) URL.revokeObjectURL(photo.previewUrl);
      setPhoto({ blob, previewUrl: URL.createObjectURL(blob) });
    } catch {
      setError("이 사진은 사용할 수 없어요. 다른 사진을 골라 주세요.");
    } finally {
      setPhotoBusy(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  }

  function removePhoto() {
    if (photo) URL.revokeObjectURL(photo.previewUrl);
    setPhoto(null);
  }

  async function submit() {
    if (!canSubmit) return;
    setSaving(true);
    setError(null);
    const message = await onSubmit({ name: trimmed, category: category!, address: address.trim(), photo: photo?.blob ?? null });
    if (message) {
      setError(message);
      setSaving(false);
    }
  }

  return (
    <section className="absolute inset-x-0 bottom-0 z-40 animate-[sheet-up_0.22s_ease-out] rounded-t-3xl bg-white px-5 pb-4 pt-4 shadow-[0_-4px_20px_rgba(0,0,0,0.12)]">
      <h2 className="text-base font-bold">장소 직접 등록</h2>
      <p className="mt-0.5 text-xs text-gray-500">지도를 움직여 가운데 핀을 가게 위치에 맞춰 주세요.</p>

      <input
        value={name}
        onChange={(e) => setName(e.target.value)}
        maxLength={50}
        placeholder="상호명 (필수)"
        className="mt-3 h-12 w-full rounded-xl border border-gray-300 px-4 text-base outline-none focus:border-orange-500"
      />

      <div className="-mx-5 mt-2 flex gap-2 overflow-x-auto px-5 pb-1 [scrollbar-width:none]">
        {CATEGORIES.map((c) => (
          <button
            key={c}
            type="button"
            onClick={() => setCategory(c)}
            aria-pressed={category === c}
            className={`h-9 shrink-0 rounded-full border px-4 text-sm ${
              category === c ? "border-orange-500 bg-orange-500 font-semibold text-white" : "border-gray-200 bg-white text-gray-700"
            }`}
          >
            {c}
          </button>
        ))}
      </div>

      {/* 대표 사진(선택) + 주소(선택) */}
      <div className="mt-2 flex gap-2">
        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={(e) => onPickPhoto(e.target.files?.[0])}
        />
        {photo ? (
          <div className="relative h-12 w-12 shrink-0">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={photo.previewUrl} alt="대표 사진" className="h-12 w-12 rounded-xl object-cover" />
            <button
              type="button"
              aria-label="대표 사진 빼기"
              onClick={removePhoto}
              className="absolute -right-1.5 -top-1.5 flex h-6 w-6 items-center justify-center rounded-full bg-black/70 text-white"
            >
              <X size={14} />
            </button>
          </div>
        ) : (
          <button
            type="button"
            aria-label="대표 사진 추가 (선택)"
            onClick={() => fileInputRef.current?.click()}
            disabled={photoBusy}
            className="flex h-12 w-12 shrink-0 flex-col items-center justify-center rounded-xl border border-dashed border-gray-300 text-gray-500 active:bg-gray-50"
          >
            <Camera size={18} />
            <span className="text-[10px] leading-none">{photoBusy ? "처리 중" : "사진"}</span>
          </button>
        )}
        <input
          value={address}
          onChange={(e) => setAddress(e.target.value)}
          maxLength={100}
          placeholder="주소 (선택)"
          className="h-12 min-w-0 flex-1 rounded-xl border border-gray-300 px-4 text-base outline-none focus:border-orange-500"
        />
      </div>

      {error && <p className="mt-2 text-sm text-red-500">{error}</p>}

      <div className="mt-3 flex gap-2">
        <button
          type="button"
          onClick={onCancel}
          className="h-12 flex-1 rounded-xl border border-gray-300 text-sm font-medium active:bg-gray-50"
        >
          취소
        </button>
        <button
          type="button"
          onClick={submit}
          disabled={!canSubmit}
          className="h-12 flex-[2] rounded-xl bg-orange-500 text-sm font-semibold text-white active:bg-orange-600 disabled:bg-gray-200 disabled:text-gray-400"
        >
          {saving ? "등록 중…" : "이 위치로 등록"}
        </button>
      </div>
    </section>
  );
}
