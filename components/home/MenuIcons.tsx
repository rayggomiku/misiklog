import type { ReactNode } from "react";

/**
 * 홈 [메뉴별] 컬러 그래픽 아이콘 — [업종별](CategoryIcons.tsx)과 같은 그림체:
 * 48×48 viewBox · 외곽선 없이 면 · 그라데이션 몸체 + 흰 하이라이트 선(opacity .3~.55) · 회색 김(#CBD2D9) · 작은 색 포인트.
 * 모티브: 스테이크 · 후라이드 치킨 · 버거 · 초밥 · 찌개 냄비 · 면 그릇 · 돼지 얼굴 · 떡볶이 · 카레 · 조각 케이크. id 는 'mi-' 접두로 겹치지 않게.
 */
const Svg = ({ size, children }: { size: number; children: ReactNode }) => (
  <svg viewBox="0 0 48 48" width={size} height={size} aria-hidden>
    {children}
  </svg>
);

/** 고기·구이 🥩: 지방 테두리 두른 뼈 스테이크 + 그릴 자국 */
const Meat = ({ size }: { size: number }) => (
  <Svg size={size}>
    <defs>
      <linearGradient id="mi-meat-fat" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" stopColor="#FFF4E6" />
        <stop offset="1" stopColor="#F5D2B0" />
      </linearGradient>
      <linearGradient id="mi-meat-lean" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" stopColor="#FF7A63" />
        <stop offset="1" stopColor="#D9363A" />
      </linearGradient>
    </defs>
    {/* 지방 테두리 */}
    <path
      d="M8 21c-2-8 5-15 14-15 6 0 9 3 14 3 6 0 10 5 9 12-1 9-8 14-15 18-6 3.5-13 3-17-2-3-3.5-4-9-5-16z"
      fill="url(#mi-meat-fat)"
    />
    {/* 살코기 */}
    <path
      d="M11.5 21.5c-1.4-6 3.6-11.5 10.5-11.5 4.8 0 7.6 2.6 11.6 2.6 4.6 0 7.6 3.8 6.8 9-.8 7-6.4 11-12 14.2-4.8 2.8-10 2.4-13-1.4-2.2-2.8-3-6.8-3.9-12.9z"
      fill="url(#mi-meat-lean)"
    />
    {/* 마블링 */}
    <path d="M17 17c3 1 5 .5 7-1M21 28c2.5.5 5-.5 7-2.5M30 18c1.5 1.4 3.4 1.8 5.4 1.2" stroke="#FFD9CC" strokeWidth="1.2" strokeLinecap="round" fill="none" opacity=".8" />
    {/* 뼈 */}
    <circle cx="16" cy="25" r="4.4" fill="#FFF8EC" />
    <circle cx="16" cy="25" r="2" fill="#F2D4B0" />
    {/* 그릴 자국 */}
    <path d="M22 34l12-12M27 36l10-10M19 29l10-10" stroke="#8E2A1F" strokeWidth="1.6" strokeLinecap="round" opacity=".35" />
    {/* 하이라이트 */}
    <path d="M12 15c2-4 6-6.5 10.5-6.5" stroke="#fff" strokeWidth="1.8" strokeLinecap="round" fill="none" opacity=".55" />
  </Svg>
);

/**
 * 울퉁불퉁한 튀김 외곽선: 타원 둘레를 bumps 개로 나눠 바깥으로 살짝 부푼 곡선으로 잇는다.
 * (모듈을 읽을 때 한 번 계산 — 서버 · 브라우저 결과가 같다)
 */
function crispy(cx: number, cy: number, rx: number, ry: number, bumps: number, tilt = 0) {
  const r1 = (n: number) => Math.round(n * 10) / 10;
  const pt = (a: number, k: number) => [r1(cx + Math.cos(a + tilt) * rx * k), r1(cy + Math.sin(a + tilt) * ry * k)];
  let d = "";
  for (let i = 0; i < bumps; i++) {
    const a = (i / bumps) * Math.PI * 2;
    const mid = ((i + 0.5) / bumps) * Math.PI * 2;
    const [x, y] = pt(a, 1);
    const [qx, qy] = pt(mid, 1.16 + (i % 3) * 0.04);
    d += i === 0 ? `M${x} ${y}` : "";
    const [nx, ny] = pt(((i + 1) / bumps) * Math.PI * 2, 1);
    d += `Q${qx} ${qy} ${nx} ${ny}`;
  }
  return d + "Z";
}
const CK_BACK = crispy(31, 19, 11, 8.5, 9, 0.3);
const CK_LEFT = crispy(16.5, 24, 11, 9, 9, -0.2);
const CK_FRONT = crispy(29, 29, 10, 7.5, 8, 0.6);

