import HomeHeader from "@/components/home/HomeHeader";
import HomeExplore from "@/components/home/HomeExplore";
import HomePlaceList from "@/components/home/HomePlaceList";
import { getHomeSnapshot } from "@/lib/homeData";

/**
 * 홈 (/). 지도/검색은 /map 으로 이동했다.
 * ① 파스텔 헤더 → ② 흰 시트 + 지역 탭 → ③ 카테고리 → ④ 인기 상권 → ⑤ 매장 리스트
 *
 * 전체 기록 수 · 최근 기록 매장은 누구에게나 같아서 서버에서 1분 캐시(getHomeSnapshot)로 미리 넣는다
 * → 첫 화면에 바로 숫자와 목록이 보이고, 브라우저는 로그인 + 북마크가 있을 때만 추가로 조회한다.
 */
export default async function HomePage() {
  const { reviewCount, recent } = await getHomeSnapshot();
  return (
    <div className="min-h-full bg-[#FFF7EE]">
      <HomeHeader initialReviewCount={reviewCount} />
      {/* 파스텔 헤더 위로 겹쳐 올라오는 흰 본문 시트 */}
      <div className="relative -mt-6 rounded-t-3xl bg-white pb-6 pt-1 shadow-[0_-6px_20px_rgba(234,88,12,0.06)]">
        <HomeExplore />
        <HomePlaceList initialRecent={recent} />
      </div>
    </div>
  );
}
