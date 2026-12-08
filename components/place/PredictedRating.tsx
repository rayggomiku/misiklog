"use client";

import { useEffect, useState } from "react";
import { Sparkles } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { isOfficial } from "@/lib/ratingTier";
import { fetchPrediction, MIN_MY_REVIEWS, type PredictionState } from "@/lib/predictedRating";

type Stats = { reviewer_count: number; avg_rating: number | null };

/**
 * 예상 평점 한 줄 (가게 상세 · 지도 바텀시트 공용, 계산은 lib/predictedRating).
 *  - '평가 중' · 참고 별점 매장, 비로그인 → 아무것도 표시하지 않음 (이미 평가한 매장도 예상 평점은 보여줌)
 *  - 공식 별점 매장 + 내 리뷰 20개 미만 → 숫자 없이 안내 문구만
 *  - 공식 별점 매장 + 내 리뷰 20개 이상 → '예상 평점 ★ X.X' + 한 줄 근거
 */
export default function PredictedRating({ placeId, stats }: { placeId: string; stats: Stats | null }) {
  const official = isOfficial(stats);
  const key = `${placeId}:${stats?.reviewer_count ?? 0}:${stats?.avg_rating ?? ""}`;
  const [result, setResult] = useState<{ key: string; state: PredictionState } | null>(null);

  useEffect(() => {
    if (!official) return;
    let cancelled = false;
    const supabase = createClient();
    (async () => {
      const { data } = await supabase.auth.getSession();
      const state = await fetchPrediction(supabase, placeId, stats, data.session?.user.id ?? null);
      if (!cancelled) setResult({ key, state });
    })();
    return () => {
      cancelled = true;
    };
    // key 가 placeId · stats 를 대신한다
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, official]);

  if (!official || !result || result.key !== key) return null;
  const { state } = result;

  if (state.kind === "locked") {
    return (
      <p className="mt-2 flex items-center gap-1.5 text-[13px] text-gray-500">
        <Sparkles size={13} className="shrink-0 text-gray-400" />
        <span>
          리뷰 {MIN_MY_REVIEWS}개 이상 모이면 예상 평점이 열려요{" "}
          <span className="tabular-nums text-gray-400">
            (현재 {state.myReviewCount}/{MIN_MY_REVIEWS}개)
          </span>
        </span>
      </p>
    );
  }
  if (state.kind !== "ready") return null;

  return (
    <div className="mt-2 rounded-xl bg-orange-50 px-3 py-2">
      <p className="flex items-center gap-1.5 text-[14px] font-semibold text-orange-700">
        <Sparkles size={14} className="shrink-0" />
        예상 평점 <span className="tabular-nums">★ {state.rating.toFixed(1)}</span>
      </p>
      <p className="mt-0.5 break-keep text-xs leading-relaxed text-orange-900/70">{state.reason}</p>
    </div>
  );
}
