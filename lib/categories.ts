/** places.category 표준 카테고리 (술집은 supabase/bar_category.sql 로 기타에서 옮겨 옴, 세부 분류 없음) */
export const CATEGORIES = ["한식", "중식", "일식", "양식", "분식", "카페", "술집", "기타"] as const;
export type Category = (typeof CATEGORIES)[number];
