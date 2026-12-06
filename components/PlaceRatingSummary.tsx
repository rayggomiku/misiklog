import { Star } from "lucide-react";
import { ratingTier, reviewersToOfficial } from "@/lib/ratingTier";

type Stats = { reviewer_count: number; avg_rating: number | null };

/**
 * 가게 상세(바텀시트 · /places/[id]) 상단 별점 박스
 *  - 공식 별점(3명↑): 오렌지 박스 · 큰 별점 · "N명 평가"
 *  - 참고 별점(1~2명): 회색 박스 · 연한 별점 · "참고 별점 (N명 기록 · M명 더 남기면 공식 별점 공개)"
 *  - 기록 없음: "평가 중" (공식 별점 공개 조건 안내)
 */
export default function PlaceRatingSummary({ stats, large = false }: { stats: Stats | null; large?: boolean }) {
  const tier = ratingTier(stats);
  const box = `flex items-center gap-3 rounded-2xl px-4 py-3 ${tier === "reference" ? "bg-gray-50 ring-1 ring-inset ring-gray-200" : "bg-orange-50"}`;
  const valueClass = large ? "text-3xl" : "text-2xl";
  const starSize = large ? 24 : 22;

  if (stats === null) {
    return (
      <div className={box}>
        <p className="text-sm text-gray-400">불러오는 중…</p>
      </div>
    );
  }
  if (tier === "official") {
    return (
      <div className={box}>
        <Star size={starSize} className="fill-orange-500 text-orange-500" />
        <span className={`${valueClass} font-bold`}>{Number(stats.avg_rating).toFixed(1)}</span>
        <span className="text-sm text-gray-500">{stats.reviewer_count}명 평가</span>
      </div>
    );
  }
  if (tier === "reference") {
    const remain = reviewersToOfficial(stats.reviewer_count);
    return (
      <div className={box}>
        <Star size={starSize - 2} className="shrink-0 fill-gray-300 text-gray-300" />
        <span className={`${large ? "text-2xl" : "text-xl"} shrink-0 font-bold text-gray-500`}>
          {Number(stats.avg_rating).toFixed(1)}
        </span>
        <span className="min-w-0 text-xs leading-snug text-gray-500">
          <span className="font-semibold text-gray-600">참고 별점</span>
          <br />
          {stats.reviewer_count}명 기록 · {remain}명 더 남기면 공식 별점 공개
        </span>
      </div>
    );
  }
  return (
    <div className={box}>
      <span className="shrink-0 rounded-full bg-white px-3 py-1 text-sm font-semibold text-orange-600">평가 중</span>
      <span className="text-xs leading-snug text-gray-500">
        {stats.reviewer_count}명 기록 · 3명 이상 기록하면 별점이 공개돼요
      </span>
    </div>
  );
}
