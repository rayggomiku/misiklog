import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { buildExternalLinks } from "@/lib/externalPlace";
import { kakaoMapIosUrl, naverMapIosUrl } from "@/lib/places";
import { mapEnvironment, navigationTarget, iosWebUrlOf, type MapEnvironment } from "@/lib/openMapApp";
import { CASES, near } from "@/tests/fixtures";

const ORIGIN = "https://spoonmark.example";
const NONE = { kakao: null, naver: null };
const decoded = (u: string | null) => (u ? decodeURIComponent(u) : u);

const UA = {
  iphoneSafari:
    "Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Mobile/15E148 Safari/604.1",
  iphoneChrome:
    "Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0 Mobile/15E148 Safari/604.1",
  iphoneKakao:
    "Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 KAKAOTALK 10.9.0",
  ipadDesktop: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Safari/605.1.15",
  androidChrome: "Mozilla/5.0 (Linux; Android 15; SM-S928N) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36",
  androidKakao:
    "Mozilla/5.0 (Linux; Android 15; SM-S928N; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0 Mobile Safari/537.36;KAKAOTALK 2410900",
  androidInstagram:
    "Mozilla/5.0 (Linux; Android 15; SM-S928N; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0 Mobile Safari/537.36 Instagram 350.0",
  pcChrome: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36",
  macSafari: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Safari/605.1.15",
};

describe("링크 만들기 (buildExternalLinks)", () => {
  it("상세를 못 찾았을 때: 긴 원래 이름이 아니라 정제한 검색어로", () => {
    const expect = {
      A: "애슐리퀸즈 동아쇼핑점",
      B: "하이디라오 동성로",
      C: "적동국수 강창역점",
      D: "팔도국밥 알파시티점",
    } as const;
    for (const [key, query] of Object.entries(expect) as [keyof typeof CASES, string][]) {
      const l = buildExternalLinks(CASES[key], NONE, ORIGIN);
      assert.equal(decoded(l.kakao.webUrl), `https://map.kakao.com/link/search/${query}`, key);
      assert.equal(decoded(l.naver.webUrl), `https://map.naver.com/p/search/${query}`, key);
      assert.ok(l.kakao.appUrl?.startsWith("kakaomap://search?q="), "Android 용 앱 주소는 남는다");
      assert.ok(l.kakao.appUrl?.includes(`&p=${CASES[key].lat},${CASES[key].lng}`), "앱 검색은 매장 좌표 주변에서");
      assert.deepEqual(l.matched, { kakao: false, naver: false });
    }
  });

  it("카카오 매장 id 를 찾으면 상세, 네이버는 정식 상호명 + 도로명 주소", () => {
    const kakao = { ...near(CASES.D, "팔도국밥 알파시티점", 30), id: "12345678", roadAddress: "대구 수성구 알파시티2로 23" };
    const l = buildExternalLinks(CASES.D, { kakao, naver: null }, ORIGIN);
    assert.equal(l.kakao.webUrl, "https://place.map.kakao.com/12345678");
    assert.equal(l.kakao.appUrl, "kakaomap://place?id=12345678");
    assert.equal(decoded(l.naver.webUrl), "https://map.naver.com/p/search/팔도국밥 알파시티점 대구광역시 수성구 알파시티2로 23");
    assert.deepEqual(l.matched, { kakao: true, naver: true });
  });

  it("카카오는 못 찾고 네이버만 찾았으면 카카오 검색에 네이버 정식 상호명을 쓴다", () => {
    const naver = { ...near(CASES.B, "하이디라오 대구동성로점", 30), id: null, roadAddress: "대구광역시 중구 동성로1길 15 3층" };
    const l = buildExternalLinks(CASES.B, { kakao: null, naver }, ORIGIN);
    assert.equal(decoded(l.kakao.webUrl), "https://map.kakao.com/link/search/하이디라오 대구동성로점 중구 동성로3가");
    assert.equal(decoded(l.naver.webUrl), "https://map.naver.com/p/search/하이디라오 대구동성로점 대구광역시 중구 동성로1길 15");
  });

  it("이름·주소가 모두 없을 때만 좌표 핀 링크", () => {
    const l = buildExternalLinks({ name: "", road_address: null, address: null, lat: 35.1, lng: 128.1 }, NONE, ORIGIN);
    assert.equal(decoded(l.kakao.webUrl), "https://map.kakao.com/link/map/위치,35.1,128.1");
  });
});

