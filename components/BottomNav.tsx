"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Map, PenSquare, User } from "lucide-react";

const tabs = [
  { href: "/", label: "지도/검색", icon: Map },
  { href: "/write", label: "기록하기", icon: PenSquare },
  { href: "/mypage", label: "마이", icon: User },
] as const;

export default function BottomNav() {
  const pathname = usePathname();

  // 로그인·온보딩 화면에서는 탭바를 숨긴다
  if (pathname === "/login" || pathname === "/onboarding") return null;

  return (
    <nav className="fixed bottom-0 left-1/2 z-50 w-full max-w-[430px] -translate-x-1/2 border-t border-gray-200 bg-white pb-[env(safe-area-inset-bottom)]">
      <ul className="grid h-16 grid-cols-3">
        {tabs.map(({ href, label, icon: Icon }) => {
          const active =
            href === "/" ? pathname === "/" : pathname.startsWith(href);
          return (
            <li key={href}>
              <Link
                href={href}
                aria-current={active ? "page" : undefined}
                className={`flex h-full flex-col items-center justify-center gap-1 text-xs transition-colors active:bg-gray-50 ${
                  active ? "font-semibold text-orange-500" : "text-gray-400"
                }`}
              >
                <Icon size={24} strokeWidth={active ? 2.4 : 1.8} />
                {label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
