"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Check, CircleHelp, PartyPopper, Search, Star, X } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { fetchNearbyRecommendations, fetchPopularPlaces, searchPlaces, type PlaceBarItem } from "@/lib/placeSearch";
import { formatDistance } from "@/lib/places";
import {
  FIVE_STAR_DEMOTE_TO,
  FIVE_STAR_LIMIT,
  fetchFiveStarSlots,
  needsSwap,
  setMyReviewRating,
  type FiveStarPlace,
  type FiveStarSlots,
  SOLO_FIVE_REFERENCE,
} from "@/lib/ratingGuide";
import PlaceBarList from "@/components/PlaceBarList";
import { isMissingSchema } from "@/lib/placeMenus";
import FiveStarSwapDialog from "@/components/FiveStarSwapDialog";
import RatingGuideDialog from "@/components/RatingGuideDialog";
import type { SupabaseClient } from "@supabase/supabase-js";
import { withOptionalColumns } from "@/lib/optionalColumns";
import { deleteMyReview, isBareQuickRating } from "@/lib/reviews";
import type { VisitPrecision } from "@/lib/visitDate";

/** 목표 평가 수 */
export const QUICK_RATE_GOAL = 10;
/** 빠른 별점을 완료했거나 건너뛰었는지 (localStorage) */
export const QUICK_RATE_DONE_KEY = "spoonmark:quick-rate-done";

export function hasFinishedQuickRate() {
  try {
    return localStorage.getItem(QUICK_RATE_DONE_KEY) === "1";
  } catch {
    return true; // 저장소를 못 쓰면 매번 뜨지 않도록 '완료'로 본다
  }
}

function markQuickRateDone() {
  try {
    localStorage.setItem(QUICK_RATE_DONE_KEY, "1");
  } catch {
    // 사생활 보호 모드 등 → 무시
  }
}

/** 오늘 날짜 (기기 시간대 기준 YYYY-MM-DD) */
const today = () => {
  const d = new Date();
  return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
};

/**
 * 매장별 내 가장 최근 리뷰 (빠른 별점은 이 리뷰의 별점을 바꾸거나, 없으면 새로 만든다).
 * bare = 이 매장의 내 기록이 '별점만 있는 빠른 별점' 1개뿐 → 같은 별을 다시 누르면 취소(삭제)할 수 있다.
 */
type Mine = { reviewId: string | null; rating: number; bare: boolean };
type SearchState = { key: string; items: PlaceBarItem[]; error: boolean };
/**
 * 되돌리기 정보. 같은 매장을 연달아 바꿔도 before 는 '처음 누르기 전' 상태 그대로 둔다.
 * before 없음 = 원래 기록이 없던 매장 → 삭제 / current = 지금 DB 의 리뷰 id (null = 취소로 삭제됨)
 * swaps = 인생 맛집 교체로 4.5 가 된 리뷰들 → 되돌리면 5.0 으로 복구
 */
type Undo = { item: PlaceBarItem; before: Mine | undefined; current: string | null; swaps: string[]; label: string };

/** 되돌리기 토스트가 떠 있는 시간 */
const UNDO_MS = 5000;

type MineRow = {
  id: string;
  place_id: string;
  rating: number;
  comment: string | null;
  photo_url: string | null;
  visited_at: string;
  visited_precision: VisitPrecision;
  recommended_menu?: string | null;
  price_range?: string | null;
};

/** 매장별 내 최신 리뷰 (visited_at → created_at 순) */
async function fetchMine(supabase: SupabaseClient, userId: string) {
  const { data, error } = await withOptionalColumns(["recommended_menu", "price_range"], (enabled) =>
    supabase
      .from("reviews")
      .select(["id, place_id, rating, comment, photo_url, visited_at, visited_precision", ...enabled].join(", "))
      .eq("user_id", userId)
      .order("visited_at", { ascending: false })
      .order("created_at", { ascending: false })
      .limit(5000)
      .overrideTypes<MineRow[], { merge: false }>(),
  );
  if (error) console.error("[QuickRate] 내 리뷰 조회 실패", error);
  const count = new Map<string, number>();
  (data ?? []).forEach((r) => count.set(r.place_id, (count.get(r.place_id) ?? 0) + 1));
  const map = new Map<string, Mine>();
  (data ?? []).forEach(
    (r) =>
      !map.has(r.place_id) &&
      map.set(r.place_id, { reviewId: r.id, rating: Number(r.rating), bare: count.get(r.place_id) === 1 && isBareQuickRating(r) }),
  );
  return map;
}

