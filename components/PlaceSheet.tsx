"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Bookmark, MapPin, PenLine, Star, UserRound, X } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { kakaoMapUrl, naverMapUrl, type Place } from "@/lib/places";
import { formatVisitDate, type VisitPrecision } from "@/lib/visitDate";
import { userTag } from "@/lib/nickname";

type Review = {
  id: string;
  user_id: string;
  rating: number;
  comment: string | null;
  photo_url: string | null;
  visited_at: string;
  visited_precision: VisitPrecision;
  visit_count: number;
  user: { nickname: string | null; avatar_url: string | null } | null;
};
type Stats = { reviewer_count: number; avg_rating: number | null };

type Props = {
  place: Place;
  bookmarked: boolean;
  bookmarkBusy: boolean;
  onToggleBookmark: () => void;
  onClose: () => void;
};

/**
 * 식당 상세 바텀시트. place 가 바뀌면 key 로 다시 마운트해 상태를 초기화한다.
 * 별점: place_stats 뷰 기준 (유저당 최신 리뷰 1개, 3명 미만이면 avg_rating = null → '평가 중')
 */
export default function PlaceSheet({ place, bookmarked, bookmarkBusy, onToggleBookmark, onClose }: Props) {
  const [stats, setStats] = useState<Stats | null>(null);
  const [reviews, setReviews] = useState<Review[] | null>(null);
  const [loadError, setLoadError] = useState(false);
  /** 작성자 user_id → 그 유저가 쓴 전체 리뷰 수 */
  const [authorReviewCounts, setAuthorReviewCounts] = useState<Map<string, number>>(new Map());

  useEffect(() => {
    let cancelled = false;
    const supabase = createClient();
    Promise.all([
      supabase.from("place_stats").select("reviewer_count, avg_rating").eq("place_id", place.id).maybeSingle(),
      supabase
        .from("reviews")
        .select("id, user_id, rating, comment, photo_url, visited_at, visited_precision, visit_count, user:users(nickname, avatar_url)")
        .eq("place_id", place.id)
        .order("visited_at", { ascending: false })
        .order("created_at", { ascending: false })
        .limit(20)
        .overrideTypes<Review[], { merge: false }>(),
    ]).then(async ([statsRes, reviewsRes]) => {
      if (cancelled) return;
      if (statsRes.error || reviewsRes.error) setLoadError(true);
      setStats(statsRes.data ?? { reviewer_count: 0, avg_rating: null });
      const list = reviewsRes.data ?? [];
      setReviews(list);

      // 작성자별 활동 통계: 리뷰를 쓴 유저들의 전체 리뷰 수 (한 번의 조회로 모아서 계산)
      const userIds = [...new Set(list.map((r) => r.user_id))];
      if (userIds.length === 0) return;
      const { data } = await supabase.from("reviews").select("user_id").in("user_id", userIds).limit(5000);
      if (cancelled || !data) return;
      const counts = new Map<string, number>();
      data.forEach((row) => counts.set(row.user_id, (counts.get(row.user_id) ?? 0) + 1));
      setAuthorReviewCounts(counts);
    });
    return () => {
      cancelled = true;
    };
  }, [place.id]);

  const address = place.road_address ?? place.address;

  return (
    <>
      {/* 배경: 탭하면 닫기 */}
      <button type="button" aria-label="상세 닫기" onClick={onClose} className="absolute inset-0 z-30 cursor-default bg-black/20" />

      <section
        role="dialog"
        aria-label={`${place.name} 상세`}
        className="absolute inset-x-0 bottom-0 z-40 flex max-h-[78%] animate-[sheet-up_0.22s_ease-out] flex-col rounded-t-3xl bg-white shadow-[0_-4px_20px_rgba(0,0,0,0.12)]"
      >
        <div className="mx-auto mt-2 h-1 w-10 shrink-0 rounded-full bg-gray-300" aria-hidden />

        {/* 매장 대표 사진 (직접 등록 시 첨부한 경우) */}
        {place.image_url && (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={place.image_url}
            alt={`${place.name} 대표 사진`}
            className="mx-5 mt-3 h-40 shrink-0 rounded-2xl object-cover"
          />
        )}

        {/* 헤더 */}
        <div className="flex items-start gap-2 px-5 pt-3">
          <div className="min-w-0 flex-1">
            <p className="text-xs font-medium text-orange-500">{place.category}</p>
            <h2 className="mt-0.5 text-xl font-bold leading-snug">{place.name}</h2>
            {address && (
              <p className="mt-1 flex items-start gap-1 text-sm text-gray-500">
                <MapPin size={14} className="mt-0.5 shrink-0" />
                <span>{address}</span>
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onToggleBookmark}
            disabled={bookmarkBusy}
            aria-pressed={bookmarked}
            aria-label={bookmarked ? "가고 싶은 곳에서 빼기" : "가고 싶은 곳에 저장"}
            className="flex h-11 w-11 shrink-0 flex-col items-center justify-center rounded-full active:bg-gray-100 disabled:opacity-50"
          >
            <Bookmark size={22} className={bookmarked ? "fill-orange-500 text-orange-500" : "text-gray-400"} />
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="닫기"
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-gray-400 active:bg-gray-100"
          >
            <X size={22} />
          </button>
        </div>

        <div className="mt-4 min-h-0 flex-1 overflow-y-auto px-5 pb-5">
          {/* 별점 */}
          <div className="flex items-center gap-3 rounded-2xl bg-orange-50 px-4 py-3">
            {stats === null ? (
              <p className="text-sm text-gray-400">불러오는 중…</p>
            ) : stats.avg_rating !== null ? (
              <>
                <Star size={22} className="fill-orange-500 text-orange-500" />
                <span className="text-2xl font-bold">{Number(stats.avg_rating).toFixed(1)}</span>
                <span className="text-sm text-gray-500">{stats.reviewer_count}명 평가</span>
              </>
            ) : (
              <>
                <span className="rounded-full bg-white px-3 py-1 text-sm font-semibold text-orange-600">평가 중</span>
                <span className="text-xs leading-snug text-gray-500">
                  {stats.reviewer_count}명 기록 · 3명 이상 기록하면 별점이 공개돼요
                </span>
              </>
            )}
          </div>

          {/* 외부 지도 */}
          <div className="mt-3 grid grid-cols-2 gap-2">
            <a
              href={kakaoMapUrl(place)}
              target="_blank"
              rel="noopener noreferrer"
              className="flex h-11 items-center justify-center rounded-xl bg-[#FEE500] text-sm font-semibold text-black/85 active:brightness-95"
            >
              카카오맵 길찾기
            </a>
            <a
              href={naverMapUrl(place)}
              target="_blank"
              rel="noopener noreferrer"
              className="flex h-11 items-center justify-center rounded-xl bg-[#03C75A] text-sm font-semibold text-white active:brightness-95"
            >
              네이버 지도
            </a>
          </div>

          {/* 리뷰 목록 */}
          <h3 className="mt-6 text-sm font-semibold text-gray-700">
            스푼마크 기록 {reviews && reviews.length > 0 ? reviews.length : ""}
          </h3>
          {loadError && <p className="mt-2 text-sm text-red-500">정보를 일부 불러오지 못했어요.</p>}
          {reviews === null ? (
            <p className="mt-3 text-sm text-gray-400">불러오는 중…</p>
          ) : reviews.length === 0 ? (
            <div className="mt-3 rounded-2xl border border-dashed border-gray-200 px-4 py-6 text-center">
              <p className="text-sm text-gray-500">아직 남겨진 기록이 없어요</p>
              <p className="mt-1 text-xs text-gray-400">첫 번째 기록을 남겨 보세요!</p>
            </div>
          ) : (
            <ul className="mt-2 divide-y divide-gray-100">
              {reviews.map((r) => (
                <li key={r.id} className="py-3">
                  <div className="flex items-center gap-2.5">
                    {r.user?.avatar_url ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={r.user.avatar_url} alt="" className="h-9 w-9 shrink-0 rounded-full object-cover" />
                    ) : (
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-gray-100">
                        <UserRound size={16} className="text-gray-400" />
                      </span>
                    )}
                    {/* 작성자: 닉네임 + 식별 태그(동명이인 구분) / 활동 통계 */}
                    <div className="min-w-0 flex-1">
                      <p className="flex items-baseline gap-1">
                        <span className="truncate text-sm font-medium">{r.user?.nickname ?? "알 수 없음"}</span>
                        <span className="shrink-0 text-[11px] text-gray-400">{userTag(r.user_id)}</span>
                      </p>
                      <p className="text-xs text-gray-400">
                        {authorReviewCounts.has(r.user_id) ? `리뷰 ${authorReviewCounts.get(r.user_id)}개` : " "}
                      </p>
                    </div>
                    <div className="flex shrink-0 flex-col items-end">
                      <span className="flex items-center gap-0.5 text-sm font-semibold text-orange-500">
                        <Star size={13} className="fill-orange-500" />
                        {Number(r.rating).toFixed(1)}
                      </span>
                      <span className="text-xs text-gray-400">
                        {formatVisitDate(r.visited_at, r.visited_precision)} · {r.visit_count}번째 방문
                      </span>
                    </div>
                  </div>
                  {r.comment && <p className="mt-2 text-sm leading-relaxed text-gray-700">{r.comment}</p>}
                  {r.photo_url && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={r.photo_url} alt="" className="mt-2 h-32 w-full rounded-xl object-cover" />
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>

        {/* 기록 남기기 (8단계 /write 에서 placeId 로 매장을 미리 선택) */}
        <div className="shrink-0 border-t border-gray-100 px-5 py-3">
          <Link
            href={`/write?placeId=${place.id}`}
            className="flex h-12 items-center justify-center gap-2 rounded-xl bg-orange-500 text-base font-semibold text-white active:bg-orange-600"
          >
            <PenLine size={18} />이 곳에 기록 남기기
          </Link>
        </div>
      </section>
    </>
  );
}
