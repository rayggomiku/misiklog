"use client";

import { useMemo, useState } from "react";
import { ChevronDown, ChevronLeft, ChevronRight } from "lucide-react";
import type { MyReview } from "@/components/mypage/MyReviewList";
import { ReviewCard } from "@/components/mypage/MyReviewAll";
import { reviewPhotosOf } from "@/lib/reviewMedia";

const WEEKDAYS = ["일", "월", "화", "수", "목", "금", "토"];
/** 고른 날의 기록은 처음에 3개까지만. [더보기]마다 20개씩 (날짜 미지정은 수백 개일 수 있어 나눠서) */
const PREVIEW = 3;
const MORE_STEP = 20;

const PRESS =
  "transition-transform duration-[160ms] ease-[cubic-bezier(0.23,1,0.32,1)] active:scale-[0.97] motion-reduce:transition-none";

/** 크레파스 색 = 그날의 가장 높은 별점: 살구(4.5 이상) · 노랑(3.5 이상) · 연두(3 이상) · 하늘(3 미만) */
function crayonColor(rating: number) {
  if (rating >= 4.5) return "#FFB08F";
  if (rating >= 3.5) return "#FFDF85";
  if (rating >= 3) return "#B4DFB9";
  return "#BCD3F0";
}

const CRAYON_FILTER = "record-crayon";

/** 크레파스 질감: 선 가장자리를 거칠게 흔들고 종이 결처럼 군데군데 비운다 (달력에 한 번만 넣는다) */
function CrayonTexture() {
  return (
    <svg width="0" height="0" className="absolute" aria-hidden>
      <filter id={CRAYON_FILTER} x="-10%" y="-10%" width="120%" height="120%">
        <feTurbulence type="fractalNoise" baseFrequency="0.42" numOctaves="2" seed="4" result="grain" />
        <feDisplacementMap in="SourceGraphic" in2="grain" scale="3.5" result="edge" />
        <feColorMatrix in="grain" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 4 0 0 -1.15" result="mask" />
        <feComposite in="edge" in2="mask" operator="in" />
      </filter>
    </svg>
  );
}

/** 별점마다 다른 낙서: 별(4.5 이상) · 꽃(3.5 이상) · 동그라미(3 이상) · 물결(3 미만) */
function Doodle({ rating }: { rating: number }) {
  if (rating >= 4.5) {
    return (
      <path
        d="M25 5l6 15 16 1-12 11 4 17-14-9-14 9 4-17L3 21l16-1z"
        fill="currentColor"
        stroke="currentColor"
        strokeWidth={4}
        strokeLinejoin="round"
      />
    );
  }
  if (rating >= 3.5) {
    return (
      <g fill="currentColor">
        <circle cx="25" cy="17" r="10" />
        <circle cx="38" cy="27" r="10" />
        <circle cx="33" cy="42" r="10" />
        <circle cx="17" cy="42" r="10" />
        <circle cx="12" cy="27" r="10" />
        <circle cx="25" cy="31" r="11" />
      </g>
    );
  }
  if (rating >= 3) return <circle cx="25" cy="31" r="20" fill="currentColor" />;
  return (
    <path
      d="M4 25c7-9 10 7 17 0s10 7 17 0 7 1 8 0M4 39c7-9 10 7 17 0s10 7 17 0 7 1 8 0"
      fill="none"
      stroke="currentColor"
      strokeWidth={7}
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  );
}

/** 날짜 뒤의 크레파스 낙서. 날마다 손으로 그린 것처럼 기울기 · 방향이 조금씩 다르다 */
function CrayonDoodle({ day, rating }: { day: number; rating: number }) {
  const turn = `rotate(${[-5, 4, -2, 6, 2][day % 5]})${day % 2 ? " scale(-1 1)" : ""}`;
  return (
    <svg viewBox="0 0 50 62" className="absolute inset-0 h-full w-full" style={{ color: crayonColor(rating) }} aria-hidden>
      <g transform={`translate(25 31) ${turn} translate(-25 -31)`}>
        <g filter={`url(#${CRAYON_FILTER})`}>
          <Doodle rating={rating} />
        </g>
      </g>
    </svg>
  );
}

const pad = (n: number) => String(n).padStart(2, "0");
/** "2026-12" 에서 n달 이동 */
function shiftMonth(month: string, n: number) {
  const [y, m] = month.split("-").map(Number);
  const d = new Date(y, m - 1 + n, 1);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
}

/**
 * [나의 기록] > [리뷰]: 먹은 날 달력. 사진이 있는 날은 칸을 꽉 채운 사진, 없는 날은 별점마다 모양 · 색이 다른 크레파스 낙서. 누르면 그날 기록이 아래에 나온다.
 * 날짜를 정확히 남기지 않은 기록(월까지만 · 날짜 미지정)은 달력 아래 버튼으로 본다.
 */
