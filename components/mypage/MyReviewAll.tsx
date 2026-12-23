"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ArrowUpDown, Check, ChevronLeft, Heart, Star } from "lucide-react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/client";
import { isOfficial } from "@/lib/ratingTier";
import { fetchReviewLikes } from "@/lib/social";
import { formatVisitLabel } from "@/lib/visitDate";
import type { MyReview } from "@/components/mypage/MyReviewList";
import { ReviewThumb } from "@/components/ReviewPhotos";
import ExpandableText from "@/components/ui/ExpandableText";
import { reviewPhotosOf } from "@/lib/reviewMedia";

/** 리뷰 정렬 5가지 */
export const REVIEW_SORTS = [
  { key: "recent", label: "작성 순" },
  { key: "likes", label: "좋아요 순" },
  { key: "rating_desc", label: "별점 높은 순" },
  { key: "rating_asc", label: "별점 낮은 순" },
  { key: "place_avg", label: "평균별점 순" },
] as const;
export type ReviewSort = (typeof REVIEW_SORTS)[number]["key"];

const CHUNK = 100;
const chunks = <T,>(list: T[]) =>
  Array.from({ length: Math.ceil(list.length / CHUNK) }, (_, i) => list.slice(i * CHUNK, (i + 1) * CHUNK));

/** 내 리뷰들이 받은 좋아요 수 (review_id → 개수) */
export async function fetchMyLikeCounts(supabase: SupabaseClient, reviewIds: string[]) {
  const counts = new Map<string, number>();
  for (const ids of chunks(reviewIds)) {
    const res = await fetchReviewLikes(supabase, ids, null);
    res.counts.forEach((n, id) => counts.set(id, n));
  }
  return counts;
}

/** 식당별 공식 평균 별점 (place_stats, 공식 별점 전(리뷰어 3명 미만)이면 null = 평가 중) */
async function fetchPlaceAverages(supabase: SupabaseClient, placeIds: string[]) {
  const averages = new Map<string, number | null>();
  for (const ids of chunks(placeIds)) {
    const { data, error } = await supabase
      .from("place_stats")
      .select("place_id, reviewer_count, avg_rating")
      .in("place_id", ids);
    if (error) throw error;
    // 참고 별점(1~2명)은 '식당 평균'으로 쓰지 않는다
    (data ?? []).forEach((row) => averages.set(row.place_id, isOfficial(row) ? Number(row.avg_rating) : null));
  }
  return averages;
}

/** 작성일 "2026.12.06" */
export function formatWrittenDate(iso: string) {
  const d = new Date(iso);
  return `${d.getFullYear()}.${String(d.getMonth() + 1).padStart(2, "0")}.${String(d.getDate()).padStart(2, "0")}`;
}

const byRecent = (a: MyReview, b: MyReview) => b.created_at.localeCompare(a.created_at);

export function sortReviews(
  reviews: MyReview[],
  sort: ReviewSort,
  likes: Map<string, number>,
  averages: Map<string, number | null>,
) {
  const list = [...reviews];
  switch (sort) {
    case "likes":
      return list.sort((a, b) => (likes.get(b.id) ?? 0) - (likes.get(a.id) ?? 0) || byRecent(a, b));
    case "rating_desc":
      return list.sort((a, b) => Number(b.rating) - Number(a.rating) || byRecent(a, b));
    case "rating_asc":
      return list.sort((a, b) => Number(a.rating) - Number(b.rating) || byRecent(a, b));
    case "place_avg":
      // '평가 중'(null)은 맨 뒤로
      return list.sort((a, b) => {
        const x = averages.get(a.place_id) ?? null;
        const y = averages.get(b.place_id) ?? null;
        if (x === null && y === null) return byRecent(a, b);
        if (x === null) return 1;
        if (y === null) return -1;
        return y - x || byRecent(a, b);
      });
    default:
      return list.sort(byRecent);
  }
}

