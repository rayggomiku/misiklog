"use client";

import { useEffect, useState } from "react";
import { Pencil, Plus, Search } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { isMissingSchema } from "@/lib/placeMenus";
import type { Place } from "@/lib/places";

/** DB 제약과 같음 (supabase/business_hours.sql) */
const HOURS_MAX = 300;

/** 확인용 웹 검색: 상호명 + 시·구 + '영업시간' (같은 이름 매장이 많을 때 지역으로 구분) */
function searchUrl(place: Place) {
  const region = (place.road_address ?? place.address ?? "").split(/\s+/).slice(0, 2).join(" ");
  const query = [place.name, region, "영업시간"].filter(Boolean).join(" ");
  return `https://search.naver.com/search.naver?query=${encodeURIComponent(query)}`;
}

/**
 * 영업시간 표시 + [영업시간 추가/수정].
 * 값은 places.business_hours (유저가 매장 안내문·검색 등으로 확인해 직접 입력한 자유 텍스트).
 * 저장은 update_place_hours RPC — 로그인 유저 누구나, 수정 기록은 place_edit_logs.
 * business_hours.sql 실행 전 DB 면 '정보 없음' 으로 보이고, 저장 시 준비 중 안내.
 */
export default function BusinessHours({
  place,
  onRequireLogin,
  compact = false,
}: {
  place: Place;
  onRequireLogin: (message: string) => void;
  /** 지도 바텀시트용 작은 글씨 */
  compact?: boolean;
}) {
  /** undefined = 불러오는 중, null = 정보 없음 */
  const [hours, setHours] = useState<string | null | undefined>(undefined);
  const [expanded, setExpanded] = useState(false);
  const [editing, setEditing] = useState(false);
  const [checking, setChecking] = useState(false);

  useEffect(() => {
    let cancelled = false;
    createClient()
      .from("places")
      .select("business_hours")
      .eq("id", place.id)
      .maybeSingle<{ business_hours: string | null }>()
      .then(({ data, error }) => {
        if (cancelled) return;
        if (error && !isMissingSchema(error)) console.error("[BusinessHours] 영업시간 조회 실패", error);
        setHours(data?.business_hours?.trim() || null);
      });
    return () => {
      cancelled = true;
    };
  }, [place.id]);

  async function openEditor() {
    if (checking) return;
    setChecking(true);
    const { data } = await createClient().auth.getSession();
    setChecking(false);
    if (!data.session) return onRequireLogin("영업시간을 추가하려면 로그인해 주세요.");
    setEditing(true);
  }

  const text = compact ? "text-[13px]" : "text-sm";
  const long = !!hours && (hours.split("\n").length > 2 || hours.length > 60);

  return (
    <>
      {hours === undefined ? (
        <p className={`${text} text-gray-300`}>영업시간 불러오는 중…</p>
      ) : hours ? (
        <div className="flex items-start gap-2">
          <button
            type="button"
            onClick={() => long && setExpanded((v) => !v)}
            className={`min-w-0 flex-1 whitespace-pre-line text-left ${text} leading-relaxed text-gray-900 ${
              long && !expanded ? "line-clamp-2" : ""
            }`}
            aria-expanded={long ? expanded : undefined}
          >
            {hours}
          </button>
          <button
            type="button"
            onClick={openEditor}
            aria-label="영업시간 수정"
            className="-my-1 flex h-8 shrink-0 items-center gap-1 rounded-full px-2 text-xs font-medium text-gray-400 active:bg-gray-100 active:text-gray-700"
          >
            <Pencil size={12} /> 수정
          </button>
        </div>
      ) : (
        <div className="flex items-center gap-2">
          <p className={`min-w-0 flex-1 ${text} text-gray-500`}>영업시간 정보 없음</p>
          {/* 정보 없음: 눈에 띄게 채우기 유도 */}
          <button
            type="button"
            onClick={openEditor}
            className="-my-1 flex h-8 shrink-0 items-center gap-1 rounded-full bg-orange-50 px-3 text-xs font-semibold text-orange-600 active:bg-orange-100"
          >
            <Plus size={13} strokeWidth={2.5} /> 영업시간 추가
          </button>
        </div>
      )}
      {long && !expanded && hours && (
        <button type="button" onClick={() => setExpanded(true)} className="mt-0.5 text-xs text-gray-400 active:text-gray-700">
          더보기
        </button>
      )}

      {editing && (
        <HoursEditSheet
          place={place}
          initial={hours ?? ""}
          onClose={() => setEditing(false)}
          onSaved={(next) => {
            setHours(next);
            setExpanded(false);
            setEditing(false);
          }}
        />
      )}
    </>
  );
}

