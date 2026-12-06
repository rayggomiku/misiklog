"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ChevronRight, CircleHelp, Search } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import WelcomeModal, { hasSeenWelcome } from "@/components/WelcomeModal";

/**
 * 홈 상단 (미니멀): 오른쪽 끝 [?] 가이드 버튼 · 검색창(→ /search) · "지금까지 N개의 미식 기록" 한 줄.
 * initialReviewCount: 서버가 1분 캐시로 미리 넣어 준 전체 기록 수 (없으면 브라우저에서 조회)
 */
export default function HomeHeader({ initialReviewCount = null }: { initialReviewCount?: number | null }) {
  const [reviewCount, setReviewCount] = useState<number | null>(initialReviewCount);
  const [welcomeOpen, setWelcomeOpen] = useState(false);

  // 첫 방문(비로그인 포함)이면 홈이 그려진 뒤 웰컴 팝업을 한 번 띄운다
  useEffect(() => {
    const timer = setTimeout(() => {
      if (!hasSeenWelcome()) setWelcomeOpen(true);
    }, 400);
    return () => clearTimeout(timer);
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
    <header className="px-5 pb-2 pt-[calc(0.5rem+env(safe-area-inset-top))]">
      {/* 상단 바: 오른쪽 끝 가이드(?) — 누르면 웰컴 가이드 다시 보기 */}
      <div className="flex h-11 items-center justify-end">
        <button
          type="button"
          onClick={() => setWelcomeOpen(true)}
          aria-label="스푼마크 가이드"
          className="-mr-2 flex h-11 w-11 items-center justify-center rounded-full text-gray-400 active:bg-gray-100 active:text-gray-600"
        >
          <CircleHelp size={22} strokeWidth={1.8} />
        </button>
      </div>
      {welcomeOpen && <WelcomeModal onClose={() => setWelcomeOpen(false)} />}

      {/* 기록 수 한 줄 (박스 없이 타이포그래피로만) */}
      <div className="flex items-end justify-between gap-3">
        <p className="text-[22px] font-bold leading-tight tracking-tight text-gray-900">
          지금까지{" "}
          <span className="tabular-nums text-orange-500">
            {reviewCount === null ? "…" : reviewCount.toLocaleString("ko-KR")}
          </span>
          개의
          <br />
          미식 기록
        </p>
        <Link
          href="/write"
          className="mb-0.5 flex h-9 shrink-0 items-center gap-0.5 text-[13px] font-semibold text-gray-500 active:text-gray-800"
        >
          기록 남기기 <ChevronRight size={15} />
        </Link>
      </div>

      {/* 검색창 (누르면 전용 검색 화면으로) */}
      <Link
        href="/search"
        className="mt-5 flex h-12 items-center gap-2.5 rounded-full bg-gray-100 px-4 text-[15px] text-gray-400 active:bg-gray-200"
      >
        <Search size={18} className="shrink-0 text-gray-500" />
        <span className="truncate">지역, 음식 종류, 가게 이름 검색</span>
      </Link>
    </header>
  );
}
