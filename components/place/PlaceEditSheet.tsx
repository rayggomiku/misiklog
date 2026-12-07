"use client";

import { useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { CATEGORIES, categoryDbValue, categoryLabel } from "@/lib/categories";
import { isMissingSchema } from "@/lib/placeMenus";
import type { Place } from "@/lib/places";

const NAME_MAX = 60;
const ADDRESS_MAX = 200;

export type PlaceInfo = Pick<Place, "category" | "name" | "address">;

/**
 * '가게 정보 수정' 바텀시트: 카테고리(8개 칩) · 상호명 · 지번 주소.
 * 저장은 update_place_info RPC (supabase/place_edits.sql) — 바뀐 칸만 고치고 수정 기록을 남긴다.
 * '글로벌·아시안' 칩은 DB 값 '기타' 로 저장된다 (lib/categories.ts — RPC·기존 데이터 그대로 호환).
 */
export default function PlaceEditSheet({
  place,
  onClose,
  onSaved,
}: {
  place: Place;
  onClose: () => void;
  onSaved: (info: PlaceInfo) => void;
}) {
  // 화면 이름으로 다룬다 (DB '기타' → '글로벌·아시안' 칩이 선택된 상태로)
  const initialCategory = categoryLabel(place.category);
  const [category, setCategory] = useState(initialCategory);
  const [name, setName] = useState(place.name);
  const [address, setAddress] = useState(place.address ?? "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const trimmedName = name.trim();
  const trimmedAddress = address.trim();
  const changed =
    category !== initialCategory ||
    trimmedName !== place.name ||
    (trimmedAddress !== "" && trimmedAddress !== (place.address ?? ""));
  const canSave = !saving && changed && trimmedName.length >= 1 && trimmedName.length <= NAME_MAX;

  async function save() {
    if (!canSave) return;
    setSaving(true);
    setError(null);
    const { data, error } = await createClient()
      .rpc("update_place_info", {
        p_place_id: place.id,
        p_category: categoryDbValue(category),
        p_name: trimmedName,
        // 비워 두면 주소는 그대로 (지우기는 받지 않는다)
        p_address: trimmedAddress || null,
      })
      .single<Place>();
    setSaving(false);
    if (error || !data) {
      console.error("[PlaceEditSheet] 가게 정보 수정 실패", error);
      setError(
        error?.code === "42501"
          ? "로그인 후 수정할 수 있어요."
          : error?.code === "22023"
            ? error.message
            : isMissingSchema(error) || error?.code === "PGRST202"
              ? "가게 정보 수정 기능이 아직 준비 중이에요. (DB 업데이트 필요)"
              : "저장하지 못했어요. 다시 시도해 주세요.",
      );
      return;
    }
    onSaved({ category: data.category, name: data.name, address: data.address });
  }

  return (
    <div
      className="fixed inset-0 z-[60] mx-auto flex max-w-[430px] flex-col justify-end bg-black/40"
      role="dialog"
      aria-modal
      aria-label="가게 정보 수정"
    >
      <button type="button" aria-label="닫기" onClick={onClose} className="flex-1 cursor-default" />
      <div className="max-h-[90dvh] animate-[sheet-up_0.22s_ease-out] overflow-y-auto rounded-t-3xl bg-white px-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] pt-5">
        <h2 className="text-lg font-bold">가게 정보 수정</h2>

        <p className="mt-4 text-sm font-semibold text-gray-700">카테고리</p>
        <div className="mt-2 grid grid-cols-4 gap-2" role="radiogroup" aria-label="카테고리">
          {CATEGORIES.map((c) => {
            const active = category === c;
            return (
              <button
                key={c}
                type="button"
                role="radio"
                aria-checked={active}
                onClick={() => setCategory(c)}
                className={`h-10 whitespace-nowrap rounded-full border transition-colors ${
                  c.length > 4 ? "px-1 text-[12.5px] tracking-[-0.04em]" : "text-sm"
                } ${
                  active
                    ? "border-orange-500 bg-orange-500 font-semibold text-white"
                    : "border-gray-200 bg-white text-gray-700 active:bg-gray-50"
                }`}
              >
                {c}
              </button>
            );
          })}
        </div>

        <label className="mt-5 block text-sm font-semibold text-gray-700" htmlFor="place-edit-name">
          상호명
        </label>
        <input
          id="place-edit-name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          maxLength={NAME_MAX}
          className="mt-1.5 h-12 w-full rounded-xl border border-gray-300 px-4 text-base outline-none focus:border-orange-500"
        />
        {trimmedName === "" && <p className="mt-1 text-xs text-red-500">상호명을 입력해 주세요.</p>}

        <label className="mt-4 block text-sm font-semibold text-gray-700" htmlFor="place-edit-address">
          주소 <span className="font-normal text-gray-400">(지번)</span>
        </label>
        <input
          id="place-edit-address"
          value={address}
          onChange={(e) => setAddress(e.target.value)}
          maxLength={ADDRESS_MAX}
          placeholder="예: 서울특별시 성동구 성수동2가 273"
          className="mt-1.5 h-12 w-full rounded-xl border border-gray-300 px-4 text-base outline-none focus:border-orange-500"
        />
        {place.road_address && <p className="mt-1 truncate text-xs text-gray-400">도로명 {place.road_address}</p>}

        <p className="mt-4 rounded-xl bg-orange-50 px-3.5 py-2.5 text-xs leading-relaxed text-orange-700">
          잘못된 업종이나 정보를 함께 바로잡아 주세요. 수정 내용은 즉시 반영돼요.
        </p>

        {error && <p className="mt-2 text-sm text-red-500">{error}</p>}
        <div className="mt-3 flex gap-2">
          <button
            type="button"
            onClick={onClose}
            className="h-12 flex-1 rounded-xl border border-gray-300 text-sm font-medium active:bg-gray-50"
          >
            취소
          </button>
          <button
            type="button"
            onClick={save}
            disabled={!canSave}
            className="h-12 flex-1 rounded-xl bg-orange-500 text-sm font-semibold text-white active:bg-orange-600 disabled:bg-gray-200 disabled:text-gray-400"
          >
            {saving ? "저장 중…" : "저장하기"}
          </button>
        </div>
      </div>
    </div>
  );
}
