"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, PenLine } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { fetchFiveStarRanking, type FiveStarItem } from "@/lib/placeRankings";
import { fetchFollowingIds } from "@/lib/social";
import { compareRating } from "@/lib/ratingTier";
import { distanceMeters, formatDistance } from "@/lib/places";
import { shortAddress } from "@/lib/placeSearch";
import { categoryLabel } from "@/lib/categories";
import LocationPermissionGuide from "@/components/LocationPermissionGuide";
import ExpandableText from "@/components/ui/ExpandableText";
import { LocationNeeded, RankingFilterBar, useRankingFilters } from "@/components/rankings/RankingControls";

type Sort = "five" | "rating" | "reviews" | "recent" | "distance";
const SORTS: { key: Sort; label: string }[] = [
  { key: "five", label: "5.0 많은 순" },
  { key: "rating", label: "별점 높은 순" },
  { key: "reviews", label: "리뷰 많은 순" },
  { key: "recent", label: "최근순" },
  { key: "distance", label: "가까운 순" },
];
const PAGE = 20;

/**
 * /five-star — 유저들이 5칸 한정 5.0 슬롯을 준 인생 맛집.
 *  - 대상: 유저별 그 매장 '최신' 리뷰가 5.0 인 서로 다른 유저 1명 이상 (lib/placeRankings.ts)
 *  - 2열 포스터 그리드: 사진 위에 순위 · ★ 5.0 준 사람 수, TOP 3 은 진하게. 위쪽 [전체 / 친구 픽] 탭
 *  - 사진이 없으면 업종 색 + 상호명 포스터 카드 (NoPhoto)
 */
