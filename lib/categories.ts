/** places.category 에 들어가는 7개 표준 카테고리 (scripts/import-places.mjs 와 동일) */
export const CATEGORIES = ["한식", "중식", "일식", "양식", "카페", "분식", "기타"] as const;
export type Category = (typeof CATEGORIES)[number];
