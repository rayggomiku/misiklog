"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Bookmark, ChevronRight, Clock, Map as MapIcon, MapPin, PenLine, TrainFront, X } from "lucide-react";
import { useNearestStation } from "@/lib/nearestStation";
import BusinessHours, { usePlaceHours } from "@/components/place/BusinessHours";
import { createClient } from "@/lib/supabase/client";
import { kakaoMapUrl, naverMapUrl, type Place } from "@/lib/places";
import PlaceReviews from "@/components/PlaceReviews";
import LoginRequiredDialog from "@/components/LoginRequiredDialog";
import PlaceRatingLine from "@/components/place/PlaceRatingLine";
import PredictedRating from "@/components/place/PredictedRating";
import { categoryLabel } from "@/lib/categories";

type Stats = { reviewer_count: number; avg_rating: number | null };

type Props = {
  place: Place;
  bookmarked: boolean;
  bookmarkBusy: boolean;
  onToggleBookmark: () => void;
  onClose: () => void;
  /** 있으면 시트 위에 [지도 보기] — 시트를 접고 지도에서 위치 확인 (검색으로 고른 매장) */
  onShowMap?: () => void;
  /** 이 시트에서 내 리뷰를 삭제했을 때 (지도 핀 갱신용) */
  onReviewDeleted?: () => void;
};

/**
 * 지도 핀을 눌렀을 때의 요약 바텀시트. place 가 바뀌면 key 로 다시 마운트해 상태를 초기화한다.
 * 매장명 · [가게 상세 보기] 를 누르면 전체 상세 페이지(/places/[id])로 이동.
 * 별점: place_stats 뷰 기준 (유저당 최신 리뷰 1개) — 3명 이상 공식 별점 / 1~2명 참고 별점 / 없으면 '평가 중'
 * 리뷰 수정(/write?edit=…)에서 돌아오면 effect 가 다시 돌아 별점·리뷰 수·목록이 새로 불러와진다.
 */
