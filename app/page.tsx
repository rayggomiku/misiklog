import HomeHeader from "@/components/home/HomeHeader";
import HomeExplore from "@/components/home/HomeExplore";
import { getHomeSnapshot } from "@/lib/homeData";

/**
 * 홈 (/). 미니멀 상단(가이드 ? · 기록 수 · 검색) → 지역 탭 → [업종별]/[메뉴별] 카테고리.
 * 카테고리를 누르면 전용 식당 리스트(/explore)로 넘어간다. 지도/검색은 /map, /search.
 * 전체 기록 수는 누구에게나 같아서 서버에서 1분 캐시(getHomeSnapshot)로 미리 넣는다.
 */
export default async function HomePage() {
  const { reviewCount } = await getHomeSnapshot();
  return (
    <div className="min-h-full bg-white pb-6">
      <HomeHeader initialReviewCount={reviewCount} />
      <HomeExplore />
    </div>
  );
}
