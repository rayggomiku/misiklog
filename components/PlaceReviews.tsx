"use client";

import { useEffect, useRef, useState } from "react";
import { Heart, Star, ThumbsUp, Wallet } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { formatVisitDate, type VisitPrecision } from "@/lib/visitDate";
import { fetchFollowingIds, fetchReviewLikes, setFollow, setReviewLike } from "@/lib/social";
import { deleteMyReview } from "@/lib/reviews";
import FollowButton from "@/components/FollowButton";
import { UserAvatar } from "@/components/UserListItem";
import Link from "next/link";
import { profileHref } from "@/lib/profileLink";
import { withOptionalColumns } from "@/lib/optionalColumns";
import EquippedBadge from "@/components/EquippedBadge";
import SpoonGradeBadge from "@/components/SpoonGradeBadge";
import ReportSheet from "@/components/ReportSheet";
import ReviewPhotos from "@/components/ReviewPhotos";
import ExpandableText from "@/components/ui/ExpandableText";
import { REVIEW_MEDIA_COLUMNS, reviewMenusOf, reviewPhotosOf } from "@/lib/reviewMedia";

type Review = {
  id: string;
  user_id: string;
  rating: number;
  comment: string | null;
  photo_url: string | null;
  visited_at: string;
  visited_precision: VisitPrecision;
  visit_count: number;
  /** menus.sql 실행 전 DB 에는 없음 → undefined */
  recommended_menu?: string | null;
  recommended_menu_2?: string | null;
  /** review_multi.sql 실행 전 DB 에는 없음 → undefined (photo_url 한 장으로) */
  photo_urls?: string[] | null;
  price_range?: string | null;
  created_at: string;
  user: {
    nickname: string | null;
    avatar_url: string | null;
    equipped_badge?: string | null;
    /** spoon_grade.sql 실행 전 DB 에는 없음 → undefined (배지 숨김) */
    reviewer_level?: number | null;
  } | null;
};

type SortMode = "recommended" | "latest";

/** 작성자 활동 통계용 리뷰 한 줄 (최신 방문순으로 받는다) */
type AuthorRow = { id: string; user_id: string; place_id: string; rating: number };

/**
 * 작성자 활동 통계: 리뷰 수 = 남긴 기록 전체, 평균 = 매장마다 가장 최근 리뷰 1개만 모아 낸 단순 평균
 * (가게 별점과 같은 '유저당 최신 1개' 기준 — 같은 곳을 여러 번 가도 한 번만 센다).
 * 기록이 없으면 null (아무것도 표시하지 않음), 평균을 낼 별점이 없으면 avg = null (리뷰 수만).
 */
function authorStatsOf(rows: AuthorRow[] | undefined): { count: number; avg: number | null } | null {
  if (!rows || rows.length === 0) return null;
  const latestByPlace = new Map<string, number>();
  for (const row of rows) {
    const rating = Number(row.rating);
    if (!latestByPlace.has(row.place_id) && Number.isFinite(rating) && rating > 0) latestByPlace.set(row.place_id, rating);
  }
  const ratings = [...latestByPlace.values()];
  const avg = ratings.length > 0 ? ratings.reduce((a, b) => a + b, 0) / ratings.length : null;
  return { count: rows.length, avg };
}

/** 새 SQL 실행 전 DB 에는 없을 수 있는 칸들 (없으면 빼고 다시 조회) */
const USER_OPTIONAL = ["equipped_badge", "reviewer_level"];
const OPTIONAL = ["recommended_menu", "price_range", ...REVIEW_MEDIA_COLUMNS, ...USER_OPTIONAL];
const columnsFor = (enabled: string[]) =>
  [
    "id, user_id, rating, comment, photo_url, visited_at, visited_precision, visit_count, created_at",
    ...enabled.filter((c) => !USER_OPTIONAL.includes(c)),
    // 작성자 + 이름 옆 대표 칭호·뱃지 + 스푼 등급
    `user:users!reviews_user_id_fkey(${["nickname", "avatar_url", ...enabled.filter((c) => USER_OPTIONAL.includes(c))].join(", ")})`,
  ].join(", ");

