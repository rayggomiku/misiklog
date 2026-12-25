import { ChevronRight, Star } from "lucide-react";
import RatingHelp from "@/components/place/RatingHelp";
import { ratingTier, reviewersToOfficial } from "@/lib/ratingTier";
import { RATING_ANCHORS } from "@/lib/ratingGuide";

type Stats = { reviewer_count: number; avg_rating: number | null };

/**
 * 별점 · 리뷰 수 한 줄. 공식/참고/평가 중 규칙은 lib/ratingTier (3명 이상 = 공식).
 * 점수(또는 참고 별점 · 평가 중 표시) 옆 [?] = 내가 준 별점과 다른 이유 안내 (RatingHelp).
 * 가게 상세 페이지 · 지도 바텀시트 공용. 리뷰 수를 누르면 리뷰 영역으로 이동 (onReviews).
 * myRating = 내 최신 리뷰의 원래 별점 (lib/ratingGuide myLatestRating) — 있으면 아래에 "내 별점 3.5", 없으면(비로그인 · 미평가) 아무것도 없음.
 */
export default function PlaceRatingLine({
  stats,
  reviewCount,
  onReviews,
  myRating = null,
}: {
  stats: Stats | null;
  reviewCount: number;
  onReviews: () => void;
  myRating?: number | null;
}) {
  const tier = ratingTier(stats);
  const reviewsButton = reviewCount > 0 && (
    <button
      type="button"
      onClick={onReviews}
      className="-my-2 flex h-10 shrink-0 items-center gap-0.5 rounded-lg pl-1 pr-0.5 text-[15px] text-gray-500 underline-offset-4 active:text-gray-900"
    >
      리뷰 <span className="font-semibold text-gray-800">{reviewCount}</span>
      <ChevronRight size={15} className="text-gray-400" />
    </button>
  );
  const dot = <span className="text-gray-300" aria-hidden>·</span>;
  const mine = myRating != null && (
    <p className="mt-1 flex items-center gap-1 text-[13px] text-gray-500">
      <Star size={13} className="fill-orange-500 text-orange-500" aria-hidden />
      내 별점 <span className="font-semibold tabular-nums text-gray-800">{Number(myRating).toFixed(1)}</span>
    </p>
  );

  if (stats === null) {
    return <p className="mt-3 h-7 text-sm text-gray-400">별점 불러오는 중…</p>;
  }
  if (tier === "official") {
    return (
      <div className="mt-3">
        <div className="flex items-center gap-2 whitespace-nowrap">
          <span className="flex items-center gap-1">
            <Star size={18} className="fill-orange-500 text-orange-500" />
            <span className="text-xl font-bold tabular-nums text-gray-950">{Number(stats.avg_rating).toFixed(1)}</span>
          </span>
          <RatingHelp />
          <span className="text-[15px] text-gray-500">{stats.reviewer_count}명 평가</span>
          {reviewsButton && (
            <>
              {dot}
              {reviewsButton}
            </>
          )}
        </div>
        {mine}
      </div>
    );
  }
  if (tier === "reference") {
    return (
      <div className="mt-3">
        <div className="flex items-center gap-2 whitespace-nowrap">
          <span className="flex items-center gap-1">
            <Star size={17} className="fill-gray-300 text-gray-300" />
            <span className="text-xl font-bold tabular-nums text-gray-400">{Number(stats.avg_rating).toFixed(1)}</span>
          </span>
          <span className="rounded-md bg-gray-100 px-1.5 py-0.5 text-[11px] font-semibold text-gray-500">참고 별점</span>
          <RatingHelp />
          {reviewsButton && (
            <>
              {dot}
              {reviewsButton}
            </>
          )}
        </div>
        {/* 360px 폭에서도 잘리지 않게 줄바꿈 허용 (단어 단위) */}
        <p className="mt-1 break-keep text-xs leading-relaxed text-gray-400">
          {stats.reviewer_count}명 기록 · {reviewersToOfficial(stats.reviewer_count)}명 더 남기면 공식 별점 공개
        </p>
        <p className="break-keep text-xs leading-relaxed text-gray-400">
          기록이 적어 {RATING_ANCHORS.base.score} 쪽으로 보정된 점수예요
        </p>
        {mine}
      </div>
    );
  }
  return (
    <div className="mt-3">
      <div className="flex items-center gap-2 whitespace-nowrap">
        <span className="text-[15px] font-semibold text-orange-600">평가 중</span>
        <RatingHelp />
        {reviewsButton && (
          <>
            {dot}
            {reviewsButton}
          </>
        )}
      </div>
      <p className="mt-1 text-xs text-gray-400">
        {stats.reviewer_count}명 기록 · 3명 이상 기록하면 별점이 공개돼요
      </p>
      {mine}
    </div>
  );
}
