/**
 * 로그인 후 원래 보던 화면으로 돌아가기.
 *  화면 → /login?next=보던주소 → (카카오·구글) → /auth/callback → (첫 가입이면 /onboarding?next=) → 보던 주소
 * 소셜 로그인에 다녀오는 동안은 짧은 쿠키에 담아 둔다
 * (콜백 주소에 ?next= 를 붙이면 Supabase 의 허용 주소 목록과 달라져 로그인이 막힐 수 있어서).
 */
export const LOGIN_NEXT_COOKIE = "spoonmark_login_next";
/** 소셜 로그인을 마칠 때까지 기억하는 시간 (초) */
const COOKIE_MAX_AGE = 600;
const MAX_LENGTH = 1000;
/** 로그인 과정 화면·API 로는 돌려보내지 않는다 (제자리 맴돌기 방지) */
const EXCLUDED = /^\/(login|onboarding|auth|api)(\/|$)/;

/** 우리 앱 안의 주소면 그대로, 아니면(외부 사이트 · 잘못된 값) null */
export function safeNextPath(value: string | null | undefined): string | null {
  if (!value || value.length > MAX_LENGTH || !value.startsWith("/")) return null;
  const base = "http://app.invalid";
  let url: URL;
  try {
    url = new URL(value, base);
  } catch {
    return null;
  }
  // "//다른사이트" · "/\다른사이트" · "/.//다른사이트" 처럼 밖으로 나가는 주소는 거른다
  if (url.origin !== base || url.pathname.startsWith("//") || EXCLUDED.test(url.pathname)) return null;
  return url.pathname + url.search + url.hash;
}

function withNext(path: "/login" | "/onboarding", next: string | null | undefined) {
  const safe = safeNextPath(next);
  return safe && safe !== "/" ? `${path}?next=${encodeURIComponent(safe)}` : path;
}
export const loginHref = (next?: string | null) => withNext("/login", next);
export const onboardingHref = (next?: string | null) => withNext("/onboarding", next);

/** 지금 보고 있는 주소 (브라우저에서만) */
export const currentPath = () => window.location.pathname + window.location.search;

/** 주소의 ?next= 값 (브라우저에서만) */
export const nextFromUrl = () => safeNextPath(new URLSearchParams(window.location.search).get("next"));

/** 소셜 로그인으로 떠나기 직전에 돌아올 주소를 기억 (없으면 예전 값을 지운다) */
export function rememberLoginNext(next: string | null) {
  const secure = window.location.protocol === "https:" ? "; secure" : "";
  document.cookie = `${LOGIN_NEXT_COOKIE}=${encodeURIComponent(next ?? "")}; path=/; max-age=${next ? COOKIE_MAX_AGE : 0}; samesite=lax${secure}`;
}
