"use client";

import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { NEARBY_TAB, type HomeTab } from "@/lib/homeRegions";
import { TOWN_CHANGE_EVENT, syncMyTown, type MyTown } from "@/lib/myTown";
import { readSessionRegion, writeSessionRegion, type OtherRegion } from "@/lib/otherRegion";

type HomeRegionState = {
  tab: HomeTab;
  setTab: (t: HomeTab) => void;
  /** 우리동네 (기기 + 계정 저장, lib/myTown.ts) */
  town: MyTown | null;
  setTown: (t: MyTown) => void;
  /** 다른 지역 (이 탭 세션에만 — 우리동네와 별개) */
  other: OtherRegion | null;
  setOther: (r: OtherRegion) => void;
};

const Ctx = createContext<HomeRegionState | null>(null);

/**
 * 홈 지역 탭 상태를 지역 탭(HomeExplore)과 아래 '최근 기록이 올라온 매장'(HomeRecentPlaces)이 함께 쓴다.
 * 첫 화면은 '내 주변'.
 */
export function HomeRegionProvider({ children }: { children: ReactNode }) {
  const [tab, setTab] = useState<HomeTab>(NEARBY_TAB);
  const [town, setTown] = useState<MyTown | null>(null);
  const [other, setOtherState] = useState<OtherRegion | null>(null);

  // 저장된 우리동네 (기기 → 로그인했으면 계정 값으로 맞춤) + 다른 화면에서 바꾼 값 반영 / 이번 세션의 다른 지역
  useEffect(() => {
    let cancelled = false;
    syncMyTown().then((t) => !cancelled && setTown(t));
    Promise.resolve().then(() => !cancelled && setOtherState(readSessionRegion()));
    const onChange = (e: Event) => setTown((e as CustomEvent<MyTown>).detail);
    window.addEventListener(TOWN_CHANGE_EVENT, onChange);
    return () => {
      cancelled = true;
      window.removeEventListener(TOWN_CHANGE_EVENT, onChange);
    };
  }, []);

  const value = useMemo<HomeRegionState>(
    () => ({
      tab,
      setTab,
      town,
      setTown,
      other,
      setOther: (r) => {
        writeSessionRegion(r);
        setOtherState(r);
      },
    }),
    [tab, town, other],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useHomeRegion() {
  const v = useContext(Ctx);
  if (!v) throw new Error("useHomeRegion 은 HomeRegionProvider 안에서만 쓸 수 있어요.");
  return v;
}
