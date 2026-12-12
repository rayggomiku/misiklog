import { Suspense } from "react";
import { preconnect } from "react-dom";
import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import BottomNav from "@/components/BottomNav";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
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
  themeColor: "#ffffff",
  // 라이트 고정: 갤럭시 다크 모드에서 브라우저가 시스템 바 · 화면 바닥(캔버스)을 다른 색으로 칠하지 않도록
  colorScheme: "light",
  // 하단 탭바가 쓰는 env(safe-area-inset-bottom) 이 iPhone 홈 바 영역에서 실제 값을 갖도록
  viewportFit: "cover",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  // 모든 화면이 Supabase 를 부르므로 HTML 을 받자마자 연결(DNS·TLS)을 미리 열어 둔다
  preconnect(process.env.NEXT_PUBLIC_SUPABASE_URL!, { crossOrigin: "anonymous" });
  return (
    <html
      lang="ko"
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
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
        </div>
      </body>
    </html>
  );
}
