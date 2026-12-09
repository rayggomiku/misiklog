import type { ReactNode } from "react";

/**
 * 홈 [업종별] 카테고리 컬러 그래픽 아이콘 (48×48, 배경 패드 없이 흰 화면 위에 바로).
 * 그라데이션 몸체 + 위쪽 하이라이트(입체감) + 음식 디테일 포인트. id 는 'ci-' 접두로 겹치지 않게.
 */
const Svg = ({ size, children }: { size: number; children: ReactNode }) => (
  <svg viewBox="0 0 48 48" width={size} height={size} aria-hidden>
    {children}
  </svg>
);

/** 전체: 풍성한 접시 + 스푼 · 포크 (앰버 → 오렌지) */
const All = ({ size }: { size: number }) => (
  <Svg size={size}>
    <defs>
      <linearGradient id="ci-all-plate" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" stopColor="#FFC56E" />
        <stop offset="1" stopColor="#FF7A1A" />
      </linearGradient>
      <radialGradient id="ci-all-food" cx=".4" cy=".35" r=".7">
        <stop offset="0" stopColor="#FFE2B0" />
        <stop offset="1" stopColor="#FFB04D" />
      </radialGradient>
    </defs>
    {/* 스푼 */}
    <rect x="4.2" y="20" width="2.6" height="22" rx="1.3" fill="#D97A1E" />
    <ellipse cx="5.5" cy="13" rx="3.6" ry="6" fill="#F59E3B" />
    <ellipse cx="4.6" cy="11.5" rx="1.2" ry="2.6" fill="#fff" opacity=".45" />
    {/* 포크 */}
    <rect x="41.2" y="20" width="2.6" height="22" rx="1.3" fill="#D97A1E" />
    <path d="M38.6 6v9a3.9 3.9 0 0 0 7.8 0V6h-1.6v8h-1.5V6h-1.6v8h-1.5V6z" fill="#F59E3B" />
    {/* 접시 */}
    <circle cx="24" cy="25" r="16" fill="url(#ci-all-plate)" />
    <circle cx="24" cy="25" r="12" fill="#FFF7EC" />
    <circle cx="24" cy="25" r="8.6" fill="url(#ci-all-food)" />
    <circle cx="21" cy="23" r="2.2" fill="#FF6B3D" />
    <circle cx="27" cy="26.5" r="1.9" fill="#4CAF50" />
    <circle cx="24.5" cy="21" r="1.4" fill="#fff" opacity=".7" />
    <path d="M12.5 18a13 13 0 0 1 7-6" stroke="#fff" strokeWidth="2" strokeLinecap="round" fill="none" opacity=".55" />
  </Svg>
);

/** 한식: 김이 오르는 돌솥 비빔밥 */
const Korean = ({ size }: { size: number }) => (
  <Svg size={size}>
    <defs>
      <linearGradient id="ci-ko-pot" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stopColor="#5B4A44" />
        <stop offset="1" stopColor="#2E2420" />
      </linearGradient>
    </defs>
    {/* 김 */}
    <g stroke="#C7CDD4" strokeWidth="2" strokeLinecap="round" fill="none" opacity=".9">
      <path d="M17 13c-2-2.5 2-4 0-7" />
      <path d="M24 12c-2-2.5 2-4 0-7" />
      <path d="M31 13c-2-2.5 2-4 0-7" />
    </g>
    {/* 돌솥 */}
    <path d="M6 24h36c0 9.4-7.6 17-17 17h-2C13.6 41 6 33.4 6 24z" fill="url(#ci-ko-pot)" />
    <rect x="3" y="25.5" width="5" height="3.2" rx="1.6" fill="#3E322D" />
    <rect x="40" y="25.5" width="5" height="3.2" rx="1.6" fill="#3E322D" />
    {/* 비빔밥 */}
    <ellipse cx="24" cy="24" rx="17" ry="5" fill="#FFF8E8" />
    <path d="M10 23.5c2-3 6-4 9-3.5l-1 4.5z" fill="#43A047" />
    <path d="M19.5 20.2c2.5-1 5.5-1 7.5 0l-1.5 4.3h-4.5z" fill="#FF7043" />
    <path d="M27.5 20.4c3 .1 6.5 1.4 8.5 3.4l-7.5 1z" fill="#FFB300" />
    <ellipse cx="24" cy="23" rx="3.4" ry="2" fill="#fff" />
    <circle cx="24" cy="23" r="1.4" fill="#FFB300" />
    <path d="M9 31c2 4 6 7 11 7.6" stroke="#fff" strokeWidth="1.6" strokeLinecap="round" fill="none" opacity=".25" />
  </Svg>
);

