"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Bookmark, Heart, MapPin, PenLine, Star, X } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { kakaoMapUrl, naverMapUrl, type Place } from "@/lib/places";
import { formatVisitDate, type VisitPrecision } from "@/lib/visitDate";
import { userTag } from "@/lib/nickname";
import { fetchFollowingIds, fetchReviewLikes, setFollow, setReviewLike } from "@/lib/social";
import FollowButton from "@/components/FollowButton";
import { UserAvatar } from "@/components/UserListItem";
import LoginRequiredDialog from "@/components/LoginRequiredDialog";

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

  // ── 9-1단계 소셜: 팔로우 · 친구 리뷰 · 좋아요 ──
  /** 로그인 유저 id (undefined = 확인 중, null = 비로그인) */
  const [myId, setMyId] = useState<string | null | undefined>(undefined);
  /** 내가 팔로우 중인 작성자 id */
  const [followingIds, setFollowingIds] = useState<Set<string>>(new Set());
  /** 시트를 열 때 친구였던 작성자 — 정렬 기준 (팔로우를 눌러도 목록이 갑자기 튀지 않게 고정) */
  const [friendOrderIds, setFriendOrderIds] = useState<Set<string>>(new Set());
  const [followBusy, setFollowBusy] = useState<Set<string>>(new Set());
  const [likeCounts, setLikeCounts] = useState<Map<string, number>>(new Map());
  const [likedIds, setLikedIds] = useState<Set<string>>(new Set());
  const [likeBusy, setLikeBusy] = useState<Set<string>>(new Set());
  const [friendsOnly, setFriendsOnly] = useState(false);
  const [loginPrompt, setLoginPrompt] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const noticeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    let cancelled = false;
    const supabase = createClient();
    Promise.all([
      supabase.auth.getSession(),
      supabase.from("place_stats").select("reviewer_count, avg_rating").eq("place_id", place.id).maybeSingle(),
      supabase
        .from("reviews")
        // users 는 reviews.user_id(작성자) 말고도 review_likes 를 거쳐(좋아요 누른 사람) 이어져 있어서,
        // 외래키 이름을 지정하지 않으면 Supabase 가 PGRST201(모호한 관계) 에러로 거절한다
        .select(
          "id, user_id, rating, comment, photo_url, visited_at, visited_precision, visit_count, user:users!reviews_user_id_fkey(nickname, avatar_url)",
        )
        .eq("place_id", place.id)
        .order("visited_at", { ascending: false })
        .order("created_at", { ascending: false })
        .limit(20)
        .overrideTypes<Review[], { merge: false }>(),
    ]).then(([sessionRes, statsRes, reviewsRes]) => {
      if (cancelled) return;
      // supabase-js 는 실패해도 throw 하지 않으므로 원인을 콘솔에 직접 남긴다
      if (statsRes.error) console.error("[PlaceSheet] place_stats 조회 실패", statsRes.error);
      if (reviewsRes.error) console.error("[PlaceSheet] reviews 조회 실패", reviewsRes.error);
      if (statsRes.error || reviewsRes.error) setLoadError(true);
      setStats(statsRes.data ?? { reviewer_count: 0, avg_rating: null });
      const list = reviewsRes.data ?? [];
      setReviews(list);
      const me = sessionRes.data.session?.user.id ?? null;
      setMyId(me);

      const userIds = [...new Set(list.map((r) => r.user_id))];
      if (userIds.length === 0) return;

      // 작성자별 활동 통계: 리뷰를 쓴 유저들의 전체 리뷰 수 (한 번의 조회로 모아서 계산)
      supabase
        .from("reviews")
        .select("user_id")
        .in("user_id", userIds)
        .limit(5000)
        .then(({ data, error }) => {
          if (error) console.error("[PlaceSheet] 작성자 리뷰 수 조회 실패", error);
          if (cancelled || !data) return;
          const counts = new Map<string, number>();
          data.forEach((row) => counts.set(row.user_id, (counts.get(row.user_id) ?? 0) + 1));
          setAuthorReviewCounts(counts);
        });

      // 좋아요 수 + 내가 누른 리뷰 (비로그인이어도 개수는 보인다)
      fetchReviewLikes(supabase, list.map((r) => r.id), me)
        .then(({ counts, mine }) => {
          if (cancelled) return;
          setLikeCounts(counts);
          setLikedIds(mine);
        })
        .catch((error) => console.error("[PlaceSheet] review_likes 조회 실패", error));

      // 이 작성자들 중 내가 팔로우한 사람 = 친구
      if (me) {
        fetchFollowingIds(supabase, me, userIds.filter((id) => id !== me))
          .then((ids) => {
            if (cancelled) return;
            setFollowingIds(ids);
            setFriendOrderIds(ids);
          })
          .catch((error) => console.error("[PlaceSheet] follows 조회 실패", error));
      }
    });
    return () => {
      cancelled = true;
    };
  }, [place.id]);

  useEffect(
    () => () => {
      if (noticeTimer.current) clearTimeout(noticeTimer.current);
    },
    [],
  );

  const showNotice = (message: string) => {
    setNotice(message);
    if (noticeTimer.current) clearTimeout(noticeTimer.current);
    noticeTimer.current = setTimeout(() => setNotice(null), 2500);
  };

  /** 작성자 팔로우/언팔로우 — 화면을 먼저 바꾸고, 실패하면 되돌린다 */
  const toggleFollow = async (targetId: string) => {
    if (myId === undefined || followBusy.has(targetId)) return;
    if (myId === null) return setLoginPrompt("다른 미식가를 팔로우하려면 로그인해 주세요.");
    const follow = !followingIds.has(targetId);
    setFollowingIds((s) => withItem(s, targetId, follow));
    setFollowBusy((s) => withItem(s, targetId, true));
    const error = await setFollow(createClient(), myId, targetId, follow);
    setFollowBusy((s) => withItem(s, targetId, false));
    if (error) {
      setFollowingIds((s) => withItem(s, targetId, !follow));
      showNotice(follow ? "팔로우하지 못했어요. 다시 시도해 주세요." : "팔로우를 취소하지 못했어요.");
    }
  };

  /** 리뷰 좋아요 토글 — 화면을 먼저 바꾸고, 실패하면 되돌린다 */
  const toggleLike = async (reviewId: string) => {
    if (myId === undefined || likeBusy.has(reviewId)) return;
    if (myId === null) return setLoginPrompt("기록에 좋아요를 누르려면 로그인해 주세요.");
    const like = !likedIds.has(reviewId);
    const bump = (delta: number) =>
      setLikeCounts((m) => new Map(m).set(reviewId, Math.max(0, (m.get(reviewId) ?? 0) + delta)));
    setLikedIds((s) => withItem(s, reviewId, like));
    bump(like ? 1 : -1);
    setLikeBusy((s) => withItem(s, reviewId, true));
    const error = await setReviewLike(createClient(), myId, reviewId, like);
    setLikeBusy((s) => withItem(s, reviewId, false));
    if (error) {
      setLikedIds((s) => withItem(s, reviewId, !like));
      bump(like ? -1 : 1);
      showNotice("좋아요를 반영하지 못했어요. 다시 시도해 주세요.");
    }
  };

  // 친구 리뷰를 위로 (같은 그룹 안에서는 원래 순서 = 최신 방문순 유지), 토글 시 친구 리뷰만
  const friendReviewCount = reviews?.filter((r) => followingIds.has(r.user_id)).length ?? 0;
  const showFriendsOnly = friendsOnly && friendReviewCount > 0;
  const visibleReviews = (reviews ?? [])
    .filter((r) => !showFriendsOnly || followingIds.has(r.user_id))
    .map((r, i) => ({ r, i, friend: friendOrderIds.has(r.user_id) }))
    .sort((a, b) => Number(b.friend) - Number(a.friend) || a.i - b.i)
    .map(({ r }) => r);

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
          <div className="mt-6 flex items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-gray-700">
              스푼마크 기록 {reviews && reviews.length > 0 ? reviews.length : ""}
            </h3>
            {friendReviewCount > 0 && (
              <button
                type="button"
                onClick={() => setFriendsOnly((v) => !v)}
                aria-pressed={showFriendsOnly}
                className={`h-9 shrink-0 rounded-full px-3 text-xs font-semibold transition-colors ${
                  showFriendsOnly ? "bg-orange-500 text-white" : "border border-orange-200 bg-white text-orange-600"
                }`}
              >
                친구 리뷰만 {friendReviewCount}
              </button>
            )}
          </div>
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
              {visibleReviews.map((r) => {
                const isMine = r.user_id === myId;
                const isFriend = followingIds.has(r.user_id);
                const liked = likedIds.has(r.id);
                const likeCount = likeCounts.get(r.id) ?? 0;
                return (
                <li key={r.id} className={isFriend ? "-mx-3 my-1 rounded-2xl border-transparent bg-orange-50/70 px-3 py-3" : "py-3"}>
                  <div className="flex items-center gap-2.5">
                    <UserAvatar url={r.user?.avatar_url} size={36} />
                    {/* 작성자: 닉네임 + 식별 태그(동명이인 구분) + 팔로잉 배지 / 활동 통계 */}
                    <div className="min-w-0 flex-1">
                      <p className="flex items-center gap-1">
                        <span className="truncate text-sm font-medium">{r.user?.nickname ?? "알 수 없음"}</span>
                        <span className="shrink-0 text-[11px] text-gray-400">{userTag(r.user_id)}</span>
                        {isFriend && (
                          <span className="shrink-0 rounded-full bg-orange-500 px-1.5 py-0.5 text-[10px] font-bold leading-none text-white">
                            팔로잉
                          </span>
                        )}
                        {isMine && (
                          <span className="shrink-0 rounded-full bg-gray-100 px-1.5 py-0.5 text-[10px] leading-none text-gray-500">
                            내 기록
                          </span>
                        )}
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
                  {/* 좋아요 · 팔로우 (내 기록에는 좋아요 수만, 팔로우 버튼 없음) */}
                  <div className="mt-1.5 flex items-center justify-between">
                    <button
                      type="button"
                      onClick={() => toggleLike(r.id)}
                      disabled={isMine || likeBusy.has(r.id)}
                      aria-pressed={liked}
                      aria-label={isMine ? `좋아요 ${likeCount}개` : liked ? "좋아요 취소" : "좋아요"}
                      className="-ml-2 flex h-10 items-center gap-1 rounded-full px-2 text-sm text-gray-500 active:bg-gray-100 disabled:active:bg-transparent"
                    >
                      <Heart size={18} className={liked ? "fill-red-500 text-red-500" : "text-gray-400"} />
                      <span className={liked ? "font-semibold text-red-500" : ""}>{likeCount}</span>
                    </button>
                    {!isMine && (
                      <FollowButton
                        following={isFriend}
                        busy={followBusy.has(r.user_id)}
                        onClick={() => toggleFollow(r.user_id)}
                      />
                    )}
                  </div>
                </li>
                );
              })}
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

        {/* 팔로우·좋아요 실패 안내 */}
        {notice && (
          <p
            role="status"
            className="pointer-events-none absolute inset-x-5 bottom-20 rounded-xl bg-gray-900/85 px-4 py-3 text-center text-sm text-white"
          >
            {notice}
          </p>
        )}
      </section>

      {loginPrompt && <LoginRequiredDialog message={loginPrompt} onClose={() => setLoginPrompt(null)} />}
    </>
  );
}

/** Set 복사본에 id 를 넣거나(on) 빼서 돌려준다 */
function withItem(set: Set<string>, id: string, on: boolean) {
  const next = new Set(set);
  if (on) next.add(id);
  else next.delete(id);
  return next;
}
