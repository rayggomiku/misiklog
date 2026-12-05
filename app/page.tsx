import HomeHeader from "@/components/home/HomeHeader";
import HomeExplore from "@/components/home/HomeExplore";
import HomePlaceList from "@/components/home/HomePlaceList";

/**
 * 홈 (/). 지도/검색은 /map 으로 이동했다.
 * ① 파스텔 헤더 → ② 흰 시트 + 지역 탭 → ③ 카테고리 → ④ 인기 상권 → ⑤ 매장 리스트
 */
export default function HomePage() {
  return (
    <div className="min-h-full bg-[#FFF7EE]">
      <HomeHeader />
      {/* 파스텔 헤더 위로 겹쳐 올라오는 흰 본문 시트 */}
      <div className="relative -mt-6 rounded-t-3xl bg-white pb-6 pt-1 shadow-[0_-6px_20px_rgba(234,88,12,0.06)]">
        <HomeExplore />
        <HomePlaceList />
      </div>
    </div>
  );
}