/** 별점만 있는 빠른 별점 1개 새로 만들기 (방문 날짜 미지정 + is_quick) */
async function insertQuick(supabase: SupabaseClient, userId: string, placeId: string, rating: number) {
  // visited_at 은 정렬용으로 오늘 (quick_rating.sql)
  const base = { user_id: userId, place_id: placeId, rating, comment: null, visited_at: today(), visit_count: 1 };
  const insert = (row: Record<string, unknown>) => supabase.from("reviews").insert(row).select("id").single();
  let { data, error } = await insert({ ...base, visited_precision: "none", is_quick: true });
  let bare = true;
  // quick_rating.sql 실행 전 DB: is_quick 칸이 없거나(PGRST204/42703) 'none' 이 check 제약(23514)에 걸리면 예전 방식으로
  if (error && (isMissingSchema(error) || error.code === "PGRST204" || error.code === "23514")) {
    ({ data, error } = await insert({ ...base, visited_precision: "day" }));
    bare = false;
  }
  if (error) console.error("[QuickRate] 별점 저장 실패", error);
  return { id: (data?.id as string | undefined) ?? null, bare, failed: !!error || !data };
}

/**
 * 빠른 별점 온보딩 (/write 첫 진입): 가본 식당 10곳에 별점만 톡톡.
 * 별을 누르면 바로 reviews 에 저장 (한 줄 평·사진 없이, 방문일 = 오늘).
 */
