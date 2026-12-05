"use client";

import { useState } from "react";
import { CATEGORIES, type Category } from "@/lib/categories";

export type NewPlaceInput = { name: string; category: Category; address: string };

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
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const trimmed = name.trim();
  const canSubmit = trimmed.length > 0 && category !== null && !saving;

  async function submit() {
    if (!canSubmit) return;
    setSaving(true);
    setError(null);
    const message = await onSubmit({ name: trimmed, category: category!, address: address.trim() });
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

      <input
        value={address}
        onChange={(e) => setAddress(e.target.value)}
        maxLength={100}
        placeholder="주소 (선택)"
        className="mt-2 h-12 w-full rounded-xl border border-gray-300 px-4 text-base outline-none focus:border-orange-500"
      />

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
