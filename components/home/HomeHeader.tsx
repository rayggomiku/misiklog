"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { BookOpen, ChevronRight, Search } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import WelcomeModal, { hasSeenWelcome } from "@/components/WelcomeModal";

/** 홈 ① 파스텔 헤더: 로고 · [스푼마크 가이드] · 알약 검색창(→ /search) · 미니 히어로 배너(전체 기록 수) */
/** initialReviewCount: 서버가 1분 캐시로 미리 넣어 준 전체 기록 수 (없으면 브라우저에서 조회) */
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
    <header className="bg-gradient-to-b from-[#FFE7D6] via-[#FFF1E4] to-[#FFF7EE] px-5 pb-12 pt-[calc(0.75rem+env(safe-area-inset-top))]">
      {/* 상단 바: 로고 · [스푼마크 가이드] (웰컴 팝업 다시 보기) */}
      <div className="flex h-11 items-center gap-2">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/icons/icon.svg" alt="" className="h-8 w-8 rounded-[10px] shadow-sm" />
        <p className="flex items-baseline gap-1.5">
          <span className="text-lg font-extrabold tracking-tight text-gray-900">스푼마크</span>
          <span className="text-[11px] font-semibold tracking-wide text-orange-400">Spoonmark</span>
        </p>
        <button
          type="button"
          onClick={() => setWelcomeOpen(true)}
          className="ml-auto flex h-9 items-center gap-1 rounded-full bg-white/80 px-3 text-xs font-semibold text-orange-600 shadow-sm active:bg-white"
        >
          <BookOpen size={14} /> 스푼마크 가이드
        </button>
      </div>
      {welcomeOpen && <WelcomeModal onClose={() => setWelcomeOpen(false)} />}

      {/* 검색창 (누르면 전용 검색 화면으로) */}
      <Link
        href="/search"
        className="mt-3 flex h-12 items-center gap-2.5 rounded-full bg-white px-4 text-[15px] text-gray-400 shadow-[0_4px_14px_rgba(234,88,12,0.10)] active:bg-gray-50"
      >
        <Search size={18} className="shrink-0 text-orange-400" />
        <span className="truncate">지역, 음식 종류, 가게 이름 검색</span>
      </Link>

      {/* 미니 히어로 배너 */}
      <div className="mt-4 flex items-center gap-3 rounded-3xl bg-white/60 py-4 pl-5 pr-3 backdrop-blur-sm">
        <div className="min-w-0 flex-1">
          <p className="text-[13px] text-gray-500">지금까지</p>
          <p className="mt-0.5 text-[17px] font-bold leading-snug text-gray-900">
            <span className="text-orange-500">★ {reviewCount === null ? "…" : reviewCount.toLocaleString("ko-KR")}</span>개의
            <br />
            솔직한 기록
          </p>
          <Link
            href="/write"
            className="mt-3 inline-flex h-9 items-center gap-0.5 rounded-full bg-gray-800 pl-4 pr-3 text-[13px] font-semibold text-white active:bg-gray-900"
          >
            기록 남기기 <ChevronRight size={15} />
          </Link>
        </div>
        <HeroGraphic />
      </div>
    </header>
  );
}

/** 우측 미니 그래픽: 지도 카드 위 핀 · 별 (장식용) */
function HeroGraphic() {
  return (
    <svg viewBox="0 0 120 104" className="h-[104px] w-[120px] shrink-0" aria-hidden>
      <rect x="8" y="14" width="104" height="80" rx="18" fill="#fff" />
      <path d="M8 62c22-10 38 8 58-2s30-20 46-10" stroke="#fed7aa" strokeWidth="6" fill="none" strokeLinecap="round" />
      <path d="M30 14v80M74 14v80" stroke="#ffedd5" strokeWidth="3" />
      <circle cx="36" cy="44" r="5" fill="#fdba74" />
      <circle cx="92" cy="74" r="4" fill="#fdba74" />
      {/* 큰 핀 */}
      <path d="M66 18c-11 0-19 8-19 18 0 14 19 31 19 31s19-17 19-31c0-10-8-18-19-18z" fill="#f97316" />
      <path
        d="M66 27l2.6 5.3 5.8.8-4.2 4.1 1 5.8-5.2-2.7-5.2 2.7 1-5.8-4.2-4.1 5.8-.8z"
        fill="#fff"
      />
      <ellipse cx="66" cy="70" rx="9" ry="2.5" fill="#000" opacity=".08" />
    </svg>
  );
}
