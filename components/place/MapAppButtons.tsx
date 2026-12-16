"use client";

import type { MouseEvent } from "react";
import { kakaoMapAppUrl, kakaoMapUrl, naverMapAppUrl, naverMapUrl, type Place } from "@/lib/places";
import { openMapApp } from "@/lib/openMapApp";

/** [카카오맵] [네이버 지도] 링크 2개 — 휴대폰은 앱 먼저(안 열리면 웹), PC 는 웹 새 탭. 배치는 쓰는 곳의 grid 가 정한다 */
export function MapAppLinks({ place, className }: { place: Place; className: string }) {
  const kakaoWeb = kakaoMapUrl(place);
  const naverWeb = naverMapUrl(place);

  const openApp = (e: MouseEvent, appUrl: string | null, androidPackage: string, webUrl: string) => {
    if (appUrl && openMapApp({ appUrl, androidPackage, webUrl })) e.preventDefault();
  };

  return (
    <>
      <a
        href={kakaoWeb}
        target="_blank"
        rel="noopener noreferrer"
        onClick={(e) => openApp(e, kakaoMapAppUrl(place), "net.daum.android.map", kakaoWeb)}
        className={`${className} bg-[#FEE500] text-black/85 active:brightness-95`}
      >
        카카오맵
      </a>
      <a
        href={naverWeb}
        target="_blank"
        rel="noopener noreferrer"
        onClick={(e) => openApp(e, naverMapAppUrl(place, window.location.origin), "com.nhn.android.nmap", naverWeb)}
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
