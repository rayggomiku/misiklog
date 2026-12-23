/**
 * 외부 지도 열기 — 환경별 동작 (OS "주소가 유효하지 않습니다" 경고창이 절대 뜨지 않게):
 *
 * | 환경                                   | 카카오맵                                         | 네이버 지도                                        |
 * |----------------------------------------|--------------------------------------------------|----------------------------------------------------|
 * | PC                                     | 웹 새 탭 (place.map.kakao.com/{id} · 검색)       | 웹 새 탭 (map.naver.com/p/search)                  |
 * | iOS Safari·Chrome                      | https 만 — 앱이 있으면 iOS 가 앱으로(유니버설 링크) | https 만 — app.map.naver.com/launchApp (유니버설 링크) |
 * | iOS 앱 안 브라우저(카카오톡·인스타 등)  | https 만 (위와 같은 주소)                        | 모바일 웹 m.map.naver.com 바로                     |
 * | Android Chrome·삼성 인터넷              | intent:// + browser_fallback_url (앱 없으면 웹)  | intent:// + browser_fallback_url                   |
 * | Android 앱 안 브라우저(카카오톡·네이버·라인) | intent:// (이 앱들은 intent 를 처리한다)       | intent://                                          |
 * | Android 그 밖의 WebView(; wv)           | 웹 주소 바로 (intent 를 모르면 오류 화면이 떠서)  | 웹 주소 바로                                       |
 *
 * - iOS 에서는 어떤 경로로도 kakaomap:// · nmap:// 스킴을 부르지 않는다 — 앱 설치 여부를 웹에서 미리 알 수 없고,
 *   앱이 없으면 Safari 가 오류 경고창을 띄우기 때문 (openMapApp 안에서도 한 번 더 막는다)
 * - Android intent 가 처리되지 않으면(드물게) 제한 시간 뒤 웹 지도로 이동
 * - 팝업 차단: PC 는 누른 순간 빈 새 탭을 먼저 열고 링크가 준비되면 주소를 넣는다. 휴대폰은 현재 창에서 이동(차단 대상 아님)
 */

export type MapAppLink = {
  /** 앱 스킴 주소 (예: nmap://search?…) — Android 에서만 쓴다 */
  appUrl: string;
  /** Android 앱 패키지 이름 */
  androidPackage: string;
  /** 앱이 없거나 열리지 않을 때의 웹 지도 주소 */
  webUrl: string;
  /** iOS 에서 열 https 주소 (앱이 있으면 iOS 가 앱으로 넘겨준다). 없으면 webUrl */
  iosWebUrl?: string;
};

/** 앱으로 넘어가기를 기다리는 시간 */
const APP_OPEN_TIMEOUT_MS = 2000;
/** 타이머가 이보다 늦게 울리면 앱에 가 있는 동안 멈췄던 것으로 보고 웹을 열지 않는다 */
const TIMER_DRIFT_MS = 1000;

export type MapEnvironment = "pc" | "ios" | "ios-inapp" | "android" | "android-inapp" | "android-webview";

