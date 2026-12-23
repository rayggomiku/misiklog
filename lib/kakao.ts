import type { KakaoPlaceDoc } from "@/lib/externalPlace";

/**
 * 카카오맵 JavaScript SDK 로더 + 이 앱에서 쓰는 최소한의 타입.
 * 키: .env.local 의 NEXT_PUBLIC_KAKAO_MAP_KEY (카카오 개발자 콘솔 > JavaScript 키)
 * 카카오 개발자 콘솔 > 플랫폼 > Web 에 사이트 도메인(예: http://localhost:3000)을 등록해야 지도가 뜬다.
 */

export interface KakaoLatLng {
  getLat(): number;
  getLng(): number;
}
/** 화면 픽셀 좌표 (SDK 버전에 따라 x·y 값 또는 getX()·getY() 로 읽는다) */
export interface KakaoPoint {
  x?: number;
  y?: number;
  getX?(): number;
  getY?(): number;
}
export interface KakaoLatLngBounds {
  extend(latlng: KakaoLatLng): void;
  getSouthWest(): KakaoLatLng;
  getNorthEast(): KakaoLatLng;
}
export interface KakaoMap {
  setCenter(latlng: KakaoLatLng): void;
  panTo(latlng: KakaoLatLng): void;
  setLevel(level: number, options?: { animate?: boolean }): void;
  getLevel(): number;
  getCenter(): KakaoLatLng;
  getBounds(): KakaoLatLngBounds;
  relayout(): void;
  /** 영역이 모두 보이게 이동·확대 (맛플리 지도) */
  setBounds(bounds: KakaoLatLngBounds): void;
  /** 지도 좌표 ↔ 화면 픽셀 변환 (지도 핀 충돌 방지 배치) */
  getProjection(): { pointFromCoords(latlng: KakaoLatLng): KakaoPoint };
}
export interface KakaoCustomOverlay {
  setMap(map: KakaoMap | null): void;
  setZIndex(z: number): void;
}
export interface KakaoMaps {
  load(cb: () => void): void;
  LatLng: new (lat: number, lng: number) => KakaoLatLng;
  LatLngBounds: new () => KakaoLatLngBounds;
  Map: new (
    el: HTMLElement,
    options: {
      center: KakaoLatLng;
      level: number;
      /** false 면 손가락으로 끌어 움직일 수 없음 (상세 페이지 미니 지도) */
      draggable?: boolean;
      scrollwheel?: boolean;
      disableDoubleClickZoom?: boolean;
    },
  ) => KakaoMap;
  CustomOverlay: new (options: {
    position: KakaoLatLng;
    content: HTMLElement | string;
    yAnchor?: number;
    xAnchor?: number;
    zIndex?: number;
    clickable?: boolean;
  }) => KakaoCustomOverlay;
  event: {
    addListener(target: KakaoMap, type: string, handler: () => void): void;
  };
  /** libraries=services 로 불러온 장소 검색 (가게 상세의 '가까운 역' 안내) */
  services?: {
    Places: new () => {
      categorySearch(
        code: string,
        /** x = 경도(lng), y = 위도(lat) 문자열 */
        callback: (data: (KakaoPlaceDoc & { distance: string })[], status: string) => void,
        options: { location: KakaoLatLng; radius?: number; sort?: string; page?: number },
      ): void;
      /** 이름으로 장소 검색 (외부 지도 버튼의 카카오 매장 id 찾기) */
      keywordSearch(
        keyword: string,
        callback: (data: KakaoPlaceDoc[], status: string) => void,
        options: { location: KakaoLatLng; radius?: number; sort?: string },
      ): void;
    };
    /** 좌표 → 행정구역 (장소 직접 등록 시 핀 위치 동네 이름) */
    Geocoder: new () => {
      coord2RegionCode(
        lng: number,
        lat: number,
        /** region_type: "B" 법정동 / "H" 행정동 */
        callback: (
          data: { region_type: string; region_1depth_name: string; region_2depth_name: string; region_3depth_name: string }[],
          status: string,
        ) => void,
      ): void;
      /** 좌표 → 지번·도로명 주소 (장소 직접 등록 시 주소 자동 입력). 도로명이 없는 곳은 road_address 가 null */
      coord2Address(
        lng: number,
        lat: number,
        callback: (
          data: {
            address: KakaoAddressPart | null;
            road_address: KakaoAddressPart | null;
          }[],
          status: string,
        ) => void,
      ): void;
      /** 주소 문자열 → 좌표 (장소 직접 등록 시 붙여넣은 주소로 핀 이동). x = 경도, y = 위도 문자열 */
      addressSearch(
        query: string,
        callback: (
          data: {
            x: string;
            y: string;
            address_name: string;
            address: { address_name: string } | null;
            road_address: { address_name: string } | null;
          }[],
          status: string,
        ) => void,
      ): void;
    };
    Status: { OK: string };
    SortBy: { DISTANCE: string };
  };
}

/** coord2Address 결과의 주소 한 줄. address_name 예: "서울 성동구 성수동2가 333-1" (시·도 · 시·군·구 포함) */
export interface KakaoAddressPart {
  address_name: string;
  region_1depth_name: string;
  region_2depth_name: string;
  region_3depth_name: string;
}

/** 좌표로 찾은 주소. 못 찾은 칸은 null */
export type CoordAddress = { address: string | null; roadAddress: string | null };

/**
 * 좌표(lat, lng) → 지번주소(address) · 도로명주소(road_address).
 * 실패·시간 초과·결과 없음이면 두 칸 모두 null 로 끝난다 (절대 reject 하지 않음).
 */
