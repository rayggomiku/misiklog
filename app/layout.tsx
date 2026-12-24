import { Suspense } from "react";
import { preconnect } from "react-dom";
import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import BottomNav from "@/components/BottomNav";
import SaveFeedbackToast from "@/components/SaveFeedbackToast";
import ThemeScript from "@/components/ThemeScript";
import { ThemeSync } from "@/components/ThemeControl";
import { THEME_COLORS } from "@/lib/theme";
import "./globals.css";

/**
 * 앱 전체 글꼴: Pretendard 하나 (가변 글꼴 1개로 모든 굵기). globals.css 의 --font-sans 가 이 값을 쓴다.
 * 약 2MB 라 미리 받지 않고 글자를 먼저 보여 준 뒤 바꾼다 (기기 기본 한글 글꼴 → Pretendard).
 */
const pretendard = localFont({
  src: "../assets/fonts/PretendardVariable.woff2",
  variable: "--font-pretendard",
  weight: "45 920",
  display: "swap",
  preload: false,
  fallback: ["-apple-system", "BlinkMacSystemFont", "Apple SD Gothic Neo", "Noto Sans KR", "sans-serif"],
});

export const metadata: Metadata = {
  title: "스푼마크",
  description: "별점 인플레이션 없는 신뢰도 기반 미식 기록 및 지도 아카이빙",
  applicationName: "스푼마크",
  // app/manifest.ts 는 Next.js 가 자동으로 <link rel="manifest"> 로 연결한다
  icons: {
    icon: [
      { url: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
      { url: "/icons/icon.svg", type: "image/svg+xml" },
    ],
    apple: [{ url: "/icons/apple-touch-icon.png", sizes: "180x180", type: "image/png" }],
  },
  // iOS 홈 화면에 추가했을 때 주소창 없이 앱처럼 열리게
  appleWebApp: {
    capable: true,
    title: "스푼마크",
    statusBarStyle: "default",
  },
  formatDetection: { telephone: false },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  // 안드로이드 상단 상태바 · 하단 시스템 바 · 작업 전환 화면 색.
  // 오렌지로 두면 갤럭시(Chrome·삼성 인터넷·홈 화면 앱)에서 상·하단 바가 주황색으로 칠해지므로 앱 배경과 같은 흰색
  // (iPhone 은 이 값을 상태바에 쓰지 않음 — appleWebApp.statusBarStyle 'default' = 흰 바탕)
  // 기본은 기기 설정 기준 (라이트 흰색 · 다크 앱 바탕색). 앱에서 테마를 직접 고르면 ThemeScript · lib/theme.ts 가 이 값을 바꾼다
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: THEME_COLORS.light },
    { media: "(prefers-color-scheme: dark)", color: THEME_COLORS.dark },
  ],
  // 라이트 · 다크 둘 다 지원 — 실제 값은 <html style="color-scheme"> 로 테마에 맞춰 정한다
  colorScheme: "light dark",
  // 하단 탭바가 쓰는 env(safe-area-inset-bottom) 이 iPhone 홈 바 영역에서 실제 값을 갖도록
  viewportFit: "cover",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  // 모든 화면이 Supabase 를 부르므로 HTML 을 받자마자 연결(DNS·TLS)을 미리 열어 둔다
  preconnect(process.env.NEXT_PUBLIC_SUPABASE_URL!, { crossOrigin: "anonymous" });
  return (
    // 테마(class="dark" · data-theme)는 그리기 전에 ThemeScript 가 붙이므로 서버 HTML 과 달라도 경고하지 않는다
    <html lang="ko" className={`${pretendard.variable} h-full antialiased`} suppressHydrationWarning>
      <head>
        <ThemeScript />
      </head>
      {/* PC에서는 좌우 여백이 연한 회색, 가운데 430px 모바일 프레임.
          폰(430px 이하)에서는 바닥도 흰색 — 주소창이 접히며 생기는 하단 틈 · 제스처 바 뒤에 회색/다른 색이 비치지 않도록 */}
      <body className="min-h-full bg-white min-[431px]:bg-gray-100">
        <div className="relative mx-auto flex min-h-dvh w-full max-w-[430px] flex-col bg-white shadow-sm">
          {/* 떠 있는 하단 탭바에 내용이 가려지지 않도록 아래 여백 확보 (--nav-space, globals.css) */}
          <main className="flex-1 pb-[var(--nav-space)]">
            {children}
          </main>
          {/* 탭바는 현재 주소(usePathname)를 읽으므로, /places/[id] 같은 동적 경로를 위해 Suspense 로 감싼다 */}
          <Suspense fallback={null}>
            <BottomNav />
          </Suspense>
          {/* 기록 저장 직후 피드백 + [되돌리기] (화면을 옮겨도 이어서 보이게 레이아웃에 한 번) */}
          <SaveFeedbackToast />
          <ThemeSync />
        </div>
      </body>
    </html>
  );
}
