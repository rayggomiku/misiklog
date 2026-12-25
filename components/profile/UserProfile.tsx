"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, ChevronRight, Star, UserRound } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { withOptionalColumns } from "@/lib/optionalColumns";
import { fetchFollowCounts, fetchFollowingIds, setFollow } from "@/lib/social";
import { formatVisitLabel } from "@/lib/visitDate";
import { UserAvatar } from "@/components/UserListItem";
import SpoonGradeBadge from "@/components/SpoonGradeBadge";
import BadgeMedal from "@/components/BadgeMedal";
import { BADGES_ENABLED } from "@/lib/badges";
import FollowButton from "@/components/FollowButton";
import LoginRequiredDialog from "@/components/LoginRequiredDialog";
import { categoryLabel } from "@/lib/categories";
import { ReviewThumb } from "@/components/ReviewPhotos";
import ExpandableText from "@/components/ui/ExpandableText";
import { REVIEW_MEDIA_COLUMNS, reviewPhotosOf } from "@/lib/reviewMedia";
import type { PlaceLocation } from "@/lib/regions";
import type { MyReview } from "@/components/mypage/MyReviewList";
import HallOfFame from "@/components/mypage/HallOfFame";
import ConquestMap from "@/components/mypage/ConquestMap";
import TasteTab from "@/components/mypage/TasteTab";

type ProfileRow = {
  id: string;
  nickname: string | null;
  avatar_url: string | null;
  equipped_badge?: string | null;
  reviewer_level?: number | null;
};

const TABS = [
  { key: "home", label: "홈" },
  { key: "taste", label: "입맛 분석" },
] as const;
type TabKey = (typeof TABS)[number]["key"];

/** 마이페이지(MyActivity)와 같은 리뷰 칸 — 명예의 전당 · 정복 지도 · 입맛 분석을 그대로 계산하기 위해 (기록 전체 페이지도 사용) */
export const BASE_REVIEW_COLUMNS =
  "id, place_id, rating, comment, photo_url, visited_at, visited_precision, visit_count, created_at, place:places(id, name, category, address, road_address, lat, lng, image_url)";
/** 새 SQL 실행 전 DB 에는 없을 수 있는 칸 */
export const OPTIONAL_REVIEW_COLUMNS = [
  "hall_of_fame_note",
  "hall_of_fame_photo_url",
  "recommended_menu",
  "price_range",
  ...REVIEW_MEDIA_COLUMNS,
];
export const REVIEW_LIMIT = 1000;
/** [홈] 탭 최근 리뷰 기본 노출 개수 */
const RECENT_PREVIEW = 3;

/**
 * 공개 프로필: 사진 · 닉네임 · 스푼 등급 · 대표 뱃지 / 팔로워·팔로잉 · [팔로우] / 기록 수 · 방문 식당
 * → [홈] 명예의 전당 · 미식 정복 지도 · 최근 리뷰 3개(+더보기) / [입맛 분석] 미식 MBTI · 별점 분포.
 * 리뷰·유저·팔로우·메뉴 제보처럼 원래 누구나 볼 수 있는 정보만 보여준다 (북마크 등 비공개 정보는 없음).
 */
