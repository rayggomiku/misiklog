"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { PenLine, Users } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { fetchFiveStarRanking, type FiveStarItem } from "@/lib/placeRankings";
import { fetchFollowingIds } from "@/lib/social";
import { compareRating } from "@/lib/ratingTier";
import { distanceMeters, formatDistance } from "@/lib/places";
import { shortAddress } from "@/lib/placeSearch";
import { categoryLabel } from "@/lib/categories";
import RatingBadge from "@/components/RatingBadge";
import GoldFrame from "@/components/mypage/GoldFrame";
import LocationPermissionGuide from "@/components/LocationPermissionGuide";
import { LocationNeeded, RankingFilterBar, RankingHeader, useRankingFilters } from "@/components/rankings/RankingControls";

type Sort = "five" | "rating" | "reviews" | "recent" | "distance";
const SORTS: { key: Sort; label: string }[] = [
  { key: "five", label: "5.0 많은 순" },
  { key: "rating", label: "별점 높은 순" },
  { key: "reviews", label: "리뷰 많은 순" },
  { key: "recent", label: "최근순" },
  { key: "distance", label: "가까운 순" },
];
const PAGE = 20;

/** 샴페인 파치먼트 & 골드 라인 톤 */
const GOLD_LINE = "border-[#e4d3a8]";

/**
 * /five-star — 유저들이 5칸 한정 5.0 슬롯을 헌정한 인생 맛집.
 *  - 대상: 유저별 그 매장 '최신' 리뷰가 5.0 인 서로 다른 유저 1명 이상 (lib/placeRankings.ts)
 *  - 상단: 5.0 헌정이 가장 많은 TOP 1~3 금박 액자 스포트라이트 / 아래: 전체 아카이브
 */
