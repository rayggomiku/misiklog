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

/** 펼친 높이 (지도 영역 대비) · 끌어올릴 수 있는 최대 높이 */
const EXPANDED_RATIO = 0.88;
const MAX_RATIO = 0.9;
/** 이만큼 움직여야 드래그로 본다 (그 전에는 탭 → 링크 · 버튼 클릭 그대로) */
const DRAG_SLOP = 6;
/** 위로 이만큼 → 펼침 / 펼친 상태에서 아래로 이만큼 → 기본 높이 / 기본 높이에서 아래로 이만큼 → 닫기 */
const EXPAND_DISTANCE = 40;
const COLLAPSE_DISTANCE = 60;
const CLOSE_DISTANCE = 80;
const SNAP_MS = 220;

type Gesture = { startY: number; startH: number; dy: number; from: "header" | "body"; active: boolean };

type Props = {
  place: Place;
  bookmarked: boolean;
  bookmarkBusy: boolean;
  onToggleBookmark: () => void;
  onClose: () => void;
  /** 있으면 주소 줄 옆에 [지도 보기] — 시트를 닫고 매장 좌표로 지도 이동 · 미니 바로 고정 */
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

  // ── 시트 드래그 (상단 바 · 헤더 = 포인터, 본문 = 맨 위에서 아래로 당길 때만 터치) ──
  const sectionRef = useRef<HTMLElement>(null);
  const gesture = useRef<Gesture | null>(null);
  /** 기본(접힌) 상태일 때의 시트 높이 — 펼침 → 기본으로 돌아갈 때 부드럽게 줄이는 목표값 */
  const defaultHeight = useRef<number | null>(null);
  /** 드래그 직후 손을 뗄 때 생기는 클릭(링크 이동 등)을 한 번 막는다 */
  const suppressClick = useRef(false);
  const [expanded, setExpanded] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [closing, setClosing] = useState(false);
  /** 드래그 · 스냅 중 시트 높이(px) — null 이면 상태별 기본 (펼침 88% / 기본 = 내용 높이, 최대 78%) */
  const [sheetHeight, setSheetHeight] = useState<number | null>(null);
  /** 기본 상태에서 아래로 끌 때 시트를 내리는 거리(px) */
  const [offsetY, setOffsetY] = useState(0);

  const parentHeight = () => sectionRef.current?.parentElement?.clientHeight ?? window.innerHeight;

  function startDrag(y: number, from: Gesture["from"]) {
    const el = sectionRef.current;
    if (!el || closing) return;
    const startH = el.offsetHeight;
    if (!expanded) defaultHeight.current = startH;
    gesture.current = { startY: y, startH, dy: 0, from, active: false };
  }

  /** true 를 돌려주면 이번 움직임부터 시트 드래그 */
  function moveDrag(y: number): boolean {
    const g = gesture.current;
    if (!g) return false;
    let dy = y - g.startY;
    if (!g.active) {
      if (Math.abs(dy) < DRAG_SLOP) return false;
      // 본문: 맨 위(scrollTop 0)에서 아래로 당길 때만 — 그 외에는 본문 스크롤에 맡긴다
      if (g.from === "body" && (dy < 0 || (scrollRef.current?.scrollTop ?? 0) > 0)) {
        gesture.current = null;
        return false;
      }
      g.active = true;
      setDragging(true);
    }
    if (g.from === "body") dy = Math.max(0, dy);
    g.dy = dy;
    if (!expanded && dy > 0) {
      setSheetHeight(null);
      setOffsetY(dy);
    } else {
      setOffsetY(0);
      setSheetHeight(Math.min(parentHeight() * MAX_RATIO, Math.max(120, g.startH - dy)));
    }
    return true;
  }

  function endDrag() {
    const g = gesture.current;
    gesture.current = null;
    if (!g?.active) return;
    setDragging(false);
    suppressClick.current = true;
    // 손을 뗀 직후의 클릭만 막고, 클릭이 안 생기면 바로 풀어 다음 탭은 정상 동작
    window.setTimeout(() => (suppressClick.current = false), 0);
    const { dy } = g;
    if (expanded) {
      if (dy >= COLLAPSE_DISTANCE) {
        // 펼침 → 기본: 기본 높이(px)까지 줄인 뒤 내용 높이(auto)로 되돌림
        setExpanded(false);
        const target = defaultHeight.current;
        if (target) {
          setSheetHeight(target);
          window.setTimeout(() => setSheetHeight(null), SNAP_MS);
        } else setSheetHeight(null);
      } else {
        setSheetHeight(null); // 펼침 유지 (88% 로 스냅)
      }
      return;
    }
    if (dy >= CLOSE_DISTANCE) {
      // 기본 → 닫기: 아래로 미끄러져 내려간 뒤 닫는다
      setClosing(true);
      setSheetHeight(null);
      setOffsetY(sectionRef.current?.offsetHeight ?? parentHeight());
      window.setTimeout(onClose, SNAP_MS);
      return;
    }
    setOffsetY(0);
    if (dy <= -EXPAND_DISTANCE) {
      setExpanded(true);
      setSheetHeight(null);
    } else {
      setSheetHeight(null); // 원래 높이로 스냅
    }
  }

  /** 상단 바 · 헤더용 포인터 핸들러 (마우스 · 터치 공용) */
  const headerDrag = {
    onPointerDown: (e: React.PointerEvent<HTMLElement>) => {
      if (e.pointerType === "mouse" && e.button !== 0) return;
      startDrag(e.clientY, "header");
    },
    onPointerMove: (e: React.PointerEvent<HTMLElement>) => {
      const wasActive = gesture.current?.active;
      if (moveDrag(e.clientY) && !wasActive) e.currentTarget.setPointerCapture?.(e.pointerId);
    },
    onPointerUp: endDrag,
    onPointerCancel: endDrag,
    onClickCapture: (e: React.MouseEvent) => {
      if (!suppressClick.current) return;
      suppressClick.current = false;
      e.preventDefault();
      e.stopPropagation();
    },
  };

  /** 본문용 터치 핸들러 — 헤더(data-sheet-drag) 안에서 시작한 터치는 포인터 쪽에서 처리 */
  const bodyDrag = {
    onTouchStart: (e: React.TouchEvent<HTMLDivElement>) => {
      if ((e.target as HTMLElement).closest("[data-sheet-drag]")) return;
      startDrag(e.touches[0].clientY, "body");
    },
    onTouchMove: (e: React.TouchEvent<HTMLDivElement>) => {
      if (gesture.current?.from === "body") moveDrag(e.touches[0].clientY);
    },
    onTouchEnd: () => {
      if (gesture.current?.from === "body") {
        endDrag();
        suppressClick.current = false; // 본문은 링크 클릭 억제 대상 아님 (터치 드래그 뒤엔 클릭이 생기지 않음)
      }
    },
    onTouchCancel: () => {
      if (gesture.current?.from === "body") endDrag();
    },
  };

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
        ref={sectionRef}
        style={{
          height: sheetHeight ?? (expanded ? `${EXPANDED_RATIO * 100}%` : undefined),
          transform: offsetY ? `translateY(${offsetY}px)` : undefined,
        }}
        className={`absolute inset-x-0 bottom-0 z-40 flex animate-[sheet-up_0.22s_ease-out] flex-col rounded-t-3xl bg-white shadow-[0_-4px_20px_rgba(0,0,0,0.08)] ${
          expanded || sheetHeight !== null ? "max-h-[90%]" : "max-h-[78%]"
        } ${dragging ? "" : "transition-[height,transform] duration-200 ease-out"}`}
      >
        {/* 드래그 핸들: 끌어서 펼치기 · 접기 · 닫기, 탭하면 펼침 ↔ 기본 */}
        <div
          data-sheet-drag
          {...headerDrag}
          onClick={() => {
            if (suppressClick.current) return;
            setSheetHeight(null);
            setExpanded((v) => !v);
          }}
          role="button"
          tabIndex={0}
          aria-label={expanded ? "시트 접기" : "시트 펼치기"}
          aria-expanded={expanded}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              setSheetHeight(null);
              setExpanded((v) => !v);
            }
          }}
          className="flex h-6 shrink-0 cursor-grab touch-none items-start justify-center pt-2 active:cursor-grabbing"
        >
          <span className="h-1 w-10 rounded-full bg-gray-200" aria-hidden />
        </div>

        <div ref={scrollRef} {...bodyDrag} className="relative min-h-0 flex-1 overflow-y-auto overscroll-contain pb-5">
          {/* 매장 대표 사진 (직접 등록 시 첨부한 경우) */}
          {place.image_url && (
            <Link href={detailHref} className="mx-5 mt-3 block">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={place.image_url} alt={`${place.name} 대표 사진`} className="aspect-[16/9] w-full rounded-2xl bg-gray-100 object-cover" />
            </Link>
          )}

          {/* 헤더: 매장명 영역을 누르면 상세 페이지로 */}
          <div data-sheet-drag {...headerDrag} className="flex touch-none items-start gap-1 px-5 pt-2">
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
            {/* 주소(도로명 우선, 없으면 지번) + [지도 보기] — 주소가 없어도 좌표로 지도 이동 */}
            {(address || onShowMap) && (
              <div className={`flex items-start gap-2 ${station ? "mt-1" : "mt-3"}`}>
                <p className="flex min-w-0 flex-1 items-start gap-1.5 pt-1.5 text-[13px] text-gray-500">
                  <MapPin size={14} className="mt-0.5 shrink-0 text-gray-400" />
                  <span className={address ? "" : "text-gray-400"}>{address || "주소 정보 없음"}</span>
                </p>
                {onShowMap && (
                  <button
                    type="button"
                    onClick={onShowMap}
                    className="flex h-8 shrink-0 items-center gap-1 rounded-full border border-gray-200 bg-white px-3 text-xs font-semibold text-gray-800 active:bg-gray-50"
                  >
                    <MapIcon size={14} className="text-orange-500" /> 지도 보기
                  </button>
                )}
              </div>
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

      {loginPrompt && <LoginRequiredDialog message={loginPrompt} next={`/map?placeId=${place.id}`} onClose={() => setLoginPrompt(null)} />}
    </>
  );
}
