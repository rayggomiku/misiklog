/**
 * 홈 화면 지역 퀵 탭(1단계)과 원형 인기 상권 띠(2단계) 데이터.
 * 상권을 누르면 아래 중심 좌표로 /map?lat=&lng=&level= 이동한다.
 */

export type HomeArea = { name: string; lat: number; lng: number; level?: number };
/** center: 카테고리를 누를 때 지도를 옮길 지역 대표 좌표 (없으면 첫 번째 상권) */
export type HomeRegion = { key: string; label: string; areas: HomeArea[]; center?: HomeArea };

/** '내 주변' 탭: 홈 안에서 내 위치(GPS) 기준 주변 식당 리스트 (components/home/HomeNearby.tsx). 홈 첫 화면 기본 탭 */
export const NEARBY_TAB = "내 주변";

const SEOUL_AREAS: HomeArea[] = [
  { name: "성수", lat: 37.5445, lng: 127.056 },
  { name: "을지로", lat: 37.566, lng: 126.991 },
  { name: "연남", lat: 37.562, lng: 126.925 },
  { name: "강남", lat: 37.4979, lng: 127.0276 },
  { name: "홍대", lat: 37.5563, lng: 126.922 },
  { name: "잠실", lat: 37.5133, lng: 127.1001 },
];

export const HOME_REGIONS: HomeRegion[] = [
  { key: "전국", label: "전국", areas: SEOUL_AREAS },
  { key: "서울", label: "서울", areas: SEOUL_AREAS, center: { name: "서울시청", lat: 37.5666, lng: 126.9784 } },
  {
    key: "경기",
    label: "경기",
    areas: [
      { name: "판교", lat: 37.3948, lng: 127.1112 },
      { name: "수원", lat: 37.2836, lng: 127.0151 },
      { name: "분당", lat: 37.3837, lng: 127.1232 },
      { name: "일산", lat: 37.6596, lng: 126.7714 },
    ],
  },
  {
    key: "부산",
    label: "부산",
    center: { name: "서면", lat: 35.1578, lng: 129.06 },
    areas: [
      { name: "해운대", lat: 35.1631, lng: 129.1636 },
      { name: "광안리", lat: 35.1532, lng: 129.1187 },
      { name: "서면", lat: 35.1578, lng: 129.06 },
      { name: "전포", lat: 35.1555, lng: 129.064 },
    ],
  },
  {
    key: "제주",
    label: "제주",
    areas: [
      { name: "제주시", lat: 33.4996, lng: 126.5312 },
      { name: "애월", lat: 33.4633, lng: 126.3317 },
      { name: "서귀포", lat: 33.2541, lng: 126.56 },
      { name: "성산", lat: 33.458, lng: 126.94 },
    ],
  },
  {
    key: "인천",
    label: "인천",
    center: { name: "인천시청", lat: 37.4563, lng: 126.7052 },
    areas: [
      { name: "송도", lat: 37.3925, lng: 126.639 },
      { name: "부평", lat: 37.4895, lng: 126.724 },
      { name: "차이나타운", lat: 37.4757, lng: 126.6178 },
    ],
  },
  {
    key: "대구",
    label: "대구",
    areas: [
      { name: "동성로", lat: 35.869, lng: 128.595 },
      { name: "수성못", lat: 35.8285, lng: 128.617 },
    ],
  },
  {
    key: "대전",
    label: "대전",
    areas: [
      { name: "둔산", lat: 36.351, lng: 127.385 },
      { name: "성심당·은행동", lat: 36.3276, lng: 127.4273 },
    ],
  },
  {
    key: "광주",
    label: "광주",
    areas: [
      { name: "충장로", lat: 35.149, lng: 126.916 },
      { name: "상무", lat: 35.153, lng: 126.853 },
    ],
  },
  {
    key: "강원",
    label: "강원",
    areas: [
      { name: "강릉", lat: 37.772, lng: 128.947 },
      { name: "속초", lat: 38.207, lng: 128.5918 },
      { name: "춘천", lat: 37.8813, lng: 127.7298 },
    ],
  },
];

/** 탭 순서: 내 주변 · 전국 · 서울 · 경기 · 부산 · 제주 · 인천 · 대구 · 대전 · 광주 · 강원 */
export const HOME_TABS = [NEARBY_TAB, ...HOME_REGIONS.map((r) => r.key)];

export const areaHref = (a: HomeArea) => `/map?lat=${a.lat}&lng=${a.lng}&level=${a.level ?? 4}`;

/**
 * 홈 카테고리 아이콘 링크. '전국'이 아닌 지역을 고른 상태면 그 지역 대표 좌표·줌도 함께 넘겨
 * /map 이 현재 위치(GPS) 대신 그 지역으로 이동하게 한다.
 */
export function categoryHref(category: string, region: HomeRegion) {
  const base = `/map?category=${encodeURIComponent(category)}`;
  if (region.key === "전국") return base;
  const c = region.center ?? region.areas[0];
  return `${base}&lat=${c.lat}&lng=${c.lng}&level=${c.level ?? 4}`;
}
