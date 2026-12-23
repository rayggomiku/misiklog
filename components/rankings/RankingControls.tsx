"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowLeft, Check, ChevronDown, MapPinOff, X } from "lucide-react";
import { CATEGORIES, inCategory } from "@/lib/categories";
import { distanceMeters } from "@/lib/places";
import { loadDongs, stepInfo, syncMyTown, type DongEntry, type MyTown } from "@/lib/myTown";
import { regionMatcher, regionTree } from "@/lib/otherRegion";
import MyTownSheet from "@/components/home/MyTownSheet";

/**
 * /five-star · /hot 공통 조작부: 지역 필터(전국 / 내 주변 / 우리동네 / 시·도) · 업종 칩 · 정렬 버튼 · 내 위치.
 * 데이터는 페이지가 한 번 받고, 거르기 · 정렬은 화면에서 한다.
 */

/** '내 주변' 필터 반경 (km) */
export const NEAR_KM = 5;
export const CATEGORY_TABS = ["전체", ...CATEGORIES];

export type RegionFilter = { kind: "all" } | { kind: "near" } | { kind: "town" } | { kind: "sido"; sido: string; name: string };
type GeoState = "idle" | "locating" | "ok" | "denied" | "error" | "unsupported";
type Pt = { lat: number; lng: number };

