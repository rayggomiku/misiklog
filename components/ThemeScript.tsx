import { DEFAULT_THEME_PREF, THEME_COLORS, THEME_STORAGE_KEY } from "@/lib/theme";

/**
 * 첫 화면 깜빡임(FOUC) 방지: <head> 에서 그리기 전에 저장된 테마(없으면 라이트)를 <html> 에 바로 적용한다.
 * lib/theme.ts 의 applyTheme 와 같은 규칙 — React 가 뜨기 전이라 작은 인라인 스크립트로.
 */
const script = `(function(){try{var p=localStorage.getItem(${JSON.stringify(THEME_STORAGE_KEY)});if(p!=="light"&&p!=="dark"&&p!=="system")p=${JSON.stringify(DEFAULT_THEME_PREF)};var t=p==="system"?(matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light"):p;var r=document.documentElement;if(t==="dark")r.classList.add("dark");r.dataset.theme=t;r.dataset.themePref=p;r.style.colorScheme=t;var c=${JSON.stringify(THEME_COLORS)}[t];document.querySelectorAll('meta[name="theme-color"]').forEach(function(m){m.setAttribute("content",c);m.removeAttribute("media")})}catch(e){}})();`;

export default function ThemeScript() {
  return <script dangerouslySetInnerHTML={{ __html: script }} />;
}