export default function QuickRateOnboarding({
  userId,
  onExit,
  holdLocation = false,
}: {
  userId: string;
  onExit: () => void;
  /** true 면 위치 권한 요청(내 주변 추천)을 미룬다 — 별점 기준표가 먼저 떠 있는 동안. false 가 되면 한 번 불러온다 */
  holdLocation?: boolean;
}) {
  const router = useRouter();
  const [mine, setMine] = useState<Map<string, Mine> | null>(null);
  const [slots, setSlots] = useState<FiveStarSlots | null>(null);
  const [popular, setPopular] = useState<PlaceBarItem[] | null>(null);
  /** 기본 목록 종류: 내 위치 기반 추천 / (위치 권한 없음) 인기 매장 */
  const [listMode, setListMode] = useState<"nearby" | "popular">("nearby");
  const [query, setQuery] = useState("");
  const [search, setSearch] = useState<SearchState | null>(null);
  const [saving, setSaving] = useState<Set<string>>(new Set());
  /** 이번에 평가한 매장 수 (1개 이상이면 [건너뛰기] → [완료]) */
  const [ratedNow, setRatedNow] = useState(0);
  const [completed, setCompleted] = useState(false);
  const [pendingSwap, setPendingSwap] = useState<{ item: PlaceBarItem; rating: number; candidates: FiveStarPlace[] } | null>(null);
  const [swapBusy, setSwapBusy] = useState(false);
  const [guideOpen, setGuideOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [undo, setUndo] = useState<Undo | null>(null);
  const undoTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  function showToast(message: string) {
    setToast(message);
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(null), 2500);
  }

  // 내 기존 리뷰(매장별 최신) · 5.0점 슬롯
  useEffect(() => {
    let cancelled = false;
    const supabase = createClient();
    fetchMine(supabase, userId).then((map) => !cancelled && setMine(map));
    fetchFiveStarSlots(supabase, userId)
      .then((s) => !cancelled && setSlots(s))
      .catch((e) => console.error("[QuickRate] 5.0점 슬롯 조회 실패", e));
    return () => {
      cancelled = true;
      if (toastTimer.current) clearTimeout(toastTimer.current);
      if (undoTimer.current) clearTimeout(undoTimer.current);
    };
  }, [userId]);

  // 기본 목록: 내 위치 기반 추천 → 위치를 못 쓰면 인기 매장.
  // 첫 진입이면 별점 기준표를 먼저 보고 닫은 뒤에 위치 권한을 묻는다 (팝업이 겹치지 않게, holdLocation)
  useEffect(() => {
    if (holdLocation) return;
    let cancelled = false;
    const supabase = createClient();
    const loadPopular = () =>
      fetchPopularPlaces(supabase, 30)
        .then((list) => {
          if (cancelled) return;
          setPopular(list);
          setListMode("popular");
        })
        .catch((e) => {
          console.error("[QuickRate] 인기 매장 조회 실패", e);
          if (!cancelled) setPopular([]);
        });
    if (!navigator.geolocation) loadPopular();
    else
      navigator.geolocation.getCurrentPosition(
        ({ coords }) =>
          fetchNearbyRecommendations(supabase, { lat: coords.latitude, lng: coords.longitude }, 30)
            .then((list) => {
              if (cancelled) return;
              if (list.length === 0) return loadPopular();
              setPopular(list);
              setListMode("nearby");
            })
            .catch((e) => {
              console.error("[QuickRate] 내 주변 추천 조회 실패", e);
              if (!cancelled) loadPopular();
            }),
        () => !cancelled && loadPopular(),
        { enableHighAccuracy: false, timeout: 8000, maximumAge: 5 * 60_000 }
      );
    return () => {
      cancelled = true;
    };
  }, [holdLocation]);

  // 통합 검색 (검색 화면과 같은 로직, 0.3초 디바운스 + 이전 요청 취소)
  const trimmed = query.trim();
  useEffect(() => {
    if (!trimmed) return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const items = await searchPlaces(createClient(), trimmed, { signal: controller.signal });
        if (!controller.signal.aborted) setSearch({ key: trimmed, items, error: false });
      } catch {
        if (!controller.signal.aborted) setSearch({ key: trimmed, items: [], error: true });
      }
    }, 300);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [trimmed]);

  const ratedCount = mine?.size ?? 0;
  const progress = Math.min(ratedCount, QUICK_RATE_GOAL);

  /** 별을 놓았을 때: 5.0이면 슬롯 확인 → 필요하면 교체 모달, 아니면 바로 저장 */
  async function rate(item: PlaceBarItem, rating: number) {
    if (!mine || saving.has(item.id)) return;
    const existing = mine.get(item.id);
    // 이미 고른 별을 다시 누르면 취소 (별점만 있는 기록일 때만 — 글·사진이 있는 기록은 [나의 기록]에서)
    if (existing?.rating === rating) return unrate(item, existing);
    if (rating === 5) {
      let latest: FiveStarSlots;
      try {
        latest = await fetchFiveStarSlots(createClient(), userId);
      } catch {
        showToast("인생 맛집 정보를 확인하지 못했어요. 다시 시도해 주세요.");
        return;
      }
      setSlots(latest);
      if (needsSwap(latest, item.id, existing?.reviewId ?? undefined)) {
        setPendingSwap({ item, rating, candidates: latest.places });
        return;
      }
    }
    await save(item, rating);
  }

  const setBusy = (placeId: string, busy: boolean) =>
    setSaving((s) => {
      const next = new Set(s);
      if (busy) next.add(placeId);
      else next.delete(placeId);
      return next;
    });

  /**
   * 되돌리기 토스트 띄우기. 같은 매장을 연달아 바꾸면 '처음 누르기 전' 상태(before)와 교체 기록을 이어서 보관한다.
   */
  function rememberUndo(item: PlaceBarItem, before: Mine | undefined, current: string | null, swaps: string[], label: string) {
    setUndo((prev) =>
      prev && prev.item.id === item.id
        ? { ...prev, current, swaps: [...prev.swaps, ...swaps], label }
        : { item, before, current, swaps, label },
    );
    if (undoTimer.current) clearTimeout(undoTimer.current);
    undoTimer.current = setTimeout(() => setUndo(null), UNDO_MS);
  }

  /** 저장: 이 매장에 내 리뷰가 있으면 최신 리뷰의 별점만 바꾸고, 없으면 별점만 있는 리뷰를 새로 만든다 */
  async function save(item: PlaceBarItem, rating: number, swapReviewId?: string) {
    if (!mine) return;
    const supabase = createClient();
    const before = mine.get(item.id);
    setBusy(item.id, true);
    setMine((m) => new Map(m).set(item.id, { reviewId: before?.reviewId ?? null, rating, bare: before?.bare ?? true }));
    const revert = () =>
      setMine((m) => {
        const next = new Map(m);
        if (before) next.set(item.id, before);
        else next.delete(item.id);
        return next;
      });

    // 교체: 기존 인생 맛집 → 4.5 (아래 저장이 실패하면 5.0 으로 되돌림)
    if (swapReviewId && (await setMyReviewRating(supabase, userId, swapReviewId, FIVE_STAR_DEMOTE_TO))) {
      revert();
      setBusy(item.id, false);
      showToast("기존 인생 맛집을 바꾸지 못했어요. 다시 시도해 주세요.");
      return;
    }

    let reviewId = before?.reviewId ?? null;
    let bare = before?.bare ?? true;
    let failed: boolean;
    if (reviewId) {
      // 0줄 변경(권한 막힘)도 실패로 본다
      failed = !!(await setMyReviewRating(supabase, userId, reviewId, rating));
    } else {
      // 빠른 별점: 방문 날짜 미지정 + is_quick (가중치 하향, quick_rating.sql)
      const created = await insertQuick(supabase, userId, item.id, rating);
      failed = created.failed;
      reviewId = created.id;
      bare = created.bare;
    }

    if (failed || !reviewId) {
      if (swapReviewId && (await setMyReviewRating(supabase, userId, swapReviewId, 5))) {
        // 기존 인생 맛집 복구까지 실패 → 화면을 DB 기준으로 다시 맞춘다
        fetchMine(supabase, userId).then(setMine);
      }
      revert();
      setBusy(item.id, false);
      showToast("별점을 저장하지 못했어요. 다시 시도해 주세요.");
      return;
    }

    setMine((m) => {
      const next = new Map(m).set(item.id, { reviewId, rating, bare });
      // 교체로 4.5가 된 매장도 화면에 반영
      if (swapReviewId) {
        for (const [placeId, v] of next) if (v.reviewId === swapReviewId) next.set(placeId, { ...v, rating: FIVE_STAR_DEMOTE_TO });
      }
      return next;
    });
    setBusy(item.id, false);
    if (rating === 5 || before?.rating === 5 || swapReviewId) {
      fetchFiveStarSlots(supabase, userId).then(setSlots).catch(() => {});
    }
    // 실수로 눌렀을 때 바로 되돌릴 수 있게
    rememberUndo(item, before, reviewId, swapReviewId ? [swapReviewId] : [], "별점 저장됨");

    if (!before) {
      setRatedNow((n) => n + 1);
      // 이번 평가로 10곳을 '넘어서는' 순간에만 축하 (이미 10곳 넘게 기록한 사람은 제외)
      if (mine.size < QUICK_RATE_GOAL && mine.size + 1 >= QUICK_RATE_GOAL && !completed) {
        setCompleted(true);
        markQuickRateDone();
        showToast(`🎉 ${QUICK_RATE_GOAL}곳 평가 완료! 입맛 분석이 준비됐어요`);
      }
    }
  }

  /** 같은 별을 다시 눌렀을 때: 별점만 있는 기록이면 취소(삭제), 글·사진이 있는 기록은 [나의 기록]으로 안내 */
  async function unrate(item: PlaceBarItem, existing: Mine) {
    if (!existing.reviewId) return;
    if (!existing.bare) {
      showToast("한 줄 평·사진이 있는 기록은 마이페이지 [나의 기록]에서 수정·삭제할 수 있어요");
      return;
    }
    const supabase = createClient();
    setBusy(item.id, true);
    const error = await deleteMyReview(supabase, userId, { id: existing.reviewId, photo_url: null });
    setBusy(item.id, false);
    if (error) return showToast("별점을 취소하지 못했어요. 다시 시도해 주세요.");
    setMine((m) => {
      const next = new Map(m);
      next.delete(item.id);
      return next;
    });
    if (existing.rating === 5) fetchFiveStarSlots(supabase, userId).then(setSlots).catch(() => {});
    rememberUndo(item, existing, null, [], "별점 취소됨");
  }

  /**
   * 되돌리기: 처음 누르기 전 상태로.
   * 원래 기록이 없던 매장 → 삭제 / 별점만 바뀐 기록 → 원래 별점 / 취소로 지운 기록 → 원래 별점으로 다시 만들기
   * + 인생 맛집 교체로 4.5 가 된 매장은 5.0 으로 복구
   */
  async function undoLast() {
    const u = undo;
    if (!u || saving.has(u.item.id)) return;
    setUndo(null);
    if (undoTimer.current) clearTimeout(undoTimer.current);
    const supabase = createClient();
    const placeId = u.item.id;
    setBusy(placeId, true);

    const sameRow = !!u.before?.reviewId && u.current === u.before.reviewId;
    let error: unknown = null;
    let restored: Mine | undefined = u.before;
    // 1) 지금 리뷰 정리: 원래 없던(또는 새로 만든) 리뷰면 삭제
    if (u.current && !sameRow) error = await deleteMyReview(supabase, userId, { id: u.current, photo_url: null });
    // 2) 원래 상태로
    if (!error && u.before) {
      if (sameRow) error = await setMyReviewRating(supabase, userId, u.current!, u.before.rating);
      else {
        const created = await insertQuick(supabase, userId, placeId, u.before.rating);
        if (created.failed || !created.id) error = new Error("다시 만들지 못했어요");
        else restored = { reviewId: created.id, rating: u.before.rating, bare: created.bare };
      }
    }
    // 3) 교체된 인생 맛집 → 5.0 (나중 교체부터)
    let swapFailed = false;
    if (!error) {
      for (const id of [...u.swaps].reverse()) {
        if (await setMyReviewRating(supabase, userId, id, 5)) swapFailed = true;
      }
    }
    setBusy(placeId, false);
    fetchFiveStarSlots(supabase, userId).then(setSlots).catch(() => {});

    if (error || swapFailed) {
      console.error("[QuickRate] 되돌리기 실패", error ?? "인생 맛집 복구 실패");
      // 일부만 처리됐을 수 있으니 화면을 DB 기준으로 다시 맞춘다
      fetchMine(supabase, userId).then(setMine);
      return showToast(error ? "되돌리지 못했어요. 다시 시도해 주세요." : "기존 인생 맛집 5.0 을 복구하지 못했어요. 마이페이지에서 확인해 주세요.");
    }
    setMine((m) => {
      const next = new Map(m);
      if (restored) next.set(placeId, restored);
      else next.delete(placeId);
      for (const swapId of u.swaps) {
        for (const [id, v] of next) if (v.reviewId === swapId) next.set(id, { ...v, rating: 5 });
      }
      return next;
    });
    if (!u.before && u.current) setRatedNow((n) => Math.max(0, n - 1));
    showToast("별점을 되돌렸어요");
  }

  function exit() {
    markQuickRateDone();
    onExit();
  }

  const showingSearch = trimmed !== "";
  const searchReady = showingSearch && search?.key === trimmed;
  const items = showingSearch ? (searchReady ? search.items : null) : popular;

  return (
    <div className="min-h-full bg-gray-50">
      {/* 상단: 안내 + 진행률 + [건너뛰기]/[완료] + 통합 검색 */}
      <div className="sticky top-0 z-20 bg-white px-4 pb-3 pt-[calc(0.75rem+env(safe-area-inset-top))] shadow-[0_1px_0_rgba(0,0,0,0.05)]">
        <div className="flex items-start gap-2">
          <div className="min-w-0 flex-1 pl-1">
            <h1 className="text-[17px] font-bold leading-snug text-gray-900">
              가본 식당 {QUICK_RATE_GOAL}곳에 별점을 매겨보세요
            </h1>
            <p className="mt-0.5 flex items-center gap-1 text-xs text-gray-500">
              별만 톡! 바로 저장 · 같은 별을 다시 누르면 취소
              <button
                type="button"
                aria-label="별점 기준 보기"
                onClick={() => setGuideOpen(true)}
                className="flex h-7 w-7 items-center justify-center rounded-full text-gray-400 active:bg-gray-100"
              >
                <CircleHelp size={14} />
              </button>
            </p>
          </div>
          <button
            type="button"
            onClick={exit}
            className={`h-9 shrink-0 rounded-full px-4 text-sm font-semibold ${
              ratedNow > 0 ? "bg-orange-500 text-white active:bg-orange-600" : "text-gray-500 active:bg-gray-100"
            }`}
          >
            {ratedNow > 0 ? "완료" : "건너뛰기"}
          </button>
        </div>

        {/* 진행률 */}
        <div className="mt-2 flex items-center gap-3 pl-1">
          <div className="h-2 flex-1 overflow-hidden rounded-full bg-gray-100" role="progressbar" aria-valuemin={0} aria-valuemax={QUICK_RATE_GOAL} aria-valuenow={progress}>
            <div className="h-full rounded-full bg-orange-500 transition-[width] duration-300" style={{ width: `${(progress / QUICK_RATE_GOAL) * 100}%` }} />
          </div>
          <span className="shrink-0 text-sm font-bold tabular-nums text-gray-900">
            {progress} <span className="font-normal text-gray-400">/ {QUICK_RATE_GOAL}</span>
          </span>
        </div>
        {slots && (
          <p className="mt-1 pl-1 text-[11px] text-gray-400">
            인생 맛집(5.0) 남은 자리 {Math.max(0, FIVE_STAR_LIMIT - slots.places.length)}/{FIVE_STAR_LIMIT}
            {/* 나 혼자 준 5.0 이 가게 점수로 그대로 보이지 않는 이유 (보정식으로 계산한 값) */}
            <span className="text-sub"> · 나 혼자 준 5.0은 참고 별점 약 {SOLO_FIVE_REFERENCE}점부터</span>
          </p>
        )}

        {/* 통합 검색 */}
        <div className="relative mt-3">
          <Search size={17} className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-orange-400" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="지역, 음식 종류, 가게 이름 검색"
            enterKeyHint="search"
            className="h-11 w-full rounded-full bg-gray-100 pl-10 pr-10 text-base outline-none focus:bg-white focus:ring-2 focus:ring-orange-400"
          />
          {query && (
            <button
              type="button"
              aria-label="검색어 지우기"
              onClick={() => setQuery("")}
              className="absolute right-1 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full text-gray-400 active:bg-gray-200"
            >
              <X size={17} />
            </button>
          )}
        </div>
      </div>

      {/* 매장 바 목록 */}
      <div className={`px-4 pt-4 ${completed ? "pb-40" : "pb-6"}`}>
        <p className="mb-2 pl-1 text-[13px] text-gray-500">
          {showingSearch
            ? "검색 결과"
            : popular === null
              ? "내 주변 매장을 찾는 중…"
              : listMode === "nearby"
                ? "내 주변 · 별점 높은 곳과 가까운 곳"
                : "많이 기록된 인기 매장 (위치 권한을 허용하면 내 주변으로 추천해요)"}
        </p>
        {items === null || mine === null ? (
          <ul className="space-y-2" aria-hidden>
            {Array.from({ length: 6 }, (_, i) => (
              <li key={i} className="h-[104px] animate-pulse rounded-2xl bg-white" />
            ))}
          </ul>
        ) : showingSearch && search?.error ? (
          <p className="rounded-2xl bg-white px-4 py-8 text-center text-sm text-gray-500">검색하지 못했어요. 잠시 후 다시 시도해 주세요.</p>
        ) : items.length === 0 ? (
          <p className="rounded-2xl bg-white px-4 py-8 text-center text-sm text-gray-500">
            {showingSearch ? `‘${trimmed}’ 검색 결과가 없어요` : "보여드릴 매장이 없어요. 검색해서 찾아 주세요."}
          </p>
        ) : (
          <PlaceBarList
            items={items}
            hrefOf={() => null}
            showRating={false}
            isHighlighted={(p) => mine.has(p.id)}
            renderFooter={(p) => {
              const my = mine.get(p.id);
              const busy = saving.has(p.id);
              return (
                <div className="flex items-center gap-3">
                  <MiniStars value={my?.rating ?? 0} disabled={busy} label={`${p.name} 별점`} onCommit={(v) => rate(p, v)} />
                  <span className="ml-auto flex shrink-0 items-center gap-1 text-xs">
                    {busy ? (
                      <span className="text-gray-400">저장 중…</span>
                    ) : my ? (
                      <>
                        <Check size={14} className="text-orange-500" strokeWidth={3} />
                        <span className="font-bold text-orange-600">{my.rating.toFixed(1)}</span>
                      </>
                    ) : (
                      <RecommendReason item={p} />
                    )}
                  </span>
                </div>
              );
            }}
          />
        )}
      </div>

      {/* 10곳 완료 안내 */}
      {completed && (
        <div className="fixed inset-x-0 bottom-[calc(var(--nav-space)+0.5rem)] z-40 mx-auto max-w-[430px] px-4">
          <div className="rounded-2xl bg-gray-900 p-4 text-white shadow-xl">
            <p className="flex items-center gap-2 text-[15px] font-bold">
              <PartyPopper size={18} className="text-orange-400" /> {QUICK_RATE_GOAL}곳 평가 완료!
            </p>
            <p className="mt-1 text-xs text-gray-300">별점이 모였어요. 내 입맛을 분석해 볼까요?</p>
            <div className="mt-3 flex gap-2">
              <button
                type="button"
                onClick={onExit}
                className="h-11 flex-1 rounded-xl bg-white/10 text-sm font-semibold active:bg-white/20"
              >
                기록 계속하기
              </button>
              <button
                type="button"
                onClick={() => router.push("/mypage?tab=taste")}
                className="h-11 flex-1 rounded-xl bg-orange-500 text-sm font-semibold active:bg-orange-600"
              >
                입맛 분석 보기
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 방금 저장한 별점: 하단 토스트 + [되돌리기] */}
      {undo && (
        <div
          className={`fixed inset-x-0 z-[66] mx-auto flex max-w-[430px] justify-center px-4 ${
            completed ? "bottom-[calc(var(--nav-space)+10rem)]" : "bottom-[calc(var(--nav-space)+0.75rem)]"
          }`}
        >
          <div role="status" className="flex items-center gap-1 rounded-full bg-gray-900/90 py-1 pl-4 pr-1 text-sm text-white shadow-lg">
            <span className="max-w-[180px] truncate">{undo.item.name}</span>
            <span className="shrink-0 text-gray-300">{undo.label}</span>
            <button
              type="button"
              onClick={undoLast}
              className="ml-1 h-10 shrink-0 rounded-full px-3 font-semibold text-orange-300 active:bg-white/10"
            >
              되돌리기
            </button>
          </div>
        </div>
      )}

      {toast && (
        <div className="pointer-events-none fixed inset-x-0 top-28 z-[65] mx-auto flex max-w-[430px] justify-center px-10">
          <p className="rounded-full bg-gray-900/85 px-4 py-2 text-center text-xs text-white">{toast}</p>
        </div>
      )}

      {pendingSwap && (
        <FiveStarSwapDialog
          places={pendingSwap.candidates}
          newPlaceName={pendingSwap.item.name}
          busy={swapBusy}
          onClose={() => setPendingSwap(null)}
          onConfirm={async (reviewId) => {
            setSwapBusy(true);
            await save(pendingSwap.item, pendingSwap.rating, reviewId);
            setSwapBusy(false);
            setPendingSwap(null);
          }}
        />
      )}

      {guideOpen && <RatingGuideDialog onClose={() => setGuideOpen(false)} />}
    </div>
  );
}

