"use client";

import { useEffect, useState } from "react";
import { Pencil, Plus } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { isMissingSchema } from "@/lib/placeMenus";
import type { Place } from "@/lib/places";

/** DB 제약과 같음 (supabase/business_hours.sql) */
export const HOURS_MAX = 300;

/**
 * 주소에서 동네 키워드 뽑기: 구(없으면 시·군) + 동·읍·면 (예: "서울 성동구 성수동2가 273" → "성동구 성수동2가").
 * 지번 주소의 동을 먼저 쓰고, 없으면 도로명 주소의 구만, 그래도 없으면 주소 앞 두 단어.
 */
export function placeRegionKeyword(place: Pick<Place, "address" | "road_address">) {
  const tokens = (s: string | null) => (s ?? "").trim().split(/\s+/).filter(Boolean);
  const district = (t: string[]) => t.find((w) => /(구|군)$/.test(w)) ?? t.find((w) => /시$/.test(w) && !/(특별|광역|특별자치)시$/.test(w));
  const jibun = tokens(place.address);
  const road = tokens(place.road_address);
  const dong = jibun.find((w) => /(동|동\d+가|가|읍|면)$/.test(w) && !/^\d/.test(w));
  const gu = district(jibun) ?? district(road);
  const keyword = [gu, dong].filter(Boolean).join(" ");
  return keyword || (jibun.length ? jibun : road).slice(0, 2).join(" ");
}

/** 확인용 검색어: "{상호명} {구 동} 영업시간" (같은 이름 매장이 많을 때 동네로 구분) */
export function hoursSearchQuery(place: Pick<Place, "name" | "address" | "road_address">) {
  return [place.name.trim(), placeRegionKeyword(place), "영업시간"].filter(Boolean).join(" ");
}

/** 확인용 웹 검색 주소 (새 탭으로 연다) */
export function hoursSearchUrl(place: Pick<Place, "name" | "address" | "road_address">) {
  return `https://search.naver.com/search.naver?query=${encodeURIComponent(hoursSearchQuery(place))}`;
}

/**
 * 매장 영업시간 (places.business_hours) 불러오기. undefined = 불러오는 중, null = 정보 없음.
 * business_hours.sql 실행 전 DB 면 '정보 없음'. 저장 후 화면 반영은 돌려주는 setter 로.
 */
export function usePlaceHours(placeId: string) {
  const [hours, setHours] = useState<string | null | undefined>(undefined);

  useEffect(() => {
    let cancelled = false;
    createClient()
      .from("places")
      .select("business_hours")
      .eq("id", placeId)
      .maybeSingle<{ business_hours: string | null }>()
      .then(({ data, error }) => {
        if (cancelled) return;
        if (error && !isMissingSchema(error)) console.error("[BusinessHours] 영업시간 조회 실패", error);
        setHours(data?.business_hours?.trim() || null);
      });
    return () => {
      cancelled = true;
    };
  }, [placeId]);

  return [hours, setHours] as const;
}

/**
 * 영업시간 줄. 입력·수정은 '정보 수정' 시트에서 (onEdit 으로 연다).
 * onEdit 이 없으면(지도 바텀시트) 보여주기만 한다.
 */
export default function BusinessHours({
  hours,
  onEdit,
  compact = false,
}: {
  hours: string | null | undefined;
  /** [영업시간 추가] · [수정] → 가게 정보 수정 시트 열기 */
  onEdit?: () => void;
  /** 지도 바텀시트용 작은 글씨 */
  compact?: boolean;
}) {
  const [expanded, setExpanded] = useState(false);
  const text = compact ? "text-[13px]" : "text-sm";
  const long = !!hours && (hours.split("\n").length > 2 || hours.length > 60);

  if (hours === undefined) return <p className={`${text} text-gray-300`}>영업시간 불러오는 중…</p>;

  if (!hours) {
    return (
      <div className="flex items-center gap-2">
        <p className={`min-w-0 flex-1 ${text} text-gray-500`}>영업시간 정보 없음</p>
        {onEdit && (
          <button
            type="button"
            onClick={onEdit}
            className="-my-1 flex h-8 shrink-0 items-center gap-1 rounded-full bg-orange-50 px-3 text-xs font-semibold text-orange-600 active:bg-orange-100"
          >
            <Plus size={13} strokeWidth={2.5} /> 영업시간 추가
          </button>
        )}
      </div>
    );
  }

  return (
    <>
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
        {onEdit && (
          <button
            type="button"
            onClick={onEdit}
            aria-label="영업시간 수정"
            className="-my-1 flex h-8 shrink-0 items-center gap-1 rounded-full px-2 text-xs font-medium text-gray-400 active:bg-gray-100 active:text-gray-700"
          >
            <Pencil size={12} /> 수정
          </button>
        )}
      </div>
      {long && !expanded && (
        <button type="button" onClick={() => setExpanded(true)} className="mt-0.5 text-xs text-gray-400 active:text-gray-700">
          더보기
        </button>
      )}
    </>
  );
}
