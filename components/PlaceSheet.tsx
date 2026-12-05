"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Bookmark, ChevronRight, MapPin, PenLine, Star, X } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { kakaoMapUrl, naverMapUrl, type Place } from "@/lib/places";
import PlaceReviews from "@/components/PlaceReviews";
import LoginRequiredDialog from "@/components/LoginRequiredDialog";

type Stats = { reviewer_count: number; avg_rating: number | null };

type Props = {
  place: Place;
  bookmarked: boolean;
  bookmarkBusy: boolean;
  onToggleBookmark: () => void;
  onClose: () => void;
};

/**
 * 지도 핀을 눌렀을 때의 요약 바텀시트. place 가 바뀌면 key 로 다시 마운트해 상태를 초기화한다.
 * 매장명 · [가게 상세 보기] 를 누르면 전체 상세 페이지(/places/[id])로 이동.
 * 별점: place_stats 뷰 기준 (유저당 최신 리뷰 1개, 3명 미만이면 avg_rating = null → '평가 중')
 */
export default function PlaceSheet({ place, bookmarked, bookmarkBusy, onToggleBookmark, onClose }: Props) {
  const [stats, setStats] = useState<Stats | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [loginPrompt, setLoginPrompt] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    createClient()
      .from("place_stats")
      .select("reviewer_count, avg_rating")
      .eq("place_id", place.id)
      .maybeSingle()
      .then(({ data, error }) => {
        if (cancelled) return;
        if (error) {
          console.error("[PlaceSheet] place_stats 조회 실패", error);
          setLoadError(true);
        }
        setStats(data ?? { reviewer_count: 0, avg_rating: null });
      });
    return () => {
      cancelled = true;
    };
  }, [place.id]);

  const address = place.road_address ?? place.address;
  const detailHref = `/places/${place.id}`;

  return (
    <>
      {/* 배경: 탭하면 닫기 */}
      <button type="button" aria-label="상세 닫기" onClick={onClose} className="absolute inset-0 z-30 cursor-default bg-black/20" />

      <section
        role="dialog"
        aria-label={`${place.name} 요약`}
        className="absolute inset-x-0 bottom-0 z-40 flex max-h-[78%] animate-[sheet-up_0.22s_ease-out] flex-col rounded-t-3xl bg-white shadow-[0_-4px_20px_rgba(0,0,0,0.12)]"
      >
        <div className="mx-auto mt-2 h-1 w-10 shrink-0 rounded-full bg-gray-300" aria-hidden />

        {/* 매장 대표 사진 (직접 등록 시 첨부한 경우) */}
        {place.image_url && (
          <Link href={detailHref} className="mx-5 mt-3 block shrink-0">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={place.image_url} alt={`${place.name} 대표 사진`} className="h-40 w-full rounded-2xl object-cover" />
          </Link>
        )}

        {/* 헤더: 매장명 영역을 누르면 상세 페이지로 */}
        <div className="flex items-start gap-2 px-5 pt-3">
          <Link href={detailHref} className="min-w-0 flex-1 rounded-xl active:bg-gray-50">
            <p className="text-xs font-medium text-orange-500">{place.category}</p>
            <h2 className="mt-0.5 flex items-center gap-0.5 text-xl font-bold leading-snug">
              <span className="truncate">{place.name}</span>
              <ChevronRight size={20} className="shrink-0 text-gray-300" />
            </h2>
            {address && (
              <p className="mt-1 flex items-start gap-1 text-sm text-gray-500">
                <MapPin size={14} className="mt-0.5 shrink-0" />
                <span>{address}</span>
              </p>
            )}
          </Link>
          <button
            type="button"
            onClick={onToggleBookmark}
            disabled={bookmarkBusy}
            aria-pressed={bookmarked}
            aria-label={bookmarked ? "가고 싶은 곳에서 빼기" : "가고 싶은 곳에 저장"}
            className="flex h-11 w-11 shrink-0 flex-col items-center justify-center rounded-full active:bg-gray-100 disabled:opacity-50"
          >
            <Bookmark size={22} className={bookmarked ? "fill-orange-500 text-orange-500" : "text-gray-400"} />
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="닫기"
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-gray-400 active:bg-gray-100"
          >
            <X size={22} />
          </button>
        </div>

        <div className="mt-4 min-h-0 flex-1 overflow-y-auto px-5 pb-5">
          {/* 별점 */}
          <div className="flex items-center gap-3 rounded-2xl bg-orange-50 px-4 py-3">
            {stats === null ? (
              <p className="text-sm text-gray-400">불러오는 중…</p>
            ) : stats.avg_rating !== null ? (
              <>
                <Star size={22} className="fill-orange-500 text-orange-500" />
                <span className="text-2xl font-bold">{Number(stats.avg_rating).toFixed(1)}</span>
                <span className="text-sm text-gray-500">{stats.reviewer_count}명 평가</span>
              </>
            ) : (
              <>
                <span className="rounded-full bg-white px-3 py-1 text-sm font-semibold text-orange-600">평가 중</span>
                <span className="text-xs leading-snug text-gray-500">
                  {stats.reviewer_count}명 기록 · 3명 이상 기록하면 별점이 공개돼요
                </span>
              </>
            )}
          </div>
          {loadError && <p className="mt-2 text-sm text-red-500">별점을 불러오지 못했어요.</p>}

          {/* 가게 상세 보기 */}
          <Link
            href={detailHref}
            className="mt-3 flex h-11 items-center justify-center gap-0.5 rounded-xl border border-gray-200 text-sm font-semibold text-gray-800 active:bg-gray-50"
          >
            가게 상세 보기 <ChevronRight size={16} />
          </Link>

          {/* 외부 지도 */}
          <div className="mt-2 grid grid-cols-2 gap-2">
            <a
              href={kakaoMapUrl(place)}
              target="_blank"
              rel="noopener noreferrer"
              className="flex h-11 items-center justify-center rounded-xl bg-[#FEE500] text-sm font-semibold text-black/85 active:brightness-95"
            >
              카카오맵 길찾기
            </a>
            <a
              href={naverMapUrl(place)}
              target="_blank"
              rel="noopener noreferrer"
              className="flex h-11 items-center justify-center rounded-xl bg-[#03C75A] text-sm font-semibold text-white active:brightness-95"
            >
              네이버 지도
            </a>
          </div>

          {/* 리뷰 목록 (상세 페이지와 공용) */}
          <div className="mt-6">
            <PlaceReviews placeId={place.id} onRequireLogin={setLoginPrompt} />
          </div>
        </div>

        {/* 기록 남기기 (/write 에서 placeId 로 매장을 미리 선택) */}
        <div className="shrink-0 border-t border-gray-100 px-5 py-3">
          <Link
            href={`/write?placeId=${place.id}`}
            className="flex h-12 items-center justify-center gap-2 rounded-xl bg-orange-500 text-base font-semibold text-white active:bg-orange-600"
          >
            <PenLine size={18} />이 곳에 기록 남기기
          </Link>
        </div>
      </section>

      {loginPrompt && <LoginRequiredDialog message={loginPrompt} onClose={() => setLoginPrompt(null)} />}
    </>
  );
}
