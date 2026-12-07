"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, Star, UserRound } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { withOptionalColumns } from "@/lib/optionalColumns";
import { fetchFollowCounts, fetchFollowingIds, setFollow } from "@/lib/social";
import { formatVisitDate, type VisitPrecision } from "@/lib/visitDate";
import { UserAvatar } from "@/components/UserListItem";
import SpoonGradeBadge from "@/components/SpoonGradeBadge";
import BadgeMedal from "@/components/BadgeMedal";
import FollowButton from "@/components/FollowButton";
import LoginRequiredDialog from "@/components/LoginRequiredDialog";
import { categoryLabel } from "@/lib/categories";
import { ReviewThumb } from "@/components/ReviewPhotos";
import { reviewPhotosOf } from "@/lib/reviewMedia";

type ProfileRow = {
  id: string;
  nickname: string | null;
  avatar_url: string | null;
  equipped_badge?: string | null;
  reviewer_level?: number | null;
};
type ReviewRow = {
  id: string;
  place_id: string;
  rating: number;
  comment: string | null;
  photo_url: string | null;
  photo_urls?: string[] | null;
  visited_at: string;
  visited_precision: VisitPrecision | null;
  place: { id: string; name: string; category: string; address: string | null; road_address: string | null } | null;
};

const REVIEW_LIMIT = 50;

/**
 * 공개 프로필: 사진 · 닉네임 · 스푼 등급 · 대표 뱃지 / 팔로워·팔로잉 · [팔로우] / 기록 수 · 방문 식당 / 최근 기록.
 * 리뷰·유저·팔로우는 원래 누구나 볼 수 있는 정보만 보여준다 (북마크 등 비공개 정보는 없음).
 */
