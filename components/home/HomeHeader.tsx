"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Bell, CircleHelp, PenLine, Search, Star } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import WelcomeModal, { hasSeenWelcome } from "@/components/WelcomeModal";
import { fetchUnreadCount } from "@/lib/notifications";

/** 첫 방문 웰컴 팝업: 홈에 들어와 최소 이만큼 지나고, 터치·스크롤을 이만큼 멈췄을 때 띄운다 */
const WELCOME_MIN_MS = 5000;
const WELCOME_IDLE_MS = 1500;

/** 지금 화면에 다른 팝업·시트가 떠 있는지 (숨겨 둔 다른 화면의 것은 제외) */
const hasOpenDialog = () =>
  [...document.querySelectorAll('[role="dialog"]')].some((el) => el.getClientRects().length > 0);

/**
 * 홈 상단(파스텔 오렌지 그라데이션): 맨 위 검색바(→ /search) + 알림(🔔 → /notifications, 안 읽은 알림이 있으면 빨간 배지) + 가이드(?) · 서브 카피 + "지금까지 N개의 미식 기록"
 * · 주요 버튼 [기록하기](→ /write) + 보조 [빠른 별점](→ /write?quick=1)
 * initialReviewCount: 서버가 1분 캐시로 미리 넣어 준 전체 기록 수 (없으면 브라우저에서 조회)
 */
export default function HomeHeader({ initialReviewCount = null }: { initialReviewCount?: number | null }) {
  const [reviewCount, setReviewCount] = useState<number | null>(initialReviewCount);
  const [welcomeOpen, setWelcomeOpen] = useState(false);
  /** 읽지 않은 알림 수 (비로그인·조회 전이면 0) */
  const [unread, setUnread] = useState(0);

  useEffect(() => {
    let cancelled = false;
    const supabase = createClient();
    supabase.auth.getSession().then(async ({ data }) => {
      const id = data.session?.user.id;
      if (!id) return;
      const n = await fetchUnreadCount(supabase, id);
      if (!cancelled) setUnread(n);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  // 첫 방문(비로그인 포함)이면 웰컴 팝업을 한 번 띄운다 — 홈을 둘러보는 중(터치·스크롤·다른 시트)에는 끼어들지 않고,
  // 그 전에 다른 화면으로 가면 다음에 홈에 왔을 때 처음부터 다시 잰다
  useEffect(() => {
    if (hasSeenWelcome()) return;
    const start = Date.now();
    let lastActive = start;
    const touch = () => {
      lastActive = Date.now();
    };
    const events = ["pointerdown", "touchmove", "scroll", "keydown"] as const;
    events.forEach((e) => window.addEventListener(e, touch, { capture: true, passive: true }));
    const stop = () => {
      clearInterval(timer);
      events.forEach((e) => window.removeEventListener(e, touch, { capture: true }));
    };
    const timer = setInterval(() => {
      if (hasSeenWelcome()) return stop(); // 그 사이 [?] 로 직접 보고 닫음
      if (document.hidden || hasOpenDialog()) return touch();
      const now = Date.now();
      if (now - start < WELCOME_MIN_MS || now - lastActive < WELCOME_IDLE_MS) return;
      stop();
      setWelcomeOpen(true);
    }, 500);
    return stop;
  }, []);

  useEffect(() => {
    if (initialReviewCount != null) return;
    let cancelled = false;
    createClient()
      .from("reviews")
      .select("id", { count: "exact", head: true })
      .then(({ count, error }) => {
        if (error) console.error("[HomeHeader] 리뷰 수 조회 실패", error);
        if (!cancelled) setReviewCount(count ?? 0);
      });
    return () => {
      cancelled = true;
    };
  }, [initialReviewCount]);

  return (
    <header className="bg-gradient-to-b from-[#FFF7F0] via-[#FFE6D2] to-[#FFD2B0] dark:from-[#2a1b10] dark:via-[#21170f] dark:to-[#16181c] px-5 pb-7 pt-[calc(0.75rem+env(safe-area-inset-top))]">
      {/* 맨 위: 검색바(→ /search) · 알림(🔔) · 가이드(?) */}
      <div className="flex items-center gap-1">
        <Link
          href="/search"
          className="flex h-12 min-w-0 flex-1 items-center gap-2 rounded-full border border-orange-100 bg-white pl-5 pr-4 text-[15px] text-sub shadow-[0_2px_10px_rgba(234,88,12,0.08)] active:bg-gray-50"
        >
          <span className="min-w-0 flex-1 truncate">지역, 음식 종류, 가게 이름 검색</span>
          <Search size={19} className="shrink-0 text-orange-500" />
        </Link>
        <Link
          href="/notifications"
          aria-label={unread > 0 ? `알림 (읽지 않은 알림 ${unread}개)` : "알림"}
          className="relative ml-1 flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-gray-600 active:bg-white/60 active:text-gray-800"
        >
          <Bell size={22} strokeWidth={1.8} />
          {unread > 0 && (
            <span
              aria-hidden
              className="absolute right-1.5 top-1.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-red-500 px-1 text-[10px] font-bold leading-none text-white ring-2 ring-[#FFF7F0] dark:ring-[#2a1b10]"
            >
              {unread > 99 ? "99+" : unread}
            </span>
          )}
        </Link>
        <button
          type="button"
          onClick={() => setWelcomeOpen(true)}
          aria-label="스푼마크 가이드"
          className="-mr-2 flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-gray-500 active:bg-white/60 active:text-gray-700"
        >
          <CircleHelp size={22} strokeWidth={1.8} />
        </button>
      </div>
      {welcomeOpen && <WelcomeModal onClose={() => setWelcomeOpen(false)} />}

      {/* 미식 기록: 서브 카피 · 메인 문구(숫자만 진한 오렌지) */}
      <div className="mt-7 px-1">
        <p className="text-[12px] font-medium tracking-wide text-orange-700/60 dark:text-orange-300/70">별점 인플레이션 없는 솔직한 기록</p>
        <p className="mt-1 text-lg font-bold tracking-tight text-gray-900">
          지금까지{" "}
          <span className="tabular-nums text-brand">
            {reviewCount === null ? "…" : reviewCount.toLocaleString("ko-KR")}
          </span>
          개의 미식 기록
        </p>
      </div>

      {/* 홈의 주요 행동: [기록하기](주요 버튼) · [빠른 별점](보조) — 비로그인이면 /write 에서 로그인 안내 */}
      <div className="mt-4 flex gap-2">
        <Link
          href="/write"
          className="flex h-12 min-w-0 flex-1 items-center justify-center gap-1.5 rounded-xl bg-brand text-[15px] font-bold text-white shadow-[0_4px_12px_rgba(204,68,0,0.25)] active:bg-brand-strong"
        >
          <PenLine size={18} aria-hidden />
          기록하기
        </Link>
        <Link
          href="/write?quick=1"
          className="flex h-12 shrink-0 items-center justify-center gap-1 rounded-xl bg-white px-4 text-[14px] font-semibold text-brand active:bg-orange-50"
        >
          <Star size={16} className="fill-orange-500 text-orange-500" aria-hidden />
          빠른 별점
        </Link>
      </div>
    </header>
  );
}
