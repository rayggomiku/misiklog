"use client";

import { useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { CATEGORIES, categoryDbValue, categoryLabel } from "@/lib/categories";
import { isMissingSchema } from "@/lib/placeMenus";
import type { Place } from "@/lib/places";
import { HOURS_MAX, hoursSearchUrl } from "@/components/place/BusinessHours";
import { Search } from "lucide-react";

const NAME_MAX = 60;
const ADDRESS_MAX = 200;

export type PlaceInfo = Pick<Place, "category" | "name" | "address">;
/** 저장된 내용 — 바뀐 것만 담긴다 */
export type PlaceEditResult = Partial<PlaceInfo> & { business_hours?: string };

/** RPC 에러 → 안내 문구 */
function errorMessage(error: { code?: string; message?: string } | null, feature: string) {
  return error?.code === "42501"
    ? "로그인 후 수정할 수 있어요."
    : error?.code === "22023"
      ? (error.message ?? "입력값을 확인해 주세요.")
      : isMissingSchema(error) || error?.code === "PGRST202"
        ? `${feature} 기능이 아직 준비 중이에요. (DB 업데이트 필요)`
        : "저장하지 못했어요. 다시 시도해 주세요.";
}

/**
 * '가게 정보 수정' 바텀시트: 카테고리(칩) · 상호명 · 지번 주소 · 영업시간.
 * 카테고리·상호명·주소는 update_place_info RPC (supabase/place_edits.sql),
 * 영업시간은 update_place_hours RPC (supabase/business_hours.sql) — 각각 바뀐 경우에만 부르고 수정 기록을 남긴다.
 * '글로벌·아시안' 칩은 DB 값 '기타' 로 저장된다 (lib/categories.ts — RPC·기존 데이터 그대로 호환).
 */
export default function PlaceEditSheet({
  place,
  hours,
  focusHours = false,
  onClose,
  onSaved,
}: {
  place: Place;
  /** 지금 영업시간 (없으면 null) */
  hours: string | null;
  /** [영업시간 추가] 로 열었으면 영업시간 칸에 바로 커서 */
  focusHours?: boolean;
  onClose: () => void;
  /** 저장된 내용을 화면에 반영. done = 모두 저장됨 (false 면 일부만 저장되고 에러 안내 중) */
  onSaved: (saved: PlaceEditResult, done: boolean) => void;
}) {
  // 화면 이름으로 다룬다 (DB '기타' → '글로벌·아시안' 칩이 선택된 상태로)
  const initialCategory = categoryLabel(place.category);
  const [category, setCategory] = useState(initialCategory);
  const [name, setName] = useState(place.name);
  const [address, setAddress] = useState(place.address ?? "");
  const [hoursText, setHoursText] = useState(hours ?? "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const trimmedName = name.trim();
  const trimmedAddress = address.trim();
  const trimmedHours = hoursText.trim();
  const infoChanged =
    category !== initialCategory ||
    trimmedName !== place.name ||
    (trimmedAddress !== "" && trimmedAddress !== (place.address ?? ""));
  // 영업시간은 비우기(삭제)를 받지 않는다 — 비워 두면 그대로
  const hoursChanged = trimmedHours !== "" && trimmedHours !== (hours ?? "").trim();
  const canSave =
    !saving &&
    (infoChanged || hoursChanged) &&
    trimmedName.length >= 1 &&
    trimmedName.length <= NAME_MAX &&
    trimmedHours.length <= HOURS_MAX;

  async function save() {
    if (!canSave) return;
    setSaving(true);
    setError(null);
    const supabase = createClient();
    const saved: PlaceEditResult = {};

    if (infoChanged) {
      const { data, error } = await supabase
        .rpc("update_place_info", {
          p_place_id: place.id,
          p_category: categoryDbValue(category),
          p_name: trimmedName,
          // 비워 두면 주소는 그대로 (지우기는 받지 않는다)
          p_address: trimmedAddress || null,
        })
        .single<Place>();
      if (error || !data) {
        console.error("[PlaceEditSheet] 가게 정보 수정 실패", error);
        setSaving(false);
        setError(errorMessage(error, "가게 정보 수정"));
        return;
      }
      Object.assign(saved, { category: data.category, name: data.name, address: data.address });
    }

    if (hoursChanged) {
      const { data, error } = await supabase
        .rpc("update_place_hours", { p_place_id: place.id, p_hours: trimmedHours })
        .single<{ business_hours: string | null }>();
      if (error || !data) {
        console.error("[PlaceEditSheet] 영업시간 저장 실패", error);
        setSaving(false);
        // 위 정보는 이미 저장됐으면 화면에 먼저 반영하고, 영업시간만 다시 시도하게
        if (infoChanged) onSaved(saved, false);
        setError(
          (infoChanged ? "가게 정보는 저장했지만 영업시간은 " : "") + errorMessage(error, "영업시간 입력"),
        );
        return;
      }
      saved.business_hours = data.business_hours ?? trimmedHours;
    }

    setSaving(false);
    onSaved(saved, true);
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

        <div className="mt-4 flex items-end justify-between gap-2">
          <label className="block text-sm font-semibold text-gray-700" htmlFor="place-edit-hours">
            영업시간
          </label>
          {/* 확인용 검색 (새 탭) */}
          <a
            href={hoursSearchUrl(place)}
            target="_blank"
            rel="noopener noreferrer"
            className="-mr-1 flex h-8 items-center gap-1 rounded-full px-2 text-xs font-medium text-gray-500 active:bg-gray-100"
          >
            <Search size={13} /> 영업시간 검색해서 확인하기
          </a>
        </div>
        <textarea
          id="place-edit-hours"
          value={hoursText}
          onChange={(e) => setHoursText(e.target.value)}
          maxLength={HOURS_MAX}
          rows={4}
          autoFocus={focusHours}
          placeholder={"예: 월~금 11:30 - 22:00\n브레이크타임 15:00 - 17:00\n일요일 휴무"}
          className="mt-1.5 w-full resize-none rounded-xl border border-gray-300 px-4 py-3 text-base leading-relaxed outline-none placeholder:text-gray-300 focus:border-orange-500"
        />
        <p className="mt-1 text-xs text-gray-400">매장 안내문이나 검색으로 확인한 영업시간을 자유롭게 입력해 주세요.</p>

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
