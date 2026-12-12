import { townParams, type MyTown } from "@/lib/myTown";
import { otherParams, type OtherRegion } from "@/lib/otherRegion";

/**
 * 홈 화면 지역 탭: [내 주변] · [전국] · [우리동네] · [다른 지역].
 *  - 내 주변: 내 위치(GPS) 기준 (모르면 서울시청)
 *  - 전국: 내 위치 기준이지만 반경 제한 없이
 *  - 우리동네: 직접 고른 읍·면·동 중심 좌표 + 범위 반경 (lib/myTown.ts — 기기 + 계정에 저장)
 *  - 다른 지역: 여행 · 약속용 임시 지역 (lib/otherRegion.ts — 이 탭 세션에만, 우리동네를 덮어쓰지 않음)
 */
export const NEARBY_TAB = "내 주변";
export const NATION_TAB = "전국";
export const TOWN_TAB = "우리동네";
export const OTHER_TAB = "다른 지역";
export const HOME_TABS = [NEARBY_TAB, NATION_TAB, TOWN_TAB, OTHER_TAB] as const;
export type HomeTab = (typeof HOME_TABS)[number];

/** 옛 주소 값 → 지금 탭 이름 ('우리 동네' 띄어 쓴 링크) */
const LEGACY_TABS: Record<string, HomeTab> = { "우리 동네": TOWN_TAB };

/** 주소의 region 값 → 탭 (모르는 값 · 옛 시·도 탭은 null) */
export function homeTabOf(v: string | null): HomeTab | null {
  if (!v) return null;
  if ((HOME_TABS as readonly string[]).includes(v)) return v as HomeTab;
  return LEGACY_TABS[v] ?? null;
}

/** 카테고리 식당 리스트 화면 주소 (/explore). 우리동네 · 다른 지역이면 그 지역 값을 함께 */
export function exploreHref(
  region: HomeTab,
  mode: "category" | "menu",
  value: string,
  place?: { town?: MyTown | null; other?: OtherRegion | null },
) {
  const params = new URLSearchParams({ region, mode, value });
  const extra =
    region === TOWN_TAB && place?.town
      ? townParams(place.town)
      : region === OTHER_TAB && place?.other
        ? otherParams(place.other)
        : {};
  for (const [k, v] of Object.entries(extra)) params.set(k, v);
  return `/explore?${params}`;
}
