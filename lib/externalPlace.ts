import { essentialName, hasCoords, kakaoMapAppUrl, kakaoMapUrl, mapSearchQuery, naverMapAppUrl, naverMapUrl } from "@/lib/places";
import {
  fallbackSearchQuery,
  roadBase,
  roadKey,
  type ExternalCandidate,
  type LinkPlace,
  type MatchMeta,
} from "@/lib/externalMapMatcher";
import { storedNaver, type StoredExternalLink } from "@/lib/externalLinkStore";

/**
 * 외부 지도 버튼 링크 만들기 — 매칭(같은 가게 찾기)은 lib/externalMapMatcher.ts, 열기(앱/웹 선택)는 lib/openMapApp.ts.
 * 서버(/api/places/external-link)와 브라우저(MapAppButtons)가 같은 함수로 링크를 만든다.
 */

export type { ExternalCandidate, LinkPlace } from "@/lib/externalMapMatcher";

export type MapLink = {
  /** 앱 스킴 주소 — Android 만 쓴다 (iOS 는 절대 부르지 않는다, lib/openMapApp.ts) */
  appUrl: string | null;
  /** https 주소 — PC · iOS · 앱 열기 실패 시 */
  webUrl: string;
};
export type ExternalLinks = {
  kakao: MapLink;
  naver: MapLink;
  /** 같은 가게를 찾아 상세로 바로 가는 링크인지 (false = 정제한 상호명 검색 링크) */
  matched: { kakao: boolean; naver: boolean };
  /** 서버가 카카오 검색을 끝까지 해 봤는지 (true 면 브라우저에서 같은 검색을 되풀이하지 않는다) */
  kakaoSearched?: boolean;
  /** 지금 연결 상태 — [이 연결이 맞나요?] 줄 · 지도 연결 수정 시트가 쓴다 */
  info?: LinkInfo;
  /** 어떤 단계에서 찾았는지 · 왜 못 찾았는지 (디버그용, 화면에 쓰지 않음) */
  meta?: {
    kakao?: MatchMeta | null;
    naver?: MatchMeta | null;
    /** 어디서 정해졌는지: user 유저 확인 · db 저장된 자동 매칭 · memory 서버 메모리 · api 방금 검색 · sdk 브라우저 검색 · none */
    source?: { kakao: LinkSource; naver: LinkSource };
    missingEnv?: string[];
    optionalEnv?: string[];
    cached?: boolean;
  };
};

export type LinkSource = "user" | "db" | "memory" | "api" | "sdk" | "none";

export type LinkInfo = {
  /** 연결된 카카오 매장 (없으면 null = 검색 결과로 열림) */
  kakaoId: string | null;
  kakaoName: string | null;
  /** 유저가 확인했거나 직접 고른 카카오 연결 (해제 포함) */
  kakaoVerified: boolean;
  /** 네이버 지도를 여는 검색어 (링크를 저장했으면 그 링크가 먼저) */
  naverQuery: string;
  /** 유저가 저장한 네이버 지도 링크 */
  naverUrl: string | null;
  /** 유저가 네이버 링크·검색어를 정했거나 확인함 */
  naverVerified: boolean;
};

/**
 * 버튼에 넣을 링크.
 * - 카카오: 매장 id → 상세(place.map.kakao.com/{id}). 없으면 네이버에서 찾은 정식 상호명 + 동네, 그것도 없으면 정제한 짧은 상호명으로 검색.
 * - 네이버: 공식 API 에 매장 id 가 없어 "정식 상호명(○○맛집 뗌) + 도로명 주소"로 검색 — 결과가 한 곳이면 네이버가 상세를 바로 연다.
 *   네이버에서 못 찾았으면 카카오에서 찾은 정식 상호명, 그것도 없으면 정제한 짧은 상호명("애슐리퀸즈 동아쇼핑점")으로 검색.
 * - 검색어를 하나도 만들 수 없을 때만 좌표 핀 링크(최후의 수단).
 * - stored(DB place_external_links): 유저가 저장한 네이버 지도 링크 → 유저가 정한 검색어가 네이버의 다른 모든 규칙보다 먼저.
 *   유저 검색어는 카카오를 못 찾았을 때 카카오 검색어로도 쓴다.
 */
