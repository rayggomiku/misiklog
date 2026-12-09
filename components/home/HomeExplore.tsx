"use client";

import { useState } from "react";
import Link from "next/link";
import { Navigation } from "lucide-react";
import { HOME_TABS, NEARBY_TAB } from "@/lib/homeRegions";
import { MENU_CATEGORIES } from "@/lib/menuCategories";
import { CAFE_CATEGORY, GLOBAL_CATEGORY, MEAT_CATEGORY } from "@/lib/categories";
import CategoryIcon, { type CategoryIconKey } from "@/components/home/CategoryIcons";

/**
 * [업종별] places.category 표준 + 전체. 아이콘은 테두리 · 배경 없는 컬러 그래픽 (components/home/CategoryIcons.tsx)
 * 해산물·회는 정식 카테고리지만 홈 그리드에는 넣지 않는다 (/explore 탭·검색·지도에서만)
 * 글로벌·아시안: 주요 업종 외 음식(베트남·인도·태국·멕시칸 등 + 옛 '기타') — lib/categories.ts
 */
const TYPE_ITEMS: CategoryIconKey[] = [
  "전체",
  "한식",
  MEAT_CATEGORY,
  "중식",
  "일식",
  "양식",
  "분식",
  CAFE_CATEGORY,
  "술집",
  GLOBAL_CATEGORY,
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
        <div className="flex gap-5" role="tablist" aria-label="카테고리 종류">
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
              className={`relative h-9 text-[15px] transition-colors active:scale-95 ${
                mode === value ? "font-bold text-neutral-900" : "font-medium text-neutral-400"
              }`}
            >
              {label}
              <span
                aria-hidden
                className={`absolute inset-x-0 bottom-0 mx-auto h-[3px] rounded-full bg-gradient-to-r from-amber-400 to-orange-500 transition-all duration-200 ${
                  mode === value ? "w-full opacity-100" : "w-0 opacity-0"
                }`}
              />
            </button>
          ))}
        </div>

        {mode === "type" ? (
          <ul className="mt-6 grid grid-cols-5 gap-x-1 gap-y-6">
            {TYPE_ITEMS.map((label) => (
              <li key={label}>
                <Link
                  href={exploreHref(regionKey, "type", label)}
                  className="flex w-full flex-col items-center transition-transform duration-150 active:scale-95"
                >
                  <CategoryIcon name={label} size={46} />
                  {/* '글로벌·아시안' · '카페/디저트' 처럼 긴 이름은 한 줄에 들어가게 살짝 좁혀서 */}
                  <span
                    className={`mt-2 whitespace-nowrap font-medium text-neutral-800 ${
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
          <ul className="mt-6 grid grid-cols-5 gap-x-1 gap-y-6">
            {MENU_CATEGORIES.map((m) => (
              <li key={m.key}>
                <Link
                  href={exploreHref(regionKey, "menu", m.key)}
                  className="flex w-full flex-col items-center transition-transform duration-150 active:scale-95"
                >
                  <span className="flex h-[46px] items-center justify-center text-[36px] leading-none" aria-hidden>
                    {m.emoji}
                  </span>
                  <span className="mt-2 w-full truncate text-center text-[12px] font-medium text-neutral-800">{m.label}</span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>

    </>
  );
}