/** 고깃집: 불판 위 삼겹살 (선홍 살코기 + 하얀 지방 층) + 아래 숯불 */
const Meat = ({ size }: { size: number }) => (
  <Svg size={size}>
    <defs>
      <linearGradient id="ci-meat-pan" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stopColor="#4B4F57" />
        <stop offset="1" stopColor="#1F2227" />
      </linearGradient>
      <linearGradient id="ci-meat-lean" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stopColor="#FF7A7A" />
        <stop offset="1" stopColor="#D32F45" />
      </linearGradient>
      <radialGradient id="ci-meat-fire" cx=".5" cy=".5" r=".5">
        <stop offset="0" stopColor="#FFB74D" />
        <stop offset=".55" stopColor="#FF6D3A" stopOpacity=".8" />
        <stop offset="1" stopColor="#FF6D3A" stopOpacity="0" />
      </radialGradient>
      <g id="ci-meat-slice">
        {/* 삼겹살 한 줄: 살코기 · 지방 층이 번갈아 (위쪽 노릇하게 구운 면) */}
        <rect x="0" y="0" width="26" height="9" rx="3" fill="url(#ci-meat-lean)" />
        <rect x="0" y="0" width="26" height="2.2" rx="1.1" fill="#FFF3E6" />
        <rect x="0" y="4" width="26" height="1.6" fill="#FFF3E6" />
        <rect x="0" y="7.2" width="26" height="1.8" rx=".9" fill="#FFE4CC" />
        <path d="M3 1.1h8" stroke="#fff" strokeWidth="1" strokeLinecap="round" opacity=".9" />
      </g>
    </defs>
    {/* 숯불 열기 (불판 아래로 은은하게) */}
    <ellipse cx="24" cy="38" rx="22" ry="9" fill="url(#ci-meat-fire)" />
    {/* 불판 */}
    <ellipse cx="24" cy="27" rx="22" ry="13" fill="url(#ci-meat-pan)" />
    <ellipse cx="24" cy="26" rx="19" ry="10.5" fill="#2B2F36" />
    <g stroke="#5A606B" strokeWidth="1.2" strokeLinecap="round" opacity=".8">
      <path d="M9 22h30M6.5 26h35M8 30h32M12 34h24" />
    </g>
    <path d="M7 21c3-4 9-6.5 15-7" stroke="#fff" strokeWidth="1.4" strokeLinecap="round" fill="none" opacity=".25" />
    {/* 삼겹살 2줄 */}
    <use href="#ci-meat-slice" transform="translate(7 14) rotate(-10)" />
    <use href="#ci-meat-slice" transform="translate(15 24) rotate(-10)" />
    {/* 마늘 · 청양고추 */}
    <ellipse cx="38" cy="18" rx="3" ry="2.3" fill="#FFF8E1" stroke="#E9D9A8" strokeWidth=".8" />
    <circle cx="10.5" cy="30" r="2.4" fill="#43A047" />
    <circle cx="10.5" cy="30" r="1.1" fill="#C5E1A5" />
  </Svg>
);

