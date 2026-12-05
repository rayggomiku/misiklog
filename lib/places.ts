/** 지도·상세 화면에서 쓰는 places 행 (SCHEMA.md places 테이블) */
export type Place = {
  id: string;
  name: string;
  category: string;
  road_address: string | null;
  address: string | null;
  lat: number;
  lng: number;
};

export const PLACE_COLUMNS = "id, name, category, road_address, address, lat, lng";

export const pickPlace = (row: Place): Place => ({
  id: row.id,
  name: row.name,
  category: row.category,
  road_address: row.road_address,
  address: row.address,
  lat: row.lat,
  lng: row.lng,
});

/** 카카오맵: 해당 좌표로 길찾기 */
export const kakaoMapUrl = (p: Place) =>
  `https://map.kakao.com/link/to/${encodeURIComponent(p.name)},${p.lat},${p.lng}`;

/** 네이버 지도: 상호명 검색 (지도 중심을 매장 좌표에 맞춰 근처 결과가 먼저 나오게) */
export function naverMapUrl(p: Place) {
  // 네이버 지도 URL 의 c 파라미터는 Web 메르카토르(EPSG:3857) 좌표
  const x = (p.lng * 20037508.34) / 180;
  const y = ((Math.log(Math.tan(((90 + p.lat) * Math.PI) / 360)) / (Math.PI / 180)) * 20037508.34) / 180;
  return `https://map.naver.com/p/search/${encodeURIComponent(p.name)}?c=${x.toFixed(2)},${y.toFixed(2)},17,0,0,0,dh`;
}