/** 치킨: 체크무늬 종이 트레이에 담긴 후라이드 치킨 조각들 */
const Chicken = ({ size }: { size: number }) => (
  <Svg size={size}>
    <defs>
      <radialGradient id="mi-ck-fry" cx=".38" cy=".32" r=".8">
        <stop offset="0" stopColor="#FFCF7A" />
        <stop offset=".6" stopColor="#E8952F" />
        <stop offset="1" stopColor="#B9651E" />
      </radialGradient>
      <linearGradient id="mi-ck-tray" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stopColor="#FFFFFF" />
        <stop offset="1" stopColor="#F1ECE6" />
      </linearGradient>
    </defs>
    {/* 치킨 조각 (뒤 → 앞) */}
    <path d={CK_BACK} fill="url(#mi-ck-fry)" />
    <path d={CK_LEFT} fill="url(#mi-ck-fry)" />
    <path d={CK_FRONT} fill="url(#mi-ck-fry)" />
    {/* 바삭한 튀김옷 결 */}
    <g fill="#A65316" opacity=".4">
      <circle cx="13" cy="22" r="1" />
      <circle cx="19" cy="26.5" r="1.1" />
      <circle cx="16" cy="29" r=".8" />
      <circle cx="29" cy="16" r="1" />
      <circle cx="35" cy="19.5" r=".9" />
      <circle cx="26" cy="29" r="1" />
      <circle cx="32.5" cy="31" r=".9" />
    </g>
    <g fill="#FFE6B8">
      <circle cx="15.5" cy="20" r=".9" />
      <circle cx="31" cy="14.5" r=".8" />
      <circle cx="28.5" cy="26.5" r=".8" />
    </g>
    {/* 종이 트레이 (빨간 체크) */}
    <path d="M4 31h40l-3.4 11.2c-.4 1.1-1.4 1.8-2.6 1.8H10c-1.2 0-2.2-.7-2.6-1.8z" fill="url(#mi-ck-tray)" />
    <g fill="#E53935" opacity=".85">
      <path d="M8 31h5l-.6 13H8.9z" />
      <path d="M18 31h5v13h-5.4z" />
      <path d="M28 31h5l-.6 13H28z" />
      <path d="M38 31h5l-2.2 13H37.4z" />
    </g>
    <path d="M4 31h40" stroke="#C62828" strokeWidth="1.4" strokeLinecap="round" />
    {/* 하이라이트 */}
    <path d="M9 21c1.2-3.6 4.4-6 8-6.4" stroke="#fff" strokeWidth="1.8" strokeLinecap="round" fill="none" opacity=".55" />
  </Svg>
);

