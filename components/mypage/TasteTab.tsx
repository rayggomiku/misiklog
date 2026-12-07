"use client";

import { useMemo, type ReactNode } from "react";
import Link from "next/link";
import { Compass, Repeat, ThumbsUp } from "lucide-react";
import { ratingTitle } from "@/lib/ratingTitles";
import { regionTextOf } from "@/lib/regions";
import { PRICE_RANGES, normalizeMenuName } from "@/lib/placeMenus";
import RatingChart from "@/components/mypage/RatingChart";
import type { MyReview } from "@/components/mypage/MyReviewList";
import { GLOBAL_CATEGORY, categoryLabel } from "@/lib/categories";
import { reviewMenusOf } from "@/lib/reviewMedia";

/** 1위 카테고리별 한 줄 멘트 */
const CATEGORY_COMMENT: Record<string, string> = {
  한식: "밥심으로 사는 정통 한식파",
  고깃집: "불판 앞에서 진심이 되는 고기 마니아",
  "해산물·회": "바다 향을 따라가는 해산물 미식가",
  중식: "웍의 불맛을 사랑하는 중식 마니아",
  일식: "섬세한 한 점을 즐기는 일식 애호가",
  양식: "파스타와 스테이크 앞에서 진심인 양식파",
  카페: "커피 향 따라 다니는 카페 탐험가",
  분식: "떡볶이 앞에서 무장해제되는 분식러",
  술집: "좋은 안주와 한 잔을 아는 술자리 미식가",
  [GLOBAL_CATEGORY]: "국경을 넘나드는 글로벌 미식가",
};

/** Map → 많은 순 [key, count][] */
const ranked = (counts: Map<string, number>) => [...counts.entries()].sort((a, b) => b[1] - a[1]);
const pct = (n: number, total: number) => (total ? Math.round((n / total) * 100) : 0);

