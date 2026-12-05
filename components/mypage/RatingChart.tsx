"use client";

const STEPS = [0.5, 1, 1.5, 2, 2.5, 3, 3.5, 4, 4.5, 5];

/** 내 취향 분석: 별점(0.5~5.0) 분포 막대그래프 + 평균 · 가장 많이 준 별점 */
export default function RatingChart({ ratings }: { ratings: number[] }) {
  const counts = STEPS.map((s) => ratings.filter((r) => Number(r) === s).length);
  const max = Math.max(1, ...counts);
  const average = ratings.length ? ratings.reduce((a, b) => a + Number(b), 0) / ratings.length : null;
  // 가장 많이 준 별점 (같으면 높은 점수)
  const topIndex = counts.reduce((best, c, i) => (c > 0 && c >= counts[best] ? i : best), 0);
  const mode = counts[topIndex] > 0 ? STEPS[topIndex] : null;

  return (
    <div className="rounded-2xl border border-gray-200 p-4">
      <h2 className="text-base font-bold">내 취향 분석</h2>
      <dl className="mt-3 grid grid-cols-2 gap-2">
        <div className="rounded-xl bg-orange-50 px-3 py-2.5">
          <dt className="text-xs text-gray-500">내 평균 별점</dt>
          <dd className="mt-0.5 text-xl font-bold text-orange-600">{average === null ? "-" : average.toFixed(2)}</dd>
        </div>
        <div className="rounded-xl bg-orange-50 px-3 py-2.5">
          <dt className="text-xs text-gray-500">가장 많이 준 별점</dt>
          <dd className="mt-0.5 text-xl font-bold text-orange-600">
            {mode === null ? "-" : mode.toFixed(1)}
            {mode !== null && <span className="ml-1 text-xs font-medium text-gray-500">{counts[topIndex]}번</span>}
          </dd>
        </div>
      </dl>

      {ratings.length === 0 ? (
        <p className="mt-4 text-sm text-gray-400">기록을 남기면 별점 분포가 보여요.</p>
      ) : (
        <div className="mt-4 flex h-36 items-end gap-1.5" role="img" aria-label="별점 분포">
          {STEPS.map((s, i) => (
            <div key={s} className="flex h-full flex-1 flex-col items-center justify-end">
              <span className="text-[10px] text-gray-500">{counts[i] > 0 ? counts[i] : ""}</span>
              <div className="mt-0.5 flex w-full flex-1 items-end">
                <div
                  className={`w-full rounded-t-md ${i === topIndex && mode !== null ? "bg-orange-500" : "bg-orange-200"}`}
                  style={{ height: `${(counts[i] / max) * 100}%`, minHeight: counts[i] > 0 ? 4 : 0 }}
                />
              </div>
              <span className="mt-1 text-[10px] text-gray-400">{Number.isInteger(s) ? s : ""}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
