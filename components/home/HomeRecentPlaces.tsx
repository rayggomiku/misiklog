"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ChevronRight } from "lucide-react";
import RatingBadge from "@/components/RatingBadge";
import ExpandableText from "@/components/ui/ExpandableText";
import { shortAddress } from "@/lib/placeSearch";
import type { HomeSnapshot } from "@/lib/homeData";
import { categoryLabel } from "@/lib/categories";
import { createClient } from "@/lib/supabase/client";
import { fetchHomeStats, fetchRecentPlacesWithin, timeAgo } from "@/lib/homeQueries";
import { distanceMeters } from "@/lib/places";
import { OTHER_TAB, TOWN_TAB, exploreHref } from "@/lib/homeRegions";
import { loadDongs, stepInfo } from "@/lib/myTown";
import { regionMatcher } from "@/lib/otherRegion";
import { useHomeRegion } from "@/components/home/HomeRegionContext";

type Recent = NonNullable<HomeSnapshot["recent"]>;

/** [더 많은 매장 보기]: 최근 기록이 올라온 매장 전체 목록 */
const MORE_HREF = "/explore?mode=recent";

/**
 * 홈 '요즘 핫한 최근 기록' (최대 3곳 + 아래 [더 많은 매장 보기], 제목 옆 [요즘 핫 순위] → /hot).
 *  - 내 주변 · 전국 탭: 서버가 1분 캐시로 넣어 준 전국 목록을 그대로 그린다 (브라우저 조회 없음)
 *  - 우리동네 · 다른 지역 탭: 그 지역 안 매장의 최근 기록으로 바꿔 보여 준다 (브라우저에서 조회, 지역마다 한 번)
 * 한 줄: 상호명 · 별점(공식 / 참고 / 평가 중) / 카테고리 · 동네 · 기록 시점 / 최근 한 줄 평 발췌 + (있으면) 사진 썸네일
 */
