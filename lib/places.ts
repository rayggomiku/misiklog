/** 지도·상세 화면에서 쓰는 places 행 (SCHEMA.md places 테이블) */
export type Place = {
  id: string;
  name: string;
  category: string;
  road_address: string | null;
  address: string | null;
  lat: number;
  lng: number;
  /** 매장 대표 사진 (직접 등록 시 첨부, 없으면 null) */
  image_url: string | null;
};

export const PLACE_COLUMNS = "id, name, category, road_address, address, lat, lng, image_url";

export const pickPlace = (row: Place): Place => ({
  id: row.id,
  name: row.name,
  category: row.category,
  road_address: row.road_address,
  address: row.address,
  lat: row.lat,
  lng: row.lng,
  image_url: row.image_url ?? null,
});

/** 두 좌표 사이 거리(m) */
export function distanceMeters(a: { lat: number; lng: number }, b: { lat: number; lng: number }) {
  const R = 6371000;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

/** 120m / 1.4km / 12km */
export function formatDistance(m: number) {
  if (m < 1000) return `${Math.max(10, Math.round(m / 10) * 10)}m`;
  if (m < 10_000) return `${(m / 1000).toFixed(1)}km`;
  return `${Math.round(m / 1000)}km`;
}

/** 카카오맵: 해당 좌표로 길찾기 */
export const kakaoMapUrl = (p: Place) =>
  `https://map.kakao.com/link/to/${encodeURIComponent(p.name)},${p.lat},${p.lng}`;

/** 네이버 지도 검색어: 도로명주소 → 지번주소 → 상호명 순 (모두 없으면 null) */
export function naverMapQuery(p: Pick<Place, "name" | "road_address" | "address">) {
  return p.road_address?.trim() || p.address?.trim() || p.name?.trim() || null;
}

/** 네이버 지도: 주소 기준 검색 (지도 중심은 매장 좌표). 검색어가 없으면 좌표 위치만 연다 */
export function naverMapUrl(p: Place) {
  // 네이버 지도 URL 의 c 파라미터는 Web 메르카토르(EPSG:3857) 좌표
  const center =
    Number.isFinite(p.lat) && Number.isFinite(p.lng)
      ? (() => {
          const x = (p.lng * 20037508.34) / 180;
          const y = ((Math.log(Math.tan(((90 + p.lat) * Math.PI) / 360)) / (Math.PI / 180)) * 20037508.34) / 180;
          return `?c=${x.toFixed(2)},${y.toFixed(2)},17,0,0,0,dh`;
        })()
      : "";
  const query = naverMapQuery(p);
  return query
    ? `https://map.naver.com/p/search/${encodeURIComponent(query)}${center}`
    : `https://map.naver.com/p${center}`;
}
