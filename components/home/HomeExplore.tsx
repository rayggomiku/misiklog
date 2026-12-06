"use client";

import { useState } from "react";
import Link from "next/link";
import {
  Beer,
  Coffee,
  CookingPot,
  Fish,
  LayoutGrid,
  Navigation,
  Pizza,
  Sandwich,
  Soup,
  UtensilsCrossed,
  type LucideIcon,
} from "lucide-react";
import { HOME_REGIONS, HOME_TABS, NEARBY_TAB, areaHref } from "@/lib/homeRegions";
import { MENU_CATEGORIES } from "@/lib/menuCategories";
import HomePlaceFeed, { type FeedFilter } from "@/components/home/HomePlaceFeed";

/** [업종별] places.category 표준 + 전체 */
const TYPE_ITEMS: { label: string; icon: LucideIcon; bg: string; fg: string }[] = [
  { label: "전체", icon: LayoutGrid, bg: "bg-gray-100", fg: "text-gray-600" },
  { label: "한식", icon: Soup, bg: "bg-[#FFF1E6]", fg: "text-[#E8590C]" },
  { label: "중식", icon: CookingPot, bg: "bg-[#FFECEC]", fg: "text-[#E03131]" },
  { label: "일식", icon: Fish, bg: "bg-[#EAF4FF]", fg: "text-[#3B82F6]" },
  { label: "양식", icon: Pizza, bg: "bg-[#FFF8DB]", fg: "text-[#D9A400]" },
  { label: "분식", icon: Sandwich, bg: "bg-[#FFEDF3]", fg: "text-[#D6336C]" },
  { label: "카페", icon: Coffee, bg: "bg-[#F4EDE6]", fg: "text-[#8B5E3C]" },
  { label: "술집", icon: Beer, bg: "bg-[#F3EEFF]", fg: "text-[#7048E8]" },
  { label: "기타", icon: UtensilsCrossed, bg: "bg-[#EEF7EE]", fg: "text-[#2F9E44]" },
];

type Mode = "type" | "menu";

/**
 * 홈 본문: 지역 탭 → [업종별]/[메뉴별] 카테고리 → 선택한 지역·카테고리의 세로 매장 리스트 (정렬 3종)
 * 첫 화면은 '내 주변' + 업종 '전체'.
 */
export default function HomeExplore() {
  const [regionKey, setRegionKey] = useState(NEARBY_TAB);
  const [mode, setMode] = useState<Mode>("type");
  const [typeKey, setTypeKey] = useState("전체");
  const [menuKey, setMenuKey] = useState(MENU_CATEGORIES[0].key);

  const region = HOME_REGIONS.find((r) => r.key === regionKey) ?? null;
  // 지역 대표 좌표 ('내 주변'·'전국'은 내 위치 기준이라 null)
  const regionCenter =
    region && region.key !== "전국"
      ? { ...(region.center ?? region.areas[0]), label: region.label }
      : null;
  const menu = MENU_CATEGORIES.find((m) => m.key === menuKey) ?? MENU_CATEGORIES[0];
  const filter: FeedFilter = mode === "type" ? { kind: "type", category: typeKey } : { kind: "menu", menu };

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
      <section className="px-5 pt-5" aria-label="카테고리">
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
          <ul className="mt-4 grid grid-cols-5 gap-x-1 gap-y-3">
            {TYPE_ITEMS.map(({ label, icon: Icon, bg, fg }) => {
              const active = typeKey === label;
              return (
                <li key={label}>
                  <button
                    type="button"
                    aria-pressed={active}
                    onClick={() => setTypeKey(label)}
                    className="flex w-full flex-col items-center gap-1.5 rounded-2xl py-1 active:bg-gray-50"
                  >
                    <span
                      className={`flex h-[52px] w-[52px] items-center justify-center rounded-2xl ${bg} transition-shadow ${
                        active ? "ring-2 ring-orange-500 ring-offset-2" : ""
                      }`}
                    >
                      <Icon size={24} strokeWidth={1.8} className={fg} />
                    </span>
                    <span className={`text-[12px] ${active ? "font-bold text-gray-900" : "font-medium text-gray-600"}`}>
                      {label}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        ) : (
          <ul className="mt-4 grid grid-cols-5 gap-x-1 gap-y-3">
            {MENU_CATEGORIES.map((m) => {
              const active = menuKey === m.key;
              return (
                <li key={m.key}>
                  <button
                    type="button"
                    aria-pressed={active}
                    onClick={() => setMenuKey(m.key)}
                    className="flex w-full flex-col items-center gap-1.5 rounded-2xl py-1 active:bg-gray-50"
                  >
                    <span
                      className={`flex h-[52px] w-[52px] items-center justify-center rounded-2xl bg-[#F7F5F2] text-[26px] transition-shadow ${
                        active ? "ring-2 ring-orange-500 ring-offset-2" : ""
                      }`}
                      aria-hidden
                    >
                      {m.emoji}
                    </span>
                    <span
                      className={`w-full truncate text-center text-[12px] ${
                        active ? "font-bold text-gray-900" : "font-medium text-gray-600"
                      }`}
                    >
                      {m.label}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {/* 선택한 지역·카테고리 매장 리스트 */}
      <HomePlaceFeed regionCenter={regionCenter} regionLabel={region?.label ?? NEARBY_TAB} filter={filter} />

      {/* 지역 탭: 인기 상권 바로가기 (지도) */}
      {region && (
        <section className="pt-6" aria-label={`${region.label} 인기 상권`}>
          <h2 className="px-5 text-[15px] font-bold text-gray-900">
            {region.key === "전국" ? "요즘 뜨는 상권" : `${region.label} 인기 상권`}
          </h2>
          <ul key={region.key} className="mt-3 flex gap-2 overflow-x-auto px-5 pb-1 [scrollbar-width:none]">
            {region.areas.map((area) => (
              <li key={area.name} className="shrink-0">
                <Link
                  href={areaHref(area)}
                  className="flex h-9 items-center rounded-full border border-gray-200 px-3.5 text-[13px] text-gray-700 active:bg-gray-50"
                >
                  {area.name}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}
