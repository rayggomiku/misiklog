/**
 * 화면 테마: 라이트(기본) · 다크 · 시스템.
 *  - 저장된 값이 없으면(첫 진입) 기기 설정과 상관없이 라이트
 *  - 고른 값은 이 기기(localStorage)에만 저장. 'system' 이면 기기 설정(prefers-color-scheme)을 따라간다
 *  - 실제 적용 = <html> 에 class="dark" + data-theme="light|dark" + color-scheme, 그리고 <meta name="theme-color">
 *  - 첫 화면 깜빡임 방지: components/ThemeScript.tsx 가 같은 규칙을 <head> 에서 그리기 전에 먼저 적용한다
 *    (그래서 키 이름 · 색은 아래 상수를 함께 쓴다)
 */
export type ThemePref = "system" | "light" | "dark";
export type ResolvedTheme = "light" | "dark";

export const THEME_STORAGE_KEY = "spoonmark:theme";
/** 저장된 값이 없을 때의 기본 테마 */
export const DEFAULT_THEME_PREF: ThemePref = "light";
/** 상태바 · 시스템 바 색 (globals.css 의 --bg-surface 와 같은 값) */
export const THEME_COLORS: Record<ResolvedTheme, string> = { light: "#ffffff", dark: "#16181c" };

const isPref = (v: unknown): v is ThemePref => v === "system" || v === "light" || v === "dark";

export function readThemePref(): ThemePref {
  try {
    const v = localStorage.getItem(THEME_STORAGE_KEY);
    return isPref(v) ? v : DEFAULT_THEME_PREF;
  } catch {
    return DEFAULT_THEME_PREF;
  }
}

const systemDark = () => window.matchMedia("(prefers-color-scheme: dark)").matches;

export const resolveTheme = (pref: ThemePref): ResolvedTheme =>
  pref === "system" ? (systemDark() ? "dark" : "light") : pref;

/** <html> · theme-color 에 반영 */
export function applyTheme(pref: ThemePref) {
  const theme = resolveTheme(pref);
  const root = document.documentElement;
  root.classList.toggle("dark", theme === "dark");
  root.dataset.theme = theme;
  root.dataset.themePref = pref;
  root.style.colorScheme = theme;
  document.querySelectorAll('meta[name="theme-color"]').forEach((m) => {
    m.setAttribute("content", THEME_COLORS[theme]);
    m.removeAttribute("media");
  });
}

// ── 화면에서 쓰는 구독형 상태 (useSyncExternalStore) ──────────────
const listeners = new Set<() => void>();

export function setThemePref(pref: ThemePref) {
  try {
    // 기본값이 라이트이므로 '시스템'도 고른 값 그대로 저장해야 다음에 유지된다
    localStorage.setItem(THEME_STORAGE_KEY, pref);
  } catch {
    // 저장할 수 없는 환경(사생활 보호 모드 등) → 이번 방문에만 적용
  }
  applyTheme(pref);
  listeners.forEach((l) => l());
}

/**
 * 구독: 내 선택이 바뀔 때 + (시스템 모드면) 기기 테마가 바뀔 때.
 * 다른 탭에서 바꾼 것도 따라간다 (storage 이벤트).
 */
export function subscribeTheme(listener: () => void) {
  listeners.add(listener);
  const media = window.matchMedia("(prefers-color-scheme: dark)");
  const onSystem = () => {
    if (readThemePref() === "system") applyTheme("system");
    listener();
  };
  const onStorage = (e: StorageEvent) => {
    if (e.key !== THEME_STORAGE_KEY) return;
    applyTheme(readThemePref());
    listener();
  };
  media.addEventListener("change", onSystem);
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    media.removeEventListener("change", onSystem);
    window.removeEventListener("storage", onStorage);
  };
}
