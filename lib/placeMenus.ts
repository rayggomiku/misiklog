import type { SupabaseClient } from "@supabase/supabase-js";
import { reviewMenusOf, type ReviewMenuFields } from "@/lib/reviewMedia";

/** 1인당 가격대 (reviews.price_range 에 이 문자열 그대로 저장) */
export const PRICE_RANGES = ["1만원 미만", "1~1.5만원", "1.5~2만원", "2~3만원", "3~5만원", "5만원 이상"] as const;
export type PriceRange = (typeof PRICE_RANGES)[number];

export const MENU_NAME_MAX = 30;
export const MENU_NOTE_MAX = 50;
/** 리뷰 한 줄 평(comment) 최대 글자 수 */
export const REVIEW_COMMENT_MAX = 500;

export type PlaceMenu = {
  id: string;
  place_id: string;
  name: string;
  price: number | null;
  note: string | null;
  created_by: string | null;
  created_at: string;
};

export const MENU_COLUMNS = "id, place_id, name, price, note, created_by, created_at";

/** 중복 판정용 메뉴 이름: 공백 제거 + 소문자 (DB unique index 와 같은 기준) */
export const normalizeMenuName = (name: string) => name.replace(/\s+/g, "").toLowerCase();

/** 12000 → "12,000원", null → "가격 정보 없음" */
export const formatPrice = (price: number | null) =>
  price === null ? "가격 정보 없음" : `${price.toLocaleString("ko-KR")}원`;

/**
 * DB 에 아직 새 테이블/컬럼이 없을 때(= menus.sql 실행 전) 나는 에러인지.
 * 이 경우 기존 화면은 예전처럼 동작하게 한다.
 * 42703: 없는 컬럼 / PGRST205: 없는 테이블
 */
export const isMissingSchema = (error: { code?: string } | null) =>
  !!error && (error.code === "42703" || error.code === "PGRST205");

/** 매장 메뉴 목록 (테이블이 아직 없으면 빈 목록) */
export async function fetchPlaceMenus(supabase: SupabaseClient, placeId: string): Promise<PlaceMenu[]> {
  const { data, error } = await supabase
    .from("place_menus")
    .select(MENU_COLUMNS)
    .eq("place_id", placeId)
    .order("created_at", { ascending: false })
    .limit(200)
    .overrideTypes<PlaceMenu[], { merge: false }>();
  if (error) {
    if (!isMissingSchema(error)) console.error("[placeMenus] place_menus 조회 실패", error);
    return [];
  }
  return data ?? [];
}

/** 추천 많은 순 → 최신순 */
export function sortMenus(menus: PlaceMenu[], recommendCounts: Map<string, number>) {
  const count = (m: PlaceMenu) => recommendCounts.get(normalizeMenuName(m.name)) ?? 0;
  return [...menus].sort((a, b) => count(b) - count(a) || b.created_at.localeCompare(a.created_at));
}

/** 리뷰들의 추천 메뉴(recommended_menu · recommended_menu_2)를 이름 기준(공백·대소문자 무시)으로 센다 */
export function countRecommendations(rows: ReviewMenuFields[]) {
  const counts = new Map<string, number>();
  for (const r of rows) {
    // 한 리뷰에서 같은 메뉴는 한 번만
    const keys = new Set(reviewMenusOf(r).map(normalizeMenuName).filter(Boolean));
    keys.forEach((key) => counts.set(key, (counts.get(key) ?? 0) + 1));
  }
  return counts;
}

/** 가장 많이 고른 1인당 가격대 (동률이면 낮은 구간) */
export function mostCommonPriceRange(rows: { price_range?: string | null }[]): PriceRange | null {
  const counts = new Map<string, number>();
  for (const r of rows) if (r.price_range) counts.set(r.price_range, (counts.get(r.price_range) ?? 0) + 1);
  let best: PriceRange | null = null;
  for (const range of PRICE_RANGES) {
    if ((counts.get(range) ?? 0) > (best ? counts.get(best)! : 0)) best = range;
  }
  return best;
}