/** [입맛 분석] 탭 (왓챠피디아 취향분석 스타일) */
export default function TasteTab({ reviews }: { reviews: MyReview[] }) {
  const a = useMemo(() => analyze(reviews), [reviews]);

  if (reviews.length === 0) {
    return (
      <div className="rounded-2xl bg-gray-50 px-4 py-12 text-center">
        <p className="text-sm font-medium text-gray-600">아직 분석할 기록이 없어요</p>
        <p className="mt-1 text-xs text-gray-400">기록을 남기면 나만의 입맛 분석이 채워져요</p>
      </div>
    );
  }

  const rt = ratingTitle(a.average);

  return (
    <div className="flex flex-col gap-4">
      {/* 평균 별점 위트 칭호 */}
      {rt && (
        <section className="rounded-2xl bg-gradient-to-br from-orange-500 to-amber-400 px-5 py-6 text-white">
          <p className="text-xs font-medium text-white/80">내 평균 별점 {rt.score}점의 칭호</p>
          <p className="mt-2 text-[22px] font-extrabold leading-snug">{rt.title}</p>
        </section>
      )}

      {/* 별점 분포 · 평균 · 개수 · 많이 준 별점 */}
      <RatingChart ratings={a.ratings} />

      {/* 선호 카테고리 */}
      <Card title="선호 음식 카테고리">
        {a.categories.length > 0 && (
          <p className="mt-1 text-sm font-semibold text-orange-600">
            {CATEGORY_COMMENT[a.categories[0][0]] ?? `${a.categories[0][0]} 사랑꾼`}
          </p>
        )}
        <ol className="mt-3 grid grid-cols-3 gap-2">
          {a.categories.slice(0, 3).map(([name, n], i) => (
            <li key={name} className={`rounded-xl px-2 py-3 text-center ${i === 0 ? "bg-orange-50" : "bg-gray-50"}`}>
              <p className={`text-xs font-bold ${i === 0 ? "text-orange-500" : "text-gray-400"}`}>{i + 1}위</p>
              <p className="mt-1 truncate text-base font-bold">{name}</p>
              <p className="text-xs text-gray-500">
                {n}회 · {pct(n, a.total)}%
              </p>
            </li>
          ))}
        </ol>
        {a.categories.length > 3 && (
          <ul className="mt-3 divide-y divide-gray-100">
            {a.categories.slice(3).map(([name, n], i) => (
              <li key={name} className="flex items-center gap-3 py-2 text-sm">
                <span className="w-5 text-xs text-gray-400">{i + 4}</span>
                <span className="flex-1">{name}</span>
                <span className="text-xs text-gray-500">{n}회</span>
              </li>
            ))}
          </ul>
        )}
      </Card>

      {/* 주력 활동 지역 */}
      <Card title="주력 활동 지역">
        {a.regions.length === 0 ? (
          <Empty>주소로 지역을 알 수 있는 기록이 없어요</Empty>
        ) : (
          <ol className="mt-3 flex flex-col gap-2">
            {a.regions.slice(0, 3).map(([label, n], i) => (
              <li key={label} className="flex items-center gap-3">
                <span className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-bold ${i === 0 ? "bg-orange-500 text-white" : "bg-gray-100 text-gray-500"}`}>
                  {i + 1}
                </span>
                <span className="min-w-0 flex-1 truncate text-sm font-medium">{label}</span>
                <Bar value={n} max={a.regions[0][1]} />
                <span className="w-10 shrink-0 text-right text-xs text-gray-500">{n}회</span>
              </li>
            ))}
          </ol>
        )}
      </Card>

      {/* 1인당 식비 성향 */}
      <Card title="나의 1인당 식비 성향">
        {a.priceTotal === 0 ? (
          <Empty>기록할 때 1인당 가격대를 고르면 분석돼요</Empty>
        ) : (
          <>
            <p className="mt-1 text-sm text-gray-600">
              주로 <b className="text-orange-600">{a.priceMode}</b>대에서 먹어요{" "}
              <span className="text-xs text-gray-400">({pct(a.priceCounts.get(a.priceMode!) ?? 0, a.priceTotal)}%)</span>
            </p>
            <ul className="mt-3 flex flex-col gap-1.5">
              {PRICE_RANGES.map((range) => {
                const n = a.priceCounts.get(range) ?? 0;
                return (
                  <li key={range} className="flex items-center gap-3 text-xs">
                    <span className={`w-20 shrink-0 ${range === a.priceMode ? "font-bold text-gray-900" : "text-gray-500"}`}>{range}</span>
                    <Bar value={n} max={a.priceTotal} highlight={range === a.priceMode} />
                    <span className="w-9 shrink-0 text-right text-gray-500">{pct(n, a.priceTotal)}%</span>
                  </li>
                );
              })}
            </ul>
          </>
        )}
      </Card>

      {/* 탐험가 vs 단골러 */}
      <Card title="탐험가 vs 단골러">
        <div className="mt-3 flex items-center gap-3">
          {a.revisitRate >= 40 ? (
            <Repeat size={28} className="shrink-0 text-orange-500" />
          ) : (
            <Compass size={28} className="shrink-0 text-orange-500" />
          )}
          <div className="min-w-0 flex-1">
            <p className="text-base font-bold">
              {a.revisitRate >= 40 ? "의리 있는 단골러" : a.revisitRate <= 15 ? "새로운 곳을 찾는 탐험가" : "탐험과 단골 사이 균형파"}
            </p>
            <p className="text-xs text-gray-500">
              방문한 {a.placeCount}곳 중 {a.revisitPlaces}곳을 다시 찾았어요 (재방문 {a.revisitRate}%)
            </p>
          </div>
        </div>
        <div className="mt-3 flex h-2.5 overflow-hidden rounded-full bg-sky-100" aria-hidden>
          <div className="bg-orange-400" style={{ width: `${a.revisitRate}%` }} />
        </div>
        <div className="mt-1 flex justify-between text-[11px] text-gray-400">
          <span>단골 {a.revisitRate}%</span>
          <span>탐험 {100 - a.revisitRate}%</span>
        </div>
        {a.topPlace && a.topPlace.count >= 2 && (
          <Link
            href={`/places/${a.topPlace.id}`}
            className="mt-3 flex items-center justify-between rounded-xl bg-gray-50 px-3.5 py-3 active:bg-gray-100"
          >
            <span className="min-w-0">
              <span className="block text-[11px] text-gray-400">최다 방문 1위</span>
              <span className="block truncate text-sm font-semibold">{a.topPlace.name}</span>
            </span>
            <span className="shrink-0 text-sm font-bold text-orange-600">{a.topPlace.count}번</span>
          </Link>
        )}
      </Card>

      {/* 자주 추천한 메뉴 */}
      <Card title="자주 추천한 메뉴">
        {a.menus.length === 0 ? (
          <Empty>기록할 때 추천 메뉴를 남기면 모여요</Empty>
        ) : (
          <ul className="mt-3 flex flex-wrap gap-1.5">
            {a.menus.slice(0, 12).map(({ name, count }, i) => (
              <li
                key={name}
                className={`flex items-center gap-1 rounded-full px-3 py-1.5 text-sm ${
                  i === 0 ? "bg-orange-500 font-semibold text-white" : "bg-orange-50 text-orange-800"
                }`}
              >
                <ThumbsUp size={12} /> {name}
                <span className={`text-xs ${i === 0 ? "text-white/80" : "text-orange-400"}`}>×{count}</span>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}

function analyze(reviews: MyReview[]) {
  const total = reviews.length;
  const ratings = reviews.map((r) => Number(r.rating));
  const average = total ? ratings.reduce((s, n) => s + n, 0) / total : null;

  const categoryCounts = new Map<string, number>();
  const regionCounts = new Map<string, number>();
  const priceCounts = new Map<string, number>();
  const menuCounts = new Map<string, { name: string; count: number }>();
  const placeVisits = new Map<string, { id: string; name: string; count: number }>();

  for (const r of reviews) {
    if (r.place) {
      const label = categoryLabel(r.place.category); // 옛 '기타' → 글로벌·아시안
      categoryCounts.set(label, (categoryCounts.get(label) ?? 0) + 1);
      const region = regionTextOf(r.place);
      if (region?.label) regionCounts.set(region.label, (regionCounts.get(region.label) ?? 0) + 1);
    }
    if (r.price_range) priceCounts.set(r.price_range, (priceCounts.get(r.price_range) ?? 0) + 1);
    // 추천 메뉴 (리뷰당 최대 2개)
    for (const menu of reviewMenusOf(r)) {
      const key = normalizeMenuName(menu);
      const cur = menuCounts.get(key);
      if (cur) cur.count += 1;
      else menuCounts.set(key, { name: menu, count: 1 });
    }
    const pv = placeVisits.get(r.place_id);
    if (pv) pv.count += 1;
    else placeVisits.set(r.place_id, { id: r.place_id, name: r.place?.name ?? "삭제된 식당", count: 1 });
  }

  const priceTotal = [...priceCounts.values()].reduce((s, n) => s + n, 0);
  // 가장 많이 고른 가격대 (동률이면 낮은 구간)
  let priceMode: string | null = null;
  for (const range of PRICE_RANGES) {
    if ((priceCounts.get(range) ?? 0) > (priceMode ? priceCounts.get(priceMode)! : 0)) priceMode = range;
  }

  const visits = [...placeVisits.values()];
  const revisitPlaces = visits.filter((v) => v.count >= 2).length;
  const topPlace = visits.sort((x, y) => y.count - x.count)[0] ?? null;

  return {
    total,
    ratings,
    average,
    categories: ranked(categoryCounts),
    regions: ranked(regionCounts),
    priceCounts,
    priceTotal,
    priceMode,
    placeCount: visits.length,
    revisitPlaces,
    revisitRate: pct(revisitPlaces, visits.length),
    topPlace,
    menus: [...menuCounts.values()].sort((x, y) => y.count - x.count),
  };
}

function Card({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="rounded-2xl border border-gray-200 p-4">
      <h2 className="text-base font-bold">{title}</h2>
      {children}
    </section>
  );
}

function Empty({ children }: { children: ReactNode }) {
  return <p className="mt-3 rounded-xl bg-gray-50 py-5 text-center text-xs text-gray-400">{children}</p>;
}

function Bar({ value, max, highlight = true }: { value: number; max: number; highlight?: boolean }) {
  return (
    <span className="h-2 min-w-0 flex-1 overflow-hidden rounded-full bg-gray-100" aria-hidden>
      <span
        className={`block h-full rounded-full ${highlight ? "bg-orange-400" : "bg-orange-200"}`}
        style={{ width: `${max ? Math.max(4, (value / max) * 100) : 0}%` }}
      />
    </span>
  );
}
