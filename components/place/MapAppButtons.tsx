"use client";

import { useEffect, useState, type MouseEvent } from "react";
import type { Place } from "@/lib/places";
import {
  buildExternalLinks,
  findSamePlace,
  fromKakaoDoc,
  MATCH_RADIUS_M,
  type ExternalLinks,
  type MapLink,
} from "@/lib/externalPlace";
import { loadKakaoMaps, searchKakaoPlaces } from "@/lib/kakao";
import { openMapApp } from "@/lib/openMapApp";

/** 한 번 찾은 링크는 다시 찾지 않는다 (새로고침 전까지) */
const cache = new Map<string, ExternalLinks>();
const keyOf = (p: Place) => [p.id, p.name, p.road_address, p.address].join("|");
const NO_MATCH = { kakao: null, naver: null };

/** 두 지도에 등록된 같은 가게 찾기: 서버 API → 카카오를 못 찾았으면(서버 키 없음 등) 지도 SDK 검색으로 한 번 더 */
async function findLinks(place: Place): Promise<ExternalLinks> {
  const origin = window.location.origin;
  let links = buildExternalLinks(place, NO_MATCH, origin);
  try {
    const res = await fetch(`/api/places/external-link?id=${place.id}`);
    if (res.ok) links = await res.json();
  } catch {}
  if (links.matched.kakao || links.kakaoSearched) return links;

  const maps = await loadKakaoMaps().catch(() => null);
  if (!maps) return links;
  const kakao = await findSamePlace(place, async (keyword) =>
    (await searchKakaoPlaces(maps, keyword, place.lat, place.lng, MATCH_RADIUS_M)).map(fromKakaoDoc),
  );
  if (!kakao) return links;
  const viaSdk = buildExternalLinks(place, { kakao, naver: null }, origin);
  // 네이버 API 로 이미 찾은 링크가 있으면 그대로 둔다
  return links.matched.naver
    ? { ...viaSdk, naver: links.naver, matched: { ...viaSdk.matched, naver: true } }
    : viaSdk;
}

/**
 * [카카오맵] [네이버 지도] 링크 2개: 각 지도의 매장 상세로 — 휴대폰은 앱 먼저(안 열리면 웹), PC 는 웹 새 탭.
 * 누른 뒤에 찾으면 앱 열기·새 탭이 막힐 수 있어 화면에 보일 때 미리 찾아 둔다 (그 전에 누르거나 끝까지 못 찾으면 상호명 + 동네 검색).
 * 배치는 쓰는 곳의 grid 가 정한다.
 */
export function MapAppLinks({ place, className }: { place: Place; className: string }) {
  const key = keyOf(place);
  const [found, setFound] = useState<{ key: string; links: ExternalLinks } | null>(null);

  useEffect(() => {
    if (cache.has(key)) return;
    let cancelled = false;
    findLinks(place).then((links) => {
      cache.set(key, links);
      if (!cancelled) setFound({ key, links });
    });
    return () => {
      cancelled = true;
    };
    // place 객체가 새로 만들어져도 내용(key)이 같으면 다시 찾지 않는다
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  const origin = typeof window === "undefined" ? "" : window.location.origin;
  const links =
    (found?.key === key ? found.links : cache.get(key)) ?? buildExternalLinks(place, NO_MATCH, origin);

  const openApp = (e: MouseEvent, { appUrl, webUrl }: MapLink, androidPackage: string) => {
    if (appUrl && openMapApp({ appUrl, androidPackage, webUrl })) e.preventDefault();
  };

  return (
    <>
      <a
        href={links.kakao.webUrl}
        target="_blank"
        rel="noopener noreferrer"
        onClick={(e) => openApp(e, links.kakao, "net.daum.android.map")}
        className={`${className} bg-[#FEE500] text-black/85 active:brightness-95`}
      >
        카카오맵
      </a>
      <a
        href={links.naver.webUrl}
        target="_blank"
        rel="noopener noreferrer"
        onClick={(e) => openApp(e, links.naver, "com.nhn.android.nmap")}
        className={`${className} bg-[#03C75A] text-white active:brightness-95`}
      >
        네이버 지도
      </a>
    </>
  );
}

/** 두 버튼 한 줄 (가게 상세 [홈] 탭) */
export default function MapAppButtons({ place }: { place: Place }) {
  return (
    <div className="mt-2 grid grid-cols-2 gap-2">
      <MapAppLinks place={place} className="flex h-11 items-center justify-center rounded-xl text-sm font-semibold" />
    </div>
  );
}