export default function UserProfile({ id }: { id: string }) {
  const router = useRouter();
  const [status, setStatus] = useState<"loading" | "ok" | "missing" | "error">("loading");
  const [profile, setProfile] = useState<ProfileRow | null>(null);
  const [reviews, setReviews] = useState<MyReview[]>([]);
  const [reviewCount, setReviewCount] = useState(0);
  const [follow, setFollowCounts] = useState({ followers: 0, following: 0 });
  /** undefined = 확인 중, null = 비로그인 */
  const [myId, setMyId] = useState<string | null | undefined>(undefined);
  const [following, setFollowing] = useState(false);
  const [followBusy, setFollowBusy] = useState(false);
  const [loginPrompt, setLoginPrompt] = useState<string | null>(null);
  const [tab, setTab] = useState<TabKey>("home");

  useEffect(() => {
    let cancelled = false;
    const supabase = createClient();
    (async () => {
      const { data: sessionData } = await supabase.auth.getSession();
      const me = sessionData.session?.user.id ?? null;
      // 내 프로필이면 마이페이지로
      if (me === id) return router.replace("/mypage");

      const [userRes, reviewRes, counts, followingIds] = await Promise.all([
        withOptionalColumns(["equipped_badge", "reviewer_level"], (enabled) =>
          supabase
            .from("users")
            .select(["id, nickname, avatar_url", ...enabled].join(", "))
            .eq("id", id)
            .maybeSingle<ProfileRow>(),
        ),
        // 새 SQL 이 아직 없으면 없는 칸만 빼고 다시 조회
        withOptionalColumns(OPTIONAL_REVIEW_COLUMNS, (enabled) =>
          supabase
            .from("reviews")
            .select([BASE_REVIEW_COLUMNS, ...enabled].join(", "), { count: "exact" })
            .eq("user_id", id)
            .order("visited_at", { ascending: false })
            .order("created_at", { ascending: false })
            .limit(REVIEW_LIMIT)
            .overrideTypes<MyReview[], { merge: false }>(),
        ),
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
      setFollowCounts(counts);
      setFollowing(followingIds.has(id));
      setStatus("ok");
    })();
    return () => {
      cancelled = true;
    };
  }, [id, router]);

  /** 방문 식당(서로 다른 매장) — 정복 지도 · 지표 공통 */
  const visits = useMemo<PlaceLocation[]>(
    () => [...new Map(reviews.flatMap((r) => (r.place ? [[r.place_id, r.place] as const] : []))).values()],
    [reviews],
  );
  const placeCount = useMemo(() => new Set(reviews.map((r) => r.place_id)).size, [reviews]);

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
            {BADGES_ENABLED && profile.equipped_badge?.startsWith("badge:") && <BadgeMedal value={profile.equipped_badge} />}
          </div>

          <div className="mt-4 flex items-center gap-3">
            <p className="flex-1 text-sm text-gray-600">
              팔로워 <b className="text-gray-900">{follow.followers}</b>
              <span className="mx-1.5 text-gray-300">·</span>
              팔로잉 <b className="text-gray-900">{follow.following}</b>
            </p>
            <FollowButton following={following} busy={followBusy} onClick={toggleFollow} size="md" />
          </div>

          {/* 지표: 누르면 기록 전체 페이지(/users/[id]/reviews)로 */}
          <ul className="mt-4 flex items-center rounded-2xl bg-stone-100/80 py-1.5 text-center">
            {(
              [
                { label: "기록", value: reviewCount },
                { label: "방문 식당", value: placeCount },
              ] as const
            ).map((m, i) => (
              <li key={m.label} className={`flex-1 px-1.5 ${i > 0 ? "border-l border-stone-300/70" : ""}`}>
                <Link href={`/users/${id}/reviews`} className="block w-full rounded-xl py-2 active:bg-stone-200/70">
                  <p className="text-lg font-bold tabular-nums text-gray-900">{m.value}</p>
                  <p className="mt-0.5 text-xs text-gray-500">{m.label}</p>
                </Link>
              </li>
            ))}
          </ul>

          {/* 밑줄 탭 (마이페이지와 같은 모양) — 헤더(h-14) 바로 아래에 붙는다 */}
          <div
            role="tablist"
            aria-label="프로필 메뉴"
            className="sticky top-14 z-20 -mx-5 mt-5 flex border-b border-gray-200 bg-white px-5"
          >
            {TABS.map((t) => (
              <button
                key={t.key}
                type="button"
                role="tab"
                aria-selected={tab === t.key}
                onClick={() => setTab(t.key)}
                className={`relative h-12 flex-1 text-sm transition-colors ${
                  tab === t.key ? "font-bold text-gray-900" : "text-gray-400"
                }`}
              >
                {t.label}
                {tab === t.key && <span className="absolute inset-x-2 -bottom-px h-0.5 rounded-full bg-gray-900" />}
              </button>
            ))}
          </div>

          <div role="tabpanel">
            {tab === "home" && (
              // 홈 탭 전체를 하나의 샴페인 파치먼트 배경으로: 좌우 끝(-mx-5)부터 하단 탭바 자리까지 덮는다
              <div className="bg-marble -mx-5 mb-[calc(-2rem-var(--nav-space))] flex min-h-[calc(100dvh-3.5rem-3rem)] flex-col pb-[calc(2rem+var(--nav-space))]">
                <HallOfFame userId={id} reviews={reviews} readOnly nickname={profile.nickname} />
                <hr className="mx-6 border-stone-300/50" />
                <ConquestMap visits={visits} />
                <hr className="mx-6 border-stone-300/50" />
<RecentReviews userId={id} reviews={reviews} total={reviewCount} />
              </div>
            )}
            {tab === "taste" && (
              <div className="pt-4">
                <TasteTab userId={id} reviews={reviews} isMine={false} />
              </div>
            )}
          </div>
        </section>
      )}

      {loginPrompt && <LoginRequiredDialog message={loginPrompt} onClose={() => setLoginPrompt(null)} />}
    </div>
  );
}