/** 피자·버거 🍔: 참깨 번 · 양상추 · 치즈 · 패티 · 토마토 */
const Burger = ({ size }: { size: number }) => (
  <Svg size={size}>
    <defs>
      <linearGradient id="mi-bg-bun" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stopColor="#FFCB6B" />
        <stop offset="1" stopColor="#E08A2E" />
      </linearGradient>
      <linearGradient id="mi-bg-patty" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stopColor="#8D5A3B" />
        <stop offset="1" stopColor="#5D3A26" />
      </linearGradient>
    </defs>
    {/* 윗 번 */}
    <path d="M5 21c0-8.5 8.5-14 19-14s19 5.5 19 14c0 1.4-1 2-2.4 2H7.4C6 23 5 22.4 5 21z" fill="url(#mi-bg-bun)" />
    <g fill="#FFF5DE">
      <ellipse cx="16" cy="13" rx="1.3" ry=".8" transform="rotate(-20 16 13)" />
      <ellipse cx="24" cy="11" rx="1.3" ry=".8" />
      <ellipse cx="31.5" cy="13.5" rx="1.3" ry=".8" transform="rotate(20 31.5 13.5)" />
      <ellipse cx="20" cy="17" rx="1.2" ry=".7" transform="rotate(-10 20 17)" />
      <ellipse cx="28" cy="17.2" rx="1.2" ry=".7" transform="rotate(10 28 17.2)" />
    </g>
    {/* 양상추 */}
    <path d="M5 23.5c2 2 3.5-1 5.5 1s3.5-1 5.5 1 3.5-1 5.5 1 3.5-1 5.5 1 3.5-1 5.5 1 3.5-1 5.5 1V27H5z" fill="#66BB6A" />
    {/* 토마토 */}
    <rect x="6" y="26" width="36" height="3" rx="1.5" fill="#E53935" />
    {/* 치즈 */}
    <path d="M6 28.5h36l-6 4.5-3-2.5-5 4-4-3.5-5 3.5-3.5-3-5 3z" fill="#FFC93C" />
    {/* 패티 */}
    <rect x="5" y="30.5" width="38" height="5.5" rx="2.75" fill="url(#mi-bg-patty)" />
    {/* 아랫 번 */}
    <path d="M6 36.5h36v2.5c0 2.2-1.8 4-4 4H10c-2.2 0-4-1.8-4-4z" fill="url(#mi-bg-bun)" />
    {/* 하이라이트 */}
    <path d="M10.5 15c2.5-3.5 7-5.6 12-5.9" stroke="#fff" strokeWidth="1.8" strokeLinecap="round" fill="none" opacity=".55" />
  </Svg>
);

/** 돈까스·회 🍣: 연어 니기리 한 점 */
const Sushi = ({ size }: { size: number }) => (
  <Svg size={size}>
    <g transform="translate(24 27) scale(1.12) translate(-24 -27)">
    <defs>
      <linearGradient id="mi-su-salmon" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" stopColor="#FFB38A" />
        <stop offset="1" stopColor="#FF6B3D" />
      </linearGradient>
      <linearGradient id="mi-su-rice" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stopColor="#FFFFFF" />
        <stop offset="1" stopColor="#EFE8DA" />
      </linearGradient>
    </defs>
    {/* 밥 */}
    <rect x="7" y="24" width="34" height="15" rx="7.5" fill="url(#mi-su-rice)" />
    <g fill="#E3DACA">
      <ellipse cx="13" cy="33" rx="1.4" ry=".9" />
      <ellipse cx="20" cy="35.5" rx="1.4" ry=".9" />
      <ellipse cx="28" cy="34" rx="1.4" ry=".9" />
      <ellipse cx="35" cy="35" rx="1.4" ry=".9" />
    </g>
    {/* 연어 */}
    <path d="M5 25c1.5-8 10-13 21-12.5 9 .5 16 4.5 17 10.5.3 2-1 3-3 3H8c-2 0-3.4-.4-3-1z" fill="url(#mi-su-salmon)" />
    <g stroke="#FFE9DD" strokeWidth="1.5" strokeLinecap="round" opacity=".95">
      <path d="M14 16.5l2.5 8.5M21 14.2l2 10.8M28.5 14l1.5 11M35.5 16l1 9.5" />
    </g>
    {/* 하이라이트 */}
    <path d="M9 19c3.5-3.5 9-5 14-5" stroke="#fff" strokeWidth="1.8" strokeLinecap="round" fill="none" opacity=".55" />
    </g>
  </Svg>
);

