"use client";

import { useEffect, useState, type MouseEvent } from "react";
import { kakaoMapIosUrl, naverMapIosUrl, type Place } from "@/lib/places";
import {
  buildExternalLinks,
  findSamePlace,
  fromKakaoDoc,
  type ExternalLinks,
  type MapLink,
} from "@/lib/externalPlace";
import { loadKakaoMaps, searchKakaoPlaces } from "@/lib/kakao";
import { iosWebUrlOf, isInAppBrowser, openMapApp, openMapWhenReady } from "@/lib/openMapApp";

/** 한 번 찾은 링크는 다시 찾지 않는다 (새로고침 전까지) */
const cache = new Map<string, ExternalLinks>();
const keyOf = (p: Place) => [p.id, p.name, p.road_address, p.address].join("|");
const NO_MATCH = { kakao: null, naver: null };
/** 찾는 중인 매장 (화면 준비와 버튼 누름이 같은 조회를 함께 쓴다) */
const pending = new Map<string, Promise<ExternalLinks>>();

function lookupLinks(place: Place): Promise<ExternalLinks> {
  const key = keyOf(place);
  const running = pending.get(key);
  if (running) return running;
  const task = findLinks(place)
    .then((links) => {
      // 카카오 매장을 못 찾은 결과는 일시적인 실패(지도 SDK·네트워크)일 수 있어 기억하지 않고 다음에 다시 찾는다
      if (links.matched.kakao || links.kakaoSearched) cache.set(key, links);
      return links;
    })
    .finally(() => pending.delete(key));
  pending.set(key, task);
  return task;
}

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
  const kakao = await findSamePlace(place, async (keyword, radius) =>
    (await searchKakaoPlaces(maps, keyword, place.lat, place.lng, radius)).map(fromKakaoDoc),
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
 * iOS 는 앱 스킴을 부르지 않고 https 주소로 연다 (앱이 없을 때 Safari 오류 팝업 방지, kakaoMapIosUrl · naverMapIosUrl).
 * 화면에 보일 때 미리 찾아 두고, 찾기 전에 누르면 잠깐 기다렸다 연다. 끝까지 못 찾으면 상호명 + 동네 검색.
 * 배치는 쓰는 곳의 grid 가 정한다.
 */
export function MapAppLinks({ place, className }: { place: Place; className: string }) {
  const key = keyOf(place);
  const [found, setFound] = useState<{ key: string; links: ExternalLinks } | null>(null);

  useEffect(() => {
    if (cache.has(key)) return;
    let cancelled = false;
    lookupLinks(place)
      .then((links) => {
        if (!cancelled) setFound({ key, links });
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
    // place 객체가 새로 만들어져도 내용(key)이 같으면 다시 찾지 않는다
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  const origin = typeof window === "undefined" ? "" : window.location.origin;
  const ready = found?.key === key ? found.links : cache.get(key);
  const links = ready ?? buildExternalLinks(place, NO_MATCH, origin);

  const openApp = (e: MouseEvent<HTMLAnchorElement>, map: "kakao" | "naver", androidPackage: string) => {
    const linkOf = (l: MapLink) => ({
      ...l,
      androidPackage,
      iosWebUrl: map === "kakao" ? kakaoMapIosUrl(place, l.webUrl) : naverMapIosUrl(l.appUrl, isInAppBrowser()),
    });
    const link = linkOf(links[map]);
    if (!ready && !(e.ctrlKey || e.metaKey || e.shiftKey)) {
      e.preventDefault();
      openMapWhenReady(
        lookupLinks(place).then((l) => linkOf(l[map])),
        link,
      );
      return;
    }
    const iosUrl = iosWebUrlOf(link);
    if (iosUrl) {
      // 코드로 이동하지 않고 링크 자체를 따라가게 둔다 → 앱이 있으면 iOS 가 앱으로 열고, 없으면 새 탭에 웹
      e.currentTarget.href = iosUrl;
      return;
    }
    const { appUrl } = link;
    if (appUrl && openMapApp({ ...link, appUrl })) e.preventDefault();
  };

  return (
    <>
      <a
        href={links.kakao.webUrl}
        target="_blank"
        rel="noopener noreferrer"
        onClick={(e) => openApp(e, "kakao", "net.daum.android.map")}
        className={`${className} bg-[#FEE500] text-black/85 active:brightness-95`}
      >
        카카오맵
      </a>
      <a
        href={links.naver.webUrl}
        target="_blank"
        rel="noopener noreferrer"
        onClick={(e) => openApp(e, "naver", "com.nhn.android.nmap")}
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
