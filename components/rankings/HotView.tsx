"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Flame, PenLine } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { agoText, fetchHotData, hotItems, recentSupplement, type HotData, type HotItem } from "@/lib/placeRankings";
import { compareRating } from "@/lib/ratingTier";
import { distanceMeters, formatDistance } from "@/lib/places";
import { shortAddress } from "@/lib/placeSearch";
import { categoryLabel } from "@/lib/categories";
import RatingBadge from "@/components/RatingBadge";
import ExpandableText from "@/components/ui/ExpandableText";
import LocationPermissionGuide from "@/components/LocationPermissionGuide";
import { LocationNeeded, RankingFilterBar, RankingHeader, useRankingFilters } from "@/components/rankings/RankingControls";

type Sort = "hot" | "bookmarks" | "reviews" | "recent" | "rating" | "distance";
const SORTS: { key: Sort; label: string }[] = [
  { key: "hot", label: "급상승 순" },
  { key: "bookmarks", label: "찜 많은 순" },
  { key: "reviews", label: "리뷰 많은 순" },
  { key: "recent", label: "최근순" },
  { key: "rating", label: "별점 높은 순" },
  { key: "distance", label: "가까운 순" },
];
/** 기간 결과가 이보다 적으면 다음 단계로 (14일 → 30일 → 최신 기록 보강) */
const MIN_RESULTS = 5;
/** 처음 10위까지, [10개 더 보기]마다 10곳씩 */
const PAGE = 10;

/**
 * /hot — 요즘 핫 (급상승 매장).
 *  - 점수: 기간 내 서로 다른 리뷰어 ×3 + 북마크 ×1.5 + 리뷰 좋아요 ×1 + 5.0 헌정 ×2 (기간 평균 별점 3.0 미만 제외) — lib/placeRankings.ts
 *  - 기간: 최근 14일, 지금 조건에서 5곳 미만이면 30일, 그래도 부족하면 최신 기록이 올라온 매장으로 보강
 *  - TOP 3 하이라이트 + 4~10위 랭킹 리스트, 그 뒤는 [10개 더 보기] (지역 · 업종 · 정렬을 바꾸면 다시 10위까지)
 *  - 사진은 모두 모서리가 부드러운 사각형 (동그라미 안 씀)
 */