/** 찜·탕·찌개 🍲: 김 오르는 냄비 + 빨간 국물 · 두부 · 파 */
const Stew = ({ size }: { size: number }) => (
  <Svg size={size}>
    <defs>
      <linearGradient id="mi-st-pot" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stopColor="#FF8A65" />
        <stop offset="1" stopColor="#D84315" />
      </linearGradient>
      <radialGradient id="mi-st-soup" cx=".45" cy=".4" r=".7">
        <stop offset="0" stopColor="#FF7A4D" />
        <stop offset="1" stopColor="#D9381E" />
      </radialGradient>
    </defs>
    {/* 김 */}
    <g stroke="#CBD2D9" strokeWidth="1.8" strokeLinecap="round" fill="none">
      <path d="M17 12c-1.6-2 1.6-3.4 0-6" />
      <path d="M24 11c-1.6-2 1.6-3.4 0-6" />
      <path d="M31 12c-1.6-2 1.6-3.4 0-6" />
    </g>
    {/* 손잡이 */}
    <rect x="2" y="23" width="6" height="3.4" rx="1.7" fill="#BF360C" />
    <rect x="40" y="23" width="6" height="3.4" rx="1.7" fill="#BF360C" />
    {/* 냄비 */}
    <path d="M6 20h36v12c0 5.5-4.5 10-10 10H16c-5.5 0-10-4.5-10-10z" fill="url(#mi-st-pot)" />
    <ellipse cx="24" cy="20" rx="18" ry="5" fill="url(#mi-st-soup)" />
    {/* 두부 · 파 · 고기 */}
    <rect x="11" y="17" width="6" height="5" rx="1.2" fill="#FFF8EC" transform="rotate(-8 14 19.5)" />
    <rect x="28" y="17.2" width="6" height="5" rx="1.2" fill="#FFF8EC" transform="rotate(10 31 19.7)" />
    <ellipse cx="22" cy="21" rx="3" ry="1.4" fill="#8D4A32" />
    <circle cx="19.5" cy="18" r="1.3" fill="#43A047" />
    <circle cx="25.5" cy="17.4" r="1.1" fill="#66BB6A" />
    <circle cx="36" cy="21.4" r="1" fill="#43A047" />
    {/* 하이라이트 */}
    <path d="M10 29c1 4.5 4 8 8.5 9.5" stroke="#fff" strokeWidth="1.6" strokeLinecap="round" fill="none" opacity=".35" />
  </Svg>
);

/** 국밥·국수 🍜: 김 오르는 면 그릇 + 젓가락 · 달걀 · 어묵 */
const Noodle = ({ size }: { size: number }) => (
  <Svg size={size}>
    <defs>
      <linearGradient id="mi-nd-bowl" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stopColor="#FF7043" />
        <stop offset="1" stopColor="#C62828" />
      </linearGradient>
      <radialGradient id="mi-nd-broth" cx=".45" cy=".4" r=".7">
        <stop offset="0" stopColor="#FFE8B8" />
        <stop offset="1" stopColor="#F2B45A" />
      </radialGradient>
    </defs>
    {/* 김 */}
    <g stroke="#CBD2D9" strokeWidth="1.8" strokeLinecap="round" fill="none">
      <path d="M12 14c-1.6-2 1.6-3.4 0-6" />
      <path d="M19 13c-1.6-2 1.6-3.4 0-6" />
    </g>
    {/* 젓가락 */}
    <path d="M30 3 21 24M36 4 24 25" stroke="#A1662F" strokeWidth="2" strokeLinecap="round" />
    {/* 그릇 */}
    <path d="M3 24h42c0 9.4-7.6 17-17 17h-8C10.6 41 3 33.4 3 24z" fill="url(#mi-nd-bowl)" />
    <path d="M10 31h28" stroke="#fff" strokeWidth="1.4" strokeDasharray="3 2.4" strokeLinecap="round" opacity=".5" />
    <rect x="17" y="40" width="14" height="3" rx="1.5" fill="#A62020" />
    <ellipse cx="24" cy="24" rx="21" ry="5.5" fill="url(#mi-nd-broth)" />
    {/* 면 */}
    <path d="M8 24c3-2 6 1 9-1s6 1 9-1 6 1 9-1 3 .5 5-.5" stroke="#FFF7E0" strokeWidth="1.6" fill="none" strokeLinecap="round" />
    {/* 반숙 달걀 · 어묵 · 파 */}
    <ellipse cx="33" cy="22.8" rx="4" ry="2.4" fill="#fff" />
    <circle cx="33" cy="22.8" r="1.6" fill="#FFB300" />
    <ellipse cx="14" cy="22.6" rx="3.2" ry="1.9" fill="#FFF8F2" />
    <path d="M12.6 22.6c.8-1 2.2-1 2.8.2" stroke="#F06292" strokeWidth=".9" fill="none" strokeLinecap="round" />
    <circle cx="23" cy="25" r="1.1" fill="#43A047" />
    <circle cx="26" cy="21.6" r=".9" fill="#66BB6A" />
    {/* 하이라이트 */}
    <path d="M8 30c2 4.5 6 7.6 11 8.4" stroke="#fff" strokeWidth="1.6" strokeLinecap="round" fill="none" opacity=".3" />
  </Svg>
);

