"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { House, Map, PenSquare, User } from "lucide-react";

const tabs = [
  { href: "/", label: "홈", icon: House },
  { href: "/map", label: "지도", icon: Map },
  { href: "/write", label: "기록", icon: PenSquare },
  { href: "/mypage", label: "마이", icon: User },
] as const;

/**
 * 전 페이지 공통 하단 탭바: 화면 아래에 살짝 떠 있는 반투명 알약(pill) 모양 4탭.
 * 차지하는 높이는 globals.css 의 --nav-space 와 맞춘다.
 */
export default function BottomNav() {
  const pathname = usePathname();

  // 로그인·온보딩 화면에서는 탭바를 숨긴다
  if (pathname === "/login" || pathname === "/onboarding") return null;

  return (
    <nav
      aria-label="주요 메뉴"
      className="fixed bottom-[calc(0.75rem+env(safe-area-inset-bottom))] left-1/2 z-50 w-[calc(100%-2rem)] max-w-[398px] -translate-x-1/2 rounded-full border border-white/70 bg-white/80 shadow-[0_8px_28px_rgba(0,0,0,0.12)] backdrop-blur-md"
    >
      <ul className="grid h-16 grid-cols-4 px-1.5">
        {tabs.map(({ href, label, icon: Icon }) => {
          // 설정 화면은 마이페이지에서 들어가므로 '마이' 탭으로 표시
          const active =
            href === "/" ? pathname === "/" : pathname.startsWith(href) || (href === "/mypage" && pathname.startsWith("/settings"));
          return (
            <li key={href} className="flex items-center justify-center">
              <Link
                href={href}
                aria-current={active ? "page" : undefined}
                className={`flex h-[52px] w-full flex-col items-center justify-center gap-0.5 rounded-full text-[11px] transition-colors ${
                  active ? "bg-orange-50 font-semibold text-orange-500" : "text-gray-500 active:bg-gray-100/70"
                }`}
              >
                <Icon size={22} strokeWidth={active ? 2.4 : 1.8} />
                {label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
