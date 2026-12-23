"use client";

import { type MouseEvent } from "react";
import { kakaoMapIosUrl, naverMapIosUrl, type Place } from "@/lib/places";
import type { MapLink } from "@/lib/externalPlace";
import { lookupLinks, useExternalLinks } from "@/lib/externalLinksClient";
import { iosWebUrlOf, isInAppBrowser, openMapApp, openMapWhenReady } from "@/lib/openMapApp";
import ExternalLinkCheck from "@/components/place/ExternalLinkCheck";
/**
 * [카카오맵] [네이버 지도] 링크 2개 — 지도 바텀시트(PlaceActions)와 가게 상세 [홈] 탭(MapAppButtons)이 모두 이것을 쓴다.
 * 환경별 열기 규칙은 lib/openMapApp.ts 표: PC 웹 새 탭 · iOS 는 https 만(스킴 호출 없음 → Safari 오류 경고창 없음) ·
 * Android 는 intent://(앱 없으면 웹) · Android 기타 WebView 는 웹 바로.
 * 화면에 보일 때 미리 찾아 두고(프리패치), 찾기 전에 누르면 잠깐 기다렸다 연다(PC 는 빈 탭을 먼저 열어 팝업 차단 방지).
 * 끝까지 못 찾으면 정제한 상호명 검색("애슐리퀸즈 동아쇼핑점"). 배치는 쓰는 곳의 grid 가 정한다.
 */
export function MapAppLinks({ place, className }: { place: Place; className: string }) {
  const { links, ready } = useExternalLinks(place);

  const openApp = (e: MouseEvent<HTMLAnchorElement>, map: "kakao" | "naver", androidPackage: string) => {
    const linkOf = (l: MapLink) => ({
      ...l,
      androidPackage,
      // 유저가 저장한 네이버 지도 링크(appUrl 없음)는 https 그대로
      iosWebUrl:
        map === "kakao" ? kakaoMapIosUrl(place, l.webUrl) : l.appUrl ? naverMapIosUrl(l.appUrl, isInAppBrowser()) : l.webUrl,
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
      // 코드로 이동하지 않고 링크 자체를 따라가게 둔다 → 앱이 있으면 iOS 가 앱으로 열고, 없으면 새 탭에 웹 (스킴은 부르지 않는다)
      e.currentTarget.href = iosUrl;
      return;
    }
    // Android: intent:// (기타 WebView 는 웹 주소 바로) — PC 는 false 를 돌려받아 원래 링크(웹 새 탭)대로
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

/** 두 버튼 한 줄 + [이 연결이 맞나요?] 줄 (가게 상세 [홈] 탭) */
export default function MapAppButtons({ place, onRequireLogin }: { place: Place; onRequireLogin?: (message: string) => void }) {
  return (
    <>
      <div className="mt-2 grid grid-cols-2 gap-2">
        <MapAppLinks place={place} className="flex h-11 items-center justify-center rounded-xl text-sm font-semibold" />
      </div>
      <ExternalLinkCheck place={place} onRequireLogin={onRequireLogin} />
    </>
  );
}