describe("환경 판별 (mapEnvironment)", () => {
  const cases: [keyof typeof UA, number, MapEnvironment][] = [
    ["iphoneSafari", 5, "ios"],
    ["iphoneChrome", 5, "ios"],
    ["iphoneKakao", 5, "ios-inapp"],
    ["ipadDesktop", 5, "ios"],
    ["macSafari", 0, "pc"],
    ["androidChrome", 5, "android"],
    ["androidKakao", 5, "android-inapp"],
    ["androidInstagram", 5, "android-webview"],
    ["pcChrome", 0, "pc"],
  ];
  for (const [ua, touch, env] of cases) it(`${ua} → ${env}`, () => assert.equal(mapEnvironment(UA[ua], touch), env));
});

describe("iOS 오류 경고창 방지 · 환경별 이동 주소 (navigationTarget)", () => {
  const unmatched = buildExternalLinks(CASES.D, NONE, ORIGIN);
  const kakaoLink = (l = unmatched) => ({
    ...l.kakao,
    androidPackage: "net.daum.android.map",
    iosWebUrl: kakaoMapIosUrl(CASES.D, l.kakao.webUrl),
  });

  it("Case D (iOS · 카카오맵 미설치 가정): 스킴 없이 https 모바일 검색으로", () => {
    for (const env of ["ios", "ios-inapp"] as const) {
      const target = navigationTarget(kakaoLink(), env);
      assert.equal(decoded(target), "https://m.map.kakao.com/actions/searchView?q=팔도국밥 알파시티점");
      assert.ok(!/^kakaomap:|^intent:/.test(target ?? ""), "iOS 는 앱 스킴을 절대 부르지 않는다");
    }
  });

  it("iOS: 상세를 찾았으면 place.map.kakao.com (유니버설 링크) 그대로", () => {
    const kakao = { ...near(CASES.D, "팔도국밥 알파시티점", 30), id: "987" };
    const matched = buildExternalLinks(CASES.D, { kakao, naver: null }, ORIGIN);
    assert.equal(navigationTarget(kakaoLink(matched), "ios"), "https://place.map.kakao.com/987");
  });

  it("iOS: iosWebUrl 이 없어도 스킴이 아니라 webUrl", () => {
    const link = { appUrl: "kakaomap://search?q=x", androidPackage: "p", webUrl: "https://map.kakao.com/link/search/x" };
    assert.equal(navigationTarget(link, "ios"), "https://map.kakao.com/link/search/x");
    assert.equal(iosWebUrlOf(link, "ios"), "https://map.kakao.com/link/search/x");
    assert.equal(iosWebUrlOf(link, "android"), null);
  });

  it("iOS 네이버: Safari 는 유니버설 링크(앱 없으면 모바일 웹), 앱 안 브라우저는 모바일 웹 바로", () => {
    const naverApp = unmatched.naver.appUrl;
    const universal = new URL(naverMapIosUrl(naverApp, false));
    assert.equal(universal.origin + universal.pathname, "https://app.map.naver.com/launchApp/search");
    assert.equal(universal.searchParams.get("query"), "팔도국밥 알파시티점");
    // 앱이 없을 때 네이버가 보내 줄 주소 (한 번 더 인코딩된 채로 들어간다)
    assert.equal(universal.searchParams.get("fallbackUrl"), "https://m.map.naver.com/search?query=%ED%8C%94%EB%8F%84%EA%B5%AD%EB%B0%A5%20%EC%95%8C%ED%8C%8C%EC%8B%9C%ED%8B%B0%EC%A0%90");
    assert.ok(!universal.href.includes("nmap://"));
    assert.equal(decoded(naverMapIosUrl(naverApp, true)), "https://m.map.naver.com/search?query=팔도국밥 알파시티점");
  });

  it("Android: intent:// + 웹 대체 주소 · 기타 WebView 는 웹 바로 · PC 는 원래 링크", () => {
    const intent = navigationTarget(kakaoLink(), "android") ?? "";
    assert.match(intent, /^intent:\/\/search\?q=.+#Intent;scheme=kakaomap;.*package=net\.daum\.android\.map;S\.browser_fallback_url=https%3A%2F%2Fmap\.kakao\.com/);
    assert.ok(navigationTarget(kakaoLink(), "android-inapp")?.startsWith("intent://"));
    assert.equal(navigationTarget(kakaoLink(), "android-webview"), unmatched.kakao.webUrl);
    assert.equal(navigationTarget(kakaoLink(), "pc"), null);
  });
});
