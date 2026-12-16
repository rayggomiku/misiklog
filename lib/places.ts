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

/** 외부 지도 · 영업시간 검색어에 필요한 칸 */
type SearchablePlace = Pick<Place, "name" | "road_address" | "address">;

/**
 * 주소에서 동네 키워드 뽑기: 구(없으면 시·군) + 동·읍·면 (예: "서울 성동구 성수동2가 273" → "성동구 성수동2가").
 * 구·시·군은 도로명 주소를 먼저, 동은 지번 주소를 먼저 본다 (도로명 주소에는 보통 동이 없다). 그래도 없으면 주소 앞 두 단어.
 */
export function placeRegionKeyword(place: Pick<Place, "address" | "road_address">) {
  const tokens = (s: string | null) => (s ?? "").trim().split(/\s+/).filter(Boolean);
  const district = (t: string[]) => t.find((w) => /(구|군)$/.test(w)) ?? t.find((w) => /시$/.test(w) && !/(특별|광역|특별자치)시$/.test(w));
  const town = (t: string[]) => t.find((w) => /(동|동\d+가|가|읍|면)$/.test(w) && !/^\d/.test(w));
  const jibun = tokens(place.address);
  const road = tokens(place.road_address);
  const keyword = [district(road) ?? district(jibun), town(jibun) ?? town(road)].filter(Boolean).join(" ");
  return keyword || (road.length ? road : jibun).slice(0, 2).join(" ");
}

/** 상호명에서 회사 표시(㈜ · (주) · 주식회사 · 유한회사 등)를 떼고 띄어쓰기 정리. 남는 게 없으면 원래 이름 */
export function stripCompanyMark(name: string) {
  const tidy = (s: string) => s.replace(/\s+/g, " ").trim();
  return tidy(name.replace(/㈜|㈕|[(（]\s*[주유]\s*[)）]|(?:주식|유한|합자|합명)회사|(?:사단|재단)법인/g, " ")) || tidy(name);
}

/** 외부 지도 검색어: "{상호명} {구} {동}" — 주소가 없으면 상호명만, 상호명이 없으면 주소 */
export function mapSearchQuery(p: SearchablePlace) {
  const name = stripCompanyMark(p.name ?? "");
  if (!name) return p.road_address?.trim() || p.address?.trim() || "";
  return [name, placeRegionKeyword(p)].filter(Boolean).join(" ");
}

/** 카카오맵 웹: 등록된 매장 검색. 빗금은 (인코딩해도) 경로로 읽혀 링크가 깨지므로 쉼표와 함께 공백으로 바꾼다 */
export function kakaoMapUrl(p: SearchablePlace) {
  const query = mapSearchQuery(p).replace(/[,/\\\s]+/g, " ").trim();
  return query ? `https://map.kakao.com/link/search/${encodeURIComponent(query)}` : "https://map.kakao.com";
}

/** 네이버 지도 웹: 등록된 매장 검색. detailQuery(정식 상호명 + 도로명 주소)가 있으면 그것으로 — 결과가 한 곳이면 상세가 바로 열린다 */
export function naverMapUrl(p: SearchablePlace, detailQuery?: string | null) {
  const query = detailQuery || mapSearchQuery(p);
  return query ? `https://map.naver.com/p/search/${encodeURIComponent(query)}` : "https://map.naver.com";
}

/** 좌표가 실제 위치로 쓸 수 있는 값인지 (비었거나 0,0 이면 false) */
export const hasCoords = (p: { lat?: number | null; lng?: number | null }): p is { lat: number; lng: number } =>
  Number.isFinite(p.lat) && Number.isFinite(p.lng) && !(p.lat === 0 && p.lng === 0);

/** 카카오맵 앱: 등록된 매장 검색 (좌표가 있으면 그 위치 주변에서). 검색어가 없으면 null */
export function kakaoMapAppUrl(p: SearchablePlace & { lat?: number | null; lng?: number | null }) {
  const query = mapSearchQuery(p);
  if (!query) return null;
  return `kakaomap://search?q=${encodeURIComponent(query)}${hasCoords(p) ? `&p=${p.lat},${p.lng}` : ""}`;
}

/** 네이버 지도 앱: 등록된 매장 검색. appname(필수)은 호출한 웹 주소. 검색어가 없으면 null */
export function naverMapAppUrl(p: SearchablePlace, appname: string, detailQuery?: string | null) {
  const query = detailQuery || mapSearchQuery(p);
  return query ? `nmap://search?query=${encodeURIComponent(query)}&appname=${encodeURIComponent(appname)}` : null;
}
