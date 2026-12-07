/**
 * reviews.visited_precision: 'day' = 연·월·일 / 'month' = 월까지만 (visited_at 은 그 달 1일)
 * / 'none' = 날짜 미지정 (빠른 별점, supabase/quick_rating.sql — visited_at 은 저장한 날로 채워 두고 화면에는 안 보임)
 */
export type VisitPrecision = "day" | "month" | "none";

export const NO_VISIT_DATE = "날짜 미지정";

/** "2026-12-05" + day → "2026.12.05", month → "2026.12", none → "날짜 미지정" */
export function formatVisitDate(visitedAt: string, precision: VisitPrecision | null | undefined) {
  if (precision === "none") return NO_VISIT_DATE;
  const [y, m, d] = visitedAt.slice(0, 10).split("-");
  return precision === "month" ? `${y}.${m}` : `${y}.${m}.${d}`;
}

/** "2026.12.05 방문" / 미지정이면 "날짜 미지정" (뒤에 '방문'을 붙이지 않음) */
export function formatVisitLabel(visitedAt: string, precision: VisitPrecision | null | undefined) {
  return precision === "none" ? NO_VISIT_DATE : `${formatVisitDate(visitedAt, precision)} 방문`;
}