/** 중식: 대나무 딤섬 찜기 + 붉은 젓가락 */
const Chinese = ({ size }: { size: number }) => (
  <Svg size={size}>
    <defs>
      <linearGradient id="ci-cn-bamboo" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stopColor="#F2C879" />
        <stop offset="1" stopColor="#C98A2E" />
      </linearGradient>
      <radialGradient id="ci-cn-dim" cx=".4" cy=".3" r=".8">
        <stop offset="0" stopColor="#FFFFFF" />
        <stop offset="1" stopColor="#F3E3CF" />
      </radialGradient>
    </defs>
    {/* 김 */}
    <g stroke="#CBD2D9" strokeWidth="1.8" strokeLinecap="round" fill="none">
      <path d="M15 11c-1.6-2 1.6-3.4 0-6" />
      <path d="M24 10c-1.6-2 1.6-3.4 0-6" />
    </g>
    {/* 찜기 */}
    <path d="M4 26h40v8c0 4-3 7-7 7H11c-4 0-7-3-7-7z" fill="url(#ci-cn-bamboo)" />
    <path d="M4 31h40" stroke="#A86F1F" strokeWidth="1.4" opacity=".6" />
    <path d="M9 34v4M15 34v5M21 34v5M27 34v5M33 34v5M39 34v4" stroke="#A86F1F" strokeWidth="1" opacity=".45" />
    <ellipse cx="24" cy="26" rx="20" ry="4" fill="#E0A94A" />
    {/* 딤섬 */}
    <path d="M7 25c0-5 4-9 8-9s8 4 8 9z" fill="url(#ci-cn-dim)" />
    <path d="M25 25c0-5 4-9 8-9s8 4 8 9z" fill="url(#ci-cn-dim)" />
    <path d="M15 16.5v3M12.5 18l1.5 2.5M17.5 18 16 20.5" stroke="#E0C9A8" strokeWidth="1.2" strokeLinecap="round" />
    <path d="M33 16.5v3M30.5 18l1.5 2.5M35.5 18 34 20.5" stroke="#E0C9A8" strokeWidth="1.2" strokeLinecap="round" />
    <circle cx="15" cy="16" r="1.3" fill="#FF7043" />
    <circle cx="33" cy="16" r="1.3" fill="#43A047" />
    {/* 붉은 젓가락 */}
    <path d="M30 4l15 14M33 3l13 12" stroke="#E53935" strokeWidth="2.2" strokeLinecap="round" />
    <path d="M30 4l3 3M33 3l2.6 2.4" stroke="#FFD54F" strokeWidth="2.4" strokeLinecap="round" />
  </Svg>
);

/** 일식: 참치 · 연어 초밥 + 와사비 */
const Japanese = ({ size }: { size: number }) => (
  <Svg size={size}>
    <defs>
      <linearGradient id="ci-jp-tuna" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" stopColor="#FF5C7A" />
        <stop offset="1" stopColor="#D81B48" />
      </linearGradient>
      <linearGradient id="ci-jp-salmon" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" stopColor="#FFB38A" />
        <stop offset="1" stopColor="#FF7A45" />
      </linearGradient>
      <linearGradient id="ci-jp-board" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stopColor="#D7A56C" />
        <stop offset="1" stopColor="#A9743E" />
      </linearGradient>
    </defs>
    {/* 게타 도마 */}
    <rect x="2" y="33" width="44" height="6" rx="3" fill="url(#ci-jp-board)" />
    <rect x="8" y="39" width="5" height="4" rx="1" fill="#8D5E2E" />
    <rect x="35" y="39" width="5" height="4" rx="1" fill="#8D5E2E" />
    {/* 밥 */}
    <rect x="4" y="25" width="19" height="9" rx="4.5" fill="#FFFDF7" />
    <rect x="24" y="25" width="19" height="9" rx="4.5" fill="#FFFDF7" />
    {/* 참치 */}
    <path d="M3 25c1-6 7-9 14-8 4 .5 7 3 7 7 0 1.5-1 2-2.5 2H5c-1.5 0-2.3-.4-2-1z" fill="url(#ci-jp-tuna)" />
    <path d="M7 20c3-1.5 7-2 10-1" stroke="#fff" strokeWidth="1.4" strokeLinecap="round" fill="none" opacity=".5" />
    {/* 연어 */}
    <path d="M23 25c1-6 7-9 14-8 4 .5 7 3 7 7 0 1.5-1 2-2.5 2H25c-1.5 0-2.3-.4-2-1z" fill="url(#ci-jp-salmon)" />
    <g stroke="#FFE9DD" strokeWidth="1.3" strokeLinecap="round" opacity=".95">
      <path d="M28 19.5l2 5.5M33 18l1.5 6.5M38 18.5l1 6" />
    </g>
    {/* 와사비 */}
    <path d="M37 10c0-3 2.5-5 4.5-5S46 7 46 10c0 2-2 2.6-4.5 2.6S37 12 37 10z" fill="#8BC34A" />
    <path d="M40 7.5c.6-.8 1.6-1.1 2.4-.9" stroke="#fff" strokeWidth="1.1" strokeLinecap="round" fill="none" opacity=".6" />
  </Svg>
);