/** 족발·보쌈 🐷: 돼지 얼굴 (귀는 얼굴 윗부분에 겹쳐 붙임) */
const Pig = ({ size }: { size: number }) => (
  <Svg size={size}>
    <defs>
      <radialGradient id="mi-pig-face" cx=".42" cy=".35" r=".75">
        <stop offset="0" stopColor="#FFD3DE" />
        <stop offset="1" stopColor="#F48FB1" />
      </radialGradient>
      <linearGradient id="mi-pig-snout" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stopColor="#FFB3C8" />
        <stop offset="1" stopColor="#EC7FA2" />
      </linearGradient>
    </defs>
    {/* 귀: 밑변이 얼굴 안쪽에 들어가도록 (얼굴이 위에 덮는다) */}
    <path d="M8.5 21 6.6 6.4c-.2-1.4 1.2-2.3 2.4-1.6L22 13.5z" fill="#F48FB1" />
    <path d="M39.5 21l1.9-14.6c.2-1.4-1.2-2.3-2.4-1.6L26 13.5z" fill="#F48FB1" />
    <path d="M10.6 16.5 9.6 8.8l7.4 5z" fill="#E57399" opacity=".7" />
    <path d="M37.4 16.5l1-7.7-7.4 5z" fill="#E57399" opacity=".7" />
    {/* 얼굴 */}
    <ellipse cx="24" cy="27" rx="18" ry="15.5" fill="url(#mi-pig-face)" />
    {/* 볼 */}
    <ellipse cx="12" cy="31" rx="3" ry="2" fill="#F06292" opacity=".35" />
    <ellipse cx="36" cy="31" rx="3" ry="2" fill="#F06292" opacity=".35" />
    {/* 눈 */}
    <circle cx="16.5" cy="23" r="2" fill="#4A3A3A" />
    <circle cx="31.5" cy="23" r="2" fill="#4A3A3A" />
    <circle cx="17.1" cy="22.4" r=".6" fill="#fff" />
    <circle cx="32.1" cy="22.4" r=".6" fill="#fff" />
    {/* 코 */}
    <ellipse cx="24" cy="32" rx="7.5" ry="5.5" fill="url(#mi-pig-snout)" />
    <ellipse cx="21.2" cy="32" rx="1.5" ry="2.1" fill="#C2185B" opacity=".75" />
    <ellipse cx="26.8" cy="32" rx="1.5" ry="2.1" fill="#C2185B" opacity=".75" />
    {/* 하이라이트 */}
    <path d="M11 19.5c2.5-4.3 7-6.8 12-7" stroke="#fff" strokeWidth="1.8" strokeLinecap="round" fill="none" opacity=".55" />
  </Svg>
);