export default function FiveStarView() {
  const router = useRouter();
  const f = useRankingFilters();
  const { matches } = f;
  const [items, setItems] = useState<FiveStarItem[] | null | "error">(null);
  const [sort, setSort] = useState<Sort>("five");
  const [myId, setMyId] = useState<string | null>(null);
  const [friends, setFriends] = useState<Set<string> | null>(null);
  const [friendsOnly, setFriendsOnly] = useState(false);
  const [visible, setVisible] = useState(PAGE);

  useEffect(() => {
    let cancelled = false;
    const supabase = createClient();
    fetchFiveStarRanking(supabase)
      .then((list) => !cancelled && setItems(list))
      .catch((e) => {
        console.error("[FiveStarView] 5.0 매장 조회 실패", e);
        if (!cancelled) setItems("error");
      });
    supabase.auth.getSession().then(async ({ data }) => {
      const id = data.session?.user.id ?? null;
      if (cancelled || !id) return;
      setMyId(id);
      try {
        const ids = await fetchFollowingIds(supabase, id);
        if (!cancelled) setFriends(ids);
      } catch (e) {
        console.warn("[FiveStarView] 팔로잉 조회 실패", e);
      }
    });
    return () => {
      cancelled = true;
    };
  }, []);

  function chooseSort(s: Sort) {
    if (s === "distance") f.needLocation();
    setSort(s);
    setVisible(PAGE);
  }

  // 지역 · 업종 · 친구 픽 → 친구 픽이면 5.0 수도 친구만 센다
  const filtered = useMemo(() => {
    if (!Array.isArray(items)) return null;
    return items
      .filter((p) => matches(p))
      .map((p) => {
        if (!friendsOnly || !friends) return p;
        const fiveUsers = p.fiveUsers.filter((u) => friends.has(u));
        return { ...p, fiveUsers, fiveCount: fiveUsers.length };
      })
      .filter((p) => p.fiveCount > 0);
  }, [items, matches, friendsOnly, friends]);

  const withDistance = filtered?.map((p) => ({ ...p, distance: f.userPos ? distanceMeters(f.userPos, p) : undefined }));
  const effectiveSort: Sort = sort === "distance" && !f.userPos ? "five" : sort;
  const byFive = (a: FiveStarItem, b: FiveStarItem) =>
    b.fiveCount - a.fiveCount || compareRating(a, b) || b.latestFiveAt.localeCompare(a.latestFiveAt);
  const sorted = withDistance
    ? [...withDistance].sort((a, b) => {
        switch (effectiveSort) {
          case "rating":
            return compareRating(a, b) || byFive(a, b);
          case "reviews":
            return b.review_count - a.review_count || byFive(a, b);
          case "recent":
            return b.latestFiveAt.localeCompare(a.latestFiveAt);
          case "distance":
            return (a.distance ?? 0) - (b.distance ?? 0);
          default:
            return byFive(a, b);
        }
      })
    : null;
  const loading = items === null || (f.regionPending && !f.regionBlocked);

  return (
    <div className="min-h-dvh bg-white pb-24 text-gray-900">
      {/* backdrop-blur 를 쓰지 않는다 — 안에서 여는 지역 · 동네 시트(fixed)가 이 상자 안에 갇힌다 */}
      <div className="sticky top-0 z-30 border-b border-gray-100 bg-white pb-2">
        <header className="px-2 pt-2">
          <button
            type="button"
            onClick={() => (window.history.length > 1 ? router.back() : router.push("/"))}
            aria-label="뒤로가기"
            className="flex h-11 w-11 items-center justify-center rounded-full text-gray-800 active:bg-gray-100"
          >
            <ArrowLeft size={22} />
          </button>
          <div className="px-3 pb-1">
            <h1 className="text-[26px] font-black leading-tight tracking-tight">
              인생 맛집 <span className="text-orange-600">5.0</span>
            </h1>
            <p className="mt-1 text-[13.5px] leading-snug text-gray-600">
              한 사람당 5곳만 줄 수 있는 5.0점. 가장 많이 받은 곳부터 보여 드려요.
            </p>
          </div>
        </header>

        {myId && (
          <div role="tablist" aria-label="보기" className="mx-4 mt-3 grid grid-cols-2 rounded-xl bg-gray-100 p-1">
            {[
              { on: false, label: "전체" },
              { on: true, label: "친구 픽" },
            ].map((t) => (
              <button
                key={t.label}
                type="button"
                role="tab"
                aria-selected={friendsOnly === t.on}
                onClick={() => {
                  setFriendsOnly(t.on);
                  setVisible(PAGE);
                }}
                className={`h-10 rounded-[9px] text-[14px] ${
                  friendsOnly === t.on ? "bg-white font-bold text-gray-900 shadow-sm" : "font-medium text-gray-600"
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
        )}

        <div className="mt-3">
          <RankingFilterBar f={f} sorts={SORTS} sort={sort} onSort={chooseSort} />
        </div>
      </div>

      {items === "error" ? (
        <p className="px-6 py-16 text-center text-sm text-gray-500">5.0 매장을 불러오지 못했어요.</p>
      ) : f.regionBlocked ? (
        <LocationNeeded f={f} />
      ) : loading || !sorted ? (
        <div className="grid grid-cols-2 gap-x-3 gap-y-5 px-5 pt-5" aria-hidden>
          {Array.from({ length: 4 }, (_, i) => (
            <div key={i} className="space-y-2">
              <div className="aspect-[3/4] animate-pulse rounded-[14px] bg-gray-100" />
              <div className="h-4 w-24 animate-pulse rounded bg-gray-100" />
              <div className="h-3 w-16 animate-pulse rounded bg-gray-100" />
            </div>
          ))}
        </div>
      ) : sorted.length === 0 ? (
        <div className="px-8 py-16 text-center">
          <p className="text-[17px] font-bold">아직 이곳엔 5.0이 없어요</p>
          <p className="mt-2 text-[13px] leading-relaxed text-gray-500">
            {friendsOnly
              ? "친구들이 아껴둔 5.0 매장이 이 조건엔 없어요."
              : `${f.regionLabel}${f.category !== "전체" ? ` · ${f.category}` : ""} 조건의 5.0 매장이 아직 없어요.`}
            <br />
            인생 맛집이 있다면 첫 5.0을 남겨 주세요.
          </p>
          <Link
            href="/write"
            className="mt-5 inline-flex h-11 items-center gap-1.5 rounded-full bg-gray-900 px-5 text-[14px] font-semibold text-white active:opacity-90"
          >
            <PenLine size={16} /> 기록 남기기
          </Link>
        </div>
      ) : (
        <section className="px-5 pt-4" aria-label="5.0 매장">
          <p className="text-[13px] text-gray-600">
            {f.regionLabel}
            {f.category !== "전체" && ` · ${f.category}`} · <b className="text-gray-900">{sorted.length.toLocaleString("ko-KR")}곳</b>
          </p>
          <ol className="mt-4 grid grid-cols-2 gap-x-3 gap-y-5">
            {sorted.slice(0, visible).map((p, i) => {
              const top = i < 3;
              return (
                <li key={p.id}>
                  <Link href={`/places/${p.id}`} className="flex flex-col gap-1.5 active:opacity-80">
                    <div className="relative aspect-[3/4] overflow-hidden rounded-[14px] bg-gray-100">
                      {p.framePhoto ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={p.framePhoto} alt="" loading={i < 4 ? "eager" : "lazy"} className="h-full w-full object-cover" />
                      ) : (
                        <NoPhoto name={p.name} category={p.category} fiveCount={p.fiveCount} />
                      )}
                      <span
                        className={`absolute left-2.5 top-2.5 flex h-7 min-w-7 items-center justify-center rounded-lg px-1.5 text-[14px] font-extrabold tabular-nums ${
                          top && p.framePhoto ? "bg-gray-900 text-white" : top ? "bg-white text-gray-900" : "bg-white/90 text-gray-900"
                        }`}
                      >
                        {i + 1}
                      </span>
                      {p.framePhoto && <span
                        className={`absolute bottom-2.5 right-2.5 flex h-7 items-center rounded-full px-2.5 text-[13px] font-extrabold tabular-nums ${
                          top ? "bg-orange-600 text-white" : "bg-white/90 text-gray-900"
                        }`}
                        aria-label={`${p.fiveCount}명이 5.0`}
                      >
                        ★ {p.fiveCount}
                      </span>}
                    </div>
                    <p className="mt-0.5 truncate text-[15px] font-bold leading-snug">{p.name}</p>
                    <p className="truncate text-[12px] text-gray-500">
                      {effectiveSort === "distance" && p.distance !== undefined && (
                        <b className="font-semibold text-gray-700">{formatDistance(p.distance)} · </b>
                      )}
                      {categoryLabel(p.category)}
                      {shortAddress(p) && ` · ${shortAddress(p)}`}
                    </p>
                    {/* 5.0 한 줄 평(명예의 전당 한 줄 평 → 리뷰 본문): 2줄까지, 잘렸을 때만 화살표로 펼치기 (카드 이동 X) */}
                    {p.note && (
                      <ExpandableText maxLines={2} className="text-[12.5px] leading-snug text-gray-600">
                        &ldquo;{p.note}&rdquo;
                      </ExpandableText>
                    )}
                  </Link>
                </li>
              );
            })}
          </ol>
          {visible < sorted.length && (
            <button
              type="button"
              onClick={() => setVisible((v) => v + PAGE)}
              className="mt-6 h-11 w-full rounded-xl border border-gray-200 text-[13px] font-medium text-gray-700 active:bg-gray-50"
            >
              더 보기 ({sorted.length - visible}곳)
            </button>
          )}
        </section>
      )}

      {f.guideOpen && <LocationPermissionGuide onClose={() => f.setGuideOpen(false)} />}
    </div>
  );
}

/** 사진 없는 매장 배경: 업종별 진한 색 (흰 글자가 잘 읽히는 700 단계) */
const NO_PHOTO_BG: Record<string, string> = {
  한식: "bg-orange-700",
  고깃집: "bg-red-700",
  중식: "bg-rose-700",
  일식: "bg-sky-700",
  양식: "bg-amber-700",
  분식: "bg-pink-700",
  "카페/디저트": "bg-violet-700",
  술집: "bg-yellow-700",
  "글로벌·아시안": "bg-emerald-700",
  치킨: "bg-amber-700",
  햄버거: "bg-orange-700",
  피자: "bg-orange-700",
  해산물: "bg-cyan-700",
  회: "bg-cyan-700",
};

/** 사진 없는 매장: 업종별 진한 색 위에 상호명을 크게 — 잡지 표지처럼 (시안 ②). ★ 수 · 업종은 카드 안에 */
function NoPhoto({ name, category, fiveCount }: { name: string; category: string; fiveCount: number }) {
  const label = categoryLabel(category);
  return (
    <div className={`flex h-full w-full flex-col justify-end p-3.5 text-white ${NO_PHOTO_BG[label] ?? "bg-gray-700"}`}>
      <p className="line-clamp-4 break-keep text-[22px] font-black leading-[1.15] tracking-tight">{name}</p>
      <p className="mt-2 truncate text-[13px] font-extrabold tabular-nums text-white/85">
        ★ {fiveCount}
        {label && ` · ${label}`}
      </p>
    </div>
  );
}
