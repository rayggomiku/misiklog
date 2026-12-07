"use client";

import { useState } from "react";
import Link from "next/link";
import {
  Beef,
  Beer,
  Coffee,
  CookingPot,
  Fish,
  Globe,
  LayoutGrid,
  Navigation,
  Pizza,
  Sandwich,
  Soup,
  type LucideIcon,
} from "lucide-react";
import { HOME_TABS, NEARBY_TAB } from "@/lib/homeRegions";
import { MENU_CATEGORIES } from "@/lib/menuCategories";
import { GLOBAL_CATEGORY, MEAT_CATEGORY } from "@/lib/categories";

/** [업종별] places.category 표준 + 전체 */
const TYPE_ITEMS: { label: string; icon: LucideIcon; bg: string; fg: string }[] = [
  { label: "전체", icon: LayoutGrid, bg: "bg-gray-100", fg: "text-gray-600" },
  { label: "한식", icon: Soup, bg: "bg-[#FFF1E6]", fg: "text-[#E8590C]" },
  // 해산물·회는 정식 카테고리지만 홈 그리드에는 넣지 않는다 (/explore 탭·검색·지도에서만)
  { label: MEAT_CATEGORY, icon: Beef, bg: "bg-[#FBEAE5]", fg: "text-[#B23A1E]" },
  { label: "중식", icon: CookingPot, bg: "bg-[#FFECEC]", fg: "text-[#E03131]" },
  { label: "일식", icon: Fish, bg: "bg-[#EAF4FF]", fg: "text-[#3B82F6]" },
  { label: "양식", icon: Pizza, bg: "bg-[#FFF8DB]", fg: "text-[#D9A400]" },
  { label: "분식", icon: Sandwich, bg: "bg-[#FFEDF3]", fg: "text-[#D6336C]" },
  { label: "카페", icon: Coffee, bg: "bg-[#F4EDE6]", fg: "text-[#8B5E3C]" },
  { label: "술집", icon: Beer, bg: "bg-[#F3EEFF]", fg: "text-[#7048E8]" },
  // 주요 업종 외 음식(베트남·인도·태국·멕시칸 등 + 옛 '기타') — lib/categories.ts
  { label: GLOBAL_CATEGORY, icon: Globe, bg: "bg-[#EEF7EE]", fg: "text-[#2F9E44]" },
];

type Mode = "type" | "menu";

/** 카테고리 식당 리스트 화면 주소 (/explore) */
const exploreHref = (region: string, mode: Mode, value: string) =>
  `/explore?${new URLSearchParams({ region, mode: mode === "type" ? "category" : "menu", value })}`;

/**
 * 홈 본문: 지역 탭 → [업종별]/[메뉴별] 카테고리 아이콘.
 * 아이콘을 누르면 선택한 지역 기준 전용 리스트(/explore)로 넘어간다. 첫 화면은 '내 주변'.
 */
export default function HomeExplore() {
  const [regionKey, setRegionKey] = useState(NEARBY_TAB);
  const [mode, setMode] = useState<Mode>("type");

  return (
    <>
      {/* 지역 탭 (밑줄 인디케이터) */}
      <div className="sticky top-0 z-20 border-b border-gray-100 bg-white/95 backdrop-blur">
        <div className="flex gap-1 overflow-x-auto px-3 [scrollbar-width:none]" role="tablist" aria-label="지역">
          {HOME_TABS.map((tab) => {
            const active = tab === regionKey;
            return (
              <button
                key={tab}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setRegionKey(tab)}
                className={`relative flex h-12 shrink-0 items-center gap-1 px-2.5 text-[15px] transition-colors ${
                  active ? "font-bold text-gray-900" : "text-gray-400"
                }`}
              >
                {tab === NEARBY_TAB && <Navigation size={13} className="text-orange-400" />}
                {tab}
                <span
                  className={`absolute inset-x-2 bottom-0 h-[3px] rounded-full bg-orange-500 transition-opacity ${
                    active ? "opacity-100" : "opacity-0"
                  }`}
                />
              </button>
            );
          })}
        </div>
      </div>

      {/* [업종별] / [메뉴별] 전환 */}
      <section className="px-5 pb-6 pt-6" aria-label="카테고리">
        <div className="inline-flex rounded-full bg-gray-100 p-1" role="tablist" aria-label="카테고리 종류">
          {(
            [
              ["type", "업종별"],
              ["menu", "메뉴별"],
            ] as const
          ).map(([value, label]) => (
            <button
              key={value}
              type="button"
              role="tab"
              aria-selected={mode === value}
              onClick={() => setMode(value)}
              className={`h-8 rounded-full px-4 text-[13px] font-semibold transition-colors ${
                mode === value ? "bg-white text-gray-900 shadow-sm" : "text-gray-500"
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {mode === "type" ? (
          <ul className="mt-5 grid grid-cols-5 gap-x-1 gap-y-5">
            {TYPE_ITEMS.map(({ label, icon: Icon, bg, fg }) => (
              <li key={label}>
                <Link
                  href={exploreHref(regionKey, "type", label)}
                  className="flex w-full flex-col items-center gap-1.5 rounded-2xl py-1 active:bg-gray-50"
                >
                  <span className={`flex h-[52px] w-[52px] items-center justify-center rounded-2xl ${bg}`}>
                    <Icon size={24} strokeWidth={1.8} className={fg} />
                  </span>
                  {/* '글로벌·아시안' 처럼 긴 이름은 한 줄에 들어가게 살짝 좁혀서 */}
                  <span
                    className={`whitespace-nowrap font-medium text-gray-700 ${
                      label.length > 4 ? "text-[11px] tracking-[-0.04em]" : "text-[12px]"
                    }`}
                  >
                    {label}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <ul className="mt-5 grid grid-cols-5 gap-x-1 gap-y-5">
            {MENU_CATEGORIES.map((m) => (
              <li key={m.key}>
                <Link
                  href={exploreHref(regionKey, "menu", m.key)}
                  className="flex w-full flex-col items-center gap-1.5 rounded-2xl py-1 active:bg-gray-50"
                >
                  <span
                    className="flex h-[52px] w-[52px] items-center justify-center rounded-2xl bg-[#F7F5F2] text-[26px]"
                    aria-hidden
                  >
                    {m.emoji}
                  </span>
                  <span className="w-full truncate text-center text-[12px] font-medium text-gray-700">{m.label}</span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>

    </>
  );
}