/** 영업시간 입력 시트: 안내 → [영업시간 검색해서 확인하기] (선택) → 직접 입력 → 저장 */
function HoursEditSheet({
  place,
  initial,
  onClose,
  onSaved,
}: {
  place: Place;
  initial: string;
  onClose: () => void;
  onSaved: (hours: string) => void;
}) {
  const [value, setValue] = useState(initial);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const trimmed = value.trim();
  const canSave = !saving && trimmed.length >= 1 && trimmed.length <= HOURS_MAX && trimmed !== initial.trim();

  async function save() {
    if (!canSave) return;
    setSaving(true);
    setError(null);
    const { data, error } = await createClient()
      .rpc("update_place_hours", { p_place_id: place.id, p_hours: trimmed })
      .single<{ business_hours: string | null }>();
    setSaving(false);
    if (error || !data) {
      console.error("[BusinessHours] 영업시간 저장 실패", error);
      setError(
        error?.code === "42501"
          ? "로그인 후 수정할 수 있어요."
          : error?.code === "22023"
            ? error.message
            : isMissingSchema(error) || error?.code === "PGRST202"
              ? "영업시간 기능이 아직 준비 중이에요. (DB 업데이트 필요)"
              : "저장하지 못했어요. 다시 시도해 주세요.",
      );
      return;
    }
    onSaved(data.business_hours ?? trimmed);
  }

  return (
    <div
      className="fixed inset-0 z-[60] mx-auto flex max-w-[430px] flex-col justify-end bg-black/40"
      role="dialog"
      aria-modal
      aria-label="영업시간 입력"
    >
      <button type="button" aria-label="닫기" onClick={onClose} className="flex-1 cursor-default" />
      <div className="max-h-[90dvh] animate-[sheet-up_0.22s_ease-out] overflow-y-auto rounded-t-3xl bg-white px-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] pt-5">
        <h2 className="text-lg font-bold">{initial ? "영업시간 수정" : "영업시간 추가"}</h2>
        <p className="mt-0.5 truncate text-sm text-gray-500">{place.name}</p>

        <p className="mt-4 text-xs leading-relaxed text-gray-500">
          매장 안내문이나 검색으로 확인한 영업시간을 자유롭게 입력해 주세요.
        </p>
        {/* 확인용 검색 (새 탭) */}
        <a
          href={searchUrl(place)}
          target="_blank"
          rel="noopener noreferrer"
          className="mt-2 flex h-11 items-center justify-center gap-1.5 rounded-xl bg-gray-50 text-sm font-medium text-gray-700 active:bg-gray-100"
        >
          <Search size={15} className="text-gray-400" /> 영업시간 검색해서 확인하기
        </a>

        <label htmlFor="place-hours" className="mt-4 block text-sm font-semibold text-gray-700">
          영업시간
        </label>
        <textarea
          id="place-hours"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          maxLength={HOURS_MAX}
          rows={5}
          placeholder={"예: 월~금 11:30 - 22:00\n브레이크타임 15:00 - 17:00\n일요일 휴무"}
          className="mt-1.5 w-full resize-none rounded-xl border border-gray-300 px-4 py-3 text-base leading-relaxed outline-none placeholder:text-gray-300 focus:border-orange-500"
        />
        <p className={`mt-1 text-right text-xs ${trimmed.length >= HOURS_MAX ? "text-orange-600" : "text-gray-400"}`}>
          {trimmed.length}/{HOURS_MAX}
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
            {saving ? "저장 중…" : "저장하기"}
          </button>
        </div>
      </div>
    </div>
  );
}
