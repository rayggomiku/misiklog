import MapView from "@/components/MapView";

/**
 * 지도/검색 (/map). 홈에서 넘어오는 쿼리: ?focus=search · ?category=일식 · ?lat=&lng=&level= · ?placeId= · ?locate=1
 * (쿼리 처리는 MapView 의 applyUrlParams)
 */
export default function MapPage() {
  return <MapView />;
}