/** 왓챠 '내 코멘트' 스타일 카드: 작성일·식당명·별점 배지·본문 + 오른쪽 정사각형 썸네일 / 좋아요 수·수정·삭제 */
export function ReviewCard({
  review: r,
  likeCount,
  placeAverage,
  onEdit,
  onDelete,
}: {
  review: MyReview;
  likeCount: number;
  /** 평균별점 순일 때만 식당 공식 별점 표시 (undefined = 숨김, null = 평가 중) */
  placeAverage?: number | null;
  onEdit: () => void;
  onDelete: () => void;
}) {
  return (
    <article className="py-4">
      <div className="flex gap-3">
        <div className="min-w-0 flex-1">
          <p className="text-[11px] text-gray-400">
            {formatWrittenDate(r.created_at)} 작성 · {formatVisitLabel(r.visited_at, r.visited_precision)}
            {r.visit_count > 1 && ` · ${r.visit_count}번째`}
          </p>
          <div className="mt-1 flex min-w-0 items-center gap-1.5">
            {r.place ? (
              <Link href={`/places/${r.place_id}`} className="truncate text-[15px] font-bold active:text-orange-600">
                {r.place.name}
              </Link>
            ) : (
              <span className="truncate text-[15px] font-bold text-gray-400">삭제된 식당</span>
            )}
            <span className="flex shrink-0 items-center gap-0.5 rounded-full bg-orange-50 px-2 py-0.5 text-xs font-bold text-orange-600">
              <Star size={11} className="fill-orange-500 text-orange-500" />
              {Number(r.rating).toFixed(1)}
            </span>
          </div>
          {placeAverage !== undefined && (
            <p className="mt-0.5 text-[11px] text-gray-400">
              식당 평균 {placeAverage === null ? "평가 중" : placeAverage.toFixed(2)}
            </p>
          )}
          {r.comment ? (
            <ExpandableText maxLines={4} wrapperClassName="mt-1.5" className="whitespace-pre-line text-sm leading-relaxed text-gray-700">
              {r.comment}
            </ExpandableText>
          ) : (
            <p className="mt-1.5 text-sm text-gray-300">별점만 남긴 기록</p>
          )}
        </div>
        <ReviewThumb photos={reviewPhotosOf(r)} className="h-20 w-20" />
      </div>
      <div className="mt-2 flex items-center text-xs text-gray-500">
        <span className="flex items-center gap-1">
          <Heart size={13} className={likeCount > 0 ? "fill-rose-500 text-rose-500" : "text-gray-300"} />
          좋아요 {likeCount}
        </span>
        <button type="button" onClick={onEdit} className="ml-auto h-9 rounded-lg px-3 font-medium active:bg-gray-100">
          수정
        </button>
        <span className="text-gray-200">|</span>
        <button type="button" onClick={onDelete} className="-mr-2 h-9 rounded-lg px-3 font-medium text-gray-400 active:bg-gray-100">
          삭제
        </button>
      </div>
    </article>
  );
}