export function buildExternalLinks(
  place: LinkPlace,
  match: { kakao: ExternalCandidate | null; naver: ExternalCandidate | null },
  appname: string,
  stored: StoredExternalLink | null = null,
): ExternalLinks {
  const kakaoId = match.kakao?.id ?? null;
  const userNaver = storedNaver(stored);
  const named = match.naver ?? match.kakao;
  // 두 주소가 다르면 지도에 등록된 주소로 (우리 주소로는 네이버가 못 찾는다)
  const sameRoad = named !== null && roadKey(place.road_address) === roadKey(named.roadAddress);
  const road = named ? roadBase((sameRoad && place.road_address?.trim()) || named.roadAddress || place.road_address || "") : "";
  // 등록명에 "○○맛집"이 붙어 있으면 떼야 상세가 열린다 ("성서맛집 적동국수 강창역점" 은 목록만 나옴)
  const naverDetail = named && road ? `${essentialName({ ...place, name: named.name })} ${road}` : null;
  const short = fallbackSearchQuery(place);
  const kakaoQuery = match.naver ? mapSearchQuery({ ...place, name: match.naver.name }) : (userNaver?.query ?? short);
  const naverQuery = userNaver?.query ?? naverDetail ?? short;

  let kakao: MapLink;
  if (kakaoId) kakao = { appUrl: `kakaomap://place?id=${kakaoId}`, webUrl: `https://place.map.kakao.com/${kakaoId}` };
  else if (kakaoQuery || !hasCoords(place)) kakao = { appUrl: kakaoMapAppUrl(place, kakaoQuery), webUrl: kakaoMapUrl(place, kakaoQuery) };
  else {
    // 이름·주소가 모두 없을 때만: 좌표 핀
    const label = encodeURIComponent("위치");
    kakao = {
      appUrl: `kakaomap://look?p=${place.lat},${place.lng}`,
      webUrl: `https://map.kakao.com/link/map/${label},${place.lat},${place.lng}`,
    };
  }
  // 유저가 저장한 네이버 지도 링크는 그대로 연다 (앱 스킴 없음 — https 라 iOS 는 유니버설 링크, Android 는 웹/앱 링크)
  const naver: MapLink = userNaver?.url
    ? { appUrl: null, webUrl: userNaver.url }
    : { appUrl: naverMapAppUrl(place, appname, naverQuery), webUrl: naverMapUrl(place, naverQuery) };
  return {
    kakao,
    naver,
    // 네이버: 유저가 정했거나, 네이버에서 찾았거나, 카카오에서 찾은 정식 상호명 + 도로명 주소로 상세가 열리는 링크
    matched: { kakao: kakaoId !== null, naver: userNaver !== null || naverDetail !== null },
    info: {
      kakaoId,
      kakaoName: kakaoId ? (match.kakao?.name ?? null) : null,
      kakaoVerified: !!stored?.kakao_verified_at,
      naverQuery,
      naverUrl: userNaver?.url ?? null,
      naverVerified: userNaver !== null,
    },
  };
}

/** 카카오 장소 검색 결과(REST API · 지도 SDK 같은 모양) */
export type KakaoPlaceDoc = {
  id: string;
  place_name: string;
  road_address_name: string;
  category_group_code: string;
  x: string;
  y: string;
};

export const fromKakaoDoc = (d: KakaoPlaceDoc): ExternalCandidate => ({
  id: /^\d+$/.test(d.id) ? d.id : null,
  name: d.place_name,
  roadAddress: d.road_address_name,
  lat: Number(d.y),
  lng: Number(d.x),
  isFood: d.category_group_code === "FD6" || d.category_group_code === "CE7",
});
