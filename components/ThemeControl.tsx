"use client";

import { useSyncExternalStore } from "react";
import { Monitor, Moon, Sun } from "lucide-react";
import { DEFAULT_THEME_PREF, readThemePref, setThemePref, subscribeTheme, type ThemePref } from "@/lib/theme";

const OPTIONS: { value: ThemePref; label: string; icon: typeof Sun }[] = [
  { value: "system", label: "시스템", icon: Monitor },
  { value: "light", label: "라이트", icon: Sun },
  { value: "dark", label: "다크", icon: Moon },
];

/** 화면 테마 고르기 (시스템 · 라이트 · 다크) — 설정 > 개인 설정 */
export default function ThemeControl() {
  // 서버 렌더링 때는 기본값(라이트)으로 그리고, 브라우저에서 저장값으로 맞춘다
  const pref = useSyncExternalStore(subscribeTheme, readThemePref, () => DEFAULT_THEME_PREF);
  return (
    <div className="px-5 py-3">
      <p className="text-[15px] text-gray-900">화면 테마</p>
      <p className="mt-0.5 text-xs text-sub">시스템을 고르면 기기의 라이트 · 다크 설정을 따라가요</p>
      <div role="radiogroup" aria-label="화면 테마" className="mt-3 grid grid-cols-3 gap-1 rounded-xl bg-gray-100 p-1">
        {OPTIONS.map(({ value, label, icon: Icon }) => {
          const active = pref === value;
          return (
            <button
              key={value}
              type="button"
              role="radio"
              aria-checked={active}
              onClick={() => setThemePref(value)}
              className={`flex h-10 items-center justify-center gap-1.5 rounded-lg text-[13px] transition-colors ${
                active ? "bg-elevated font-semibold text-gray-900 shadow-sm" : "text-sub active:bg-gray-200"
              }`}
            >
              <Icon size={15} aria-hidden />
              {label}
            </button>
          );
        })}
      </div>
    </div>
  );
}

/**
 * 어느 화면에서든 '시스템' 테마가 기기 설정 변경(라이트 ↔ 다크)을 바로 따라가게 구독만 해 둔다.
 * 루트 레이아웃에 한 번. 그리는 것은 없다.
 */
export function ThemeSync() {
  useSyncExternalStore(subscribeTheme, readThemePref, () => DEFAULT_THEME_PREF);
  return null;
}
