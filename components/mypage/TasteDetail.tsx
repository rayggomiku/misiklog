"use client";

import { useEffect, useRef, type ReactNode } from "react";
import Link from "next/link";
import { ArrowLeft, Compass, Repeat, ThumbsUp } from "lucide-react";
import { PRICE_RANGES } from "@/lib/placeMenus";
import { GLOBAL_CATEGORY } from "@/lib/categories";
import { pct, type TasteAnalysis } from "@/lib/tasteAnalysis";

/** 1위 카테고리별 한 줄 멘트 */
const CATEGORY_COMMENT: Record<string, string> = {
  한식: "밥심으로 사는 정통 한식파",
  고깃집: "불판 앞에서 진심이 되는 고기 마니아",
  "해산물·회": "바다 향을 따라가는 해산물 미식가",
  중식: "웍의 불맛을 사랑하는 중식 마니아",
  일식: "섬세한 한 점을 즐기는 일식 애호가",
  양식: "파스타와 스테이크 앞에서 진심인 양식파",
  치킨: "1인 1닭을 실천하는 치킨 마니아",
  햄버거: "번과 패티의 조화를 아는 버거 러버",
  피자: "치즈 늘어나는 한 조각에 행복한 피자파",
  카페: "커피 향 따라 다니는 카페 탐험가",
  분식: "떡볶이 앞에서 무장해제되는 분식러",
  술집: "좋은 안주와 한 잔을 아는 술자리 미식가",
  [GLOBAL_CATEGORY]: "국경을 넘나드는 글로벌 미식가",
};

/**
 * '내 분석 더보기' 전체 화면 (마이페이지 위에 덮는 뷰, 430px 프레임 안).
 * 휴대폰 뒤로가기로도 닫히도록 열 때 기록을 하나 쌓고, 닫을 때 되돌린다.
 */
export default function TasteDetail({ a, onClose }: { a: TasteAnalysis; onClose: () => void }) {
  const closedByBack = useRef(false);
  // 열릴 때 한 번만 기록을 쌓도록 최신 onClose 는 ref 로
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    window.history.pushState({ tasteDetail: true }, "", window.location.href);
    const onPop = () => {
      closedByBack.current = true;
      onCloseRef.current();
    };
    window.addEventListener("popstate", onPop);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("popstate", onPop);
      document.body.style.overflow = prevOverflow;
    };
  }, []);

  // [←] 버튼: 쌓아 둔 기록을 되돌리면 popstate 로 닫힌다
  const close = () => {
    if (!closedByBack.current) window.history.back();
  };

  return (
    <div className="fixed inset-0 z-[60] mx-auto flex max-w-[430px] flex-col bg-white" role="dialog" aria-modal aria-label="내 분석 더보기">
      <header className="flex h-14 shrink-0 items-center gap-1 border-b border-gray-100 px-2">
        <button type="button" onClick={close} aria-label="뒤로" className="flex h-11 w-11 items-center justify-center rounded-full active:bg-gray-100">
          <ArrowLeft size={22} />
        </button>
        <h1 className="text-base font-bold">내 분석 더보기</h1>
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto px-5 pb-[calc(2rem+env(safe-area-inset-bottom))] pt-4">
        <div className="flex flex-col gap-4">
          <HighRatioCard a={a} />
          <CategorySpreadCard a={a} />
          <CategoryCard a={a} />
          <RegionCard a={a} />
          <PriceCard a={a} />
          <ExplorerCard a={a} />
          <MenuCard a={a} />
          <TmiCard a={a} />
        </div>
      </div>
    </div>
  );
}

/* ── 카드들 ─────────────────────────────────────────────────── */

function HighRatioCard({ a }: { a: TasteAnalysis }) {
  const comment =
    a.highRatio >= 60 ? "마음에 들면 아낌없이 주는 편이에요" : a.highRatio >= 30 ? "좋은 곳은 확실히 알아봐요" : "4점은 정말 특별한 곳에만 줘요";
  return (
    <Card title="4.0점 이상 비율">
      <div className="mt-2 flex items-end gap-2">
        <p className="text-3xl font-extrabold tabular-nums text-orange-600">{a.highRatio}%</p>
        <p className="pb-1 text-xs text-gray-500">
          {a.total}개 중 {Math.round((a.highRatio * a.total) / 100)}개
        </p>
      </div>
      <div className="mt-2 flex">
        <Bar value={a.highRatio} max={100} />
      </div>
      <p className="mt-2 text-sm text-gray-600">{comment}</p>
    </Card>
  );
}

