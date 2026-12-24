"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Check, ChevronDown, ChevronRight, Globe, MapPin, MapPinOff, Navigation, Plane, X } from "lucide-react";
import { NATION_TAB, NEARBY_TAB, OTHER_TAB, TOWN_TAB, exploreHref, type HomeTab } from "@/lib/homeRegions";
import { CAFE_CATEGORY, GLOBAL_CATEGORY, MEAT_CATEGORY } from "@/lib/categories";
import CategoryIcon, { type CategoryIconKey } from "@/components/home/CategoryIcons";
import MyTownSheet from "@/components/home/MyTownSheet";
import OtherRegionSheet from "@/components/home/OtherRegionSheet";
import { useHomeRegion } from "@/components/home/HomeRegionContext";
import Sheet from "@/components/ui/Sheet";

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

/**
 * 홈 본문: [지역 선택 ▾] 버튼 1개 → [업종별] 카테고리 아이콘.
 * 홈 다이어트(5인 고문 감사 1차):
 *  - 지역 탭 4개(내 주변 · 전국 · 우리동네 · 다른 지역)는 버튼 1개 + 선택 시트로 합쳤다
 *  - [요즘 핫]은 아래 '요즘 핫한 최근 기록' 섹션(HomeRecentPlaces)으로 합쳤다
 *  - [5.0] · [메뉴별]은 홈에서 숨김 (/five-star · /explore?mode=menu 경로는 그대로)
 * 아이콘을 누르면 선택한 지역 기준 전용 리스트(/explore)로 넘어간다. 첫 화면은 '내 주변'.
 * 지역 상태는 아래 최근 기록 섹션과 함께 쓴다 (HomeRegionContext).
 */