/** 지금 브라우저 환경 (user agent · 터치 지점 수로 판단). ua 를 넘기면 그것으로 (테스트용) */
export function mapEnvironment(ua = navigator.userAgent, maxTouchPoints = navigator.maxTouchPoints): MapEnvironment {
  if (/Android/i.test(ua)) {
    // intent:// 를 처리하는 것으로 알려진 앱 안 브라우저
    if (/KAKAOTALK|NAVER\(|DaumApps|Line\//i.test(ua)) return "android-inapp";
    // 그 밖의 WebView 는 intent 를 몰라 오류 화면을 띄울 수 있다
    if (/;\s*wv\)/.test(ua) || /Instagram|FBAN|FBAV|FB_IAB/i.test(ua)) return "android-webview";
    return "android";
  }
  // iPadOS 는 Macintosh 로 표시되므로 터치 여부로 구분
  const ios = /iPhone|iPad|iPod/i.test(ua) || (/Macintosh/i.test(ua) && maxTouchPoints > 1);
  if (ios) return isInAppBrowser(ua) ? "ios-inapp" : "ios";
  return "pc";
}

const isIos = (env: MapEnvironment) => env === "ios" || env === "ios-inapp";

/** 카카오톡·네이버·인스타그램 등 앱 안 브라우저인지 (iOS 웹뷰는 보통 UA 에 Safari/ 가 없다) */
export function isInAppBrowser(ua = navigator.userAgent) {
  return !/Safari\//.test(ua) || /KAKAOTALK|NAVER\(|Instagram|FBAN|FBAV|Line\//i.test(ua);
}

/** iOS 면 열어야 할 https 주소, 아니면 null */
export function iosWebUrlOf(link: Pick<MapAppLink, "iosWebUrl" | "webUrl">, env = mapEnvironment()): string | null {
  return isIos(env) ? link.iosWebUrl || link.webUrl : null;
}

export function androidIntentUrl({ appUrl, androidPackage, webUrl }: MapAppLink) {
  const [scheme, rest] = appUrl.split("://");
  return (
    `intent://${rest}#Intent;scheme=${scheme};action=android.intent.action.VIEW;` +
    `category=android.intent.category.BROWSABLE;package=${androidPackage};` +
    `S.browser_fallback_url=${encodeURIComponent(webUrl)};end`
  );
}

/**
 * 이 환경에서 실제로 이동할 주소 (순수 함수 — 테스트 가능):
 * iOS → https(iosWebUrl) · Android → intent:// · Android 기타 WebView · 앱 스킴 없음 → webUrl · PC → null(원래 링크대로 새 탭)
 */
export function navigationTarget(link: Omit<MapAppLink, "appUrl"> & { appUrl: string | null }, env: MapEnvironment): string | null {
  if (env === "pc") return null;
  if (isIos(env)) return link.iosWebUrl || link.webUrl;
  if (env === "android-webview" || !link.appUrl || !/^[a-z]+:\/\//i.test(link.appUrl)) return link.webUrl;
  return androidIntentUrl({ ...link, appUrl: link.appUrl });
}

let cancelPending: (() => void) | null = null;

/** 모바일이면 이 환경에 맞게 열고 true. PC 면 아무것도 하지 않고 false (원래 링크가 웹 지도를 새 탭으로 연다) */
export function openMapApp(link: MapAppLink): boolean {
  const env = mapEnvironment();
  const target = navigationTarget(link, env);
  if (target === null) return false;

  cancelPending?.(); // 연달아 누르면 이전 시도의 웹 이동은 취소
  // 웹 주소로 바로 가는 경우(iOS · Android WebView)는 기다릴 것이 없다
  if (!target.startsWith("intent://")) {
    window.location.href = target;
    return true;
  }

  const startedAt = Date.now();
  const onVisibility = () => {
    if (document.hidden) cancel();
  };
  const timer = window.setTimeout(() => {
    cancel();
    if (document.hidden || Date.now() - startedAt > APP_OPEN_TIMEOUT_MS + TIMER_DRIFT_MS) return;
    // 시간이 지난 뒤의 새 창은 팝업으로 차단되므로 현재 창에서 이동한다
    window.location.href = link.webUrl;
  }, APP_OPEN_TIMEOUT_MS);
  const cancel = () => {
    window.clearTimeout(timer);
    document.removeEventListener("visibilitychange", onVisibility);
    window.removeEventListener("pagehide", cancel);
    cancelPending = null;
  };
  cancelPending = cancel;
  document.addEventListener("visibilitychange", onVisibility);
  window.addEventListener("pagehide", cancel);

  window.location.href = target;
  return true;
}

/** 매장 찾기가 끝나기를 기다리는 시간. 넘으면 정제한 검색 링크로 연다 */
const READY_TIMEOUT_MS = 2500;

/**
 * 링크를 아직 찾는 중일 때 버튼을 눌렀을 때: 잠깐 기다렸다가 찾은 상세 링크로 연다 (늦거나 실패하면 fallback).
 * PC 는 누른 순간(클릭 처리 안)에 빈 새 탭을 먼저 열어 둔다 — 기다린 뒤에 열면 팝업으로 차단된다.
 * 휴대폰은 현재 창에서 이동하므로 기다린 뒤에도 차단되지 않는다.
 */
export async function openMapWhenReady(
  ready: Promise<Omit<MapAppLink, "appUrl"> & { appUrl: string | null }>,
  fallback: Omit<MapAppLink, "appUrl"> & { appUrl: string | null },
): Promise<void> {
  const env = mapEnvironment();
  const tab = env === "pc" ? window.open("about:blank", "_blank") : null;
  if (tab) tab.opener = null;
  const link = await Promise.race([
    ready.catch(() => fallback),
    new Promise<typeof fallback>((resolve) => setTimeout(() => resolve(fallback), READY_TIMEOUT_MS)),
  ]);
  if (tab) {
    tab.location.replace(link.webUrl);
    return;
  }
  const { appUrl } = link;
  if (env === "pc" || !appUrl || !openMapApp({ ...link, appUrl })) {
    // 새 탭이 막혔거나(PC) 앱 주소가 없으면 현재 창에서 웹으로 (iOS 는 https 주소)
    window.location.href = iosWebUrlOf(link, env) ?? link.webUrl;
  }
}