export default function HomeRecentPlaces({ recent: nationwide }: { recent: HomeSnapshot["recent"] }) {
  const { tab, town, other } = useHomeRegion();
  // 지역 범위: 우리동네 = 동 중심 반경 / 다른 지역 = 시·도 · 시·군·구(가장 가까운 행정동 기준) · 상권 반경
  const scope =
    tab === TOWN_TAB && town
      ? { key: `t|${town.lat}|${town.lng}|${town.step}`, label: town.dong, center: town, km: stepInfo(town.step).km, other: null }
      : tab === OTHER_TAB && other
        ? { key: `o|${other.kind}|${other.sido}|${other.sigungu}|${other.name}`, label: other.name, center: other, km: other.km, other }
        : null;
  const [regional, setRegional] = useState<{ key: string; recent: Recent | null } | null>(null);

  useEffect(() => {
    if (!scope) return;
    let cancelled = false;
    (async () => {
      const accept = scope.other
        ? regionMatcher(scope.other, scope.other.kind === "area" ? null : await loadDongs())
        : (p: { lat: number; lng: number }) => distanceMeters(scope.center, p) <= scope.km * 1000;
      if (!accept) throw new Error("지역 판정 준비 실패");
      const supabase = createClient();
      const places = await fetchRecentPlacesWithin(supabase, scope.center, scope.km, accept);
      const stats = await fetchHomeStats(
        supabase,
        places.map((p) => p.id),
      );
      const agoById = Object.fromEntries(places.map((p) => [p.id, timeAgo(p.latest.created_at)]));
      if (!cancelled) setRegional({ key: scope.key, recent: { places, stats, agoById } });
    })().catch((e) => {
      console.error("[HomeRecentPlaces] 지역 최근 기록 조회 실패", e);
      if (!cancelled) setRegional({ key: scope.key, recent: null });
    });
    return () => {
      cancelled = true;
    };
    // 지역(scope.key)이 바뀔 때만 다시 조회
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scope?.key]);

  const loading = !!scope && regional?.key !== scope.key;
  // 지역 조회가 실패하면 전국 목록으로
  const recent = scope && !loading ? (regional?.recent ?? nationwide) : nationwide;
  const moreHref = scope ? exploreHref(tab, "category", "전체", { town, other }) : MORE_HREF;
  if (!recent && !loading) return null;

  return (
    <section className="px-5 pt-4" aria-labelledby="home-recent-title">
      {/* '요즘 핫'(예전 홈 상단 탭) + 최근 기록을 한 섹션으로: 제목 오른쪽 [요즘 핫 순위 >] → /hot */}
      <div className="flex h-9 items-center justify-between gap-2">
        <h2 id="home-recent-title" className="flex min-w-0 items-center gap-1.5 text-[17px] font-bold text-gray-900">
          <span className="shrink-0">요즘 핫한 최근 기록</span>
          {scope && <span className="min-w-0 truncate text-[14px] font-semibold text-orange-500">· {scope.label}</span>}
        </h2>
        <Link
          href="/hot"
          className="-mr-2 flex h-9 shrink-0 items-center gap-0.5 rounded-lg px-2 text-[13px] font-semibold text-sub active:bg-gray-50"
        >
          요즘 핫 순위 <ChevronRight size={15} aria-hidden />
        </Link>
      </div>

      {loading || !recent ? (
        <ul className="mt-1 divide-y divide-gray-100" aria-hidden>
          {Array.from({ length: 3 }, (_, i) => (
            <li key={i} className="py-3.5">
              <div className="h-4 w-40 animate-pulse rounded bg-gray-100" />
              <div className="mt-2 h-3 w-56 animate-pulse rounded bg-gray-100" />
            </li>
          ))}
        </ul>
      ) : recent.places.length === 0 ? (
        <p className="mt-3 rounded-2xl bg-gray-50 px-4 py-6 text-center text-sm text-sub">
          {scope ? `${scope.label}에는 아직 올라온 기록이 없어요.` : "아직 올라온 기록이 없어요."}
        </p>
      ) : (
        <ul className="mt-1 divide-y divide-gray-100">
          {recent.places.slice(0, 3).map((p) => {
            const area = shortAddress(p);
            const comment = p.latest.comment?.replace(/\s+/g, " ").trim();
            return (
              <li key={p.id}>
                <Link href={`/places/${p.id}`} className="flex items-center gap-3 py-3.5 active:opacity-70">
                  <div className="min-w-0 flex-1">
                    <p className="flex items-center gap-2">
                      <span className="truncate text-[15px] font-semibold text-gray-900">{p.name}</span>
                      <RatingBadge stats={recent.stats[p.id]} size="sm" />
                    </p>
                    <p className="mt-0.5 truncate text-xs text-sub">
                      {categoryLabel(p.category)}
                      {area && ` · ${area}`}
                      {recent.agoById[p.id] && <span className="text-orange-500"> · {recent.agoById[p.id]} 기록</span>}
                    </p>
                    {comment && (
                      <ExpandableText maxLines={2} wrapperClassName="mt-1" className="text-[13px] text-gray-600">
                        “{comment}”
                      </ExpandableText>
                    )}
                  </div>
                  {p.latest.photo_url && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={p.latest.photo_url}
                      alt=""
                      loading="lazy"
                      className="h-16 w-16 shrink-0 rounded-xl bg-gray-100 object-cover"
                    />
                  )}
                </Link>
              </li>
            );
          })}
        </ul>
      )}
      {/* 최근 기록이 올라온 매장 전체 목록으로 (매장이 3곳 이하여도 항상) — 지역 탭이면 그 지역 매장 리스트로 */}
      <Link
        href={moreHref}
        className="mt-1 flex h-11 w-full items-center justify-center gap-0.5 rounded-xl border border-gray-200 text-[13px] font-medium text-gray-600 active:bg-gray-50"
      >
        더 많은 매장 보기 <ChevronRight size={15} />
      </Link>
    </section>
  );
}