export default function HomeExplore() {
  const { tab: regionKey, setTab: setRegionKey, town, setTown, other, setOther } = useHomeRegion();
  const [pickerOpen, setPickerOpen] = useState(false);
  const [townSheetOpen, setTownSheetOpen] = useState(false);
  const [otherSheetOpen, setOtherSheetOpen] = useState(false);
  /** '내 주변'인데 위치 권한이 거절돼 있으면 우리동네 설정으로 이어 주는 안내 */
  const [geoDenied, setGeoDenied] = useState(false);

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

  const hrefFor = (value: string) => exploreHref(regionKey, "category", value, { town, other });

  /** 지역 버튼 글자: 우리동네 · 다른 지역은 고른 이름 */
  const regionLabel =
    regionKey === TOWN_TAB && town ? town.dong : regionKey === OTHER_TAB && other ? other.name : regionKey;

  /** 시트에서 지역 고르기 — 우리동네 · 다른 지역이 아직 없으면 설정 시트로 이어 준다 */
  function pick(tab: HomeTab) {
    setPickerOpen(false);
    if (tab === TOWN_TAB && !town) return setTownSheetOpen(true);
    if (tab === OTHER_TAB && !other) return setOtherSheetOpen(true);
    setRegionKey(tab);
  }

  return (
    <>
      {/* 지역 선택 버튼 1개 (예전 지역 탭 4개를 합침) */}
      <div className="sticky top-0 z-20 border-b border-gray-100 bg-white/95 px-5 backdrop-blur">
        <button
          type="button"
          onClick={() => setPickerOpen(true)}
          aria-haspopup="dialog"
          aria-label={`지역: ${regionLabel} (누르면 지역 바꾸기)`}
          className="-ml-1 flex h-12 max-w-full items-center gap-1.5 rounded-lg px-1 text-[16px] font-bold text-gray-900 active:bg-gray-50"
        >
          {regionKey === NEARBY_TAB ? (
            <Navigation size={16} className="shrink-0 text-orange-500" aria-hidden />
          ) : (
            <MapPin size={16} className="shrink-0 text-orange-500" aria-hidden />
          )}
          <span className="min-w-0 truncate">{regionLabel}</span>
          <ChevronDown size={16} className="shrink-0 text-sub" aria-hidden />
        </button>
      </div>

      {/* '내 주변' 위치 권한 거절 → 우리동네로 이어 주기 */}
      {regionKey === NEARBY_TAB && geoDenied && (
        <div className="mx-5 mt-3 flex items-center gap-2 rounded-xl bg-orange-50 px-3 py-2">
          <MapPinOff size={15} className="shrink-0 text-orange-500" />
          <p className="min-w-0 flex-1 text-[12px] leading-snug text-gray-600">
            위치 권한이 꺼져 있어요. {town ? `${town.dong} 기준으로 볼까요?` : "우리동네를 설정해 보세요."}
          </p>
          <button
            type="button"
            onClick={() => (town ? setRegionKey(TOWN_TAB) : setTownSheetOpen(true))}
            className="h-8 shrink-0 rounded-full bg-brand px-3 text-[12px] font-semibold text-white active:bg-brand-strong"
          >
            {town ? "우리동네 보기" : "동네 설정"}
          </button>
        </div>
      )}

      {/* [업종별] 카테고리 ([메뉴별]은 홈에서 숨김) */}
      <section className="px-5 pb-5 pt-3" aria-labelledby="home-type-title">
        <h2 id="home-type-title" className="text-[15px] font-bold text-gray-900">
          업종별로 찾기
        </h2>
        <ul className="mt-3 grid grid-cols-5 gap-x-1 gap-y-5">
          {TYPE_ITEMS.map((label) => (
            <li key={label}>
              <Link
                href={hrefFor(label)}
                className="flex w-full flex-col items-center transition-transform duration-150 active:scale-95"
              >
                <CategoryIcon name={label} size={46} />
                {/* '글로벌·아시안' · '카페/디저트' 처럼 긴 이름은 한 줄에 들어가게 살짝 좁혀서 */}
                <span
                  className={`mt-2 whitespace-nowrap font-medium text-gray-800 ${
                    label.length > 4 ? "text-[11px] tracking-[-0.04em]" : "text-[12px]"
                  }`}
                >
                  {label}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </section>

      {pickerOpen && (
        <RegionPickerSheet
          current={regionKey}
          townLabel={town?.dong ?? null}
          otherLabel={other?.name ?? null}
          onPick={pick}
          onEditTown={() => {
            setPickerOpen(false);
            setTownSheetOpen(true);
          }}
          onEditOther={() => {
            setPickerOpen(false);
            setOtherSheetOpen(true);
          }}
          onClose={() => setPickerOpen(false)}
        />
      )}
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
      {otherSheetOpen && (
        <OtherRegionSheet
          current={other}
          onClose={() => setOtherSheetOpen(false)}
          onSelect={(r) => {
            setOther(r); // 세션에만 — 우리동네 저장값은 그대로
            setRegionKey(OTHER_TAB);
            setOtherSheetOpen(false);
          }}
        />
      )}
    </>
  );
}

/**
 * 지역 선택 바텀시트: 내 주변 · 전국 · 우리동네 · 다른 지역.
 * 우리동네 · 다른 지역은 이미 골라 둔 이름을 보여 주고, [바꾸기]로 설정 시트를 연다.
 */
function RegionPickerSheet({
  current,
  townLabel,
  otherLabel,
  onPick,
  onEditTown,
  onEditOther,
  onClose,
}: {
  current: HomeTab;
  townLabel: string | null;
  otherLabel: string | null;
  onPick: (tab: HomeTab) => void;
  onEditTown: () => void;
  onEditOther: () => void;
  onClose: () => void;
}) {
  const rows: { tab: HomeTab; icon: typeof MapPin; title: string; desc: string; onEdit?: () => void }[] = [
    { tab: NEARBY_TAB, icon: Navigation, title: NEARBY_TAB, desc: "지금 내 위치 기준" },
    { tab: NATION_TAB, icon: Globe, title: NATION_TAB, desc: "거리 제한 없이 전국" },
    {
      tab: TOWN_TAB,
      icon: MapPin,
      title: townLabel ?? TOWN_TAB,
      desc: townLabel ? "내가 설정한 우리동네" : "자주 가는 동네를 설정해 보세요",
      onEdit: townLabel ? onEditTown : undefined,
    },
    {
      tab: OTHER_TAB,
      icon: Plane,
      title: otherLabel ?? OTHER_TAB,
      desc: otherLabel ? "여행 · 약속 지역 (이번 접속에만)" : "여행 · 약속 지역 고르기",
      onEdit: otherLabel ? onEditOther : undefined,
    },
  ];

  return (
    <Sheet
      title="어디 맛집을 볼까요?"
      onClose={onClose}
      headerAction={
        <button
          type="button"
          onClick={onClose}
          aria-label="닫기"
          className="-my-2 -mr-2 flex h-11 w-11 items-center justify-center rounded-full text-sub active:bg-gray-100"
        >
          <X size={22} />
        </button>
      }
    >
        <ul className="mt-1 divide-y divide-gray-100">
          {rows.map(({ tab, icon: Icon, title, desc, onEdit }) => {
            const active = tab === current;
            return (
              <li key={tab} className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => onPick(tab)}
                  aria-current={active || undefined}
                  className="flex min-h-14 min-w-0 flex-1 items-center gap-3 py-2 text-left active:opacity-70"
                >
                  <Icon size={18} className={`shrink-0 ${active ? "text-orange-500" : "text-sub"}`} aria-hidden />
                  <span className="min-w-0 flex-1">
                    <span className={`block truncate text-[15px] ${active ? "font-bold text-gray-900" : "font-medium text-gray-800"}`}>
                      {title}
                    </span>
                    <span className="block truncate text-[12px] text-sub">{desc}</span>
                  </span>
                  {active ? (
                    <Check size={18} className="shrink-0 text-brand" aria-hidden />
                  ) : (
                    !onEdit && (tab === TOWN_TAB || tab === OTHER_TAB) && (
                      <ChevronRight size={18} className="shrink-0 text-sub" aria-hidden />
                    )
                  )}
                </button>
                {onEdit && (
                  <button
                    type="button"
                    onClick={onEdit}
                    className="h-9 shrink-0 rounded-full border border-gray-200 px-3 text-[12px] font-semibold text-gray-700 active:bg-gray-50"
                  >
                    바꾸기
                  </button>
                )}
              </li>
            );
          })}
        </ul>
    </Sheet>
  );
}
