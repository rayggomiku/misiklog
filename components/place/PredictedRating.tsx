"use client";

import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { isOfficial } from "@/lib/ratingTier";
import { fetchPrediction, MIN_MY_REVIEWS, type PredictionState } from "@/lib/predictedRating";

type Stats = { reviewer_count: number; avg_rating: number | null };

/**
 * 예상 평점 (가게 상세 · 지도 바텀시트 공용, 계산은 lib/predictedRating). 근거 문구 없이 점수만.
 *  - '평가 중' · 참고 별점 매장, 비로그인 → 아무것도 표시하지 않음 (이미 평가한 매장도 예상 평점은 보여줌)
 *  - 공식 별점 매장 + 내 리뷰 20개 미만 → 숫자 없이 안내 문구만
 *  - 공식 별점 매장 + 내 리뷰 20개 이상 → '예상 ★ X.X' (박스 없이 회색 텍스트만)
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
      <p className="mt-2 text-[13px] text-gray-500">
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
    <p className="mt-2 text-[15px] font-semibold text-gray-500">
      예상 ★ <span className="tabular-nums">{state.rating.toFixed(1)}</span>
    </p>
  );
}