/** 양식: 토마토 바질 피자 + 파스타 포크 */
const Western = ({ size }: { size: number }) => (
  <Svg size={size}>
    <defs>
      <linearGradient id="ci-we-crust" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stopColor="#F7C46C" />
        <stop offset="1" stopColor="#D98B2B" />
      </linearGradient>
      <linearGradient id="ci-we-cheese" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" stopColor="#FFE58A" />
        <stop offset="1" stopColor="#FFC93C" />
      </linearGradient>
    </defs>
    {/* 피자 조각 */}
    <path d="M5 9c9-4 22-3 31 3L19 43z" fill="url(#ci-we-crust)" />
    <path d="M8 13c8-3 18-2 25 2L19.5 38z" fill="url(#ci-we-cheese)" />
    <circle cx="15" cy="17" r="3.2" fill="#E53935" />
    <circle cx="24.5" cy="18.5" r="2.8" fill="#E53935" />
    <circle cx="19" cy="26" r="2.6" fill="#E53935" />
    <circle cx="14.2" cy="16.2" r=".9" fill="#fff" opacity=".6" />
    <path d="M20.5 13.5c1.5-1.6 3.6-1.8 4.6-.6-1.6 1.4-3.2 1.6-4.6.6z" fill="#2E7D32" />
    <path d="M12 22.5c1.8-.9 3.6-.4 4.2.9-1.9.6-3.3.4-4.2-.9z" fill="#2E7D32" />
    <path d="M7 10.5c6-2.5 15-2.6 22 .4" stroke="#fff" strokeWidth="1.4" strokeLinecap="round" fill="none" opacity=".45" />
    {/* 파스타 감은 포크 */}
    <rect x="38.5" y="22" width="2.4" height="21" rx="1.2" fill="#9CA3AF" />
    <path d="M35.5 7v8a4.2 4.2 0 0 0 8.4 0V7h-1.6v7.5h-1.8V7h-1.6v7.5h-1.8V7z" fill="#B0B7C0" />
    <ellipse cx="39.7" cy="18.5" rx="5" ry="3.6" fill="#FFD54F" />
    <path d="M35.5 17.5c3 1.4 6 1.4 8.4 0M35.8 19.8c2.8 1.2 5.6 1.2 7.8 0" stroke="#F0B429" strokeWidth="1" fill="none" />
  </Svg>
);

/** 분식: 떡볶이 보울 + 꼬치 어묵 */
const Snack = ({ size }: { size: number }) => (
  <Svg size={size}>
    <defs>
      <linearGradient id="ci-sn-bowl" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stopColor="#FF8A65" />
        <stop offset="1" stopColor="#E64A19" />
      </linearGradient>
      <linearGradient id="ci-sn-sauce" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" stopColor="#FF5A3C" />
        <stop offset="1" stopColor="#D32F2F" />
      </linearGradient>
    </defs>
    {/* 꼬치 어묵 */}
    <path d="M34 4v40" stroke="#C9A27A" strokeWidth="1.6" strokeLinecap="round" />
    <path d="M30 8c3-1 6 1 8 0v4c-2 1-5-1-8 0zM30 14c3-1 6 1 8 0v4c-2 1-5-1-8 0zM30 20c3-1 6 1 8 0v4c-2 1-5-1-8 0z" fill="#F4C27A" />
    <path d="M30 8c3-1 6 1 8 0M30 14c3-1 6 1 8 0M30 20c3-1 6 1 8 0" stroke="#D99A4E" strokeWidth="1" fill="none" />
    {/* 보울 */}
    <path d="M3 27h34c0 8.3-6.7 15-15 15h-4C9.7 42 3 35.3 3 27z" fill="url(#ci-sn-bowl)" />
    <ellipse cx="20" cy="27" rx="17" ry="5.5" fill="url(#ci-sn-sauce)" />
    {/* 떡 */}
    <g fill="#FFE0D6">
      <rect x="7" y="22.5" width="10" height="4" rx="2" transform="rotate(-12 12 24.5)" />
      <rect x="16" y="23" width="10" height="4" rx="2" transform="rotate(10 21 25)" />
      <rect x="23" y="21.5" width="10" height="4" rx="2" transform="rotate(-6 28 23.5)" />
      <rect x="12" y="26.5" width="10" height="4" rx="2" transform="rotate(4 17 28.5)" />
    </g>
    <path d="M10 23.2c1.6-.4 3.4-.7 5-.9M19 24.3c1.4.2 3 .6 4.4 1" stroke="#fff" strokeWidth="1" strokeLinecap="round" opacity=".8" />
    <circle cx="27" cy="28" r="1.2" fill="#43A047" />
    <circle cx="10" cy="28.5" r="1" fill="#43A047" />
    <path d="M6 33c2 4 6 6.5 10 7" stroke="#fff" strokeWidth="1.6" strokeLinecap="round" fill="none" opacity=".3" />
  </Svg>
);

