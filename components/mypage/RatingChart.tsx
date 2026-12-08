"use client";

import type { ReactNode } from "react";

/** 0.5점 단위 10개 구간 (X축 라벨과 막대가 1:1) */
const STEPS = [0.5, 1, 1.5, 2, 2.5, 3, 3.5, 4, 4.5, 5];
/** 막대가 자랄 수 있는 높이(px) — % 대신 픽셀로 계산해 모든 막대가 같은 바닥선에서 시작한다 */
const BAR_AREA = 96;
/** 1건 이상인 막대의 최소 높이(px) */
const MIN_BAR = 4;

/**
 * 입맛 분석: 별점(0.5~5.0) 분포 — 테두리·그림자 없이 은은한 그라데이션 위에 숫자와 얇은 막대.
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

  const barHeight = (count: number) =>
    count === 0 ? 0 : Math.max(MIN_BAR, Math.round((count / maxCount) * BAR_AREA));

  return (
    <section className="rounded-3xl bg-gradient-to-b from-orange-50/70 to-white px-5 pb-5 pt-6">
      <p className="text-xs font-medium tracking-wide text-orange-500">별점 분포</p>
      {children}

      {/* 요약: 평균 · 개수 · 많이 준 별점 — 박스 없이 숫자 위계로 */}
      <dl className="mt-4 grid grid-cols-3">
        <div className="min-w-0">
          <dt className="text-[11px] text-gray-400">평균 별점</dt>
          <dd className="mt-0.5 text-2xl font-extrabold tabular-nums tracking-tight text-gray-900">
            {average === null ? "-" : average.toFixed(2)}
          </dd>
        </div>
        <div className="min-w-0 border-l border-orange-100 pl-4">
          <dt className="text-[11px] text-gray-400">남긴 별점</dt>
          <dd className="mt-0.5 text-2xl font-extrabold tabular-nums tracking-tight text-gray-900">{total}</dd>
        </div>
        <div className="min-w-0 border-l border-orange-100 pl-4">
          <dt className="text-[11px] text-gray-400">많이 준 별점</dt>
          <dd className="mt-0.5 whitespace-nowrap">
            <span className="text-2xl font-extrabold tabular-nums tracking-tight text-orange-500">
              {mode === null ? "-" : mode.toFixed(1)}
            </span>
            {mode !== null && <span className="ml-1 text-[11px] text-gray-400">{maxCount}번</span>}
          </dd>
        </div>
      </dl>

      {total === 0 ? (
        <p className="mt-5 py-6 text-center text-sm text-gray-400">기록을 남기면 별점 분포가 보여요.</p>
      ) : (
        <figure className="mt-6" aria-label="별점 분포">
          {/* 막대: 10칸 격자, 각 칸은 아래 정렬 → 건수 라벨 + 막대가 바닥선에서 위로 자란다 */}
          <div className="grid grid-cols-10 gap-2">
            {STEPS.map((s, i) => (
              <div
                key={s}
                className="flex flex-col items-center justify-end"
                style={{ height: BAR_AREA + 18 }}
                aria-label={`${s.toFixed(1)}점 ${counts[i]}개`}
              >
                {counts[i] > 0 && (
                  <span className={`mb-1 text-[10px] tabular-nums leading-4 ${i === topIndex ? "font-bold text-orange-500" : "text-gray-400"}`}>
                    {counts[i]}
                  </span>
                )}
                <div
                  className={`w-full max-w-[14px] rounded-full ${
                    i === topIndex ? "bg-gradient-to-t from-orange-500 to-amber-300" : "bg-orange-200/70"
                  }`}
                  style={{ height: barHeight(counts[i]) }}
                />
              </div>
            ))}
          </div>
          {/* X축 라벨: 막대와 같은 10칸 격자 */}
          <div className="mt-2 grid grid-cols-10 gap-2">
            {STEPS.map((s) => (
              <span
                key={s}
                className={`text-center text-[10px] tabular-nums leading-none ${Number.isInteger(s) ? "font-medium text-gray-500" : "text-gray-300"}`}
              >
                {s.toFixed(1)}
              </span>
            ))}
          </div>
        </figure>
      )}
    </section>
  );
}
