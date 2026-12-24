import HomeHeader from "@/components/home/HomeHeader";
import HomeExplore from "@/components/home/HomeExplore";
import HomeRecentPlaces from "@/components/home/HomeRecentPlaces";
import HomeQuickMenu from "@/components/home/HomeQuickMenu";
import { HomeRegionProvider } from "@/components/home/HomeRegionContext";
import { getHomeSnapshot } from "@/lib/homeData";

/**
 * 홈 (/). 파스텔 주황 상단(가이드 ? · 기록 수 · 검색 · [기록하기]/[빠른 별점]) → 지역 선택 버튼 → [업종별] 카테고리 → 3열 퀵 메뉴 → 요즘 핫한 최근 기록.
 * 카테고리를 누르면 전용 식당 리스트(/explore)로 넘어간다. 지도/검색은 /map, /search.
 * 전체 기록 수 · 최근 기록 매장은 누구에게나 같아서 서버에서 1분 캐시(getHomeSnapshot)로 미리 넣는다.
 * 지역 탭 상태(HomeRegionProvider)는 카테고리(HomeExplore)와 최근 기록 매장(HomeRecentPlaces)이 함께 쓴다 —
 * '우리동네' · '다른 지역' 탭이면 최근 기록 매장도 그 지역 것으로 바뀐다.
 */
export default async function HomePage() {
  const { reviewCount, recent } = await getHomeSnapshot();
  return (
    <div className="min-h-full bg-white pb-6">
      <HomeHeader initialReviewCount={reviewCount} />
      <HomeRegionProvider>
        <HomeExplore />
        <HomeQuickMenu />
        <HomeRecentPlaces recent={recent} />
      </HomeRegionProvider>
    </div>
  );
}