/** 카페/디저트: 크레마 커피 잔 + 크루아상 */
const Cafe = ({ size }: { size: number }) => (
  <Svg size={size}>
    <defs>
      <linearGradient id="ci-cf-cup" x1="0" y1="0" x2="1" y2="0">
        <stop offset="0" stopColor="#FFFFFF" />
        <stop offset="1" stopColor="#E8E3DD" />
      </linearGradient>
      <radialGradient id="ci-cf-crema" cx=".45" cy=".4" r=".7">
        <stop offset="0" stopColor="#E9B98A" />
        <stop offset="1" stopColor="#8D5A33" />
      </radialGradient>
      <linearGradient id="ci-cf-crois" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stopColor="#FFCB6B" />
        <stop offset="1" stopColor="#D9822B" />
      </linearGradient>
    </defs>
    {/* 김 */}
    <g stroke="#CBD2D9" strokeWidth="1.8" strokeLinecap="round" fill="none">
      <path d="M13 9c-1.6-2 1.6-3.4 0-6" />
      <path d="M20 9c-1.6-2 1.6-3.4 0-6" />
    </g>
    {/* 받침 */}
    <ellipse cx="17" cy="37" rx="15" ry="4" fill="#D7CCC8" />
    {/* 잔 */}
    <path d="M5 14h24v10c0 7-5.4 12-12 12S5 31 5 24z" fill="url(#ci-cf-cup)" stroke="#D6CFC7" strokeWidth="1" />
    <path d="M29 17h2.5a5 5 0 0 1 0 10H28" stroke="#D6CFC7" strokeWidth="2.6" fill="none" />
    <ellipse cx="17" cy="14.5" rx="12" ry="3.4" fill="url(#ci-cf-crema)" />
    <path d="M13 14.5c1.5-1.4 4-1.6 6-.4-1.6.4-2.4 1-3 1.8-1-.8-1.8-1.2-3-1.4z" fill="#F3D9BC" />
    {/* 크루아상 */}
    <path d="M27 38c1-7 6-11 11-11s9 4 9 9c0 1.5-1 2-2.5 1.5C41 36 36 36 31 39.5c-2 1.3-4.2.6-4-1.5z" fill="url(#ci-cf-crois)" />
    <path d="M33 30.5l2 6.5M38 28.5l.5 7M42.5 30l-1.5 6" stroke="#B5651D" strokeWidth="1.2" strokeLinecap="round" opacity=".7" />
    <path d="M31 31c2-2 5-3 8-3" stroke="#fff" strokeWidth="1.3" strokeLinecap="round" fill="none" opacity=".55" />
  </Svg>
);

/** 술집: 거품 가득 맥주 조끼 + 라임 칵테일 글라스 */
const Bar = ({ size }: { size: number }) => (
  <Svg size={size}>
    <defs>
      <linearGradient id="ci-bar-beer" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stopColor="#FFD54F" />
        <stop offset="1" stopColor="#F59E0B" />
      </linearGradient>
      <linearGradient id="ci-bar-foam" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stopColor="#FFFDF5" />
        <stop offset="1" stopColor="#FCEBC4" />
      </linearGradient>
      <linearGradient id="ci-bar-cock" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stopColor="#B9F6CA" />
        <stop offset="1" stopColor="#34D399" />
      </linearGradient>
    </defs>
    {/* 칵테일 글라스 (뒤) */}
    <path d="M29 13h17l-8.5 11z" fill="url(#ci-bar-cock)" />
    <path d="M29 13h17" stroke="#9CA3AF" strokeWidth="1.2" />
    <path d="M37.5 24v12M33 37h9" stroke="#9CA3AF" strokeWidth="1.6" strokeLinecap="round" />
    <circle cx="44" cy="12" r="4.2" fill="#8BC34A" />
    <circle cx="44" cy="12" r="3" fill="#C5E1A5" />
    <path d="M44 9.4v5.2M41.6 12h4.8" stroke="#8BC34A" strokeWidth=".8" />
    {/* 맥주 조끼 */}
    <path d="M27 21h4.5a5 5 0 0 1 5 5v5a5 5 0 0 1-5 5H27" stroke="#E0B33A" strokeWidth="3" fill="none" />
    <rect x="5" y="16" width="23" height="27" rx="4" fill="url(#ci-bar-beer)" />
    <path d="M10 22v16M16.5 22v16M23 22v16" stroke="#fff" strokeWidth="1.6" strokeLinecap="round" opacity=".35" />
    <circle cx="12" cy="30" r="1" fill="#fff" opacity=".7" />
    <circle cx="20" cy="34" r=".8" fill="#fff" opacity=".7" />
    {/* 거품 */}
    <path
      d="M4 17.5c0-3 2.4-5 5-4.6.8-2.8 3.6-4.2 6.2-3.2 1.6-2.2 5-2.4 6.8-.4 2.8-.6 5.4 1.4 5.4 4.2 1.8.6 2.6 2.4 2 4.2-.4 1.2-1.6 1.8-3 1.8H7c-1.8 0-3-1-3-2z"
      fill="url(#ci-bar-foam)"
      stroke="#F1D9A0"
      strokeWidth="1"
    />
    <circle cx="13" cy="14" r="1.4" fill="#fff" />
    <circle cx="20.5" cy="12.5" r="1" fill="#fff" />
  </Svg>
);