/** '내 기록 전체보기' 전체 화면 시트 (상단 '< 내 기록' + 우측 정렬) */
export default function MyReviewAllSheet({
  title = "내 기록",
  emptyText = "아직 남긴 기록이 없어요.",
  reviews,
  likes,
  onEdit,
  onDelete,
  onClose,
}: {
  /** 상단 제목 (기본 '내 기록', 작성한 글 보기는 '작성한 글') */
  title?: string;
  emptyText?: string;
  reviews: MyReview[];
  likes: Map<string, number>;
  onEdit: (r: MyReview) => void;
  onDelete: (r: MyReview) => void;
  onClose: () => void;
}) {
  const [sort, setSort] = useState<ReviewSort>("recent");
  const [sortSheet, setSortSheet] = useState(false);
  const [averages, setAverages] = useState<Map<string, number | null> | null>(null);
  const [avgError, setAvgError] = useState(false);

  // 평균별점 순을 처음 고를 때 place_stats 를 불러온다
  const needAverages = sort === "place_avg" && averages === null;
  const placeIdsKey = useMemo(() => [...new Set(reviews.map((r) => r.place_id))].sort().join(","), [reviews]);
  useEffect(() => {
    if (!needAverages) return;
    let cancelled = false;
    fetchPlaceAverages(createClient(), placeIdsKey ? placeIdsKey.split(",") : [])
      .then((m) => !cancelled && setAverages(m))
      .catch((e) => {
        console.error("[MyReviewAll] 평균 별점 조회 실패", e);
        if (!cancelled) {
          setAvgError(true);
          setAverages(new Map());
        }
      });
    return () => {
      cancelled = true;
    };
  }, [needAverages, placeIdsKey]);

  const sorted = useMemo(() => sortReviews(reviews, sort, likes, averages ?? new Map()), [reviews, sort, likes, averages]);
  const sortLabel = REVIEW_SORTS.find((s) => s.key === sort)?.label;

  return (
    <div className="fixed inset-0 z-[60] mx-auto flex max-w-[430px] flex-col bg-white" role="dialog" aria-modal aria-label={`${title} 전체보기`}>
      <header className="flex h-14 shrink-0 items-center border-b border-gray-100 px-2">
        <button
          type="button"
          onClick={onClose}
          className="flex h-11 items-center gap-0.5 rounded-lg pl-1 pr-3 text-base font-bold active:bg-gray-100"
        >
          <ChevronLeft size={24} /> {title}
          <span className="ml-1 text-sm font-medium text-gray-400">{reviews.length}</span>
        </button>
        <button
          type="button"
          onClick={() => setSortSheet(true)}
          className="ml-auto flex h-10 items-center gap-1 rounded-full px-3 text-sm text-gray-700 active:bg-gray-100"
        >
          <ArrowUpDown size={15} /> {sortLabel}
        </button>
      </header>

      <div className="flex-1 overflow-y-auto px-5 pb-[calc(1.5rem+env(safe-area-inset-bottom))]">
        {avgError && <p className="mt-3 text-sm text-red-500">식당 평균 별점을 불러오지 못했어요.</p>}
        {needAverages ? (
          <p className="mt-6 text-center text-sm text-gray-400">정렬하는 중…</p>
        ) : reviews.length === 0 ? (
          <p className="mt-10 px-6 text-center text-sm text-gray-400">{emptyText}</p>
        ) : (
          <ul className="divide-y divide-gray-100">
            {sorted.map((r) => (
              <li key={r.id}>
                <ReviewCard
                  review={r}
                  likeCount={likes.get(r.id) ?? 0}
                  placeAverage={sort === "place_avg" ? (averages?.get(r.place_id) ?? null) : undefined}
                  onEdit={() => onEdit(r)}
                  onDelete={() => onDelete(r)}
                />
              </li>
            ))}
          </ul>
        )}
      </div>

      {sortSheet && (
        <div className="fixed inset-0 z-[60] mx-auto flex max-w-[430px] flex-col justify-end bg-black/40" role="dialog" aria-modal aria-label="정렬">
          <button type="button" aria-label="닫기" onClick={() => setSortSheet(false)} className="flex-1 cursor-default" />
          <div className="animate-[sheet-up_0.22s_ease-out] rounded-t-3xl bg-white px-3 pb-[calc(1rem+env(safe-area-inset-bottom))] pt-4">
            <h2 className="px-3 pb-2 text-base font-bold">정렬</h2>
            <ul>
              {REVIEW_SORTS.map((s) => (
                <li key={s.key}>
                  <button
                    type="button"
                    onClick={() => {
                      setSort(s.key);
                      setSortSheet(false);
                    }}
                    className={`flex h-12 w-full items-center rounded-xl px-3 text-left text-[15px] active:bg-gray-50 ${
                      sort === s.key ? "font-bold text-orange-600" : "text-gray-800"
                    }`}
                  >
                    {s.label}
                    {sort === s.key && <Check size={18} className="ml-auto" />}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}
    </div>
  );
}
