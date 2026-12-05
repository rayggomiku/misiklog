"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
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

/** 홈 ③ 카테고리 (places.category 표준 7개 + 전체) */
const CATEGORY_ITEMS: { label: string; icon: LucideIcon; bg: string; fg: string }[] = [
  { label: "한식", icon: Soup, bg: "bg-[#FFF1E6]", fg: "text-[#E8590C]" },
  { label: "일식", icon: Fish, bg: "bg-[#EAF4FF]", fg: "text-[#3B82F6]" },
  { label: "중식", icon: CookingPot, bg: "bg-[#FFECEC]", fg: "text-[#E03131]" },
  { label: "양식", icon: Pizza, bg: "bg-[#FFF8DB]", fg: "text-[#D9A400]" },
  { label: "카페", icon: Coffee, bg: "bg-[#F4EDE6]", fg: "text-[#8B5E3C]" },
  { label: "분식", icon: Sandwich, bg: "bg-[#FFEDF3]", fg: "text-[#D6336C]" },
  { label: "기타", icon: UtensilsCrossed, bg: "bg-[#EEF7EE]", fg: "text-[#2F9E44]" },
  { label: "전체", icon: LayoutGrid, bg: "bg-gray-100", fg: "text-gray-600" },
];

/** 원형 상권 칩 배경 (순서대로 돌려 쓴다) */
const AREA_TINTS = [
  "from-[#FFE3CF] to-[#FFF4EA]",
  "from-[#FFE0E6] to-[#FFF2F5]",
  "from-[#E2F0FF] to-[#F3F8FF]",
  "from-[#E6F6E6] to-[#F4FBF4]",
  "from-[#FFF0C9] to-[#FFF9E8]",
  "from-[#EDE5FF] to-[#F7F3FF]",
];

/** 홈 ②③④: 지역 퀵 탭 · 카테고리 아이콘 · 선택한 지역의 원형 인기 상권 */
export default function HomeExplore() {
  const router = useRouter();
  const [regionKey, setRegionKey] = useState("전국");
  const region = HOME_REGIONS.find((r) => r.key === regionKey) ?? HOME_REGIONS[0];

  function selectTab(tab: string) {
    // '내 주변' 은 상권 대신 지도에서 내 위치(GPS)를 보여준다
    if (tab === NEARBY_TAB) return router.push("/map?locate=1");
    setRegionKey(tab);
  }

  return (
    <>
      {/* ② 지역 퀵 탭 (밑줄 인디케이터) */}
      <div className="border-b border-gray-100">
        <div className="flex gap-1 overflow-x-auto px-3 [scrollbar-width:none]" role="tablist" aria-label="지역">
          {HOME_TABS.map((tab) => {
            const active = tab === regionKey;
            const nearby = tab === NEARBY_TAB;
            return (
              <button
                key={tab}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => selectTab(tab)}
                className={`relative flex h-12 shrink-0 items-center gap-1 px-2.5 text-[15px] transition-colors ${
                  active ? "font-bold text-gray-900" : "text-gray-400"
                }`}
              >
                {nearby && <Navigation size={13} className="text-orange-400" />}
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

      {/* ③ 카테고리 (4열 2줄) */}
      <section className="px-5 pt-5" aria-label="카테고리">
        <ul className="grid grid-cols-4 gap-x-2 gap-y-4">
          {CATEGORY_ITEMS.map(({ label, icon: Icon, bg, fg }) => (
            <li key={label}>
              <Link
                href={`/map?category=${encodeURIComponent(label)}`}
                className="flex flex-col items-center gap-1.5 rounded-2xl py-1 active:bg-gray-50"
              >
                <span className={`flex h-14 w-14 items-center justify-center rounded-2xl ${bg}`}>
                  <Icon size={26} strokeWidth={1.8} className={fg} />
                </span>
                <span className="text-[13px] font-medium text-gray-700">{label}</span>
              </Link>
            </li>
          ))}
        </ul>
      </section>

      {/* ④ 원형 인기 상권 (선택한 지역에 따라 바뀜) */}
      <section className="pt-7" aria-label={`${region.label} 인기 상권`}>
        <h2 className="px-5 text-[17px] font-bold text-gray-900">
          {region.key === "전국" ? "요즘 뜨는 상권" : `${region.label} 인기 상권`}
        </h2>
        <ul key={region.key} className="mt-3 flex gap-3.5 overflow-x-auto px-5 pb-1 [scrollbar-width:none]">
          {region.areas.map((area, i) => (
            <li key={area.name} className="shrink-0 animate-[fade-in_0.25s_ease-out]">
              <Link href={areaHref(area)} className="flex w-[68px] flex-col items-center gap-1.5">
                <span
                  className={`flex h-[64px] w-[64px] items-center justify-center rounded-full bg-gradient-to-br ${
                    AREA_TINTS[i % AREA_TINTS.length]
                  } text-[15px] font-bold text-gray-800 shadow-[inset_0_0_0_1px_rgba(0,0,0,0.04)] active:brightness-95`}
                >
                  {area.name.slice(0, 2)}
                </span>
                <span className="w-full truncate text-center text-xs text-gray-600">{area.name}</span>
              </Link>
            </li>
          ))}
        </ul>
      </section>
    </>
  );
}