/** 아직 평가 안 한 바 오른쪽: 왜 추천됐는지 (평균 별점 / 받은 별점 · 거리) */
function RecommendReason({ item }: { item: PlaceBarItem }) {
  const parts: string[] = [];
  if (item.avg_rating !== null) parts.push(`평균 ★${Number(item.avg_rating).toFixed(1)}`);
  else if (item.raw_rating != null) parts.push(`★${item.raw_rating.toFixed(1)}`);
  if (item.distance !== undefined) parts.push(formatDistance(item.distance));
  return <span className="text-gray-400">{parts.length > 0 ? parts.join(" · ") : "가봤다면 별점을"}</span>;
}

const MINI_STAR = 28;
/** 별 하나의 터치 칸 (가로) — 손가락 크기에 맞게 넉넉히 */
const MINI_CELL = 40;
/** 이만큼(px) 이상 움직이면 스크롤로 보고 별점을 무시 (가로로 끄는 건 별점 고르기) */
const MOVE_TOLERANCE = 10;

/**
 * 바 안에 들어가는 0.5점 단위 별점 입력기.
 * 톡 누르거나 가로로 끌어서 고르고, 손을 떼는 순간 저장(onCommit). 키보드 ← → 는 바로 저장.
 * 목록을 스크롤하다 별 위에서 손가락이 움직이면(세로 10px 이상) 별점으로 치지 않는다.
 */
