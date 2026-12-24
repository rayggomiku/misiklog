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
    // 설치 시점에 한 번 읽는 고정값(스플래시 · 첫 상태바)이라 사용자 테마별로 바꿀 수 없다 → 라이트 기준.
    // 앱이 열린 뒤에는 <meta name="theme-color"> 를 ThemeScript · lib/theme.ts 가 현재 테마 색으로 바꿔 상태바가 따라간다
    background_color: "#ffffff",
    theme_color: "#ffffff",
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      // 로고가 가운데 안전 영역 안에 있어서 안드로이드 원형 마스크에도 그대로 쓸 수 있다
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
