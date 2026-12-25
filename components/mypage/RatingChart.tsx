"use client";

import type { ReactNode } from "react";

/** 0.5점 단위 10개 구간 */
const STEPS = [0.5, 1, 1.5, 2, 2.5, 3, 3.5, 4, 4.5, 5];
/** 가장 높은 막대(px) · 1건 이상인 막대의 최소 높이(px) */
const BAR_AREA = 140;
const MIN_BAR = 10;

/**
 * 입맛 분석: 별점(0.5~5.0) 분포 — 테두리·그림자 없이 숫자 위계 + 세로 막대(아래에 별점 라벨). 별점마다의 개수는 보여 주지 않고 높이로만.
 * 기간 한정 없이 지금까지의 모든 기록 기준.
 */
export default function RatingChart({ ratings, children }: { ratings: number[]; /** 제목 바로 아래 (예: 평균 별점 칭호) */ children?: ReactNode }) {
  // 0.5 단위로 반올림해 구간에 넣는다 (DB 는 numeric(2,1) 이라 보통 정확히 맞지만 안전하게)
  const counts = STEPS.map((s) => ratings.filter((r) => Math.round(Number(r) * 2) / 2 === s).length);
  const maxCount = Math.max(0, ...counts);
  const total = ratings.length;
  const average = total ? ratings.reduce((a, b) => a + Number(b), 0) / total : null;
  // 가장 많이 준 별점 — 동점이면 높은 점수 (뒤에서부터 찾아 같은 값이면 높은 쪽이 남게)
  const topIndex = maxCount > 0 ? counts.lastIndexOf(maxCount) : -1;
  const mode = topIndex >= 0 ? STEPS[topIndex] : null;

  const barHeight = (count: number) => Math.max(MIN_BAR, Math.round((count / maxCount) * BAR_AREA));

  return (
    <section className="px-6 pb-10 pt-6">
      <h2 className="text-[15px] font-semibold text-neutral-600">별점 분포</h2>
      {children}

      {/* 요약: 평균은 크게, 최다 별점 · 남긴 별점은 오른쪽에 두 줄로 */}
      <dl className="mt-7 flex items-end justify-between gap-6">
        <div>
          <dt className="text-[13px] text-neutral-500">평균 별점</dt>
          <dd className="mt-1.5 text-[48px] font-bold leading-none tracking-[-0.04em] tabular-nums text-neutral-900">
            {average === null ? "-" : average.toFixed(2)}
          </dd>
        </div>
        <div className="w-[150px] text-[13px]">
          <div className="flex items-baseline justify-between border-b border-neutral-200 pb-2">
            <dt className="text-neutral-500">최다 별점</dt>
            <dd className="text-[17px] font-bold tabular-nums text-neutral-900">{mode === null ? "-" : mode.toFixed(1)}</dd>
          </div>
          <div className="flex items-baseline justify-between pt-2">
            <dt className="text-neutral-500">남긴 별점</dt>
            <dd className="tabular-nums text-neutral-500">
              <span className="mr-1 text-[17px] font-bold text-neutral-900">{total}</span>개
            </dd>
          </div>
        </div>
      </dl>

      {total === 0 ? (
        <p className="mt-8 text-sm text-neutral-500">기록을 남기면 별점 분포가 보여요.</p>
      ) : (
        // 0.5 → 5.0: 막대가 같은 바닥선에서 자라고, 바로 아래에 별점 라벨
        <div
          className="mt-9 grid grid-cols-10 gap-x-1.5"
          role="img"
          aria-label={`별점 분포 막대그래프. 가장 많이 준 별점은 ${mode?.toFixed(1)}점`}
        >
          {STEPS.map((s, i) => {
            const top = i === topIndex;
            return (
              <div key={s} className="flex flex-col items-center">
                <div className="flex w-full items-end justify-center" style={{ height: BAR_AREA }}>
                  {counts[i] > 0 ? (
                    <span
                      className={`w-full max-w-[24px] rounded-lg ${
                        top ? "bg-[linear-gradient(180deg,#FF9A57_0%,#FF7A1A_100%)]" : "bg-[var(--taste-bar)]"
                      }`}
                      style={{ height: barHeight(counts[i]) }}
                    />
                  ) : (
                    // 준 적 없는 별점: 바닥에 얇은 회색 자리만
                    <span className="h-1 w-full max-w-[24px] rounded-full bg-neutral-100 dark:bg-[var(--taste-empty)]" />
                  )}
                </div>
                <span className={`mt-2.5 text-[12px] leading-none tabular-nums ${top ? "font-bold text-neutral-900" : "text-neutral-500"}`}>
                  {s.toFixed(1)}
                </span>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
