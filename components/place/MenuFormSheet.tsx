"use client";

import { useState } from "react";
import { createClient } from "@/lib/supabase/client";
import {
  MENU_COLUMNS,
  MENU_NAME_MAX,
  MENU_NOTE_MAX,
  isMissingSchema,
  normalizeMenuName,
  type PlaceMenu,
} from "@/lib/placeMenus";

/**
 * 메뉴 추가 / 수정 시트. 저장 즉시 place_menus 에 반영한다.
 * 같은 매장 안에서 공백·대소문자 무시 같은 이름은 막는다 (화면에서 먼저, DB unique index 로 한 번 더).
 */
export default function MenuFormSheet({
  placeId,
  menu,
  takenNames,
  onSaved,
  onClose,
}: {
  placeId: string;
  /** 있으면 수정, 없으면 추가 */
  menu?: PlaceMenu;
  /** 이 매장에 이미 있는 메뉴 이름(정규화) — 수정 중인 자기 자신은 빼고 넘긴다 */
  takenNames: Set<string>;
  onSaved: (menu: PlaceMenu) => void;
  onClose: () => void;
}) {
  const [name, setName] = useState(menu?.name ?? "");
  const [price, setPrice] = useState(menu?.price != null ? String(menu.price) : "");
  const [unknownPrice, setUnknownPrice] = useState(menu ? menu.price === null : false);
  const [note, setNote] = useState(menu?.note ?? "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const trimmed = name.trim().replace(/\s+/g, " ");
  const duplicate = !!trimmed && takenNames.has(normalizeMenuName(trimmed));
  const priceValue = unknownPrice || price === "" ? null : Number(price);
  const canSave = !!trimmed && !duplicate && (unknownPrice || price !== "") && !saving;

  async function save() {
    if (!canSave) return;
    setSaving(true);
    setError(null);
    const supabase = createClient();
    const values = { name: trimmed, price: priceValue, note: note.trim() || null };
    const { data, error } = menu
      ? await supabase.from("place_menus").update(values).eq("id", menu.id).select(MENU_COLUMNS).single()
      : await supabase.from("place_menus").insert({ ...values, place_id: placeId }).select(MENU_COLUMNS).single();
    setSaving(false);
    if (error || !data) {
      console.error("[MenuFormSheet] 메뉴 저장 실패", error);
      setError(
        error?.code === "23505"
          ? "이미 등록된 메뉴예요."
          : menu && error?.code === "PGRST116"
            ? "이 메뉴를 고칠 권한이 없어요. (DB 업데이트 필요)"
          : isMissingSchema(error)
            ? "메뉴 기능이 아직 준비 중이에요. (DB 업데이트 필요)"
            : "저장하지 못했어요. 다시 시도해 주세요.",
      );
      return;
    }
    onSaved(data as PlaceMenu);
  }

  return (
    <div className="fixed inset-0 z-[60] mx-auto flex max-w-[430px] flex-col justify-end bg-black/40" role="dialog" aria-modal>
      <button type="button" aria-label="닫기" onClick={onClose} className="flex-1 cursor-default" />
      <div className="animate-[sheet-up_0.22s_ease-out] rounded-t-3xl bg-white px-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] pt-5">
        <h2 className="text-lg font-bold">{menu ? "메뉴 수정" : "메뉴 추가"}</h2>

        <label className="mt-4 block text-sm font-semibold text-gray-700" htmlFor="menu-name">
          메뉴명 <span className="text-orange-500">*</span>
        </label>
        <input
          id="menu-name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          maxLength={MENU_NAME_MAX}
          placeholder="예: 김치찌개"
          className="mt-1.5 h-12 w-full rounded-xl border border-gray-300 px-4 text-base outline-none focus:border-orange-500"
        />
        {duplicate && <p className="mt-1 text-xs text-red-500">이미 등록된 메뉴예요.</p>}

        <div className="mt-4 flex items-center justify-between">
          <label className="text-sm font-semibold text-gray-700" htmlFor="menu-price">
            가격
          </label>
          <label className="flex h-9 cursor-pointer items-center gap-2 text-sm text-gray-600">
            <input
              type="checkbox"
              checked={unknownPrice}
              onChange={(e) => setUnknownPrice(e.target.checked)}
              className="h-5 w-5 accent-orange-500"
            />
            가격을 몰라요
          </label>
        </div>
        <div className="relative mt-1.5">
          <input
            id="menu-price"
            type="text"
            inputMode="numeric"
            value={unknownPrice ? "" : price}
            disabled={unknownPrice}
            onChange={(e) => setPrice(e.target.value.replace(/\D/g, "").replace(/^0+(?=\d)/, "").slice(0, 7))}
            placeholder={unknownPrice ? "가격 정보 없음" : "12000"}
            className="h-12 w-full rounded-xl border border-gray-300 pl-4 pr-10 text-base outline-none focus:border-orange-500 disabled:bg-gray-50"
          />
          <span className="pointer-events-none absolute right-4 top-1/2 -translate-y-1/2 text-sm text-gray-400">원</span>
        </div>

        <label className="mt-4 block text-sm font-semibold text-gray-700" htmlFor="menu-note">
          한 줄 메모 (선택)
        </label>
        <input
          id="menu-note"
          value={note}
          onChange={(e) => setNote(e.target.value)}
          maxLength={MENU_NOTE_MAX}
          placeholder="예: 점심 특선, 2인 이상 주문"
          className="mt-1.5 h-12 w-full rounded-xl border border-gray-300 px-4 text-base outline-none focus:border-orange-500"
        />
        <p className="mt-1 text-right text-xs text-gray-400">
          {note.length}/{MENU_NOTE_MAX}
        </p>

        {error && <p className="mt-1 text-sm text-red-500">{error}</p>}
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
            {saving ? "저장 중…" : "저장"}
          </button>
        </div>
      </div>
    </div>
  );
}
