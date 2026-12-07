"use client";

import type { ReactNode } from "react";

/** 0.5점 단위 10개 구간 (X축 라벨과 막대가 1:1) */
const STEPS = [0.5, 1, 1.5, 2, 2.5, 3, 3.5, 4, 4.5, 5];
/** 막대가 자랄 수 있는 높이(px) — % 대신 픽셀로 계산해 모든 막대가 같은 바닥선에서 시작한다 */
const BAR_AREA = 112;
/** 1건 이상인 막대의 최소 높이(px) */
const MIN_BAR = 6;

/** 내 취향 분석: 별점(0.5~5.0) 분포 막대그래프 + 평균 · 가장 많이 준 별점 */
export default function RatingChart({ ratings, children }: { ratings: number[]; /** 제목 바로 아래 (예: 평균 별점 칭호) */ children?: ReactNode }) {
  // 0.5 단위로 반올림해 구간에 넣는다 (DB 는 numeric(2,1) 이라 보통 정확히 맞지만 안전하게)
  const counts = STEPS.map((s) => ratings.filter((r) => Math.round(Number(r) * 2) / 2 === s).length);
  const maxCount = Math.max(0, ...counts);
  const total = ratings.length;
  const average = total ? ratings.reduce((a, b) => a + Number(b), 0) / total : null;
  // 가장 많이 준 별점 — 동점이면 높은 점수 (뒤에서부터 찾아 같은 값이면 높은 쪽이 남게)
  const topIndex = maxCount > 0 ? counts.lastIndexOf(maxCount) : -1;
  const mode = topIndex >= 0 ? STEPS[topIndex] : null;

  const barHeight = (count: number) =>
    count === 0 ? 0 : Math.max(MIN_BAR, Math.round((count / maxCount) * BAR_AREA));

  return (
    <div className="rounded-2xl border border-gray-200 p-4">
      <div className="flex items-baseline justify-between gap-2">
        <h2 className="text-base font-bold">별점 분포</h2>
      </div>
      {children}

      {/* 요약: 평균 · 개수 · 많이 준 별점 */}
      <div className="mt-3 grid grid-cols-3 gap-2">
        <div className="min-w-0 rounded-xl bg-orange-50 px-2 py-3 text-center">
          <p className="text-[11px] text-gray-500">평균 별점</p>
          <p className="mt-1 text-xl font-bold tabular-nums text-orange-600">{average === null ? "-" : average.toFixed(2)}</p>
        </div>
        <div className="min-w-0 rounded-xl bg-orange-50 px-2 py-3 text-center">
          <p className="text-[11px] text-gray-500">별점 개수</p>
          <p className="mt-1 text-xl font-bold tabular-nums text-orange-600">{total}</p>
        </div>
        <div className="min-w-0 rounded-xl bg-orange-50 px-2 py-3 text-center">
          <p className="text-[11px] text-gray-500">많이 준 별점</p>
          <p className="mt-1 whitespace-nowrap">
            <span className="text-xl font-bold tabular-nums text-orange-600">{mode === null ? "-" : mode.toFixed(1)}</span>
            {mode !== null && <span className="ml-0.5 text-[11px] text-gray-400">{maxCount}번</span>}
          </p>
        </div>
      </div>

      {total === 0 ? (
        <p className="mt-4 rounded-xl bg-gray-50 py-6 text-center text-sm text-gray-400">기록을 남기면 별점 분포가 보여요.</p>
      ) : (
        <figure className="mt-5" aria-label="별점 분포">
          {/* 막대: 10칸 격자, 각 칸은 아래 정렬 → 건수 라벨 + 막대가 바닥선에서 위로 자란다 */}
          <div className="grid grid-cols-10 gap-1.5 border-b border-gray-200">
            {STEPS.map((s, i) => (
              <div
                key={s}
                className="flex flex-col items-center justify-end"
                style={{ height: BAR_AREA + 18 }}
                aria-label={`${s.toFixed(1)}점 ${counts[i]}개`}
              >
                {counts[i] > 0 && (
                  <span className={`mb-0.5 text-[11px] font-semibold tabular-nums leading-4 ${i === topIndex ? "text-orange-600" : "text-gray-500"}`}>
                    {counts[i]}
                  </span>
                )}
                <div
                  className={`w-full max-w-[22px] rounded-t-md ${i === topIndex ? "bg-orange-500" : "bg-orange-200"}`}
                  style={{ height: barHeight(counts[i]) }}
                />
              </div>
            ))}
          </div>
          {/* X축 라벨: 막대와 같은 10칸 격자 */}
          <div className="mt-1.5 grid grid-cols-10 gap-1.5">
            {STEPS.map((s) => (
              <span
                key={s}
                className={`text-center text-[10px] tabular-nums leading-none ${Number.isInteger(s) ? "font-medium text-gray-600" : "text-gray-400"}`}
              >
                {s.toFixed(1)}
              </span>
            ))}
          </div>
        </figure>
      )}
    </div>
  );
}
