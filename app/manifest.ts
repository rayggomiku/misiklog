import type { MetadataRoute } from "next";

/** 10단계 PWA: 홈 화면에 추가하면 주소창 없이 앱처럼 열린다 (/manifest.webmanifest 로 제공) */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "스푼마크 - 내 입맛으로 채우는 미식 지도",
    short_name: "스푼마크",
    description: "별점 인플레이션 없는 신뢰도 기반 미식 기록 및 지도 아카이빙",
    id: "/",
    start_url: "/",
    scope: "/",
    display: "standalone",
    orientation: "portrait",
    lang: "ko",
    background_color: "#ffffff",
    // 홈 화면 앱(안드로이드)의 상태바·시스템 바 색 — layout.tsx 의 viewport.themeColor 와 같은 흰색
    theme_color: "#ffffff",
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      // 로고가 가운데 안전 영역 안에 있어서 안드로이드 원형 마스크에도 그대로 쓸 수 있다
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