/** 지역 · 업종 · 내 위치 상태 + 매장 거르기 */
export function useRankingFilters() {
  const [region, setRegion] = useState<RegionFilter>({ kind: "all" });
  const [category, setCategory] = useState("전체");
  const [town, setTown] = useState<MyTown | null>(null);
  const [dongs, setDongs] = useState<DongEntry[] | null>(null);
  const [geo, setGeo] = useState<GeoState>("idle");
  const [userPos, setUserPos] = useState<Pt | null>(null);
  const [guideOpen, setGuideOpen] = useState(false);

  const locate = useCallback(() => {
    if (!("geolocation" in navigator)) return setGeo("unsupported");
    setGeo("locating");
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setUserPos({ lat: pos.coords.latitude, lng: pos.coords.longitude });
        setGeo("ok");
      },
      (err) => {
        if (err.code === err.PERMISSION_DENIED) {
          setGeo("denied");
          setGuideOpen(true);
        } else setGeo("error");
      },
      { enableHighAccuracy: false, timeout: 10_000, maximumAge: 60_000 },
    );
  }, []);

  useEffect(() => {
    let cancelled = false;
    syncMyTown().then((t) => !cancelled && setTown(t));
    loadDongs()
      .then((list) => !cancelled && setDongs(list))
      .catch((e) => console.error("[rankings] 지역 데이터 불러오기 실패", e));
    // 위치 권한이 이미 허용돼 있으면 조용히 내 위치를 찾아 둔다 (묻지는 않음)
    navigator.permissions
      ?.query({ name: "geolocation" })
      .then((s) => {
        if (cancelled) return;
        if (s.state === "granted") locate();
        else if (s.state === "denied") setGeo("denied");
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [locate]);


  /** 내 위치가 필요한 선택(내 주변 · 가까운 순): 이미 거부했으면 켜는 방법 안내, 아니면 위치 요청 */
  const needLocation = useCallback(() => {
    if (userPos) return;
    if (geo === "denied") setGuideOpen(true);
    else if (geo !== "locating" && geo !== "unsupported") locate();
  }, [userPos, geo, locate]);

  const sidoList = useMemo(() => (dongs ? regionTree(dongs).map((s) => s.region) : []), [dongs]);
  const sidoMatch = useMemo(() => {
    if (region.kind !== "sido") return null;
    const r = sidoList.find((s) => s.sido === region.sido);
    return r ? regionMatcher(r, dongs) : null;
  }, [region, sidoList, dongs]);

  /** 지역 필터 판정. null = 아직 판단 못 함(위치 · 데이터 기다리는 중) */
  const inRegion = useCallback(
    (p: Pt): boolean | null => {
      switch (region.kind) {
        case "all":
          return true;
        case "near":
          return userPos ? distanceMeters(userPos, p) <= NEAR_KM * 1000 : null;
        case "town":
          return town ? distanceMeters(town, p) <= stepInfo(town.step).km * 1000 : null;
        case "sido":
          return sidoMatch ? sidoMatch(p) : null;
      }
    },
    [region, userPos, town, sidoMatch],
  );
  /** 지역 판정을 기다리는 중 (내 주변인데 위치 모름 등) */
  const regionPending =
    (region.kind === "near" && !userPos) || (region.kind === "town" && !town) || (region.kind === "sido" && !sidoMatch);
  /** '내 주변'인데 위치를 쓸 수 없음 (거부 · 실패 · 미지원) → 목록 대신 안내 */
  const regionBlocked = region.kind === "near" && !userPos && (geo === "denied" || geo === "error" || geo === "unsupported");

  const matches = useCallback(
    (p: Pt & { name: string; category: string }) =>
      inRegion(p) === true && (category === "전체" || inCategory(p, category)),
    [inRegion, category],
  );

  const regionLabel =
    region.kind === "all"
      ? "전국"
      : region.kind === "near"
        ? `내 주변 ${NEAR_KM}km`
        : region.kind === "town"
          ? (town?.dong ?? "우리동네")
          : region.name;

  return {
    region,
    setRegion,
    regionLabel,
    regionPending,
    regionBlocked,
    category,
    setCategory,
    town,
    setTown,
    sidoList,
    geo,
    userPos,
    locate,
    needLocation,
    guideOpen,
    setGuideOpen,
    matches,
  };
}

export type RankingFilters = ReturnType<typeof useRankingFilters>;

/** '내 주변'인데 위치를 못 쓸 때: 우리동네(없으면 설정) 먼저 · 켜는 방법 · 다시 찾기 · 전국으로 */
export function LocationNeeded({ f, tone = "light" }: { f: RankingFilters; tone?: "light" | "five" }) {
  const five = tone === "five";
  const [townSheetOpen, setTownSheetOpen] = useState(false);
  const sub = `h-10 rounded-full border px-4 text-[13px] font-semibold ${five ? "border-[#d8c08a] text-[#6b5730]" : "border-gray-300 text-gray-700"}`;
  return (
    <>
      <div className="px-8 py-14 text-center">
        <MapPinOff size={28} className={`mx-auto ${five ? "text-[#a88a52]" : "text-orange-400"}`} />
        <p className={`mt-3 text-[15px] font-bold ${five ? "font-serif text-[#3b2c12]" : "text-gray-900"}`}>내 위치를 알 수 없어요</p>
        <p className={`mt-1.5 text-[13px] leading-relaxed ${five ? "text-[#8a7450]" : "text-gray-500"}`}>
          {f.town ? `${f.town.dong} 기준으로 볼까요?` : "우리동네를 설정하면 동네 기준으로 볼 수 있어요."}
        </p>
        <button
          type="button"
          onClick={() => (f.town ? f.setRegion({ kind: "town" }) : setTownSheetOpen(true))}
          className={`mt-4 h-11 max-w-full truncate rounded-full px-5 text-[13px] font-semibold ${five ? "bg-[#3b2c12] text-[#f5ebd2]" : "bg-orange-500 text-white"}`}
        >
          {f.town ? `${f.town.dong} 보기` : "우리동네 설정하기"}
        </button>
        <div className="mt-2 flex justify-center gap-2">
          {f.geo !== "unsupported" && (
            <button type="button" onClick={() => (f.geo === "denied" ? f.setGuideOpen(true) : f.locate())} className={sub}>
              {f.geo === "denied" ? "위치 켜는 방법" : "다시 찾기"}
            </button>
          )}
          <button type="button" onClick={() => f.setRegion({ kind: "all" })} className={sub}>
            전국 보기
          </button>
        </div>
      </div>
      {townSheetOpen && (
        <MyTownSheet
          initial={null}
          onClose={() => setTownSheetOpen(false)}
          onSaved={(t) => {
            f.setTown(t);
            f.setRegion({ kind: "town" });
          }}
        />
      )}
    </>
  );
}

/** 상단 헤더: ← · 제목 · 부제 */
export function RankingHeader({
  title,
  subtitle,
  tone = "light",
}: {
  title: string;
  subtitle: string;
  /** five: 샴페인 파치먼트 톤 */
  tone?: "light" | "five";
}) {
  const router = useRouter();
  const five = tone === "five";
  return (
    <header className="flex items-start gap-1 px-2 pb-2 pt-2">
      <button
        type="button"
        onClick={() => (window.history.length > 1 ? router.back() : router.push("/"))}
        aria-label="뒤로가기"
        className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-full ${
          five ? "text-[#4a3a1f] active:bg-[#efe4c8]" : "text-gray-800 active:bg-gray-100"
        }`}
      >
        <ArrowLeft size={22} />
      </button>
      <div className="min-w-0 flex-1 pt-1.5">
        <h1 className={`text-[20px] font-bold leading-tight ${five ? "font-serif text-[#3b2c12]" : "text-gray-900"}`}>{title}</h1>
        <p className={`mt-0.5 text-[12.5px] leading-snug ${five ? "text-[#8a7450]" : "text-gray-500"}`}>{subtitle}</p>
      </div>
    </header>
  );
}

/** 지역 칩 · 업종 칩 · (선택) 토글 · 정렬 버튼 */
export function RankingFilterBar<S extends string>({
  f,
  sorts,
  sort,
  onSort,
  extra,
  tone = "light",
}: {
  f: RankingFilters;
  sorts: { key: S; label: string }[];
  sort: S;
  onSort: (s: S) => void;
  /** 정렬 버튼 왼쪽에 둘 것 (예: [친구 픽만]) */
  extra?: React.ReactNode;
  tone?: "light" | "five";
}) {
  const [regionOpen, setRegionOpen] = useState(false);
  const [townSheetOpen, setTownSheetOpen] = useState(false);
  const five = tone === "five";
  const chipOn = five ? "border-[#b8955a] bg-[#3b2c12] text-[#f5ebd2]" : "border-gray-900 bg-gray-900 text-white";
  const chipOff = five ? "border-[#e2d3ad] text-[#6b5730] active:bg-[#f1e7cc]" : "border-gray-200 text-gray-600 active:bg-gray-50";

  function pickRegion(r: RegionFilter) {
    setRegionOpen(false);
    if (r.kind === "town" && !f.town) return setTownSheetOpen(true);
    if (r.kind === "near") f.needLocation();
    f.setRegion(r);
  }

  return (
    <>
      <div className="flex items-center gap-1.5 px-4 pt-1">
        <button
          type="button"
          onClick={() => setRegionOpen(true)}
          aria-haspopup="dialog"
          className={`flex h-9 max-w-[45%] shrink-0 items-center gap-0.5 rounded-full border px-3 text-[13px] font-semibold ${
            f.region.kind === "all" ? chipOff : chipOn
          }`}
        >
          <span className="truncate">{f.regionLabel}</span>
          <ChevronDown size={14} className="shrink-0" />
        </button>
        <div className="min-w-0 flex-1" />
        {extra}
        <SortButton sorts={sorts} sort={sort} onSort={onSort} tone={tone} />
      </div>

      {/* 업종 칩 (가로 스크롤) */}
      <div className="mt-2 flex gap-1.5 overflow-x-auto px-4 pb-1 [scrollbar-width:none]" role="radiogroup" aria-label="업종">
        {CATEGORY_TABS.map((c) => {
          const on = f.category === c;
          return (
            <button
              key={c}
              type="button"
              role="radio"
              aria-checked={on}
              onClick={() => f.setCategory(c)}
              className={`h-8 shrink-0 whitespace-nowrap rounded-full border px-3 text-[13px] ${on ? `${chipOn} font-semibold` : chipOff}`}
            >
              {c}
            </button>
          );
        })}
      </div>

      {regionOpen && (
        <RegionSheet f={f} onClose={() => setRegionOpen(false)} onPick={pickRegion} onEditTown={() => {
          setRegionOpen(false);
          setTownSheetOpen(true);
        }} />
      )}
      {townSheetOpen && (
        <MyTownSheet
          initial={f.town}
          onClose={() => setTownSheetOpen(false)}
          onSaved={(t) => {
            f.setTown(t);
            f.setRegion({ kind: "town" });
            setTownSheetOpen(false);
          }}
        />
      )}
    </>
  );
}

/** 지역 고르기 시트: 전국 · 내 주변 · 우리동네 + 시·도 16개 */
function RegionSheet({
  f,
  onClose,
  onPick,
  onEditTown,
}: {
  f: RankingFilters;
  onClose: () => void;
  onPick: (r: RegionFilter) => void;
  onEditTown: () => void;
}) {
  const r = f.region;
  const row = (on: boolean) =>
    `flex h-12 w-full items-center justify-between px-5 text-left text-[15px] active:bg-gray-50 ${on ? "font-bold text-orange-600" : "text-gray-800"}`;
  return (
    <div className="fixed inset-0 z-[70] mx-auto flex max-w-[430px] items-end bg-black/40" role="dialog" aria-modal aria-label="지역 고르기" onClick={onClose}>
      <div className="max-h-[80dvh] w-full overflow-y-auto rounded-t-3xl bg-white pb-[calc(1rem+env(safe-area-inset-bottom))]" onClick={(e) => e.stopPropagation()}>
        <header className="flex h-14 items-center pl-5 pr-2">
          <h2 className="flex-1 text-[17px] font-bold">지역</h2>
          <button type="button" onClick={onClose} aria-label="닫기" className="flex h-11 w-11 items-center justify-center rounded-full text-gray-500 active:bg-gray-100">
            <X size={22} />
          </button>
        </header>
        <button type="button" onClick={() => onPick({ kind: "all" })} className={row(r.kind === "all")}>
          전국 {r.kind === "all" && <Check size={18} />}
        </button>
        <button type="button" onClick={() => onPick({ kind: "near" })} className={row(r.kind === "near")}>
          <span>
            내 주변 <span className="text-[12px] font-normal text-gray-400">{NEAR_KM}km 안</span>
          </span>
          {r.kind === "near" && <Check size={18} />}
        </button>
        <div className="flex items-center">
          <button type="button" onClick={() => onPick({ kind: "town" })} className={row(r.kind === "town")}>
            <span>
              우리동네{" "}
              <span className="text-[12px] font-normal text-gray-400">
                {f.town ? `${f.town.dong} · ${stepInfo(f.town.step).label}` : "설정하기"}
              </span>
            </span>
            {r.kind === "town" && <Check size={18} />}
          </button>
          {f.town && (
            <button type="button" onClick={onEditTown} className="mr-4 h-8 shrink-0 rounded-full border border-gray-200 px-3 text-[12px] text-gray-600">
              변경
            </button>
          )}
        </div>
        <p className="mt-2 border-t border-gray-100 px-5 pb-2 pt-4 text-[13px] font-semibold text-gray-500">시·도</p>
        {f.sidoList.length === 0 ? (
          <p className="px-5 pb-4 text-sm text-gray-400">불러오는 중…</p>
        ) : (
          <ul className="grid grid-cols-4 gap-1.5 px-5">
            {f.sidoList.map((s) => {
              const on = r.kind === "sido" && r.sido === s.sido;
              return (
                <li key={s.sido}>
                  <button
                    type="button"
                    onClick={() => onPick({ kind: "sido", sido: s.sido, name: s.name })}
                    className={`h-10 w-full truncate rounded-xl px-1 text-[13px] ${
                      on ? "bg-orange-500 font-semibold text-white" : "bg-gray-50 text-gray-700 active:bg-gray-100"
                    }`}
                  >
                    {s.name}
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}

/** 단일 정렬 버튼 → 작은 선택 메뉴 (바깥 누르기 · Esc 로 닫힘) */
export function SortButton<S extends string>({
  sorts,
  sort,
  onSort,
  tone,
}: {
  sorts: { key: S; label: string }[];
  sort: S;
  onSort: (s: S) => void;
  tone: "light" | "five";
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("pointerdown", onDown);
    window.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);
  const five = tone === "five";
  return (
    <div ref={ref} className="relative -mr-2 shrink-0">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="menu"
        aria-expanded={open}
        className={`flex h-9 items-center gap-0.5 rounded-full px-3 text-[13px] font-medium ${
          five ? "text-[#4a3a1f] active:bg-[#efe4c8]" : "text-gray-700 active:bg-gray-100"
        }`}
      >
        {sorts.find((s) => s.key === sort)?.label}
        <ChevronDown size={15} className={`transition-transform ${open ? "rotate-180" : ""}`} />
      </button>
      {open && (
        <ul role="menu" className="absolute right-2 top-10 z-40 w-40 overflow-hidden rounded-xl border border-gray-200 bg-white py-1 shadow-[0_8px_24px_rgba(0,0,0,0.08)]">
          {sorts.map((s) => (
            <li key={s.key} role="none">
              <button
                type="button"
                role="menuitemradio"
                aria-checked={sort === s.key}
                onClick={() => {
                  onSort(s.key);
                  setOpen(false);
                }}
                className={`flex h-10 w-full items-center justify-between px-3.5 text-left text-[13px] active:bg-gray-50 ${
                  sort === s.key ? "font-semibold text-orange-600" : "text-gray-700"
                }`}
              >
                {s.label}
                {sort === s.key && <Check size={15} />}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