export default function UserProfile({ id }: { id: string }) {
  const router = useRouter();
  const [status, setStatus] = useState<"loading" | "ok" | "missing" | "error">("loading");
  const [profile, setProfile] = useState<ProfileRow | null>(null);
  const [reviews, setReviews] = useState<ReviewRow[]>([]);
  const [reviewCount, setReviewCount] = useState(0);
  const [placeCount, setPlaceCount] = useState(0);
  const [follow, setFollowCounts] = useState({ followers: 0, following: 0 });
  /** undefined = 확인 중, null = 비로그인 */
  const [myId, setMyId] = useState<string | null | undefined>(undefined);
  const [following, setFollowing] = useState(false);
  const [followBusy, setFollowBusy] = useState(false);
  const [loginPrompt, setLoginPrompt] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    const supabase = createClient();
    (async () => {
      const { data: sessionData } = await supabase.auth.getSession();
      const me = sessionData.session?.user.id ?? null;
      // 내 프로필이면 마이페이지로
      if (me === id) return router.replace("/mypage");

      const [userRes, reviewRes, placeRes, counts, followingIds] = await Promise.all([
        withOptionalColumns(["equipped_badge", "reviewer_level"], (enabled) =>
          supabase
            .from("users")
            .select(["id, nickname, avatar_url", ...enabled].join(", "))
            .eq("id", id)
            .maybeSingle<ProfileRow>(),
        ),
        // 사진 여러 장 칸(review_multi.sql)이 아직 없으면 빼고 다시 조회
        withOptionalColumns(["photo_urls"], (enabled) =>
          supabase
            .from("reviews")
            .select(
              [
                "id, place_id, rating, comment, photo_url, visited_at, visited_precision",
                ...enabled,
                "place:places(id, name, category, address, road_address)",
              ].join(", "),
              { count: "exact" },
            )
            .eq("user_id", id)
            .order("visited_at", { ascending: false })
            .order("created_at", { ascending: false })
            .limit(REVIEW_LIMIT)
            .overrideTypes<ReviewRow[], { merge: false }>(),
        ),
        // 방문 식당 수 (서로 다른 매장) — 리뷰 매장 id 만 가볍게
        supabase.from("reviews").select("place_id").eq("user_id", id).limit(5000),
        fetchFollowCounts(supabase, id).catch(() => ({ followers: 0, following: 0 })),
        me ? fetchFollowingIds(supabase, me, [id]).catch(() => new Set<string>()) : Promise.resolve(new Set<string>()),
      ]);
      if (cancelled) return;
      setMyId(me);
      if (userRes.error || reviewRes.error) {
        console.error("[UserProfile] 조회 실패", userRes.error ?? reviewRes.error);
        return setStatus("error");
      }
      if (!userRes.data) return setStatus("missing");
      setProfile(userRes.data);
      setReviews(reviewRes.data ?? []);
      setReviewCount(reviewRes.count ?? reviewRes.data?.length ?? 0);
      setPlaceCount(new Set((placeRes.data ?? []).map((r) => r.place_id as string)).size);
      setFollowCounts(counts);
      setFollowing(followingIds.has(id));
      setStatus("ok");
    })();
    return () => {
      cancelled = true;
    };
  }, [id, router]);

  async function toggleFollow() {
    if (myId === undefined || followBusy) return;
    if (myId === null) return setLoginPrompt("팔로우하려면 로그인해 주세요.");
    const next = !following;
    setFollowBusy(true);
    setFollowing(next);
    setFollowCounts((c) => ({ ...c, followers: Math.max(0, c.followers + (next ? 1 : -1)) }));
    const error = await setFollow(createClient(), myId, id, next);
    setFollowBusy(false);
    if (error) {
      console.error("[UserProfile] 팔로우 변경 실패", error);
      setFollowing(!next);
      setFollowCounts((c) => ({ ...c, followers: Math.max(0, c.followers + (next ? -1 : 1)) }));
    }
  }

  function goBack() {
    if (window.history.length > 1) router.back();
    else router.push("/");
  }

  return (
    <div className="min-h-full pb-8">
      <header className="sticky top-0 z-30 flex h-14 items-center gap-1 border-b border-gray-100 bg-white/90 px-2 backdrop-blur-md">
        <button
          type="button"
          onClick={goBack}
          aria-label="뒤로가기"
          className="flex h-11 w-11 items-center justify-center rounded-full text-gray-700 active:bg-gray-100"
        >
          <ArrowLeft size={22} />
        </button>
        <h1 className="min-w-0 truncate text-base font-bold">{profile?.nickname ?? "프로필"}</h1>
      </header>

      {status === "loading" && <ProfileSkeleton />}

      {(status === "missing" || status === "error") && (
        <div className="flex flex-col items-center px-6 pt-24 text-center">
          <UserRound size={44} className="text-gray-300" />
          <p className="mt-4 text-sm text-gray-500">
            {status === "missing" ? "탈퇴했거나 없는 회원이에요." : "프로필을 불러오지 못했어요."}
          </p>
        </div>
      )}

      {status === "ok" && profile && (
        <section className="px-5 pt-5">
          <div className="flex items-center gap-4">
            <UserAvatar url={profile.avatar_url} size={64} />
            <div className="min-w-0 flex-1">
              <p className="truncate text-xl font-extrabold">{profile.nickname ?? "알 수 없음"}</p>
              {profile.reviewer_level != null && (
                <p className="mt-1 flex items-center">
                  <SpoonGradeBadge level={profile.reviewer_level} />
                </p>
              )}
            </div>
            {/* 대표 뱃지 (있을 때만) */}
            {profile.equipped_badge?.startsWith("badge:") && <BadgeMedal value={profile.equipped_badge} />}
          </div>

          <div className="mt-4 flex items-center gap-3">
            <p className="flex-1 text-sm text-gray-600">
              팔로워 <b className="text-gray-900">{follow.followers}</b>
              <span className="mx-1.5 text-gray-300">·</span>
              팔로잉 <b className="text-gray-900">{follow.following}</b>
            </p>
            <FollowButton following={following} busy={followBusy} onClick={toggleFollow} size="md" />
          </div>

          <ul className="mt-4 flex items-center rounded-2xl bg-stone-100/80 py-3 text-center">
            <li className="flex-1">
              <p className="text-lg font-bold tabular-nums text-gray-900">{reviewCount}</p>
              <p className="mt-0.5 text-xs text-gray-500">기록</p>
            </li>
            <li className="flex-1 border-l border-stone-300/70">
              <p className="text-lg font-bold tabular-nums text-gray-900">{placeCount}</p>
              <p className="mt-0.5 text-xs text-gray-500">방문 식당</p>
            </li>
          </ul>

          <h2 className="mt-7 text-[17px] font-bold">최근 기록</h2>
          {reviews.length === 0 ? (
            <p className="mt-3 rounded-2xl bg-gray-50 px-4 py-8 text-center text-sm text-gray-400">아직 남긴 기록이 없어요.</p>
          ) : (
            <ul className="mt-2 divide-y divide-gray-100">
              {reviews.map((r) => (
                <li key={r.id} className="py-3.5">
                  <div className="flex items-start gap-3">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        {r.place ? (
                          <Link href={`/places/${r.place.id}`} className="truncate text-[15px] font-bold active:opacity-70">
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
                      <p className="mt-0.5 text-xs text-gray-400">
                        {r.place?.category && `${categoryLabel(r.place.category)} · `}
                        {formatVisitDate(r.visited_at, r.visited_precision)} 방문
                      </p>
                      {r.comment && (
                        <p className="mt-1.5 line-clamp-3 whitespace-pre-line text-sm leading-relaxed text-gray-700">
                          {r.comment}
                        </p>
                      )}
                    </div>
                    <ReviewThumb photos={reviewPhotosOf(r)} className="h-16 w-16" />
                  </div>
                </li>
              ))}
            </ul>
          )}
          {reviewCount > reviews.length && (
            <p className="mt-2 text-center text-xs text-gray-400">최근 {REVIEW_LIMIT}개까지 보여드려요.</p>
          )}
        </section>
      )}

      {loginPrompt && <LoginRequiredDialog message={loginPrompt} onClose={() => setLoginPrompt(null)} />}
    </div>
  );
}

function ProfileSkeleton() {
  return (
    <div className="px-5 pt-5" aria-hidden>
      <div className="flex items-center gap-4">
        <div className="h-16 w-16 animate-pulse rounded-full bg-gray-200/70" />
        <div className="flex-1 space-y-2">
          <div className="h-6 w-32 animate-pulse rounded-xl bg-gray-200/70" />
          <div className="h-4 w-24 animate-pulse rounded-xl bg-gray-200/70" />
        </div>
      </div>
      <div className="mt-5 h-[68px] animate-pulse rounded-2xl bg-gray-100" />
      <div className="mt-6 space-y-3">
        {Array.from({ length: 3 }, (_, i) => (
          <div key={i} className="h-20 animate-pulse rounded-2xl bg-gray-100" />
        ))}
      </div>
    </div>
  );
}