/** 글로벌·아시안: 쌀국수 보울 + 고수 · 라임 */
const Global = ({ size }: { size: number }) => (
  <Svg size={size}>
    <defs>
      <linearGradient id="ci-gl-bowl" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stopColor="#4DD0C4" />
        <stop offset="1" stopColor="#0E9488" />
      </linearGradient>
      <radialGradient id="ci-gl-broth" cx=".45" cy=".4" r=".7">
        <stop offset="0" stopColor="#FFE8B8" />
        <stop offset="1" stopColor="#F2B45A" />
      </radialGradient>
    </defs>
    {/* 젓가락 */}
    <path d="M29 3 17 24M34 4 21 25" stroke="#A1662F" strokeWidth="2" strokeLinecap="round" />
    {/* 보울 */}
    <path d="M3 24h42c0 9.4-7.6 17-17 17h-8C10.6 41 3 33.4 3 24z" fill="url(#ci-gl-bowl)" />
    <path d="M9 30c3 0 3 2 6 2s3-2 6-2 3 2 6 2 3-2 6-2 3 2 6 2" stroke="#fff" strokeWidth="1.3" fill="none" opacity=".55" />
    <rect x="17" y="40" width="14" height="3" rx="1.5" fill="#0B7A70" />
    <ellipse cx="24" cy="24" rx="21" ry="5.5" fill="url(#ci-gl-broth)" />
    {/* 면 · 고기 */}
    <path d="M9 24c3-2 6 1 9-1s6 1 9-1 6 1 9-1" stroke="#FFF7E0" strokeWidth="1.6" fill="none" strokeLinecap="round" />
    <ellipse cx="17" cy="22.5" rx="4" ry="1.8" fill="#B5674A" />
    {/* 고수 */}
    <circle cx="28" cy="21.6" r="1.8" fill="#43A047" />
    <circle cx="30.4" cy="22.8" r="1.6" fill="#66BB6A" />
    <circle cx="26.6" cy="23.6" r="1.4" fill="#2E7D32" />
    {/* 라임 */}
    <path d="M35 24a5.5 5.5 0 0 1 11 0z" fill="#9CCC65" />
    <path d="M36.4 24a4.1 4.1 0 0 1 8.2 0z" fill="#DCEDC8" />
    <path d="M40.5 24v-3.6M40.5 24l-2.6-2.4M40.5 24l2.6-2.4" stroke="#9CCC65" strokeWidth=".8" />
  </Svg>
);

export const CATEGORY_ICONS = {
  전체: All,
  한식: Korean,
  고깃집: Meat,
  중식: Chinese,
  일식: Japanese,
  양식: Western,
  분식: Snack,
  "카페/디저트": Cafe,
  술집: Bar,
  "글로벌·아시안": Global,
} as const;

export type CategoryIconKey = keyof typeof CATEGORY_ICONS;

export default function CategoryIcon({ name, size = 46 }: { name: CategoryIconKey; size?: number }) {
  const Icon = CATEGORY_ICONS[name];
  return <Icon size={size} />;
}