/**
 * 추천순 점수: 사진 + 30자 이상 정성 글 + 작성자 스푼 등급 + 좋아요 수 (좋아요는 20개까지만 반영)
 * 동점이면 최신순(원래 순서) — 정렬하는 쪽에서 처리
 */
function recommendScore(r: Review, likes: number) {
  return (
    (r.photo_url ? 3 : 0) +
    ((r.comment ?? "").trim().length >= 30 ? 3 : 0) +
    ((r.user?.reviewer_level ?? 1) - 1) +
    Math.min(likes, 20) * 0.5
  );
}

/**
 * 매장 리뷰 목록 (지도 요약 시트 · 가게 상세 페이지 공용).
 * '팔로잉' 친구 배지 · 친구 리뷰 상단 정렬 · '친구 리뷰만' 필터 · 좋아요(하트) · 작성자 팔로우 · 추천 메뉴 · 가격대.
 * 로그인이 필요한 동작은 onRequireLogin(안내 문구) 으로 부모가 팝업을 띄운다.
 * preview: 상세 페이지 [홈] 탭의 최신 리뷰 미리보기 (제목·친구 필터 없이 최신순)
 * sortable: [추천순 | 최신순] 토글 표시 (기본 추천순) — 상세 페이지 [리뷰] 탭
 * 다른 사람 리뷰에는 [신고] (사유 선택 시트, 같은 리뷰는 한 번만)
 * 내 리뷰에는 [삭제] (확인 후 DB 리뷰 + 첨부 사진 삭제) → onReviewDeleted 로 부모가 별점·지도 핀을 갱신
 */