export default function PlaceSheet({ place, bookmarked, bookmarkBusy, onToggleBookmark, onClose, onShowMap, onReviewDeleted }: Props) {
  const [stats, setStats] = useState<Stats | null>(null);
  const [reviewCount, setReviewCount] = useState(0);
  const [loadError, setLoadError] = useState(false);
  const [loginPrompt, setLoginPrompt] = useState<string | null>(null);
  /** 리뷰를 지우면 올려서 별점 통계를 다시 불러온다 */
  const [statsKey, setStatsKey] = useState(0);
  const scrollRef = useRef<HTMLDivElement>(null);
  const reviewsRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let cancelled = false;
    const supabase = createClient();
    Promise.all([
      supabase.from("place_stats").select("reviewer_count, avg_rating").eq("place_id", place.id).maybeSingle(),
      supabase.from("reviews").select("id", { count: "exact", head: true }).eq("place_id", place.id),
    ]).then(([statsRes, countRes]) => {
      if (cancelled) return;
      if (statsRes.error) {
        console.error("[PlaceSheet] place_stats 조회 실패", statsRes.error);
        setLoadError(true);
      }
      if (countRes.error) console.error("[PlaceSheet] 리뷰 수 조회 실패", countRes.error);
      setStats(statsRes.data ?? { reviewer_count: 0, avg_rating: null });
      setReviewCount(countRes.count ?? 0);
    });
    return () => {
      cancelled = true;
    };
  }, [place.id, statsKey]);

  /** 리뷰 수를 누르면 시트 안에서 리뷰 목록까지 스크롤 */
  function scrollToReviews() {
    const box = scrollRef.current;
    const target = reviewsRef.current;
    if (!box || !target) return;
    // scrollRef 가 relative 라 offsetTop 은 스크롤 영역 기준
    box.scrollTo({ top: target.offsetTop - 8, behavior: "smooth" });
  }

  const address = place.road_address ?? place.address;
  const station = useNearestStation(place.lat, place.lng);
  const [hours] = usePlaceHours(place.id);
  const detailHref = `/places/${place.id}`;

  return (
    <>
      {/* 배경: 탭하면 닫기 */}
      <button type="button" aria-label="상세 닫기" onClick={onClose} className="absolute inset-0 z-30 cursor-default bg-black/20" />

      <section
        role="dialog"
        aria-label={`${place.name} 요약`}
        className="absolute inset-x-0 bottom-0 z-40 flex max-h-[78%] animate-[sheet-up_0.22s_ease-out] flex-col rounded-t-3xl bg-white shadow-[0_-4px_20px_rgba(0,0,0,0.08)]"
      >
        {onShowMap && (
          <button
            type="button"
            onClick={onShowMap}
            className="absolute -top-14 left-1/2 flex h-10 -translate-x-1/2 items-center gap-1.5 rounded-full bg-white px-4 text-sm font-semibold text-gray-800 shadow-lg active:bg-gray-50"
          >
            <MapIcon size={16} className="text-orange-500" /> 지도 보기
          </button>
        )}
        <div className="mx-auto mt-2 h-1 w-10 shrink-0 rounded-full bg-gray-200" aria-hidden />

        <div ref={scrollRef} className="relative min-h-0 flex-1 overflow-y-auto pb-5">
          {/* 매장 대표 사진 (직접 등록 시 첨부한 경우) */}
          {place.image_url && (
            <Link href={detailHref} className="mx-5 mt-3 block">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={place.image_url} alt={`${place.name} 대표 사진`} className="aspect-[16/9] w-full rounded-2xl bg-gray-100 object-cover" />
            </Link>
          )}

          {/* 헤더: 매장명 영역을 누르면 상세 페이지로 */}
          <div className="flex items-start gap-1 px-5 pt-4">
            <Link href={detailHref} className="min-w-0 flex-1 active:opacity-70">
              <p className="text-[13px] font-medium text-gray-500">{categoryLabel(place.category)}</p>
              <h2 className="mt-0.5 flex items-center gap-0.5 text-2xl font-extrabold leading-tight tracking-tight text-gray-950">
                <span className="truncate">{place.name}</span>
                <ChevronRight size={22} className="shrink-0 text-gray-300" />
              </h2>
            </Link>
            <button
              type="button"
              onClick={onToggleBookmark}
              disabled={bookmarkBusy}
              aria-pressed={bookmarked}
              aria-label={bookmarked ? "가고 싶은 곳에서 빼기" : "가고 싶은 곳에 저장"}
              className="-mt-1 flex h-11 w-11 shrink-0 items-center justify-center rounded-full active:bg-gray-100 disabled:opacity-50"
            >
              <Bookmark size={22} className={bookmarked ? "fill-orange-500 text-orange-500" : "text-gray-400"} />
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="닫기"
              className="-mr-2 -mt-1 flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-gray-400 active:bg-gray-100"
            >
              <X size={22} />
            </button>
          </div>

          <div className="px-5">
            {/* 별점 · 리뷰 수 한 줄 (리뷰 수 누르면 아래 리뷰 목록으로) */}
            <PlaceRatingLine stats={stats} reviewCount={reviewCount} onReviews={scrollToReviews} />
            <PredictedRating placeId={place.id} stats={stats} />
            {loadError && <p className="mt-2 text-sm text-red-500">별점을 불러오지 못했어요.</p>}

            {/* 위치: 도보 15분 미만이면 가까운 역 + 주소, 아니면 주소만 (lib/nearestStation) */}
            {station && (
              <p className="mt-3 flex items-center gap-1.5 text-[13px] font-medium text-gray-800">
                <TrainFront size={14} className="shrink-0 text-gray-400" />
                <span className="truncate">
                  {station.name} 도보 약 {station.walkMin}분
                </span>
                <span className="shrink-0 font-normal text-gray-400">({station.distanceLabel})</span>
              </p>
            )}
            {address && (
              <p className={`flex items-start gap-1.5 text-[13px] text-gray-500 ${station ? "mt-1" : "mt-3"}`}>
                <MapPin size={14} className="mt-0.5 shrink-0 text-gray-400" />
                <span>{address}</span>
              </p>
            )}
            {/* 영업시간 (보기만 — 추가·수정은 가게 상세의 정보 수정에서) */}
            <div className="mt-2 flex items-start gap-1.5">
              <Clock size={14} className="mt-[3px] shrink-0 text-gray-400" />
              <div className="min-w-0 flex-1">
                <BusinessHours hours={hours} compact />
              </div>
            </div>

            {/* 가게 상세 보기 · 외부 지도 */}
            <Link
              href={detailHref}
              className="mt-4 flex h-11 items-center justify-center gap-0.5 rounded-xl bg-gray-50 text-sm font-semibold text-gray-800 active:bg-gray-100"
            >
              가게 상세 보기 <ChevronRight size={16} className="text-gray-400" />
            </Link>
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

            {/* 리뷰 목록 (상세 페이지와 공용) — 얇은 구분선 아래 */}
            <div ref={reviewsRef} className="mt-6 border-t border-gray-100 pt-5">
              <PlaceReviews
                placeId={place.id}
                onRequireLogin={setLoginPrompt}
                onReviewDeleted={() => {
                  setStatsKey((k) => k + 1);
                  onReviewDeleted?.();
                }}
              />
            </div>
          </div>
        </div>

        {/* 기록 남기기 (/write 에서 placeId 로 매장을 미리 선택) */}
        <div className="shrink-0 border-t border-gray-100 px-5 py-3">
          <Link
            href={`/write?placeId=${place.id}`}
            className="flex h-12 items-center justify-center gap-2 rounded-xl bg-orange-500 text-[15px] font-semibold text-white active:bg-orange-600"
          >
            <PenLine size={17} />이 곳에 기록 남기기
          </Link>
        </div>
      </section>

      {loginPrompt && <LoginRequiredDialog message={loginPrompt} onClose={() => setLoginPrompt(null)} />}
    </>
  );
}
