"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ChevronDown, MapPinOff, Navigation, Plus } from "lucide-react";
import { HOME_TABS, NEARBY_TAB, TOWN_TAB, exploreHref, type HomeTab } from "@/lib/homeRegions";
import { TOWN_CHANGE_EVENT, syncMyTown, type MyTown } from "@/lib/myTown";
import { MENU_CATEGORIES } from "@/lib/menuCategories";
import { CAFE_CATEGORY, GLOBAL_CATEGORY, MEAT_CATEGORY } from "@/lib/categories";
import CategoryIcon, { type CategoryIconKey } from "@/components/home/CategoryIcons";
import MenuIcon, { MENU_ICONS } from "@/components/home/MenuIcons";
import MyTownSheet from "@/components/home/MyTownSheet";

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

/**
 * 홈 본문: 지역 탭 [내 주변 | 우리 동네 | 전국] → [업종별]/[메뉴별] 카테고리 아이콘.
 * 아이콘을 누르면 선택한 지역 기준 전용 리스트(/explore)로 넘어간다. 첫 화면은 '내 주변'.
 * 우리 동네: 미설정이면 "우리 동네 +", 설정 후엔 "고산1동 ▾" — 누르면(이미 선택된 상태면 다시 누르면) 동네 설정 시트.
 */
export default function HomeExplore() {
  const [regionKey, setRegionKey] = useState<HomeTab>(NEARBY_TAB);
  const [mode, setMode] = useState<Mode>("type");
  const [town, setTown] = useState<MyTown | null>(null);
  const [townSheetOpen, setTownSheetOpen] = useState(false);
  /** '내 주변'인데 위치 권한이 거절돼 있으면 우리 동네 설정으로 이어 주는 안내 */
  const [geoDenied, setGeoDenied] = useState(false);

  // 저장된 우리 동네 (기기 → 로그인했으면 계정 값으로 맞춤) + 다른 화면에서 바꾼 값 반영
  useEffect(() => {
    let cancelled = false;
    syncMyTown().then((t) => !cancelled && setTown(t));
    const onChange = (e: Event) => setTown((e as CustomEvent<MyTown>).detail);
    window.addEventListener(TOWN_CHANGE_EVENT, onChange);
    return () => {
      cancelled = true;
      window.removeEventListener(TOWN_CHANGE_EVENT, onChange);
    };
  }, []);

  // 위치 권한 상태 (묻지는 않고 확인만)
  useEffect(() => {
    let status: PermissionStatus | null = null;
    const update = () => setGeoDenied(status?.state === "denied");
    navigator.permissions
      ?.query({ name: "geolocation" })
      .then((s) => {
        status = s;
        update();
        s.addEventListener("change", update);
      })
      .catch(() => {});
    return () => status?.removeEventListener("change", update);
  }, []);

  function pickTab(tab: HomeTab) {
    // 우리 동네: 아직 없거나, 이미 선택된 탭을 다시 누르면 설정 시트
    if (tab === TOWN_TAB && (!town || regionKey === TOWN_TAB)) return setTownSheetOpen(true);
    setRegionKey(tab);
  }

  const hrefFor = (kind: "category" | "menu", value: string) => exploreHref(regionKey, kind, value, town);

  return (
    <>
      {/* 지역 탭 3개 (밑줄 인디케이터) */}
      <div className="sticky top-0 z-20 border-b border-gray-100 bg-white/95 backdrop-blur">
        <div className="flex gap-1 px-3" role="tablist" aria-label="지역">
          {HOME_TABS.map((tab) => {
            const active = tab === regionKey;
            const isTown = tab === TOWN_TAB;
            return (
              <button
                key={tab}
                type="button"
                role="tab"
                aria-selected={active}
                aria-haspopup={isTown ? "dialog" : undefined}
                aria-label={isTown ? (town ? `우리 동네 ${town.dong} (누르면 동네 설정)` : "우리 동네 설정") : undefined}
                onClick={() => pickTab(tab)}
                className={`relative flex h-11 min-w-0 items-center gap-1 px-2.5 text-[15px] transition-colors ${
                  active ? "font-bold text-gray-900" : "text-gray-400"
                }`}
              >
                {tab === NEARBY_TAB && <Navigation size={13} className="shrink-0 text-orange-400" />}
                {isTown ? (
                  town ? (
                    <>
                      <span className="max-w-[9em] truncate">{town.dong}</span>
                      <ChevronDown size={15} className="shrink-0" />
                    </>
                  ) : (
                    <>
                      우리 동네
                      <Plus size={15} className="shrink-0 text-orange-500" />
                    </>
                  )
                ) : (
                  tab
                )}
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

      {/* '내 주변' 위치 권한 거절 → 우리 동네로 이어 주기 */}
      {regionKey === NEARBY_TAB && geoDenied && (
        <div className="mx-5 mt-3 flex items-center gap-2 rounded-xl bg-orange-50 px-3 py-2">
          <MapPinOff size={15} className="shrink-0 text-orange-500" />
          <p className="min-w-0 flex-1 text-[12px] leading-snug text-gray-600">
            위치 권한이 꺼져 있어요. {town ? `${town.dong} 기준으로 볼까요?` : "우리 동네를 설정해 보세요."}
          </p>
          <button
            type="button"
            onClick={() => (town ? setRegionKey(TOWN_TAB) : setTownSheetOpen(true))}
            className="h-8 shrink-0 rounded-full bg-orange-500 px-3 text-[12px] font-semibold text-white active:bg-orange-600"
          >
            {town ? "우리 동네 보기" : "동네 설정"}
          </button>
        </div>
      )}

      {/* [업종별] / [메뉴별] 전환 — 지역 탭 바로 아래에 붙도록 위 여백은 작게 */}
      <section className="px-5 pb-5 pt-2" aria-label="카테고리">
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
          <ul className="mt-3 grid grid-cols-5 gap-x-1 gap-y-5">
            {TYPE_ITEMS.map((label) => (
              <li key={label}>
                <Link
                  href={hrefFor("category", label)}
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
          <ul className="mt-3 grid grid-cols-5 gap-x-1 gap-y-5">
            {MENU_CATEGORIES.map((m) => (
              <li key={m.key}>
                <Link
                  href={hrefFor("menu", m.key)}
                  className="flex w-full flex-col items-center transition-transform duration-150 active:scale-95"
                >
                  {/* [업종별]과 같은 그림체의 컬러 SVG (components/home/MenuIcons.tsx), 없는 key 만 이모지로 */}
                  {MENU_ICONS[m.key] ? (
                    <MenuIcon name={m.key} size={46} />
                  ) : (
                    <span className="flex h-[46px] items-center justify-center text-[36px] leading-none" aria-hidden>
                      {m.emoji}
                    </span>
                  )}
                  {/* 라벨도 [업종별]과 같은 규칙: 긴 이름은 한 줄에 들어가게 살짝 좁혀서 */}
                  <span
                    className={`mt-2 whitespace-nowrap font-medium text-neutral-800 ${
                      m.label.length > 4 ? "text-[11px] tracking-[-0.04em]" : "text-[12px]"
                    }`}
                  >
                    {m.label}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>

      {townSheetOpen && (
        <MyTownSheet
          initial={town}
          onClose={() => setTownSheetOpen(false)}
          onSaved={(t) => {
            setTown(t);
            setRegionKey(TOWN_TAB);
            setTownSheetOpen(false);
          }}
        />
      )}
    </>
  );
}