export default function PlaceReviews({
  placeId,
  limit = 20,
  preview = false,
  sortable = false,
  onRequireLogin,
  onReviewDeleted,
}: {
  placeId: string;
  limit?: number;
  preview?: boolean;
  sortable?: boolean;
  onRequireLogin: (message: string) => void;
  /** 내 리뷰를 삭제한 뒤 (별점 통계·지도 핀 갱신용) */
  onReviewDeleted?: () => void;
}) {
  const [sortMode, setSortMode] = useState<SortMode>("recommended");
  /** 추천순 정렬에 쓰는 좋아요 수 — 처음 불러온 값으로 고정 (좋아요를 눌러도 목록이 갑자기 튀지 않게) */
  const [sortLikeCounts, setSortLikeCounts] = useState<Map<string, number>>(new Map());
  const [reviews, setReviews] = useState<Review[] | null>(null);
  const [loadError, setLoadError] = useState(false);
  /** 작성자 user_id → 그 유저가 쓴 전체 리뷰 수 */
  /** 작성자별 전체 리뷰 (최신 방문순) — 리뷰 수 · 평균 별점을 여기서 계산 (authorStatsOf) */
  const [authorRows, setAuthorRows] = useState<Map<string, AuthorRow[]>>(new Map());
  /** 로그인 유저 id (undefined = 확인 중, null = 비로그인) */
  const [myId, setMyId] = useState<string | null | undefined>(undefined);
  /** 내가 팔로우 중인 작성자 id */
  const [followingIds, setFollowingIds] = useState<Set<string>>(new Set());
  /** 처음 불러올 때 친구였던 작성자 — 정렬 기준 (팔로우를 눌러도 목록이 갑자기 튀지 않게 고정) */
  const [friendOrderIds, setFriendOrderIds] = useState<Set<string>>(new Set());
  const [followBusy, setFollowBusy] = useState<Set<string>>(new Set());
  const [likeCounts, setLikeCounts] = useState<Map<string, number>>(new Map());
  const [likedIds, setLikedIds] = useState<Set<string>>(new Set());
  const [likeBusy, setLikeBusy] = useState<Set<string>>(new Set());
  const [friendsOnly, setFriendsOnly] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  /** 삭제 확인 팝업을 띄운 내 리뷰 */
  const [confirmDelete, setConfirmDelete] = useState<Review | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  /** 신고 시트를 연 리뷰 · 내가 이미 신고한 리뷰 id */
  const [reportTarget, setReportTarget] = useState<Review | null>(null);
  const [reportedIds, setReportedIds] = useState<Set<string>>(new Set());
  const noticeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    let cancelled = false;
    const supabase = createClient();
    // users 는 reviews.user_id(작성자) 말고도 review_likes 를 거쳐(좋아요 누른 사람) 이어져 있어서,
    // 외래키 이름을 지정하지 않으면 Supabase 가 PGRST201(모호한 관계) 에러로 거절한다
    const query = (columns: string) =>
      supabase
        .from("reviews")
        .select(columns)
        .eq("place_id", placeId)
        .order("visited_at", { ascending: false })
        .order("created_at", { ascending: false })
        .limit(limit)
        .overrideTypes<Review[], { merge: false }>();
    // menus.sql · badges.sql 실행 전이면 없는 칸만 빼고 다시 조회 (기존 화면이 깨지지 않도록)
    const loadReviews = () => withOptionalColumns(OPTIONAL, (enabled) => query(columnsFor(enabled)));
    Promise.all([supabase.auth.getSession(), loadReviews()]).then(([sessionRes, reviewsRes]) => {
      if (cancelled) return;
      // supabase-js 는 실패해도 throw 하지 않으므로 원인을 콘솔에 직접 남긴다
      if (reviewsRes.error) {
        console.error("[PlaceReviews] reviews 조회 실패", reviewsRes.error);
        setLoadError(true);
      }
      const list = reviewsRes.data ?? [];
      setReviews(list);
      const me = sessionRes.data.session?.user.id ?? null;
      setMyId(me);

      const userIds = [...new Set(list.map((r) => r.user_id))];
      if (userIds.length === 0) return;

      // 작성자별 활동 통계: 리뷰를 쓴 유저들의 전체 리뷰 — 작성자 수와 상관없이 한 번의 조회로 모아서 계산 (N+1 없음).
      // 최신 방문순으로 받아 두면 매장별 '가장 최근 리뷰 1개'를 앞에서부터 고를 수 있다 (place_stats 와 같은 기준)
      supabase
        .from("reviews")
        .select("id, user_id, place_id, rating")
        .in("user_id", userIds)
        .order("visited_at", { ascending: false })
        .order("created_at", { ascending: false })
        .limit(5000)
        .overrideTypes<AuthorRow[], { merge: false }>()
        .then(({ data, error }) => {
          if (error) console.error("[PlaceReviews] 작성자 활동 통계 조회 실패", error);
          if (cancelled || !data) return;
          const byUser = new Map<string, AuthorRow[]>();
          data.forEach((row) => byUser.set(row.user_id, [...(byUser.get(row.user_id) ?? []), row]));
          setAuthorRows(byUser);
        });

      // 좋아요 수 + 내가 누른 리뷰 (비로그인이어도 개수는 보인다)
      fetchReviewLikes(supabase, list.map((r) => r.id), me)
        .then(({ counts, mine }) => {
          if (cancelled) return;
          setLikeCounts(counts);
          setSortLikeCounts(counts);
          setLikedIds(mine);
        })
        .catch((error) => console.error("[PlaceReviews] review_likes 조회 실패", error));

      // 내가 이미 신고한 리뷰 (reports.sql 실행 전이면 조용히 넘어간다)
      if (me) {
        supabase
          .from("reports")
          .select("target_id")
          .eq("reporter_id", me)
          .eq("target_type", "review")
          .in("target_id", list.map((r) => r.id))
          .then(({ data }) => !cancelled && data && setReportedIds(new Set(data.map((row) => row.target_id))));
      }

      // 이 작성자들 중 내가 팔로우한 사람 = 친구
      if (me) {
        fetchFollowingIds(supabase, me, userIds.filter((id) => id !== me))
          .then((ids) => {
            if (cancelled) return;
            setFollowingIds(ids);
            setFriendOrderIds(ids);
          })
          .catch((error) => console.error("[PlaceReviews] follows 조회 실패", error));
      }
    });
    return () => {
      cancelled = true;
    };
  }, [placeId, limit]);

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
    if (myId === null) return onRequireLogin("다른 미식가를 팔로우하려면 로그인해 주세요.");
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
    if (myId === null) return onRequireLogin("기록에 좋아요를 누르려면 로그인해 주세요.");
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

  /** 내 리뷰 삭제 (DB 리뷰 + Storage 사진) → 목록에서 바로 빼고 부모에 알림 */
  const removeReview = async (review: Review) => {
    if (!myId || review.user_id !== myId || deleteBusy) return;
    setDeleteBusy(true);
    const error = await deleteMyReview(createClient(), myId, review);
    setDeleteBusy(false);
    if (error) return showNotice("삭제하지 못했어요. 다시 시도해 주세요.");
    setConfirmDelete(null);
    setReviews((list) => list?.filter((x) => x.id !== review.id) ?? list);
    // 지운 리뷰를 빼면 리뷰 수 · 평균(그 매장의 다음 최신 리뷰로)이 함께 다시 계산된다
    setAuthorRows((m) => {
      const rows = m.get(review.user_id);
      return rows ? new Map(m).set(review.user_id, rows.filter((row) => row.id !== review.id)) : m;
    });
    showNotice("기록을 삭제했어요");
    onReviewDeleted?.();
  };

  /** 신고 시트 열기 (로그인 필요) */
  const openReport = (review: Review) => {
    if (myId === undefined) return;
    if (myId === null) return onRequireLogin("리뷰를 신고하려면 로그인해 주세요.");
    setReportTarget(review);
  };

  // 친구 리뷰를 위로 → (추천순이면) 추천 점수 높은 순 → 원래 순서(최신 방문순), 토글 시 친구 리뷰만
  const friendReviewCount = reviews?.filter((r) => followingIds.has(r.user_id)).length ?? 0;
  const showFriendsOnly = friendsOnly && friendReviewCount > 0;
  const byRecommend = sortable && sortMode === "recommended";
  const visibleReviews = (reviews ?? [])
    .filter((r) => !showFriendsOnly || followingIds.has(r.user_id))
    // 미리보기는 순수 최신순
    .map((r, i) => ({
      r,
      i,
      friend: !preview && friendOrderIds.has(r.user_id),
      score: byRecommend ? recommendScore(r, sortLikeCounts.get(r.id) ?? 0) : 0,
    }))
    .sort((a, b) => Number(b.friend) - Number(a.friend) || b.score - a.score || a.i - b.i)
    .map(({ r }) => r);

  return (
    <>
      <div className={preview ? "hidden" : "flex items-center justify-between gap-2"}>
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
      {/* 정렬: 추천순(기본) | 최신순 */}
      {sortable && !preview && reviews && reviews.length > 1 && (
        <div className="mt-2 inline-flex rounded-full bg-gray-100 p-1" role="radiogroup" aria-label="리뷰 정렬">
          {(
            [
              ["recommended", "추천순"],
              ["latest", "최신순"],
            ] as const
          ).map(([mode, label]) => {
            const on = sortMode === mode;
            return (
              <button
                key={mode}
                type="button"
                role="radio"
                aria-checked={on}
                onClick={() => setSortMode(mode)}
                className={`h-8 rounded-full px-3.5 text-xs transition-colors ${
                  on ? "bg-white font-bold text-gray-900 shadow-sm" : "text-gray-500"
                }`}
              >
                {label}
              </button>
            );
          })}
        </div>
      )}
      {loadError &&<p className="mt-2 text-sm text-red-500">기록을 불러오지 못했어요.</p>}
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
              <li
                key={r.id}
                className={isFriend ? "-mx-3 my-1 rounded-2xl border-transparent bg-orange-50/70 px-3 py-3" : "py-3"}
              >
                {/* 닉네임이 길어 두 줄이 돼도 사진·오른쪽 버튼은 위쪽에 고정 (items-start) */}
                <div className="flex items-start gap-2.5">
                  {/* 사진·닉네임을 누르면 그 사람 프로필 (내 기록이면 마이페이지) */}
                  <Link href={profileHref(r.user_id, myId)} aria-label={`${r.user?.nickname ?? "작성자"} 프로필`} className="shrink-0 rounded-full active:opacity-70">
                    <UserAvatar url={r.user?.avatar_url} size={36} />
                  </Link>
                  {/* 작성자: 닉네임 + 스푼 등급 · 대표 뱃지 + 팔로잉/내 기록 배지 / 활동 통계 */}
                  <div className="min-w-0 flex-1">
                    {/* 닉네임은 자르지 않고 전체 표시 — 배지들과 함께 줄바꿈 (flex-wrap · break-all) */}
                    <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1">
                      <Link
                        href={profileHref(r.user_id, myId)}
                        className="min-w-0 break-all text-sm font-medium leading-snug active:opacity-70"
                      >
                        {r.user?.nickname ?? "알 수 없음"}
                      </Link>
                      <SpoonGradeBadge level={r.user?.reviewer_level} size="sm" />
                      <EquippedBadge value={r.user?.equipped_badge} size="sm" />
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
                    </div>
                    {/* 활동 통계: "리뷰 18개 · 평균 3.4" — 좁으면 잘라서 한 줄 유지 (오른쪽 수정 · 삭제 · 좋아요와 겹치지 않게) */}
                    <p className="truncate text-xs tabular-nums text-sub">
                      {(() => {
                        const stats = authorStatsOf(authorRows.get(r.user_id));
                        if (!stats) return " ";
                        return stats.avg === null ? `리뷰 ${stats.count}개` : `리뷰 ${stats.count}개 · 평균 ${stats.avg.toFixed(1)}`;
                      })()}
                    </p>
                  </div>
                  <div className="flex shrink-0 flex-col items-end self-start">
                    {/* 내 리뷰에만: 오른쪽 위 [수정] · [삭제]
                        수정은 마이페이지와 같은 기록하기 수정 화면 — 저장 후 돌아오면 이 목록·별점이 다시 불러와진다 */}
                    {isMine && (
                      <div className="-mr-2 -mt-1 mb-0.5 flex items-center">
                        <Link
                          href={`/write?edit=${r.id}`}
                          className="flex h-8 items-center rounded-lg px-2.5 text-xs font-medium text-gray-500 active:bg-gray-100 active:text-gray-900"
                        >
                          수정
                        </Link>
                        <span className="h-2.5 w-px bg-gray-200" aria-hidden />
                        <button
                          type="button"
                          onClick={() => setConfirmDelete(r)}
                          className="h-8 rounded-lg px-2.5 text-xs font-medium text-gray-400 active:bg-gray-100 active:text-red-500"
                        >
                          삭제
                        </button>
                      </div>
                    )}
                    {/* 다른 사람 리뷰에만: 오른쪽 위 [신고] */}
                    {!isMine && (
                      <button
                        type="button"
                        onClick={() => openReport(r)}
                        disabled={reportedIds.has(r.id)}
                        className="-mr-2 -mt-1 mb-0.5 h-8 rounded-lg px-2.5 text-xs font-medium text-gray-400 active:bg-gray-100 disabled:text-gray-300"
                      >
                        {reportedIds.has(r.id) ? "신고함" : "신고"}
                      </button>
                    )}
                    <span className="flex items-center gap-0.5 text-sm font-semibold text-orange-500">
                      <Star size={13} className="fill-orange-500" />
                      {Number(r.rating).toFixed(1)}
                    </span>
                    <span className="text-xs text-gray-400">
                      {formatVisitDate(r.visited_at, r.visited_precision)} · {r.visit_count}번째 방문
                    </span>
                  </div>
                </div>
                {r.comment &&
                  (preview ? (
                    <ExpandableText maxLines={3} wrapperClassName="mt-2" className="whitespace-pre-line text-sm leading-relaxed text-gray-700">
                      {r.comment}
                    </ExpandableText>
                  ) : (
                    <p className="mt-2 whitespace-pre-line break-words text-sm leading-relaxed text-gray-700">{r.comment}</p>
                  ))}
                {/* 추천 메뉴 · 1인당 가격대 */}
                {(reviewMenusOf(r).length > 0 || r.price_range) && (
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {reviewMenusOf(r).map((menu) => (
                      <span
                        key={menu}
                        className="flex items-center gap-1 rounded-full bg-orange-50 px-2.5 py-1 text-xs font-medium text-orange-700"
                      >
                        <ThumbsUp size={12} /> {menu}
                      </span>
                    ))}
                    {r.price_range && (
                      <span className="flex items-center gap-1 rounded-full bg-gray-100 px-2.5 py-1 text-xs text-gray-600">
                        <Wallet size={12} /> 1인 {r.price_range}
                      </span>
                    )}
                  </div>
                )}
                <ReviewPhotos photos={reviewPhotosOf(r)} className="mt-2" />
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

      {reportTarget && myId && (
        <ReportSheet
          reviewId={reportTarget.id}
          myId={myId}
          onClose={() => setReportTarget(null)}
          onReported={(message) => {
            setReportedIds((s) => withItem(s, reportTarget.id, true));
            setReportTarget(null);
            showNotice(message);
          }}
        />
      )}

      {/* 내 리뷰 삭제 확인 */}
      {confirmDelete && (
        <div
          className="fixed inset-0 z-[80] mx-auto flex max-w-[430px] items-center justify-center bg-black/40 px-8"
          role="dialog"
          aria-modal
          aria-label="기록 삭제"
        >
          <div className="w-full max-w-[340px] rounded-2xl bg-white p-6">
            <h2 className="text-lg font-bold">이 기록을 삭제할까요?</h2>
            <p className="mt-2 text-sm leading-relaxed text-gray-500">
              {confirmDelete.photo_url ? "첨부한 사진도 함께 삭제되며" : "삭제하면"} 되돌릴 수 없어요.
            </p>
            <div className="mt-6 flex gap-2">
              <button
                type="button"
                onClick={() => setConfirmDelete(null)}
                disabled={deleteBusy}
                className="h-12 flex-1 rounded-xl border border-gray-300 text-sm font-medium active:bg-gray-50"
              >
                취소
              </button>
              <button
                type="button"
                onClick={() => removeReview(confirmDelete)}
                disabled={deleteBusy}
                className="h-12 flex-1 rounded-xl bg-red-500 text-sm font-semibold text-white active:bg-red-600 disabled:opacity-60"
              >
                {deleteBusy ? "삭제 중…" : "삭제하기"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 팔로우·좋아요 실패 안내 (시트·페이지 어디서든 보이도록 화면 기준) */}
      {notice && (
        <p
          role="status"
          className="pointer-events-none fixed inset-x-0 bottom-[calc(var(--nav-space)+4.5rem)] z-[55] mx-auto w-[calc(100%-2.5rem)] max-w-[390px] rounded-xl bg-gray-900/85 px-4 py-3 text-center text-sm text-white"
        >
          {notice}
        </p>
      )}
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