export function coordToAddress(
  maps: KakaoMaps | null | undefined,
  lat: number,
  lng: number,
  timeoutMs = 3000,
): Promise<CoordAddress> {
  const empty: CoordAddress = { address: null, roadAddress: null };
  const services = maps?.services;
  if (!services?.Geocoder) return Promise.resolve(empty);
  return new Promise((resolve) => {
    let done = false;
    const finish = (v: CoordAddress) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      resolve(v);
    };
    const timer = setTimeout(() => finish(empty), timeoutMs);
    try {
      new services.Geocoder().coord2Address(lng, lat, (data, status) => {
        if (status !== services.Status.OK || !data?.length) return finish(empty);
        const first = data[0];
        finish({
          address: first.address?.address_name?.trim() || null,
          roadAddress: first.road_address?.address_name?.trim() || null,
        });
      });
    } catch {
      finish(empty);
    }
  });
}

/** 주소로 찾은 위치 + 정식 지번·도로명 주소 (못 찾은 칸은 null) */
export type AddressCoord = { lat: number; lng: number; address: string | null; roadAddress: string | null };

/**
 * 주소 문자열 → 좌표 (첫 번째 결과). 실패·시간 초과·결과 없음이면 null (절대 reject 하지 않음).
 */
export function addressToCoord(
  maps: KakaoMaps | null | undefined,
  query: string,
  timeoutMs = 3000,
): Promise<AddressCoord | null> {
  const services = maps?.services;
  const q = query.trim();
  if (!services?.Geocoder || !q) return Promise.resolve(null);
  return new Promise((resolve) => {
    let done = false;
    const finish = (v: AddressCoord | null) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      resolve(v);
    };
    const timer = setTimeout(() => finish(null), timeoutMs);
    try {
      new services.Geocoder().addressSearch(q, (data, status) => {
        if (status !== services.Status.OK || !data?.length) return finish(null);
        const first = data[0];
        const lat = Number(first.y);
        const lng = Number(first.x);
        if (!Number.isFinite(lat) || !Number.isFinite(lng)) return finish(null);
        finish({
          lat,
          lng,
          address: first.address?.address_name?.trim() || null,
          roadAddress: first.road_address?.address_name?.trim() || null,
        });
      });
    } catch {
      finish(null);
    }
  });
}

/** 이름으로 좌표 주변 장소 검색 (가까운 순). 실패·시간 초과·결과 없음이면 빈 배열 (절대 reject 하지 않음) */
export function searchKakaoPlaces(
  maps: KakaoMaps | null | undefined,
  keyword: string,
  lat: number,
  lng: number,
  radius: number,
  timeoutMs = 3000,
): Promise<KakaoPlaceDoc[]> {
  const services = maps?.services;
  const q = keyword.trim();
  if (!maps || !services?.Places || !q || !Number.isFinite(lat) || !Number.isFinite(lng)) return Promise.resolve([]);
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve([]), timeoutMs);
    const finish = (v: KakaoPlaceDoc[]) => {
      clearTimeout(timer);
      resolve(v);
    };
    try {
      new services.Places().keywordSearch(q, (data, status) => finish(status === services.Status.OK ? data : []), {
        location: new maps.LatLng(lat, lng),
        radius,
        sort: "distance",
      });
    } catch {
      finish([]);
    }
  });
}

/**
 * 좌표 주변 음식점(FD6, 3쪽 = 최대 45곳)·카페(CE7, 1쪽 = 15곳) 전체를 거리순으로 (외부 지도 버튼의 '주변 전수 비교').
 * 실패·시간 초과한 쪽은 빈 배열로 친다 (절대 reject 하지 않음)
 */
export async function nearbyKakaoFoodPlaces(
  maps: KakaoMaps | null | undefined,
  lat: number,
  lng: number,
  radius: number,
  timeoutMs = 3000,
): Promise<KakaoPlaceDoc[]> {
  const services = maps?.services;
  if (!maps || !services?.Places || !Number.isFinite(lat) || !Number.isFinite(lng)) return [];
  const one = (code: string, page: number) =>
    new Promise<KakaoPlaceDoc[]>((resolve) => {
      const timer = setTimeout(() => resolve([]), timeoutMs);
      const finish = (v: KakaoPlaceDoc[]) => {
        clearTimeout(timer);
        resolve(v);
      };
      try {
        new services.Places().categorySearch(code, (data, status) => finish(status === services.Status.OK ? data : []), {
          location: new maps.LatLng(lat, lng),
          radius,
          sort: "distance",
          page,
        });
      } catch {
        finish([]);
      }
    });
  const pages = await Promise.all([one("FD6", 1), one("FD6", 2), one("FD6", 3), one("CE7", 1)]);
  return pages.flat();
}

declare global {
  interface Window {
    kakao?: { maps: KakaoMaps };
  }
}

let loading: Promise<KakaoMaps> | null = null;

/** SDK 스크립트를 한 번만 불러오고 kakao.maps 를 돌려준다 */
export function loadKakaoMaps(): Promise<KakaoMaps> {
  if (loading) return loading;

  loading = new Promise((resolve, reject) => {
    const key = process.env.NEXT_PUBLIC_KAKAO_MAP_KEY;
    if (!key) return reject(new Error("NEXT_PUBLIC_KAKAO_MAP_KEY 가 설정되지 않았어요."));

    if (window.kakao?.maps) return window.kakao.maps.load(() => resolve(window.kakao!.maps));

    const script = document.createElement("script");
    script.src = `https://dapi.kakao.com/v2/maps/sdk.js?appkey=${key}&libraries=services&autoload=false`;
    script.async = true;
    script.onload = () => window.kakao!.maps.load(() => resolve(window.kakao!.maps));
    script.onerror = () => {
      loading = null;
      reject(new Error("카카오맵을 불러오지 못했어요."));
    };
    document.head.appendChild(script);
  });

  return loading;
}