export default function RecordCalendar({
  reviews,
  likes,
  onEdit,
  onDelete,
}: {
  /** 1개 이상 */
  reviews: MyReview[];
  likes: Map<string, number>;
  onEdit: (r: MyReview) => void;
  onDelete: (r: MyReview) => void;
}) {
  const [thisMonth] = useState(() => {
    const now = new Date();
    return `${now.getFullYear()}-${pad(now.getMonth() + 1)}`;
  });

  const { byDay, byMonth, undated, months } = useMemo(() => {
    const byDay = new Map<string, MyReview[]>();
    const byMonth = new Map<string, MyReview[]>();
    const undated: MyReview[] = [];
    const months = new Set<string>();
    for (const r of reviews) {
      if (r.visited_precision === "none") {
        undated.push(r);
        continue;
      }
      const day = r.visited_at.slice(0, 10);
      const month = day.slice(0, 7);
      months.add(month);
      const [map, key] = r.visited_precision === "month" ? [byMonth, month] : [byDay, day];
      map.set(key, [...(map.get(key) ?? []), r]);
    }
    return { byDay, byMonth, undated, months: [...months].sort() };
  }, [reviews]);

  // 처음에는 가장 최근에 다녀온 달
  const [month, setMonth] = useState(() => months.at(-1) ?? thisMonth);
  /** 고른 날 "YYYY-MM-DD" · "month"(월까지만) · "none"(날짜 미지정). null 이면 그 달의 최근 기록 */
  const [picked, setPicked] = useState<string | null>(null);

  /** 어느 날을 몇 개까지 펼쳤는지 — 다른 날을 고르면 다시 3개부터 */
  const [more, setMore] = useState<{ key: string | null; count: number }>({ key: null, count: PREVIEW });

  const firstMonth = months[0] ?? thisMonth;
  const lastMonth = (months.at(-1) ?? thisMonth) > thisMonth ? months.at(-1)! : thisMonth;

  const [year, monthNo] = month.split("-").map(Number);
  const blanks = new Date(year, monthNo - 1, 1).getDay();
  const dayCount = new Date(year, monthNo, 0).getDate();
  const monthOnly = byMonth.get(month) ?? [];

  const listOf = (key: string) => (key === "none" ? undated : key === "month" ? monthOnly : (byDay.get(key) ?? []));
  const latestDay = [...byDay.keys()].filter((d) => d.startsWith(month)).sort().at(-1);
  // 삭제·수정으로 고른 날이 비면 기본값으로 돌아간다
  const selected =
    picked && listOf(picked).length > 0
      ? picked
      : (latestDay ?? (monthOnly.length > 0 ? "month" : months.length === 0 ? "none" : null));
  const list = selected ? listOf(selected) : [];
  const limit = more.key === selected ? more.count : PREVIEW;
  const shown = list.slice(0, limit);

  function pick(key: string | null) {
    setPicked(key);
    setMore({ key: null, count: PREVIEW });
  }

  function move(n: number) {
    setMonth(shiftMonth(month, n));
    pick(null);
  }

  const heading =
    selected === "none"
      ? "날짜 미지정"
      : selected === "month"
        ? `${monthNo}월 중 (날짜 모름)`
        : selected
          ? `${monthNo}월 ${Number(selected.slice(8))}일 ${WEEKDAYS[new Date(`${selected}T00:00`).getDay()]}요일`
          : null;

  const extras = [
    { key: "month", label: `${monthNo}월, 날짜 모름`, count: monthOnly.length },
    { key: "none", label: "날짜 미지정", count: undated.length },
  ].filter((x) => x.count > 0);

  return (
    <div>
      <div className="flex items-center justify-between">
        <button
          type="button"
          onClick={() => move(-1)}
          disabled={month <= firstMonth}
          aria-label="이전 달"
          className={`-ml-2 flex h-11 w-11 items-center justify-center rounded-full text-neutral-800 disabled:text-neutral-300 ${PRESS}`}
        >
          <ChevronLeft size={22} />
        </button>
        <h2 className="text-[21px] font-bold tracking-tight text-neutral-900" aria-live="polite">
          {year !== Number(thisMonth.slice(0, 4)) && `${year}년 `}
          {monthNo}월
        </h2>
        <button
          type="button"
          onClick={() => move(1)}
          disabled={month >= lastMonth}
          aria-label="다음 달"
          className={`-mr-2 flex h-11 w-11 items-center justify-center rounded-full text-neutral-800 disabled:text-neutral-300 ${PRESS}`}
        >
          <ChevronRight size={22} />
        </button>
      </div>

      <CrayonTexture />
      {/* 사진끼리 빈틈없이 붙도록 칸 사이를 띄우지 않는다 */}
      <div className="-mx-2 mt-1 grid grid-cols-7 text-center">
        {WEEKDAYS.map((w) => (
          <span key={w} className="py-1 text-[13px] text-neutral-500">
            {w}
          </span>
        ))}
        {Array.from({ length: blanks }, (_, i) => (
          <span key={`blank-${i}`} />
        ))}
        {Array.from({ length: dayCount }, (_, i) => {
          const day = `${month}-${pad(i + 1)}`;
          const items = byDay.get(day);
          if (!items) {
            return (
              <span key={day} className="flex h-[60px] items-center justify-center text-base tabular-nums text-neutral-500">
                {i + 1}
              </span>
            );
          }
          // 하루에 여러 곳이면 가장 높은 별점 색
          const best = Math.max(...items.map((r) => Number(r.rating)));
          // 사진이 있으면 날짜 대신 사진 (여러 장이면 별점 높은 기록의 대표 사진)
          const photo = [...items]
            .sort((a, b) => Number(b.rating) - Number(a.rating))
            .flatMap(reviewPhotosOf)[0];
          const on = selected === day;
          return (
            <button
              key={day}
              type="button"
              onClick={() => pick(day)}
              aria-pressed={on}
              aria-label={`${monthNo}월 ${i + 1}일, 기록 ${items.length}개, 별점 ${best.toFixed(1)}`}
              className={`relative flex h-[60px] items-center justify-center text-[17px] font-bold tabular-nums text-neutral-900 ${PRESS} ${
                on ? "z-10 rounded-[3px] ring-2 ring-neutral-900" : ""
              }`}
            >
              <CrayonDoodle day={i + 1} rating={best} />
              <span className="relative">{i + 1}</span>
              {photo && (
                // 날짜 위를 덮는다. 사진을 못 불러오면 숨겨서 날짜 · 크레파스 낙서가 그대로 보인다
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  key={photo}
                  src={photo}
                  alt=""
                  loading="lazy"
                  onError={(e) => (e.currentTarget.hidden = true)}
                  className="absolute inset-0 h-full w-full bg-white object-cover"
                />
              )}
              {/* 사진 오른쪽 위: 그날 등록한 평가 개수 (사진이 없으면 2개부터) */}
              {(photo || items.length > 1) && (
                <span className={`absolute flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-neutral-900/80 px-1 text-[11px] font-bold leading-none text-white ${
                    photo ? "right-1 top-1" : "right-0 top-0"
                  }`}>
                  {items.length}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {extras.length > 0 && (
        <div className="mt-4 flex flex-wrap gap-2">
          {extras.map((x) => (
            <button
              key={x.key}
              type="button"
              onClick={() => pick(x.key)}
              aria-pressed={selected === x.key}
              className={`h-10 rounded-full px-4 text-sm tabular-nums ${PRESS} ${
                selected === x.key ? "bg-neutral-900 font-semibold text-white" : "bg-neutral-100 text-neutral-700"
              }`}
            >
              {x.label} {x.count}
            </button>
          ))}
        </div>
      )}

      <div className="mt-5 border-t border-neutral-200 pt-5">
        {heading ? (
          <>
            <h3 className="text-[15px] font-bold text-neutral-900">{heading}</h3>
            <ul key={selected} className="animate-[fade-in_0.2s_ease-out] divide-y divide-neutral-100">
              {shown.map((r) => (
                <li key={r.id}>
                  <ReviewCard
                    review={r}
                    likeCount={likes.get(r.id) ?? 0}
                    onEdit={() => onEdit(r)}
                    onDelete={() => onDelete(r)}
                  />
                </li>
              ))}
            </ul>
            {list.length > PREVIEW && (
              <button
                type="button"
                onClick={() =>
                  setMore({ key: selected, count: shown.length < list.length ? limit + MORE_STEP : PREVIEW })
                }
                className={`flex h-11 w-full items-center justify-center gap-1 text-sm font-semibold tabular-nums text-neutral-700 ${PRESS}`}
              >
                {shown.length < list.length ? `더보기 ${list.length - shown.length}` : "접기"}
                <ChevronDown size={16} className={shown.length < list.length ? "" : "rotate-180"} aria-hidden />
              </button>
            )}
          </>
        ) : (
          <p className="py-4 text-center text-sm text-neutral-500">{monthNo}월에는 남긴 기록이 없어요</p>
        )}
      </div>
    </div>
  );
}