function MiniStars({
  value,
  disabled,
  label,
  onCommit,
}: {
  value: number;
  disabled: boolean;
  label: string;
  onCommit: (value: number) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [preview, setPreview] = useState<number | null>(null);
  /** 누르기 시작한 위치 (null = 누르는 중 아님 · 스크롤로 판정됨) */
  const start = useRef<{ x: number; y: number; dragging: boolean } | null>(null);
  const shown = preview ?? value;

  const reset = () => {
    start.current = null;
    setPreview(null);
  };

  function valueAt(clientX: number) {
    const rect = ref.current!.getBoundingClientRect();
    return Math.min(5, Math.max(0.5, Math.ceil(((clientX - rect.left) / rect.width) * 10) / 2));
  }

  return (
    <div
      ref={ref}
      role="slider"
      tabIndex={0}
      aria-label={label}
      aria-valuemin={0.5}
      aria-valuemax={5}
      aria-valuenow={value || undefined}
      aria-valuetext={value ? `${value}점` : "평가 안 함"}
      aria-disabled={disabled}
      // 세로 스크롤은 브라우저에 맡기고(touch-pan-y), 가로로 끄는 것만 별점 고르기
      className={`-ml-1.5 flex touch-pan-y select-none rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-orange-300 ${
        disabled ? "opacity-50" : ""
      }`}
      onPointerDown={(e) => {
        if (disabled || (e.pointerType === "mouse" && e.button !== 0)) return;
        start.current = { x: e.clientX, y: e.clientY, dragging: false };
        // 마우스는 바로 미리보기, 터치는 스크롤일 수 있으니 손을 뗄 때(또는 가로로 끌 때) 표시
        if (e.pointerType === "mouse") setPreview(valueAt(e.clientX));
      }}
      onPointerMove={(e) => {
        const s = start.current;
        if (!s) return;
        const dx = Math.abs(e.clientX - s.x);
        const dy = Math.abs(e.clientY - s.y);
        if (!s.dragging) {
          if (dy >= MOVE_TOLERANCE && dy >= dx) return reset(); // 스크롤 → 무시
          if (dx < MOVE_TOLERANCE && e.pointerType !== "mouse") return;
          s.dragging = true;
          e.currentTarget.setPointerCapture(e.pointerId);
        }
        setPreview(valueAt(e.clientX));
      }}
      onPointerUp={(e) => {
        const s = start.current;
        if (!s) return reset();
        const dy = Math.abs(e.clientY - s.y);
        // 가로로 끌던 중이 아니면, 손을 떼는 위치까지 세로로 움직였을 때도 무시
        if (!s.dragging && dy >= MOVE_TOLERANCE) return reset();
        onCommit(valueAt(e.clientX));
        reset();
      }}
      onPointerCancel={reset}
      onPointerLeave={(e) => {
        // 끌지 않고 밖으로 나가면(스크롤 등) 취소
        if (start.current && !start.current.dragging && e.pointerType !== "mouse") reset();
      }}
      onKeyDown={(e) => {
        if (disabled) return;
        // 끝에서 더 누르면 같은 값 → 취소로 처리되지 않게 무시
        const next =
          e.key === "ArrowRight" || e.key === "ArrowUp"
            ? Math.min(5, (value || 0) + 0.5)
            : e.key === "ArrowLeft" || e.key === "ArrowDown"
              ? Math.max(0.5, (value || 1) - 0.5)
              : null;
        if (next !== null && next !== value) onCommit(next);
      }}
    >
      {[1, 2, 3, 4, 5].map((n) => {
        const fill = Math.max(0, Math.min(1, shown - (n - 1)));
        return (
          <span key={n} className="relative block" style={{ width: MINI_CELL, height: 44 }}>
            <Star
              size={MINI_STAR}
              strokeWidth={1.5}
              className="absolute top-2 fill-gray-100 text-gray-300"
              style={{ left: (MINI_CELL - MINI_STAR) / 2 }}
            />
            <span
              className="absolute top-2 overflow-hidden"
              style={{ left: (MINI_CELL - MINI_STAR) / 2, width: MINI_STAR * fill }}
            >
              <Star size={MINI_STAR} strokeWidth={1.5} className="fill-orange-500 text-orange-500" />
            </span>
          </span>
        );
      })}
    </div>
  );
}
