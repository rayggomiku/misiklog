"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import Link from "next/link";
import { Bookmark, ChevronRight, Clock, Map as MapIcon, MapPin, PenLine, TrainFront, X } from "lucide-react";
import { useNearestStation } from "@/lib/nearestStation";
import BusinessHours, { usePlaceHours } from "@/components/place/BusinessHours";
import { createClient } from "@/lib/supabase/client";
import type { Place } from "@/lib/places";
import PlaceReviews from "@/components/PlaceReviews";
import LoginRequiredDialog from "@/components/LoginRequiredDialog";
import PlaceActions from "@/components/place/PlaceActions";
import PlaceRatingLine from "@/components/place/PlaceRatingLine";
import PredictedRating from "@/components/place/PredictedRating";
import { categoryLabel } from "@/lib/categories";
import { animateSpring, createVelocityTracker, project, rubberband, type SpringHandle } from "@/lib/fluidMotion";

type Stats = { reviewer_count: number; avg_rating: number | null };

/** 펼친 높이 (지도 영역 대비) · 이보다 위로는 고무줄처럼 버틴다 */
const EXPANDED_RATIO = 0.88;
const MAX_RATIO = 0.9;
/** 이만큼 움직여야 드래그로 본다 (그 전에는 탭 → 링크 · 버튼 클릭 그대로) */
const DRAG_SLOP = 6;
/** 이보다 빠르게 놓으면 도착할 때 살짝 튕긴다 (px/s) */
const FLICK_VELOCITY = 400;

type Snap = "closed" | "default" | "expanded";
type Gesture = { startY: number; startH: number; from: "header" | "body"; active: boolean; origin: Snap; interrupted: boolean };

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
  /** 공유 링크 복사 등 짧은 안내 (지도 화면 토스트) */
  onToast: (message: string) => void;
};

/**
 * 지도 위 요약 바텀시트 (/map?placeId=… · 장소 등록 직후. 핀·검색 선택은 바로 상세 페이지로 간다). place 가 바뀌면 key 로 다시 마운트해 상태를 초기화한다.
 * 매장명 · [가게 상세 보기] 를 누르면 전체 상세 페이지(/places/[id])로 이동.
 * 별점: place_stats 뷰 기준 (유저당 최신 리뷰 1개) — 3명 이상 공식 별점 / 1~2명 참고 별점 / 없으면 '평가 중'
 * 리뷰 수정(/write?edit=…)에서 돌아오면 effect 가 다시 돌아 별점·리뷰 수·목록이 새로 불러와진다.
 */
