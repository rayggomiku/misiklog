import { townParams, type MyTown } from "@/lib/myTown";

/**
 * 홈 화면 지역 탭: [내 주변] · [우리 동네] · [전국] (시·도 탭은 없앴다).
 *  - 내 주변: 내 위치(GPS) 기준 (모르면 서울시청)
 *  - 우리 동네: 직접 고른 읍·면·동 중심 좌표 + 범위 반경 (lib/myTown.ts)
 *  - 전국: 내 위치 기준이지만 반경 제한 없이
 */
export const NEARBY_TAB = "내 주변";
export const TOWN_TAB = "우리 동네";
export const NATION_TAB = "전국";
export const HOME_TABS = [NEARBY_TAB, TOWN_TAB, NATION_TAB] as const;
export type HomeTab = (typeof HOME_TABS)[number];

export const isHomeTab = (v: string | null): v is HomeTab => !!v && (HOME_TABS as readonly string[]).includes(v);

/** 카테고리 식당 리스트 화면 주소 (/explore). 우리 동네면 동 이름 · 중심 좌표 · 범위 단계를 함께 */
export function exploreHref(region: HomeTab, mode: "category" | "menu", value: string, town?: MyTown | null) {
  const params = new URLSearchParams({ region, mode, value });
  if (region === TOWN_TAB && town) for (const [k, v] of Object.entries(townParams(town))) params.set(k, v);
  return `/explore?${params}`;
}
