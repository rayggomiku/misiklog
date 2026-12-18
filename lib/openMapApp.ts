/**
 * 외부 지도 앱 우선 열기: 앱 스킴을 먼저 부르고, 화면이 앱으로 넘어가지 않으면 웹 지도로 이동한다.
 * - Android: intent:// 주소 — 앱이 없으면 브라우저가 S.browser_fallback_url(웹 지도)로 보낸다
 * - iOS: 앱이 없으면 앱 스킴 호출에 Safari 가 "주소가 유효하지 않기 때문에…" 오류 팝업을 띄우고 웹에서는 설치 여부를
 *   미리 알 수 없으므로, iosWebUrl(유니버설 링크)이 있으면 스킴 대신 그 주소를 연다 — 카카오맵·네이버 지도 둘 다
 * - 둘 다 브라우저가 처리하지 못하는 경우(인앱 브라우저 등)를 위해 제한 시간 뒤 웹 지도로 이동
 */

export type MapAppLink = {
  /** 앱 스킴 주소 (예: nmap://search?…) */
  appUrl: string;
  /** Android 앱 패키지 이름 */
  androidPackage: string;
  /** 앱이 없거나 열리지 않을 때의 웹 지도 주소 */
  webUrl: string;
  /** 있으면 iOS 에서는 앱 스킴 대신 이 https 주소를 연다 (앱이 있으면 iOS 가 앱으로 넘겨준다) */
  iosWebUrl?: string;
};

/** 앱으로 넘어가기를 기다리는 시간 (iOS 의 "앱에서 열겠습니까?" 확인창을 누를 여유 포함) */
const APP_OPEN_TIMEOUT_MS = 2000;
/** 타이머가 이보다 늦게 울리면 앱에 가 있는 동안 멈췄던 것으로 보고 웹을 열지 않는다 */
const TIMER_DRIFT_MS = 1000;

function mobilePlatform(): "ios" | "android" | null {
  const ua = navigator.userAgent;
  if (/Android/i.test(ua)) return "android";
  // iPadOS 는 Macintosh 로 표시되므로 터치 여부로 구분
  if (/iPhone|iPad|iPod/i.test(ua) || (/Macintosh/i.test(ua) && navigator.maxTouchPoints > 1)) return "ios";
  return null;
}

export function androidIntentUrl({ appUrl, androidPackage, webUrl }: MapAppLink) {
  const [scheme, rest] = appUrl.split("://");
  return (
    `intent://${rest}#Intent;scheme=${scheme};action=android.intent.action.VIEW;` +
    `category=android.intent.category.BROWSABLE;package=${androidPackage};` +
    `S.browser_fallback_url=${encodeURIComponent(webUrl)};end`
  );
}

/** iOS 이면서 스킴 없이 열어야 하는 링크면 그 주소, 아니면 null */
export const iosWebUrlOf = (link: Pick<MapAppLink, "iosWebUrl">): string | null =>
  (mobilePlatform() === "ios" && link.iosWebUrl) || null;

/** 카카오톡·네이버·인스타그램 등 앱 안 브라우저인지 (iOS 웹뷰는 보통 UA 에 Safari/ 가 없다) */
export const isInAppBrowser = () =>
  !/Safari\//.test(navigator.userAgent) || /KAKAOTALK|NAVER\(|Instagram|FBAN|FBAV|Line\//i.test(navigator.userAgent);

let cancelPending: (() => void) | null = null;

/** 모바일이면 앱 열기를 시도하고 true. PC 면 아무것도 하지 않고 false (원래 링크가 웹 지도를 연다) */
export function openMapApp(link: MapAppLink): boolean {
  const platform = mobilePlatform();
  if (!platform) return false;

  cancelPending?.(); // 연달아 누르면 이전 시도의 웹 이동은 취소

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

  window.location.href = platform === "android" ? androidIntentUrl(link) : link.appUrl;
  return true;
}

/** 매장 찾기가 끝나기를 기다리는 시간. 넘으면 검색 링크로 연다 */
const READY_TIMEOUT_MS = 2500;

/**
 * 링크를 아직 찾는 중일 때 버튼을 눌렀을 때: 잠깐 기다렸다가 찾은 상세 링크로 연다 (늦거나 실패하면 fallback).
 * PC 는 누른 순간에 빈 새 탭을 먼저 열어 둔다 — 기다린 뒤에 열면 팝업으로 차단될 수 있다.
 */
export async function openMapWhenReady(
  ready: Promise<Omit<MapAppLink, "appUrl"> & { appUrl: string | null }>,
  fallback: Omit<MapAppLink, "appUrl"> & { appUrl: string | null },
): Promise<void> {
  const tab = mobilePlatform() ? null : window.open("about:blank", "_blank");
  if (tab) tab.opener = null;
  const link = await Promise.race([
    ready.catch(() => fallback),
    new Promise<typeof fallback>((resolve) => setTimeout(() => resolve(fallback), READY_TIMEOUT_MS)),
  ]);
  const { appUrl, androidPackage, webUrl } = link;
  const iosUrl = iosWebUrlOf(link);
  if (tab) tab.location.replace(webUrl);
  else if (iosUrl) window.location.href = iosUrl;
  else if (!appUrl || !openMapApp({ appUrl, androidPackage, webUrl })) window.location.href = webUrl;
}
