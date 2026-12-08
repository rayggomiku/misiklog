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
        callback: (data: { place_name: string; distance: string; x: string; y: string }[], status: string) => void,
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
    };
    Status: { OK: string };
    SortBy: { DISTANCE: string };
  };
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