/** 떡볶이·분식: 흰 접시에 빨간 양념 떡볶이 · 어묵 · 파 · 깨 */
const Tteokbokki = ({ size }: { size: number }) => (
  <Svg size={size}>
    <defs>
      <linearGradient id="mi-tb-plate" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stopColor="#FFFFFF" />
        <stop offset="1" stopColor="#E6E1DA" />
      </linearGradient>
      <radialGradient id="mi-tb-sauce" cx=".45" cy=".4" r=".7">
        <stop offset="0" stopColor="#FF5A3C" />
        <stop offset="1" stopColor="#C62828" />
      </radialGradient>
      <linearGradient id="mi-tb-tteok" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stopColor="#FF8A5C" />
        <stop offset="1" stopColor="#D9381E" />
      </linearGradient>
    </defs>
    {/* 김 */}
    <g stroke="#CBD2D9" strokeWidth="1.8" strokeLinecap="round" fill="none">
      <path d="M18 12c-1.6-2 1.6-3.4 0-6" />
      <path d="M26 11c-1.6-2 1.6-3.4 0-6" />
    </g>
    {/* 접시 + 양념 */}
    <ellipse cx="24" cy="33" rx="21.5" ry="10" fill="#D6CFC7" />
    <ellipse cx="24" cy="31.5" rx="21.5" ry="9.5" fill="url(#mi-tb-plate)" />
    <ellipse cx="24" cy="31" rx="17" ry="7" fill="url(#mi-tb-sauce)" />
    {/* 어묵 (뒤) */}
    <path d="M27 18.5l9 1.6-1.4 6.4-9-1.6z" fill="#F2C98A" />
    <path d="M27.6 20.6l7.6 1.4" stroke="#D99A4E" strokeWidth=".9" strokeLinecap="round" />
    {/* 떡 */}
    <g fill="url(#mi-tb-tteok)">
      <rect x="9" y="22" width="14" height="5.4" rx="2.7" transform="rotate(-14 16 24.7)" />
      <rect x="19" y="24" width="14" height="5.4" rx="2.7" transform="rotate(12 26 26.7)" />
      <rect x="12" y="28" width="14" height="5.4" rx="2.7" transform="rotate(6 19 30.7)" />
      <rect x="26" y="28.5" width="13" height="5.4" rx="2.7" transform="rotate(-10 32.5 31.2)" />
    </g>
    {/* 떡 윤기 */}
    <g stroke="#FFD2C2" strokeWidth="1.1" strokeLinecap="round" opacity=".9">
      <path d="M12 23.6l7-1.8" />
      <path d="M22 25.6l6.4 1.4" />
      <path d="M15 29.4l6.6.7" />
      <path d="M29 29.8l6-1" />
    </g>
    {/* 파 · 깨 */}
    <circle cx="24" cy="23.4" r="1.3" fill="#43A047" />
    <circle cx="36.5" cy="27.5" r="1.1" fill="#66BB6A" />
    <circle cx="10.5" cy="30.5" r="1.1" fill="#43A047" />
    <g fill="#FFF3D6">
      <circle cx="18" cy="27" r=".5" />
      <circle cx="29" cy="27.8" r=".5" />
      <circle cx="21.5" cy="33.5" r=".5" />
      <circle cx="33" cy="33" r=".5" />
    </g>
    {/* 하이라이트 */}
    <path d="M6.5 28c2-2.6 5-4.2 8.5-4.8" stroke="#fff" strokeWidth="1.6" strokeLinecap="round" fill="none" opacity=".55" />
  </Svg>
);

/** 아시안 🍛: 접시에 흰 밥 + 카레 · 당근 · 감자 + 스푼 */
const Curry = ({ size }: { size: number }) => (
  <Svg size={size}>
    <defs>
      <linearGradient id="mi-cu-plate" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stopColor="#FFFFFF" />
        <stop offset="1" stopColor="#E6E1DA" />
      </linearGradient>
      <radialGradient id="mi-cu-curry" cx=".45" cy=".4" r=".7">
        <stop offset="0" stopColor="#F7B23B" />
        <stop offset="1" stopColor="#C77414" />
      </radialGradient>
    </defs>
    {/* 스푼 */}
    <rect x="35" y="4" width="2.4" height="14" rx="1.2" transform="rotate(30 36.2 11)" fill="#B0B7C0" />
    <ellipse cx="40.5" cy="17.5" rx="3" ry="4.4" transform="rotate(30 40.5 17.5)" fill="#9CA3AF" />
    {/* 접시 */}
    <ellipse cx="24" cy="31" rx="21" ry="11" fill="#D6CFC7" />
    <ellipse cx="24" cy="29.5" rx="21" ry="10.5" fill="url(#mi-cu-plate)" />
    {/* 카레 */}
    <path d="M24 21c8 0 15 3 15 8.5S32 38 24 38c-3 0-4-2-3.5-5s.5-5-1-7.5S20 21 24 21z" fill="url(#mi-cu-curry)" />
    {/* 밥 */}
    <path d="M9 29c0-5 4.5-8 10-8 3 0 4.8 1.4 4 4-.6 2-.2 4 .4 6 .8 3-.4 6-4.4 6C13.5 37 9 34 9 29z" fill="#FFFDF7" />
    <g fill="#ECE4D4">
      <ellipse cx="14" cy="28" rx="1.3" ry=".8" />
      <ellipse cx="18" cy="32.5" rx="1.3" ry=".8" />
      <ellipse cx="16.5" cy="25" rx="1.2" ry=".7" />
    </g>
    {/* 당근 · 감자 */}
    <rect x="28" y="25" width="4.2" height="4.2" rx="1" fill="#FF7043" transform="rotate(15 30 27)" />
    <rect x="31" y="30.5" width="4.4" height="4.4" rx="1.2" fill="#FFE29A" transform="rotate(-10 33 32.7)" />
    <rect x="25" y="31.5" width="3.6" height="3.6" rx="1" fill="#FF8A65" transform="rotate(-20 26.8 33.3)" />
    <circle cx="35.5" cy="26.5" r="1" fill="#43A047" />
    {/* 하이라이트 */}
    <path d="M7 25c2.5-3 6-4.8 10-5.4" stroke="#fff" strokeWidth="1.6" strokeLinecap="round" fill="none" opacity=".55" />
  </Svg>
);

