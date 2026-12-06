import { preconnect } from "react-dom";
import MapView from "@/components/MapView";

/**
 * 지도/검색 (/map). 홈에서 넘어오는 쿼리: ?focus=search · ?category=일식 · ?lat=&lng=&level= · ?placeId= · ?locate=1
 * (쿼리 처리는 MapView 의 applyUrlParams)
 */
export default function MapPage() {
  // 카카오 지도 SDK(dapi.kakao.com → t1.daumcdn.net) 연결을 미리 열어 지도 첫 표시를 앞당긴다
  preconnect("https://dapi.kakao.com");
  preconnect("https://t1.daumcdn.net");
  return <MapView />;
}
