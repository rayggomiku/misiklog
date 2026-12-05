"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { fetchFollowCounts } from "@/lib/social";
import { isMissingSchema } from "@/lib/placeMenus";
import HallOfFame from "@/components/mypage/HallOfFame";
import type { PlaceLocation } from "@/lib/regions";
import ConquestMap from "@/components/mypage/ConquestMap";
import RatingChart from "@/components/mypage/RatingChart";
import MyReviewList, { type MyReview } from "@/components/mypage/MyReviewList";
import FollowSheet, { type FollowTab } from "@/components/mypage/FollowSheet";

/**
 * 마이페이지 활동 영역: 팔로워·팔로잉 / 핵심 지표 / 미식 정복 지도 / 취향 분석 / 내 기록.
 * 내 리뷰 목록 하나를 기준으로 모든 수치를 계산하므로, 수정·삭제하면 통계와 지도가 바로 바뀐다.
 */
export default function MyActivity({ userId }: { userId: string }) {
  const [reviews, setReviews] = useState<MyReview[] | null>(null);
  const [bookmarkCount, setBookmarkCount] = useState<number | null>(null);
  const [follow, setFollow] = useState<{ followers: number; following: number } | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [sheet, setSheet] = useState<FollowTab | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let cancelled = false;
    const supabase = createClient();
    const reviewQuery = (columns: string) =>
      supabase
        .from("reviews")
        .select(columns)
        .eq("user_id", userId)
        .order("visited_at", { ascending: false })
        .order("created_at", { ascending: false })
        .limit(1000)
        .overrideTypes<MyReview[], { merge: false }>();
    const base =
      "id, place_id, rating, comment, photo_url, visited_at, visited_precision, visit_count, created_at, place:places(id, name, category, address, road_address, lat, lng, image_url)";
    Promise.all([
      // hall_of_fame.sql 실행 전(또는 일부만 실행)이면 없는 칸을 빼고 다시 조회 (마이페이지가 깨지지 않도록)
      reviewQuery(`${base}, hall_of_fame_note, hall_of_fame_photo_url`)
        .then((res) => (isMissingSchema(res.error) ? reviewQuery(`${base}, hall_of_fame_note`) : res))
        .then((res) => (isMissingSchema(res.error) ? reviewQuery(base) : res)),
      supabase.from("bookmarks").select("id", { count: "exact", head: true }).eq("user_id", userId),
      fetchFollowCounts(supabase, userId).catch((e) => {
        console.error("[MyActivity] 팔로우 수 조회 실패", e);
        return null;
      }),
    ]).then(([reviewsRes, bookmarksRes, followCounts]) => {
      if (cancelled) return;
      if (reviewsRes.error) console.error("[MyActivity] reviews 조회 실패", reviewsRes.error);
      if (bookmarksRes.error) console.error("[MyActivity] bookmarks 조회 실패", bookmarksRes.error);
      setLoadError(Boolean(reviewsRes.error || bookmarksRes.error || !followCounts));
      setReviews(reviewsRes.data ?? []);
      setBookmarkCount(bookmarksRes.count ?? 0);
      setFollow(followCounts ?? { followers: 0, following: 0 });
    });
    return () => {
      cancelled = true;
    };
  }, [userId, reloadKey]);

  const placeCount = useMemo(() => new Set(reviews?.map((r) => r.place_id)).size, [reviews]);
  const visits = useMemo<PlaceLocation[]>(
    () => (reviews ?? []).flatMap((r) => (r.place ? [r.place] : [])),
    [reviews],
  );
  const ratings = useMemo(() => (reviews ?? []).map((r) => Number(r.rating)), [reviews]);

  const onUpdated = useCallback((updated: MyReview) => {
    setReviews((list) => list?.map((r) => (r.id === updated.id ? updated : r)) ?? null);
  }, []);
  const onDeleted = useCallback((id: string) => {
    setReviews((list) => list?.filter((r) => r.id !== id) ?? null);
  }, []);

  if (reviews === null) return <p className="mt-6 text-sm text-gray-400">내 기록을 불러오는 중…</p>;

  return (
    <div className="mt-4 flex flex-col gap-4">
      {loadError && (
        <div className="flex items-center justify-between gap-2 rounded-xl bg-red-50 px-4 py-3">
          <p className="text-sm text-red-600">일부 정보를 불러오지 못했어요.</p>
          <button
            type="button"
            onClick={() => setReloadKey((k) => k + 1)}
            className="h-9 shrink-0 rounded-lg bg-white px-3 text-sm font-medium text-red-600 active:bg-red-100"
          >
            다시 시도
          </button>
        </div>
      )}

      {/* 팔로워 · 팔로잉 (누르면 목록 · 친구 찾기) */}
      <div className="flex items-center gap-1 text-sm">
        <button
          type="button"
          onClick={() => setSheet("followers")}
          className="h-10 rounded-lg px-2 active:bg-gray-100"
        >
          팔로워 <b className="text-gray-900">{follow?.followers ?? 0}</b>
        </button>
        <span className="text-gray-300">·</span>
        <button
          type="button"
          onClick={() => setSheet("following")}
          className="h-10 rounded-lg px-2 active:bg-gray-100"
        >
          팔로잉 <b className="text-gray-900">{follow?.following ?? 0}</b>
        </button>
        <button
          type="button"
          onClick={() => setSheet("search")}
          className="ml-auto h-10 rounded-full border border-orange-200 px-3 text-xs font-semibold text-orange-600 active:bg-orange-50"
        >
          친구 찾기
        </button>
      </div>

      {/* 핵심 지표 */}
      <ul className="grid grid-cols-3 gap-2 text-center">
        {[
          { label: "작성 리뷰", value: reviews.length },
          { label: "방문 식당", value: placeCount },
          { label: "북마크", value: bookmarkCount ?? 0 },
        ].map((m) => (
          <li key={m.label} className="rounded-2xl bg-gray-50 py-3">
            <p className="text-xl font-bold text-gray-900">{m.value}</p>
            <p className="mt-0.5 text-xs text-gray-500">{m.label}</p>
          </li>
        ))}
      </ul>

      {/* 명예의 전당: 5.0점 인생 맛집 5칸 */}
      <HallOfFame userId={userId} reviews={reviews} onUpdated={onUpdated} />

      <ConquestMap visits={visits} />
      <RatingChart ratings={ratings} />
      <MyReviewList userId={userId} reviews={reviews} onUpdated={onUpdated} onDeleted={onDeleted} />

      {sheet && (
        <FollowSheet
          myId={userId}
          initialTab={sheet}
          onClose={() => setSheet(null)}
          onFollowingChange={(delta) =>
            setFollow((f) => (f ? { ...f, following: Math.max(0, f.following + delta) } : f))
          }
        />
      )}
    </div>
  );
}