/** 카페·디저트 🍰: 딸기 생크림 조각 케이크 (뾰족한 끝이 왼쪽, 옆면에 시트 · 크림 층) */
const Cake = ({ size }: { size: number }) => (
  <Svg size={size}>
    <defs>
      <linearGradient id="mi-cake-side" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stopColor="#FFE3A8" />
        <stop offset="1" stopColor="#F0B055" />
      </linearGradient>
      <linearGradient id="mi-cake-top" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" stopColor="#FFFFFF" />
        <stop offset="1" stopColor="#F4EEE7" />
      </linearGradient>
      <linearGradient id="mi-cake-back" x1="0" y1="0" x2="1" y2="0">
        <stop offset="0" stopColor="#FFF8F0" />
        <stop offset="1" stopColor="#E9DFD4" />
      </linearGradient>
      <radialGradient id="mi-cake-berry" cx=".4" cy=".35" r=".7">
        <stop offset="0" stopColor="#FF6B7A" />
        <stop offset="1" stopColor="#D81B3C" />
      </radialGradient>
    </defs>
    {/* 접시 */}
    <ellipse cx="24" cy="41" rx="20" ry="4" fill="#E3DCD3" />
    {/* 뒷면(케이크 바깥 크림) */}
    <path d="M35 20.5l7-6.5v17.5L35 38z" fill="url(#mi-cake-back)" />
    {/* 옆면: 시트 2층 + 크림 · 딸기잼 층 */}
    <path d="M7 25l28-4.5V38L7 41z" fill="url(#mi-cake-side)" />
    <path d="M7 31l28-4.5v3L7 34z" fill="#FFF8EE" />
    <path d="M7 34l28-4.5" stroke="#FF8FA0" strokeWidth="1.2" opacity=".8" />
    {/* 윗면 크림 */}
    <path d="M7 25l28-4.5 7-6.5z" fill="url(#mi-cake-top)" />
    <path d="M7 25l28-4.5 7-6.5" stroke="#FFFFFF" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" fill="none" />
    {/* 크림 위 딸기 */}
    <ellipse cx="31" cy="19.6" rx="4.2" ry="2.2" fill="#FFFFFF" />
    <path d="M31 19.5c-3 0-4.8-2.9-4-5.5.8-2.2 3-3.1 4-3.1s3.2.9 4 3.1c.8 2.6-1 5.5-4 5.5z" fill="url(#mi-cake-berry)" />
    <path d="M28.4 11.1c.9.8 1.7 1.1 2.6 1.1s1.7-.3 2.6-1.1c-.5-1.2-1.5-1.9-2.6-1.9s-2.1.7-2.6 1.9z" fill="#43A047" />
    <g fill="#FFE3A3">
      <circle cx="29.8" cy="15.1" r=".45" />
      <circle cx="32.4" cy="15.5" r=".45" />
      <circle cx="31" cy="17.5" r=".45" />
    </g>
    {/* 하이라이트 */}
    <path d="M10 28.4l10-1.6" stroke="#fff" strokeWidth="1.6" strokeLinecap="round" opacity=".55" />
    <path d="M28.6 13.5c.4-1 1.1-1.7 2-1.9" stroke="#fff" strokeWidth="1.1" strokeLinecap="round" fill="none" opacity=".6" />
  </Svg>
);

/** lib/menuCategories.ts 의 key → 아이콘 */
export const MENU_ICONS: Record<string, ({ size }: { size: number }) => ReactNode> = {
  meat: Meat,
  chicken: Chicken,
  pizza: Burger,
  katsu: Sushi,
  stew: Stew,
  noodle: Noodle,
  jokbal: Pig,
  snack: Tteokbokki,
  asian: Curry,
  dessert: Cake,
};

/** 메뉴 key 에 맞는 아이콘 (없는 key 면 null — 부르는 쪽에서 이모지로 대체) */
export default function MenuIcon({ name, size = 46 }: { name: string; size?: number }) {
  const Icon = MENU_ICONS[name];
  return Icon ? <Icon size={size} /> : null;
}
