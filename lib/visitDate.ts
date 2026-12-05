/** reviews.visited_precision: 'day' = 연·월·일 / 'month' = 월까지만 (visited_at 은 그 달 1일) */
export type VisitPrecision = "day" | "month";

/** "2026-12-05" + day → "2026.12.05", month → "2026.12" */
export function formatVisitDate(visitedAt: string, precision: VisitPrecision | null | undefined) {
  const [y, m, d] = visitedAt.slice(0, 10).split("-");
  return precision === "month" ? `${y}.${m}` : `${y}.${m}.${d}`;
}