/**
 * [홈] 최근 리뷰: 최근 3개만. [더보기] · 리뷰를 누르면 기록 전체 페이지(/users/[id]/reviews)로 이동
 * (리뷰를 눌렀으면 ?focus=리뷰id 로 그 리뷰를 강조). 그 페이지에서 정렬 · 가게 상세 / 리뷰 탭 이동.
 */
function RecentReviews({ userId, reviews, total }: { userId: string; reviews: MyReview[]; total: number }) {
  const href = `/users/${userId}/reviews`;
  return (
    <section className="px-6 pb-4 pt-8">
      <div className="flex items-end justify-between gap-3">
        <h2 className="text-[13px] font-medium tracking-wide text-stone-500">최근 리뷰</h2>
        {total > 0 && <span className="text-xs tabular-nums text-stone-400">총 {total}개</span>}
      </div>

      {reviews.length === 0 ? (
        <p className="mt-4 rounded-2xl bg-white/60 px-4 py-8 text-center text-sm text-stone-400 ring-1 ring-inset ring-stone-300/50">
          아직 남긴 기록이 없어요.
        </p>
      ) : (
        <ul className="mt-2 divide-y divide-stone-300/50">
          {reviews.slice(0, RECENT_PREVIEW).map((r) => (
            <li key={r.id}>
              <ReviewRowItem r={r} href={`${href}?focus=${r.id}`} />
            </li>
          ))}
        </ul>
      )}

      {reviews.length > RECENT_PREVIEW && (
        <Link
          href={href}
          className="mt-2 flex h-11 w-full items-center justify-center gap-1 rounded-full text-[13px] font-medium text-stone-600 ring-1 ring-inset ring-stone-300/60 active:bg-white/70"
        >
          더보기 <span className="tabular-nums text-stone-400">({reviews.length - RECENT_PREVIEW})</span>
          <ChevronRight size={15} />
        </Link>
      )}
    </section>
  );
}

function ReviewRowItem({ r, href }: { r: MyReview; href: string }) {
  return (
    <Link href={href} className="block w-full rounded-xl text-left active:bg-white/60">
      <div className="flex items-start gap-3 py-3.5">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <span className={`truncate text-[15px] font-bold ${r.place ? "text-stone-900" : "text-stone-400"}`}>
              {r.place?.name ?? "삭제된 식당"}
            </span>
            <span className="flex shrink-0 items-center gap-0.5 rounded-full bg-orange-50 px-2 py-0.5 text-xs font-bold text-orange-600">
              <Star size={11} className="fill-orange-500 text-orange-500" />
              {Number(r.rating).toFixed(1)}
            </span>
          </div>
          <p className="mt-0.5 text-xs text-stone-400">
            {r.place?.category && `${categoryLabel(r.place.category)} · `}
            {formatVisitLabel(r.visited_at, r.visited_precision)}
            {r.visit_count > 1 && ` · ${r.visit_count}번째 방문`}
          </p>
          {r.comment && (
            <ExpandableText
              maxLines={3}
              wrapperClassName="mt-1.5"
              className="whitespace-pre-line text-sm leading-relaxed text-stone-700"
              iconClassName="text-stone-400"
            >
              {r.comment}
            </ExpandableText>
          )}
        </div>
        <ReviewThumb photos={reviewPhotosOf(r)} className="h-16 w-16" />
        <ChevronRight size={16} className="mt-1 shrink-0 text-stone-300" />
      </div>
    </Link>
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
