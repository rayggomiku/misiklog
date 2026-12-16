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

/** 외부 지도 링크에 필요한 칸 (좌표가 비어 있어도 안전하게 처리) */
type MapLinkPlace = Pick<Place, "name" | "road_address" | "address"> & {
  lat: number | null;
  lng: number | null;
};

/** 좌표가 있으면 { lat, lng }, 없거나 잘못됐으면(0,0 포함) null */
function mapLinkCoords({ lat, lng }: MapLinkPlace) {
  return Number.isFinite(lat) && Number.isFinite(lng) && (lat || lng) ? { lat, lng } : null;
}

const mapLinkAddress = (p: MapLinkPlace) => p.road_address?.trim() || p.address?.trim() || "";

/** 핀에 붙일 이름: 상호명 → 주소 → "선택한 위치" */
const mapLinkLabel = (p: MapLinkPlace) => p.name?.trim() || mapLinkAddress(p) || "선택한 위치";

/** 좌표가 없을 때의 검색어: 도로명주소 → 지번주소 → 상호명 */
const mapLinkQuery = (p: MapLinkPlace) => mapLinkAddress(p) || p.name?.trim() || "";

/** 카카오 링크는 쉼표를 구분자로, 빗금을 경로로 읽어 (인코딩해도) 깨지므로 공백으로 바꾼다 */
const kakaoLinkText = (text: string) => encodeURIComponent(text.replace(/[,/\\\s]+/g, " ").trim());

/** 카카오맵: 매장 좌표에 상호명 핀을 찍어 연다 (길찾기는 그 화면에서 바로 가능). 좌표가 없으면 텍스트 검색 */
export function kakaoMapUrl(p: MapLinkPlace) {
  const coords = mapLinkCoords(p);
  if (coords) return `https://map.kakao.com/link/map/${kakaoLinkText(mapLinkLabel(p))},${coords.lat},${coords.lng}`;
  const query = kakaoLinkText(mapLinkQuery(p));
  return query ? `https://map.kakao.com/link/search/${query}` : "https://map.kakao.com";
}

/** 네이버 지도: 매장 좌표에 상호명 핀을 찍어 연다 (PC · 모바일 화면은 네이버가 나눠 준다). 좌표가 없으면 텍스트 검색 */
export function naverMapUrl(p: MapLinkPlace) {
  const coords = mapLinkCoords(p);
  if (coords) {
    return `https://map.naver.com/?lat=${coords.lat}&lng=${coords.lng}&title=${encodeURIComponent(mapLinkLabel(p))}`;
  }
  const query = mapLinkQuery(p);
  return query ? `https://map.naver.com/p/search/${encodeURIComponent(query)}` : "https://map.naver.com";
}

/** 카카오맵 앱: 매장 좌표에 핀 (공식 스킴에 이름 칸이 없어 좌표만). 좌표가 없으면 텍스트 검색, 검색어도 없으면 null */
export function kakaoMapAppUrl(p: MapLinkPlace) {
  const coords = mapLinkCoords(p);
  if (coords) return `kakaomap://look?p=${coords.lat},${coords.lng}`;
  const query = mapLinkQuery(p);
  return query ? `kakaomap://search?q=${encodeURIComponent(query)}` : null;
}

/** 네이버 지도 앱: 매장 좌표에 상호명 핀. appname(필수)은 호출한 웹 주소. 좌표가 없으면 텍스트 검색, 검색어도 없으면 null */
export function naverMapAppUrl(p: MapLinkPlace, appname: string) {
  const app = `appname=${encodeURIComponent(appname)}`;
  const coords = mapLinkCoords(p);
  if (coords) {
    return `nmap://place?lat=${coords.lat}&lng=${coords.lng}&name=${encodeURIComponent(mapLinkLabel(p))}&${app}`;
  }
  const query = mapLinkQuery(p);
  return query ? `nmap://search?query=${encodeURIComponent(query)}&${app}` : null;
}
