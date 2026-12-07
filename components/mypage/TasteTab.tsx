"use client";

import { useEffect, useMemo, useState } from "react";
import { ChevronRight } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { ratingTitle } from "@/lib/ratingTitles";
import { isMissingSchema } from "@/lib/placeMenus";
import { analyzeTaste, tasteMbti, type Contributions, type MbtiAxis } from "@/lib/tasteAnalysis";
import RatingChart from "@/components/mypage/RatingChart";
import TasteDetail from "@/components/mypage/TasteDetail";
import type { MyReview } from "@/components/mypage/MyReviewList";

/**
 * [입맛 분석] 탭 — 핵심 요약만: 내 미식 MBTI → 별점 분포(+ 평균 별점 칭호) → [내 분석 더보기].
 * 세부 분석(카테고리별 편차 · 4.0점 이상 비율 · 탐험가/단골러 · 메뉴 · TMI …)은 TasteDetail 전체 화면.
 */
export default function TasteTab({ userId, reviews }: { userId: string; reviews: MyReview[] }) {
  const [contrib, setContrib] = useState<Contributions>({ menus: 0, menuPhotos: 0 });
  const [detailOpen, setDetailOpen] = useState(false);

  // 메뉴 등록 · 메뉴판 사진 제보 수 (MBTI 기록 스타일 · TMI 용, 테이블이 없으면 0)
  useEffect(() => {
    let cancelled = false;
    const supabase = createClient();
    const count = async (table: "place_menus" | "place_menu_photos", column: string) => {
      const { count: n, error } = await supabase.from(table).select("id", { count: "exact", head: true }).eq(column, userId);
      if (error && !isMissingSchema(error)) console.error(`[TasteTab] ${table} 수 조회 실패`, error);
      return n ?? 0;
    };
    Promise.all([count("place_menus", "created_by"), count("place_menu_photos", "user_id")]).then(([menus, menuPhotos]) => {
      if (!cancelled) setContrib({ menus, menuPhotos });
    });
    return () => {
      cancelled = true;
    };
  }, [userId]);

  const a = useMemo(() => analyzeTaste(reviews, contrib), [reviews, contrib]);
  const mbti = useMemo(() => tasteMbti(a), [a]);

  if (reviews.length === 0) {
    return (
      <div className="rounded-2xl bg-gray-50 px-4 py-12 text-center">
        <p className="text-sm font-medium text-gray-600">아직 분석할 기록이 없어요</p>
        <p className="mt-1 text-xs text-gray-400">기록을 남기면 나만의 입맛 분석이 채워져요</p>
      </div>
    );
  }

  const rt = ratingTitle(a.average);

  return (
    <div className="flex flex-col gap-4">
      {/* 내 미식 MBTI */}
      <section className="rounded-2xl bg-gradient-to-br from-orange-500 to-amber-400 px-5 pb-5 pt-6 text-white">
        <p className="text-xs font-medium text-white/80">내 미식 MBTI</p>
        {/* 영문 유형 코드는 화면에 보이지 않음 (판정용 내부 값) */}
        <p className="mt-1.5 text-[22px] font-extrabold leading-snug">{mbti.name}</p>
        <p className="mt-1 text-sm text-white/90">{mbti.line}</p>

        <ul className="mt-5 flex flex-col gap-3 rounded-xl bg-white/15 px-3.5 py-3.5">
          {mbti.axes.map((axis) => (
            <AxisRow key={axis.key} axis={axis} />
          ))}
        </ul>
        <p className="mt-2.5 text-[11px] text-white/75">평가 성향 · 방문 활동 · 사진/메뉴 제보를 함께 보고 정해져요</p>
      </section>

      {/* 별점 분포 — 제목 바로 아래에 평균 별점 칭호 */}
      <RatingChart ratings={a.ratings}>
        {rt && (
          <div className="mt-2.5 rounded-xl bg-orange-50 px-3.5 py-3">
            <p className="text-[11px] text-gray-500">평균 별점 {rt.score}점의 칭호</p>
            <p className="mt-0.5 text-base font-extrabold leading-snug text-orange-600">{rt.title}</p>
          </div>
        )}
      </RatingChart>

      {/* 세부 분석 → 전체 화면 */}
      <button
        type="button"
        onClick={() => setDetailOpen(true)}
        className="flex min-h-14 items-center gap-3 rounded-2xl border border-gray-200 px-4 py-3 text-left active:bg-gray-50"
      >
        <span className="min-w-0 flex-1">
          <span className="block text-base font-bold">내 분석 더보기</span>
          <span className="mt-0.5 block truncate text-xs text-gray-500">카테고리별 편차 · 4.0점 이상 비율 · 단골/탐험 · 추천 메뉴 · 입맛 TMI</span>
        </span>
        <ChevronRight size={20} className="shrink-0 text-gray-400" />
      </button>

      {detailOpen && <TasteDetail a={a} onClose={() => setDetailOpen(false)} />}
    </div>
  );
}

/** MBTI 성향 축 한 줄: 왼쪽 성향 ← 막대 → 오른쪽 성향 (더 가까운 쪽 굵게) */
function AxisRow({ axis }: { axis: MbtiAxis }) {
  const leftWins = axis.leftScore >= 50;
  const leftPct = Math.round(axis.leftScore);
  return (
    <li>
      <div className="flex items-center justify-between text-xs">
        <span className={leftWins ? "font-extrabold" : "text-white/70"}>{axis.left.name}</span>
        <span className="text-[11px] text-white/70">{axis.title}</span>
        <span className={leftWins ? "text-white/70" : "font-extrabold"}>{axis.right.name}</span>
      </div>
      {/* 가운데(50)를 기준으로 기운 쪽만 채운다 */}
      <div className="relative mt-1.5 h-2 overflow-hidden rounded-full bg-white/25" aria-hidden>
        <span className="absolute inset-y-0 left-1/2 w-px bg-white/60" />
        <span
          className="absolute inset-y-0 rounded-full bg-white"
          style={leftWins ? { right: "50%", width: `${leftPct - 50}%` } : { left: "50%", width: `${50 - leftPct}%` }}
        />
      </div>
      <p className="mt-1 text-[11px] text-white/80">{axis.detail}</p>
    </li>
  );
}
