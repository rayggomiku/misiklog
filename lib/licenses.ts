/**
 * 데이터 및 오픈소스 출처 (/licenses).
 * 데이터를 새로 들이거나 라이브러리를 추가 · 교체하면 함께 고칠 것.
 *  · 매장 데이터: scripts/import-places.mjs (소상공인 상가정보 CSV · LOCALDATA 인허가 좌표계 지원)
 *  · 행정구역 경계: scripts/build-geo.mjs (vuski/admdongkor 행정동 경계 → public/geo/*.json)
 *  · 우리 동네 읍·면·동 중심 좌표: scripts/build-dongs.mjs (같은 원본 → public/geo/korea-dong.json)
 *  · 라이브러리 버전 · 라이선스: package.json · node_modules 의 각 package.json
 */
export type CreditItem = { name: string; by?: string; detail?: string; license?: string; url?: string };
export type CreditGroup = { title: string; note?: string; items: CreditItem[] };

export const CREDITS: CreditGroup[] = [
  {
    title: "매장 기본 데이터",
    note: "식당 이름 · 주소 · 위치 · 업종의 기본값은 아래 공공데이터를 정제해 만들었어요. 별점 · 기록 · 메뉴 · 영업시간은 스푼마크 회원들이 직접 남긴 정보예요.",
    items: [
      {
        name: "상가(상권)정보",
        by: "소상공인시장진흥공단 · 공공데이터포털",
        detail: "음식점 상호명 · 주소 · 좌표 · 업종 분류",
        license: "공공데이터포털 이용허락 조건에 따름",
        url: "https://www.data.go.kr",
      },
      {
        name: "지방행정 인허가 데이터(LOCALDATA)",
        by: "행정안전부 · 공공데이터포털",
        detail: "음식점 인허가 정보의 상호명 · 주소 · 좌표",
        license: "공공데이터포털 이용허락 조건에 따름",
        url: "https://www.data.go.kr",
      },
    ],
  },
  {
    title: "지도",
    items: [
      {
        name: "행정구역(행정동) 경계 데이터",
        by: "vuski/admdongkor",
        detail:
          "미식 정복 지도의 시 · 도, 시 · 군 · 구 경계 — 행정동 경계를 합치고 단순화해 사용 · '우리동네' 읍 · 면 · 동 중심 좌표 (통계청 SGIS 행정동 경계 가공)",
        license: "원 저장소의 라이선스 · 출처 표기를 따름",
        url: "https://github.com/vuski/admdongkor",
      },
      {
        name: "카카오맵 JavaScript SDK",
        by: "Kakao Corp.",
        detail: "지도 표시, 주소 ↔ 좌표 변환 (지도 데이터 저작권은 지도 화면 하단에 표기)",
        license: "Kakao Developers 이용약관",
        url: "https://apis.map.kakao.com",
      },
    ],
  },
  {
    title: "오픈소스 소프트웨어",
    items: [
      { name: "Next.js", by: "Vercel, Inc.", license: "MIT", url: "https://github.com/vercel/next.js" },
      { name: "React · React DOM", by: "Meta Platforms, Inc.", license: "MIT", url: "https://github.com/facebook/react" },
      { name: "supabase-js · @supabase/ssr", by: "Supabase, Inc.", license: "MIT", url: "https://github.com/supabase/supabase-js" },
      { name: "Tailwind CSS", by: "Tailwind Labs, Inc.", license: "MIT", url: "https://github.com/tailwindlabs/tailwindcss" },
      { name: "Lucide Icons (lucide-react)", by: "Lucide Contributors", license: "ISC", url: "https://github.com/lucide-icons/lucide" },
      { name: "Geist · Geist Mono 글꼴", by: "Vercel, Inc.", license: "SIL Open Font License 1.1", url: "https://github.com/vercel/geist-font" },
      { name: "Pretendard 글꼴", by: "길형진", detail: "앱 전체 글꼴 · 맛플리 이미지", license: "SIL Open Font License 1.1", url: "https://github.com/orioncactus/pretendard" },
      { name: "TypeScript", by: "Microsoft Corp.", license: "Apache-2.0", url: "https://github.com/microsoft/TypeScript" },
      {
        name: "proj4js · csv-parse · iconv-lite · dotenv",
        detail: "매장 데이터 정제 스크립트(좌표계 변환 · CSV 읽기)",
        license: "MIT · MIT · MIT · BSD-2-Clause",
        url: "https://github.com/proj4js/proj4js",
      },
    ],
  },
];