export default function FiveStarView() {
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
  // 스포트라이트는 정렬과 무관하게 '5.0 헌정 최다' TOP 3
  const spotlight = withDistance ? [...withDistance].sort(byFive).slice(0, 3) : [];
  const loading = items === null || (f.regionPending && !f.regionBlocked);

  return (
    <div className="min-h-dvh bg-[#f8f3e6] pb-24 text-[#3b2c12]">
      {/* backdrop-blur 를 쓰지 않는다 — 안에서 여는 지역 · 동네 시트(fixed)가 이 상자 안에 갇힌다 */}
      <div className="sticky top-0 z-30 border-b border-[#e9dcba] bg-[#f8f3e6] pb-2">
        <RankingHeader title="5.0" subtitle="유저들이 5칸 한정 5.0 슬롯을 헌정한 인생 맛집" tone="five" />
        <RankingFilterBar
          f={f}
          sorts={SORTS}
          sort={sort}
          onSort={chooseSort}
          tone="five"
          extra={
            myId && (
              <button
                type="button"
                role="switch"
                aria-checked={friendsOnly}
                onClick={() => {
                  setFriendsOnly((v) => !v);
                  setVisible(PAGE);
                }}
                className={`flex h-9 shrink-0 items-center gap-1 rounded-full border px-3 text-[12.5px] font-semibold ${
                  friendsOnly ? "border-[#b8955a] bg-[#3b2c12] text-[#f5ebd2]" : "border-[#e2d3ad] text-[#6b5730]"
                }`}
              >
                <Users size={14} /> 친구 픽만
              </button>
            )
          }
        />
      </div>

      {items === "error" ? (
        <p className="px-6 py-16 text-center text-sm text-[#8a7450]">5.0 매장을 불러오지 못했어요.</p>
      ) : f.regionBlocked ? (
        <LocationNeeded f={f} tone="five" />
      ) : loading || !sorted ? (
        <div className="space-y-3 px-5 pt-5" aria-hidden>
          {Array.from({ length: 4 }, (_, i) => (
            <div key={i} className="flex gap-3">
              <div className="h-24 w-[72px] animate-pulse rounded bg-[#efe4c8]" />
              <div className="flex-1 space-y-2 pt-2">
                <div className="h-4 w-32 animate-pulse rounded bg-[#efe4c8]" />
                <div className="h-3 w-48 animate-pulse rounded bg-[#efe4c8]" />
              </div>
            </div>
          ))}
        </div>
      ) : sorted.length === 0 ? (
        <div className="px-8 py-16 text-center">
          <p className="font-serif text-[17px] font-semibold">아직 이곳엔 5.0 헌정이 없어요</p>
          <p className="mt-2 text-[13px] leading-relaxed text-[#8a7450]">
            {friendsOnly ? "친구들이 아껴둔 5.0 매장이 이 조건엔 없어요." : `${f.regionLabel}${f.category !== "전체" ? ` · ${f.category}` : ""} 조건의 5.0 매장이 아직 없어요.`}
            <br />
            인생 맛집이 있다면 첫 5.0을 남겨 주세요.
          </p>
          <Link
            href="/write"
            className="mt-5 inline-flex h-11 items-center gap-1.5 rounded-full bg-[#3b2c12] px-5 text-[14px] font-semibold text-[#f5ebd2] active:opacity-90"
          >
            <PenLine size={16} /> 기록 남기기
          </Link>
        </div>
      ) : (
        <>
          {/* 5.0 헌정 TOP 3 스포트라이트 */}
          <section className="px-5 pt-5" aria-label="5.0 헌정 TOP 3">
            <p className="text-center font-serif text-[11px] tracking-[0.35em] text-[#a88a52]">HALL OF 5.0</p>
            <ol className="mt-3 space-y-5">
              {spotlight.map((p, i) => (
                <li key={p.id}>
                  <Link href={`/places/${p.id}`} className="flex gap-4 active:opacity-80">
                    <GoldFrame photo={p.framePhoto} name={p.name} size={i === 0 && p.framePhoto ? "lg" : "md"} className={`${i === 0 ? "w-[128px]" : "w-[96px]"} aspect-[3/4] shrink-0`} />
                    <div className="min-w-0 flex-1 pt-1">
                      <p className="font-serif text-[13px] italic text-[#a88a52]">No.{i + 1}</p>
                      <p className={`mt-0.5 font-serif font-bold leading-snug ${i === 0 ? "text-[20px]" : "text-[17px]"}`}>{p.name}</p>
                      <p className="mt-1 truncate text-[12px] text-[#8a7450]">
                        {categoryLabel(p.category)}
                        {shortAddress(p) && ` · ${shortAddress(p)}`}
                        {p.distance !== undefined && effectiveSort === "distance" && ` · ${formatDistance(p.distance)}`}
                      </p>
                      <span className="mt-2 inline-flex items-center gap-1 border-y border-[#d8c08a] px-1.5 py-0.5 font-serif text-[12px] font-semibold text-[#7a5a1e]">
                        ★ {p.fiveCount}명이 아껴둔 5.0
                      </span>
                      {p.note && (
                        <p className="mt-2 line-clamp-2 font-serif text-[13px] leading-relaxed text-[#5a4626]">
                          “{p.note}”
                          {p.noteIsHallOfFame && <span className="ml-1 text-[10.5px] not-italic text-[#a88a52]">명예의 전당</span>}
                        </p>
                      )}
                    </div>
                  </Link>
                </li>
              ))}
            </ol>
          </section>

          {/* 전체 아카이브 */}
          <section className="mt-8 px-5" aria-label="5.0 아카이브">
            <div className={`flex items-baseline justify-between border-b ${GOLD_LINE} pb-2`}>
              <h2 className="font-serif text-[16px] font-bold">5.0 아카이브</h2>
              <p className="text-[12px] text-[#8a7450]">
                {sorted.length.toLocaleString("ko-KR")}곳 · {f.regionLabel}
              </p>
            </div>
            <ul className="divide-y divide-[#e4d3a8]">
              {sorted.slice(0, visible).map((p, i) => (
                <li key={p.id}>
                  <Link href={`/places/${p.id}`} className="flex items-center gap-3 py-3 active:opacity-80">
                    <span className="w-5 shrink-0 text-center font-serif text-[13px] text-[#a88a52]">{i + 1}</span>
                    <GoldFrame photo={p.framePhoto} name={p.name} size="sm" className="aspect-[3/4] w-12 shrink-0" />
                    <div className="min-w-0 flex-1">
                      <p className="flex items-center gap-1.5">
                        <span className="truncate text-[15px] font-semibold">{p.name}</span>
                        <RatingBadge stats={p} size="sm" />
                      </p>
                      <p className="mt-0.5 truncate text-[12px] text-[#8a7450]">
                        {effectiveSort === "distance" && p.distance !== undefined && (
                          <b className="font-semibold text-[#5a4626]">{formatDistance(p.distance)} · </b>
                        )}
                        {categoryLabel(p.category)}
                        {shortAddress(p) && ` · ${shortAddress(p)}`}
                        {` · 리뷰 ${p.review_count}`}
                      </p>
                    </div>
                    <span className="shrink-0 font-serif text-[13px] font-semibold text-[#7a5a1e]">★ 5.0 × {p.fiveCount}</span>
                  </Link>
                </li>
              ))}
            </ul>
            {visible < sorted.length && (
              <button
                type="button"
                onClick={() => setVisible((v) => v + PAGE)}
                className={`mt-2 h-11 w-full border-y ${GOLD_LINE} text-[13px] font-medium text-[#6b5730] active:bg-[#f1e7cc]`}
              >
                더 보기 ({sorted.length - visible}곳)
              </button>
            )}
          </section>
        </>
      )}

      {f.guideOpen && <LocationPermissionGuide onClose={() => f.setGuideOpen(false)} />}
    </div>
  );
}
