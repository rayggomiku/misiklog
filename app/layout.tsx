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
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#ffffff",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="ko"
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      {/* PC에서는 좌우 여백이 연한 회색, 가운데 430px 모바일 프레임 */}
      <body className="min-h-full bg-gray-100">
        <div className="relative mx-auto flex min-h-dvh w-full max-w-[430px] flex-col bg-white shadow-sm">
          {/* 하단 탭바(64px)에 내용이 가려지지 않도록 아래 여백 확보 */}
          <main className="flex-1 pb-[calc(4rem+env(safe-area-inset-bottom))]">
            {children}
          </main>
          <BottomNav />
        </div>
      </body>
    </html>
  );
}