function CategorySpreadCard({ a }: { a: TasteAnalysis }) {
  return (
    <Card title="카테고리별 별점 편차">
      <p className="mt-1 text-xs text-gray-400">내 평균 별점({(a.average ?? 0).toFixed(2)})과 비교 · 2곳 이상 기록한 카테고리</p>
      {a.categoryStats.length === 0 ? (
        <Empty>같은 카테고리를 2번 이상 기록하면 비교해 드려요</Empty>
      ) : (
        <ul className="mt-3 divide-y divide-gray-100">
          {a.categoryStats.map((c) => {
            const up = c.diff >= 0.05;
            const down = c.diff <= -0.05;
            return (
              <li key={c.name} className="flex items-center gap-3 py-2.5">
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-semibold">{c.name}</span>
                  <span className="block text-[11px] text-gray-400">
                    {c.count}회 · 편차 ±{c.spread.toFixed(2)}
                  </span>
                </span>
                <span className="text-sm font-bold tabular-nums">{c.average.toFixed(2)}</span>
                <span
                  className={`w-14 shrink-0 rounded-full py-0.5 text-center text-xs font-semibold tabular-nums ${
                    up ? "bg-orange-50 text-orange-600" : down ? "bg-sky-50 text-sky-600" : "bg-gray-100 text-gray-500"
                  }`}
                >
                  {up ? "+" : ""}
                  {c.diff.toFixed(2)}
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}

function CategoryCard({ a }: { a: TasteAnalysis }) {
  return (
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
  );
}

function RegionCard({ a }: { a: TasteAnalysis }) {
  return (
    <Card title="주력 활동 지역">
      {a.regions.length === 0 ? (
        <Empty>주소로 지역을 알 수 있는 기록이 없어요</Empty>
      ) : (
        <ol className="mt-3 flex flex-col gap-2">
          {a.regions.slice(0, 3).map(([label, n], i) => (
            <li key={label} className="flex items-center gap-3">
              <span
                className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-bold ${
                  i === 0 ? "bg-orange-500 text-white" : "bg-gray-100 text-gray-500"
                }`}
              >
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
  );
}

function PriceCard({ a }: { a: TasteAnalysis }) {
  return (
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
  );
}

function ExplorerCard({ a }: { a: TasteAnalysis }) {
  return (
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
  );
}

function MenuCard({ a }: { a: TasteAnalysis }) {
  return (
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
  );
}

/** 입맛 TMI: 숫자로 보는 소소한 사실들 */
function TmiCard({ a }: { a: TasteAnalysis }) {
  const best = a.categoryStats[0];
  const strict = a.categoryStats.length > 1 ? a.categoryStats[a.categoryStats.length - 1] : null;
  const facts: string[] = [];
  if (a.topWeekday) facts.push(`가장 많이 기록한 요일은 ${a.topWeekday.label}이에요 (${a.topWeekday.count}번)`);
  if (a.topMonth) facts.push(`${a.topMonth.label}에 가장 많이 먹으러 다녔어요 (${a.topMonth.count}번)`);
  if (best) facts.push(`가장 후하게 주는 카테고리는 ${best.name} (평균 ${best.average.toFixed(2)}점)`);
  if (strict) facts.push(`가장 깐깐해지는 카테고리는 ${strict.name} (평균 ${strict.average.toFixed(2)}점)`);
  if (a.photoTotal > 0) facts.push(`리뷰에 남긴 사진은 모두 ${a.photoTotal}장이에요`);
  if (a.commentCount > 0) facts.push(`한 줄 평은 평균 ${a.averageCommentLength}자로 남겨요`);
  if (a.contrib.menus + a.contrib.menuPhotos > 0)
    facts.push(`메뉴 ${a.contrib.menus}개 · 메뉴판 사진 ${a.contrib.menuPhotos}장을 직접 제보했어요`);
  if (a.topPlace && a.topPlace.count >= 2) facts.push(`${a.topPlace.name}에는 ${a.topPlace.count}번이나 갔어요`);

  return (
    <Card title="입맛 TMI">
      {facts.length === 0 ? (
        <Empty>기록이 더 쌓이면 재미있는 사실이 보여요</Empty>
      ) : (
        <ul className="mt-3 flex flex-col gap-2">
          {facts.map((f) => (
            <li key={f} className="flex gap-2 rounded-xl bg-gray-50 px-3.5 py-2.5 text-sm text-gray-700">
              <span className="text-orange-500">•</span>
              <span className="min-w-0">{f}</span>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

/* ── 공용 조각 ─────────────────────────────────────────────── */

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
