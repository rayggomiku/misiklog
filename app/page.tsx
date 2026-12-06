import HomeHeader from "@/components/home/HomeHeader";
import HomeExplore from "@/components/home/HomeExplore";
import HomePlaceList from "@/components/home/HomePlaceList";
import { getHomeSnapshot } from "@/lib/homeData";

/**
 * 홈 (/). 지도/검색은 /map 으로 이동했다.
 * ① 미니멀 상단(가이드 ? · 기록 수 한 줄 · 검색) → ② 지역 탭 → ③ [업종별]/[메뉴별] → ④ 매장 세로 리스트 → ⑤ 최근 기록·찜한 매장
 *
 * 전체 기록 수 · 최근 기록 매장은 누구에게나 같아서 서버에서 1분 캐시(getHomeSnapshot)로 미리 넣는다.
 */
export default async function HomePage() {
  const { reviewCount, recent } = await getHomeSnapshot();
  return (
    <div className="min-h-full bg-white pb-6">
      <HomeHeader initialReviewCount={reviewCount} />
      <HomeExplore />
      <HomePlaceList initialRecent={recent} />
    </div>
  );
}