export default function HotView() {
  const f = useRankingFilters();
  const { matches } = f;
  const [data, setData] = useState<HotData | null | "error">(null);
  const [sort, setSort] = useState<Sort>("hot");
  const [visible, setVisible] = useState(PAGE);

  useEffect(() => {
    let cancelled = false;
    fetchHotData(createClient())
      .then((d) => !cancelled && setData(d))
      .catch((e) => {
        console.error("[HotView] 요즘 핫 조회 실패", e);
        if (!cancelled) setData("error");
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // 지금 지역 · 업종 조건으로 기간 고르기: 14일 → 30일 → 최신 기록 보강
  const picked = useMemo(() => {
    if (!data || data === "error") return null;
    const in14 = hotItems(data, 14).filter((p) => matches(p));
    if (in14.length >= MIN_RESULTS) return { label: "최근 14일 기준", days: 14, items: in14 };
    const in30 = hotItems(data, 30).filter((p) => matches(p));
    if (in30.length >= MIN_RESULTS) return { label: "최근 30일 기준", days: 30, items: in30 };
    const extra = recentSupplement(data, new Set(in30.map((p) => p.id))).filter((p) => matches(p));
    return {
      label: extra.length ? "최근 30일 기준 · 최신 기록으로 보강" : "최근 30일 기준",
      days: 30,
      items: [...in30, ...extra],
    };
  }, [data, matches]);

  function chooseSort(s: Sort) {
    if (s === "distance") f.needLocation();
    setSort(s);
  }
  // 지역 · 업종 · 정렬이 바뀌면 다시 10위까지 (렌더 중 이전 값과 비교)
  const listKey = `${f.regionLabel}|${f.category}|${sort}`;
  const [seenListKey, setSeenListKey] = useState(listKey);
  if (seenListKey !== listKey) {
    setSeenListKey(listKey);
    setVisible(PAGE);
  }

  const effectiveSort: Sort = sort === "distance" && !f.userPos ? "hot" : sort;
  const withDistance = picked?.items.map((p) => ({ ...p, distance: f.userPos ? distanceMeters(f.userPos, p) : undefined }));
  // 급상승 순: 기간 집계 매장(점수 순) 먼저, 보강 매장은 그 뒤 최신순 — 다른 정렬은 함께 섞는다
  const byHot = (a: HotItem, b: HotItem) =>
    Number(a.supplemented) - Number(b.supplemented) || b.score - a.score || b.latestAt.localeCompare(a.latestAt);
  const sorted = withDistance
    ? [...withDistance].sort((a, b) => {
        switch (effectiveSort) {
          case "bookmarks":
            // 찜 수 → 동점이면 공식 별점 높은 순
            return b.bookmarkTotal - a.bookmarkTotal || compareRating(a, b) || byHot(a, b);
          case "reviews":
            return b.periodReviews - a.periodReviews || b.review_count - a.review_count || byHot(a, b);
          case "recent":
            return b.latestAt.localeCompare(a.latestAt);
          case "rating":
            return compareRating(a, b) || byHot(a, b);
          case "distance":
            return (a.distance ?? 0) - (b.distance ?? 0);
          default:
            return byHot(a, b);
        }
      })
    : null;
  const top = sorted?.slice(0, 3) ?? [];
  // 4위 ~ 지금 펼친 데까지 (처음 10위)
  const rest = sorted?.slice(3, visible) ?? [];
  const remaining = sorted ? Math.max(0, sorted.length - visible) : 0;
  const periodWord = picked?.days === 14 ? "최근 2주" : "최근 30일";
  const subtitle = picked ? picked.label : "최근 14일 기준";
  const loading = data === null || (f.regionPending && !f.regionBlocked);

  return (
    <div className="min-h-full bg-white pb-10">
      {/* backdrop-blur 를 쓰지 않는다 — 안에서 여는 지역 · 동네 시트(fixed)가 이 상자 안에 갇힌다 */}
      <div className="sticky top-0 z-30 border-b border-gray-100 bg-white pb-2">
        <RankingHeader title="요즘 핫" subtitle={subtitle} />
        <RankingFilterBar f={f} sorts={SORTS} sort={sort} onSort={chooseSort} />
      </div>

      {data === "error" ? (
        <p className="px-6 py-16 text-center text-sm text-gray-400">요즘 핫 매장을 불러오지 못했어요.</p>
      ) : f.regionBlocked ? (
        <LocationNeeded f={f} />
      ) : loading || !sorted ? (
        <div className="space-y-4 px-5 pt-5" aria-hidden>
          {Array.from({ length: 4 }, (_, i) => (
            <div key={i} className="flex items-center gap-3">
              <div className="h-16 w-16 animate-pulse rounded-xl bg-gray-100" />
              <div className="flex-1 space-y-2">
                <div className="h-4 w-36 animate-pulse rounded bg-gray-100" />
                <div className="h-3 w-52 animate-pulse rounded bg-gray-100" />
              </div>
            </div>
          ))}
        </div>
      ) : sorted.length === 0 ? (
        <div className="px-8 py-16 text-center">
          <p className="text-[16px] font-bold text-gray-900">이 조건엔 아직 뜨는 매장이 없어요</p>
          <p className="mt-2 text-[13px] leading-relaxed text-gray-500">
            {f.regionLabel}
            {f.category !== "전체" && ` · ${f.category}`} 기록이 쌓이면 여기에 올라와요.
          </p>
          <Link
            href="/write"
            className="mt-5 inline-flex h-11 items-center gap-1.5 rounded-full bg-orange-500 px-5 text-[14px] font-semibold text-white active:bg-orange-600"
          >
            <PenLine size={16} /> 기록 남기기
          </Link>
        </div>
      ) : (
        <>
          {/* TOP 3 하이라이트 */}
          <ol className="px-5 pt-4" aria-label="요즘 핫 TOP 3">
            {top.map((p, i) => (
              <li key={p.id} className={i > 0 ? "border-t border-gray-100" : ""}>
                <Link href={`/places/${p.id}`} className="flex gap-3.5 py-4 active:opacity-80">
                  <span className="w-9 shrink-0 pt-1 text-[28px] font-black leading-none tracking-tight text-orange-500 tabular-nums">
                    {String(i + 1).padStart(2, "0")}
                  </span>
                  {p.photo ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={p.photo} alt="" loading="lazy" className="h-[76px] w-[76px] shrink-0 rounded-2xl bg-gray-100 object-cover" />
                  ) : (
                    <span className="flex h-[76px] w-[76px] shrink-0 items-center justify-center rounded-2xl bg-orange-50 text-orange-300">
                      <Flame size={28} />
                    </span>
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="flex items-center gap-1.5">
                      <span className="truncate text-[16px] font-bold text-gray-900">{p.name}</span>
                      <RatingBadge stats={p} size="sm" />
                    </p>
                    <p className="mt-0.5 truncate text-[12px] text-gray-400">
                      {effectiveSort === "distance" && p.distance !== undefined && (
                        <b className="font-semibold text-gray-700">{formatDistance(p.distance)} · </b>
                      )}
                      {categoryLabel(p.category)}
                      {shortAddress(p) && ` · ${shortAddress(p)}`}
                      <BookmarkCount n={p.bookmarkTotal} strong={effectiveSort === "bookmarks"} />
                    </p>
                    <HotTags p={p} periodWord={periodWord} />
                    {p.latestComment && (
                      <ExpandableText maxLines={1} wrapperClassName="mt-1.5" className="text-[13px] text-gray-600">
                        “{p.latestComment}” <span className="text-[11px] text-gray-400">· {agoText(p.latestAt)}</span>
                      </ExpandableText>
                    )}
                  </div>
                </Link>
              </li>
            ))}
          </ol>

          {/* 4~10위 (+ 10개 더 보기로 펼친 만큼) */}
          {rest.length > 0 && (
            <section className="mt-2 border-t-8 border-gray-50 px-5 pt-3" aria-label="요즘 핫 랭킹">
              <p className="text-[12px] text-gray-400">
                {sorted.length.toLocaleString("ko-KR")}곳 · {f.regionLabel}
              </p>
              <ul className="mt-1 divide-y divide-gray-100">
                {rest.map((p, i) => (
                  <li key={p.id}>
                    <Link href={`/places/${p.id}`} className="flex items-center gap-3 py-3 active:opacity-80">
                      <span className="w-6 shrink-0 text-center text-[15px] font-bold tabular-nums text-gray-400">{i + 4}</span>
                      {p.photo ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={p.photo} alt="" loading="lazy" className="h-12 w-12 shrink-0 rounded-xl bg-gray-100 object-cover" />
                      ) : (
                        <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-gray-50 text-gray-300">
                          <Flame size={18} />
                        </span>
                      )}
                      <div className="min-w-0 flex-1">
                        <p className="flex items-center gap-1.5">
                          <span className="truncate text-[15px] font-semibold text-gray-900">{p.name}</span>
                          <RatingBadge stats={p} size="sm" />
                        </p>
                        <p className="mt-0.5 truncate text-[12px] text-gray-400">
                          {effectiveSort === "distance" && p.distance !== undefined && (
                            <b className="font-semibold text-gray-700">{formatDistance(p.distance)} · </b>
                          )}
                          {categoryLabel(p.category)}
                          {shortAddress(p) && ` · ${shortAddress(p)}`}
                          <BookmarkCount n={p.bookmarkTotal} strong={effectiveSort === "bookmarks"} />
                          {" · "}
                          <span className="text-orange-500">
                            {p.supplemented ? `최신 기록 ${agoText(p.latestAt)}` : `${periodWord} 기록 +${p.periodReviews}`}
                          </span>
                        </p>
                      </div>
                    </Link>
                  </li>
                ))}
              </ul>
              {remaining > 0 && (
                <button
                  type="button"
                  onClick={() => setVisible((v) => v + PAGE)}
                  className="mt-2 h-11 w-full rounded-xl bg-gray-50 text-[13px] font-semibold text-gray-700 active:bg-gray-100"
                >
                  10개 더 보기 <span className="font-normal text-gray-400">({remaining}곳 남음)</span>
                </button>
              )}
            </section>
          )}
        </>
      )}

      {f.guideOpen && <LocationPermissionGuide onClose={() => f.setGuideOpen(false)} />}
    </div>
  );
}

/** 상승 이유 포인트 태그 */
function HotTags({ p, periodWord }: { p: HotItem; periodWord: string }) {
  const tags = p.supplemented
    ? ["최신 기록"]
    : [
        `${periodWord} 기록 +${p.periodReviews}`,
        p.fiveStars > 0 && `5.0 헌정 ${p.fiveStars}`,
        p.bookmarks > 0 && `최근 찜 +${p.bookmarks}`,
        p.likes > 0 && `좋아요 +${p.likes}`,
      ].filter(Boolean);
  return (
    <ul className="mt-1.5 flex flex-wrap gap-1">
      {tags.map((t) => (
        <li key={String(t)} className="rounded-full bg-orange-50 px-2 py-0.5 text-[11px] font-semibold text-orange-600">
          {t}
        </li>
      ))}
    </ul>
  );
}

/** 찜 개수 (" · 찜 12") — 0 이면 표시 안 함. 찜 많은 순이면 진하게 */
function BookmarkCount({ n, strong }: { n: number; strong: boolean }) {
  if (n <= 0) return null;
  return <span className={strong ? "font-semibold text-gray-800" : ""}>{` · 찜 ${n}`}</span>;
}
