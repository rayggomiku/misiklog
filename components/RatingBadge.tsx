import { Star } from "lucide-react";
import { ratingTier, type RatingStats } from "@/lib/ratingTier";

/**
 * 카드·리스트용 작은 별점 표시
 *  - 공식 별점(3명↑): 진한 오렌지 "★ 4.2"
 *  - 참고 별점(1~2명): 연한 회색 테두리 알약 "★ 3.8"
 *  - 기록 없음: "평가 중"
 */
export default function RatingBadge({ stats, size = "md" }: { stats: RatingStats; size?: "sm" | "md" }) {
  const tier = ratingTier(stats);
  const text = size === "sm" ? "text-xs" : "text-sm";
  const icon = size === "sm" ? 11 : 13;
  if (tier === "none") return <span className={`shrink-0 ${size === "sm" ? "text-[11px]" : "text-xs"} text-gray-400`}>평가 중</span>;
  const value = Number(stats!.avg_rating).toFixed(1);
  if (tier === "official") {
    return (
      <span className={`flex shrink-0 items-center gap-0.5 ${text} font-bold text-orange-500`} aria-label={`공식 별점 ${value}`}>
        <Star size={icon} className="fill-orange-500" />
        {value}
      </span>
    );
  }
  return (
    <span
      className={`flex shrink-0 items-center gap-0.5 rounded-full border border-gray-200 bg-gray-50 px-1.5 py-px ${
        size === "sm" ? "text-[11px]" : "text-xs"
      } font-semibold text-gray-500`}
      aria-label={`참고 별점 ${value} (${stats!.reviewer_count}명 기록)`}
      title={`참고 별점 · ${stats!.reviewer_count}명 기록`}
    >
      <Star size={icon - 2} className="fill-gray-400 text-gray-400" />
      {value}
    </span>
  );
}