export default function PlaceSheet({ place, bookmarked, bookmarkBusy, onToggleBookmark, onClose, onShowMap, onReviewDeleted, onToast }: Props) {
  const [stats, setStats] = useState<Stats | null>(null);
  const [reviewCount, setReviewCount] = useState(0);
  /** 내 최신 리뷰의 원래 별점 — 어느 매장 값인지 함께 둬서, 다른 매장으로 바뀌면 바로 숨긴다 (비로그인 · 미평가 = null) */
  const [mine, setMine] = useState<{ placeId: string; rating: number | null } | null>(null);
  const myRating = mine?.placeId === place.id ? mine.rating : null;
  const [loadError, setLoadError] = useState(false);
  const [loginPrompt, setLoginPrompt] = useState<string | null>(null);
  /** 리뷰를 지우면 올려서 별점 통계를 다시 불러온다 */
  const [statsKey, setStatsKey] = useState(0);
  const scrollRef = useRef<HTMLDivElement>(null);
  const reviewsRef = useRef<HTMLDivElement>(null);

  // ── 시트 드래그 (상단 바 · 헤더 = 포인터, 본문 = 맨 위에서 아래로 당길 때만 터치) ──
  // 시트 위치는 "보이는 높이" 숫자 하나(posRef)로 다룬다: 0 = 닫힘 · 기본 높이(내용 높이, 최대 78%) · 펼침(88%).
  // 손가락을 1:1로 따라가고, 놓으면 속도로 도착 위치를 예측해 스프링으로 이어 간다. 움직이는 도중에도 다시 잡을 수 있다.
  // 스타일은 매 프레임 DOM 에 직접 쓴다 (React 다시 그리기 없음).
  const sectionRef = useRef<HTMLElement>(null);
  const backdropRef = useRef<HTMLButtonElement>(null);
  const gesture = useRef<Gesture | null>(null);
  const tracker = useRef(createVelocityTracker());
  const anim = useRef<SpringHandle | null>(null);
  /** 지금 움직이는(또는 마지막으로 향한) 목표 — 탭으로 잡았다 그냥 놓으면 이어서 간다 */
  const animTarget = useRef<Snap>("default");
  /** 지금 보이는 시트 높이(px) */
  const posRef = useRef(0);
  /** 기본(접힌) 상태의 시트 높이 = 내용 높이 (최대 78%) */
  const defaultH = useRef(0);
  const closingRef = useRef(false);
  /** 멈춰 있는지 (true 면 높이를 DOM 에서 다시 읽는다 — 내용이 늘었을 수 있으므로) */
  const atRest = useRef(false);
  /** 드래그 직후 손을 뗄 때 생기는 클릭(링크 이동 등)을 한 번 막는다 */
  const suppressClick = useRef(false);
  const [expanded, setExpanded] = useState(false);

  const parentHeight = () => sectionRef.current?.parentElement?.clientHeight ?? window.innerHeight;

  /** 기본 상태였다면 몇 px 인지 — 잠깐 높이를 풀어 내용 높이(최대 78%)를 잰다 */
  function measureDefault() {
    const el = sectionRef.current;
    if (!el) return 0;
    const { height, transform, maxHeight } = el.style;
    el.style.height = "";
    el.style.transform = "";
    el.style.maxHeight = "";
    const h = el.offsetHeight;
    Object.assign(el.style, { height, transform, maxHeight });
    return h;
  }

  /** 보이는 높이 h 를 화면에 그린다: 기본 높이보다 크면 키우고, 작으면 기본 높이 그대로 아래로 내린다 */
  function apply(h: number) {
    posRef.current = h;
    atRest.current = false;
    const el = sectionRef.current;
    if (!el) return;
    const hd = defaultH.current || h;
    el.style.maxHeight = "none";
    if (h >= hd) {
      el.style.height = `${h}px`;
      el.style.transform = "";
    } else {
      el.style.height = `${hd}px`;
      el.style.transform = `translateY(${hd - h}px)`;
    }
    // 끌어내릴수록 배경 어둠이 옅어진다
    if (backdropRef.current) backdropRef.current.style.opacity = String(Math.min(1, Math.max(0, h / hd)));
  }

  /** 멈춘 뒤에는 고정 px 대신 내용 높이 · 88% 로 되돌려 내용 변화 · 화면 크기 변화를 따라가게 */
  function settle(snap: Snap) {
    const el = sectionRef.current;
    if (!el) return;
    el.style.transform = "";
    el.style.height = snap === "expanded" ? `${EXPANDED_RATIO * 100}%` : "";
    el.style.maxHeight = snap === "expanded" ? "none" : "";
    if (backdropRef.current) backdropRef.current.style.opacity = "1";
    posRef.current = el.offsetHeight;
    atRest.current = true;
  }

  function animateTo(target: Snap, velocity = 0) {
    const el = sectionRef.current;
    if (!el) return;
    anim.current?.stop();
    anim.current = null;
    if (atRest.current) {
      // 멈춰 있던 상태 → 지금 높이에서 출발 (움직이던 중 · 드래그 직후면 posRef 가 이미 지금 위치)
      posRef.current = el.offsetHeight;
      if (!expanded) defaultH.current = posRef.current;
    }
    if (target === "default" && expanded) defaultH.current = measureDefault();
    if (target === "closed") closingRef.current = true;
    else setExpanded(target === "expanded");
    animTarget.current = target;
    const to = target === "closed" ? 0 : target === "default" ? defaultH.current : parentHeight() * EXPANDED_RATIO;
    // 휙 던졌을 때만 살짝 튕긴다 (닫힐 때는 튕기지 않음)
    const bouncy = target !== "closed" && Math.abs(velocity) > FLICK_VELOCITY;
    anim.current = animateSpring({
      from: posRef.current,
      to,
      velocity,
      response: 0.32,
      damping: bouncy ? 0.85 : 1,
      onUpdate: apply,
      onComplete: () => {
        anim.current = null;
        if (target === "closed") onClose();
        else settle(target);
      },
    });
  }

  /** 열릴 때: 아래에서 기본 높이까지 스프링으로 올라온다 (줄인 동작이면 바로) */
  useLayoutEffect(() => {
    closingRef.current = false;
    defaultH.current = measureDefault();
    apply(0);
    animateTo("default");
    return () => anim.current?.stop();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** X · 배경 탭: 올라온 길(아래)로 내려가며 닫힌다 */
  const closeSheet = () => {
    if (!closingRef.current) animateTo("closed");
  };

  function startDrag(y: number, from: Gesture["from"]) {
    const el = sectionRef.current;
    if (!el || closingRef.current) return;
    // 움직이는 중이면 그 자리에서 잡는다
    const running = anim.current;
    running?.stop();
    anim.current = null;
    const startH = atRest.current ? el.offsetHeight : posRef.current;
    if (atRest.current) defaultH.current = expanded ? measureDefault() : startH;
    posRef.current = startH;
    tracker.current.reset();
    tracker.current.push(startH);
    gesture.current = { startY: y, startH, from, active: false, origin: expanded ? "expanded" : "default", interrupted: !!running };
  }

  /** 잡기만 하고 드래그는 안 했을 때: 원래 가던 곳으로 이어서 간다 */
  function resumeIfInterrupted(g: Gesture) {
    if (g.interrupted) animateTo(animTarget.current);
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
        resumeIfInterrupted(g);
        return false;
      }
      g.active = true;
    }
    if (g.from === "body") dy = Math.max(0, dy);
    const parent = parentHeight();
    const maxH = parent * MAX_RATIO;
    const raw = g.startH - dy;
    // 맨 위를 넘으면 고무줄처럼 점점 덜 따라온다
    const h = raw > maxH ? Math.min(parent, maxH + rubberband(raw - maxH, parent)) : Math.max(0, raw);
    apply(h);
    tracker.current.push(h);
    return true;
  }

  function endDrag() {
    const g = gesture.current;
    gesture.current = null;
    if (!g) return;
    if (!g.active) return resumeIfInterrupted(g);
    suppressClick.current = true;
    // 손을 뗀 직후의 클릭만 막고, 클릭이 안 생기면 바로 풀어 다음 탭은 정상 동작
    window.setTimeout(() => (suppressClick.current = false), 0);
    // 놓을 때 속도(위로 +)로 도착 위치를 예측 → 가장 가까운 위치로 (펼침에서는 한 번에 닫히지 않고 기본 높이까지만)
    const v = tracker.current.velocity();
    const projected = posRef.current + project(v);
    const points: [Snap, number][] = [
      ["default", defaultH.current],
      ["expanded", parentHeight() * EXPANDED_RATIO],
    ];
    if (g.origin === "default") points.push(["closed", 0]);
    const [target] = points.reduce((best, p) => (Math.abs(p[1] - projected) < Math.abs(best[1] - projected) ? p : best));
    animateTo(target, v);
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

  // 내 별점: 로그인했을 때만 내 최신 리뷰 1개 (visited_at → created_at 순, place_stats 와 같은 기준)
  useEffect(() => {
    let cancelled = false;
    const supabase = createClient();
    supabase.auth.getSession().then(async ({ data }) => {
      const me = data.session?.user.id;
      if (cancelled) return;
      if (!me) return setMine({ placeId: place.id, rating: null });
      const { data: row, error } = await supabase
        .from("reviews")
        .select("rating")
        .eq("place_id", place.id)
        .eq("user_id", me)
        .order("visited_at", { ascending: false })
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      if (error) console.error("[PlaceSheet] 내 별점 조회 실패", error);
      if (!cancelled) setMine({ placeId: place.id, rating: row ? Number(row.rating) : null });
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
      <button ref={backdropRef} type="button" aria-label="상세 닫기" onClick={closeSheet} className="absolute inset-0 z-30 cursor-default bg-black/20" />

      {/* 높이 · 위치는 드래그 · 스프링이 style 에 직접 쓴다 (기본: 내용 높이, 최대 78%) */}
      <section
        role="dialog"
        aria-label={`${place.name} 요약`}
        ref={sectionRef}
        className="absolute inset-x-0 bottom-0 z-40 flex max-h-[78%] flex-col rounded-t-3xl motion-reduce:animate-[fade-in_0.2s_ease-out] bg-white shadow-[0_-4px_20px_rgba(0,0,0,0.08)]"
      >
        {/* 드래그 핸들: 끌어서 펼치기 · 접기 · 닫기, 탭하면 펼침 ↔ 기본 */}
        <div
          data-sheet-drag
          {...headerDrag}
          onClick={() => {
            if (suppressClick.current) return;
            animateTo(expanded ? "default" : "expanded");
          }}
          role="button"
          tabIndex={0}
          aria-label={expanded ? "시트 접기" : "시트 펼치기"}
          aria-expanded={expanded}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              animateTo(expanded ? "default" : "expanded");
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
              onClick={closeSheet}
              aria-label="닫기"
              className="-mr-2 -mt-1 flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-gray-400 active:bg-gray-100"
            >
              <X size={22} />
            </button>
          </div>

          <div className="px-5">
            {/* 별점 · 리뷰 수 한 줄 (리뷰 수 누르면 아래 리뷰 목록으로) */}
            <PlaceRatingLine stats={stats} reviewCount={reviewCount} onReviews={scrollToReviews} myRating={myRating} />
            <PredictedRating placeId={place.id} stats={stats} />
            {loadError && <p className="mt-2 text-sm text-red-500">별점을 불러오지 못했어요.</p>}

            {/* 외부 지도 · 공유 — 시트를 열자마자 보이게 별점 바로 아래 */}
            <PlaceActions place={place} onToast={onToast} onRequireLogin={setLoginPrompt} />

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

            {/* 가게 상세 보기 */}
            <Link
              href={detailHref}
              className="mt-4 flex h-11 items-center justify-center gap-0.5 rounded-xl bg-gray-50 text-sm font-semibold text-gray-800 active:bg-gray-100"
            >
              가게 상세 보기 <ChevronRight size={16} className="text-gray-400" />
            </Link>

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
