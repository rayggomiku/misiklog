import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildExternalLinks } from "@/lib/externalPlace";
import { resolveExternalLinks, TtlMemory } from "@/lib/externalLinkResolver";
import {
  autoRecordOf,
  fingerprintOf,
  NAVER_URL_HOSTS,
  normalizeNaverQuery,
  normalizeNaverUrl,
  storedKakao,
  storedNaver,
  ttlSecondsFor,
  type AutoRecord,
  type StoredExternalLink,
} from "@/lib/externalLinkStore";
import type { ExternalCandidate, LinkPlace, MatchMeta, MatchResult, SearchFn } from "@/lib/externalMapMatcher";
import { navigationTarget, iosWebUrlOf } from "@/lib/openMapApp";
import { naverMapIosUrl } from "@/lib/places";
import { CASES, near } from "@/tests/fixtures";

const ORIGIN = "https://spoonmark.example";
const ID = "00000000-0000-4000-8000-000000000001";
const NOW = Date.parse("2026-12-23T12:00:00Z");
const DAY = 24 * 60 * 60 * 1000;
const decoded = (u: string | null) => (u ? decodeURIComponent(u) : u);

/** DB 한 줄 (기본: 아무것도 없음) */
function row(place: LinkPlace, patch: Partial<StoredExternalLink> = {}): StoredExternalLink {
  return {
    place_id: ID,
    kakao_place_id: null,
    kakao_place_name: null,
    kakao_confidence: null,
    kakao_matched_by: null,
    kakao_verified_at: null,
    naver_query_override: null,
    naver_place_url_override: null,
    naver_verified_by_user: false,
    alias_queries: [],
    source_fingerprint: fingerprintOf(place),
    last_error_code: null,
    expires_at: new Date(NOW + DAY).toISOString(),
    updated_at: new Date(NOW).toISOString(),
    ...patch,
  };
}

const meta = (patch: Partial<MatchMeta> = {}): MatchMeta => ({
  matchedBy: null,
  query: null,
  confidence: 0,
  rule: null,
  distanceM: null,
  candidatesTried: 0,
  candidatesSeen: 0,
  fallbackReason: null,
  ...patch,
});

/** 가짜 검색: 부른 횟수를 센다. 검색어의 모든 단어가 이름에 있으면 돌려준다 */
function counting(listed: ExternalCandidate[]) {
  const calls: string[] = [];
  const search: SearchFn = async (q) => {
    calls.push(q);
    return listed.filter((c) => q.split(" ").every((w) => c.name.replace(/\s/g, "").includes(w.replace(/점$/, ""))));
  };
  return { search, calls };
}

const failIfCalled: SearchFn = async () => {
  throw new Error("외부 API 를 부르면 안 돼요");
};

describe("네이버 지도 링크·검색어 정리", () => {
  it("공유로 복사한 글에서 링크만 꺼낸다", () => {
    assert.equal(normalizeNaverUrl("애슐리퀸즈 동아쇼핑점\n대구 중구 달구벌대로 2085\nhttps://naver.me/5abcDEF"), "https://naver.me/5abcDEF");
    assert.equal(
      normalizeNaverUrl("https://map.naver.com/p/entry/place/1234567890?c=15.00,0,0,0,dh"),
      "https://map.naver.com/p/entry/place/1234567890?c=15.00,0,0,0,dh",
    );
    assert.equal(normalizeNaverUrl("https://m.place.naver.com/restaurant/1234567890/home)."), "https://m.place.naver.com/restaurant/1234567890/home");
  });

  it("네이버 지도가 아니거나 http · 계정 정보 · 포트 · 너무 긴 주소는 거절", () => {
    for (const bad of [
      "https://evil.example/naver.me",
      "https://naver.me.evil.example/x",
      "http://naver.me/abc",
      "https://user:pw@naver.me/abc",
      "https://naver.me:8443/abc",
      `https://naver.me/${"a".repeat(300)}`,
      "javascript:alert(1)",
      "",
      null,
    ]) {
      assert.equal(normalizeNaverUrl(bad), null, String(bad));
    }
  });

  it("SQL 의 링크 검사(check · RPC)와 허용 주소 목록이 같다", () => {
    const sql = readFileSync(new URL("../supabase/external_links.sql", import.meta.url), "utf8");
    const groups = [...sql.matchAll(/\^https:\/\/\(([^)]+)\)\//g)].map((m) => m[1].replace(/\\\./g, ".").split("|").sort());
    assert.equal(groups.length, 2, "테이블 check 와 RPC 두 곳");
    for (const g of groups) assert.deepEqual(g, [...NAVER_URL_HOSTS].sort());
  });

  it("검색어: 공백 정리 · 60자 · 비면 null", () => {
    assert.equal(normalizeNaverQuery("  애슐리퀸즈   동아쇼핑점 "), "애슐리퀸즈 동아쇼핑점");
    assert.equal(normalizeNaverQuery("   "), null);
    assert.equal(normalizeNaverQuery("가".repeat(80))?.length, 60);
  });
});

describe("DB 캐시 판정 (storedKakao · ttl · autoRecordOf)", () => {
  it("매장 지문: 같은 내용이면 같고, 이름·좌표가 바뀌면 달라진다", () => {
    assert.equal(fingerprintOf(CASES.A), fingerprintOf({ ...CASES.A }));
    assert.notEqual(fingerprintOf(CASES.A), fingerprintOf({ ...CASES.A, name: "애슐리퀸즈 동아쇼핑점" }));
    assert.notEqual(fingerprintOf(CASES.A), fingerprintOf({ ...CASES.A, lat: CASES.A.lat + 0.001 }));
    assert.ok(fingerprintOf(CASES.A).length <= 64);
  });

  it("유저 확인 > 유효한 자동 매칭 > 만료·내용 바뀜(다시 찾기)", () => {
    const p = CASES.D;
    assert.equal(storedKakao(null, p, NOW).state, "stale");
    assert.equal(storedKakao(row(p, { kakao_place_id: "1", kakao_verified_at: "2026-01-01T00:00:00Z", expires_at: null }), p, NOW).state, "user");
    assert.equal(storedKakao(row(p, { kakao_place_id: "1" }), p, NOW).state, "fresh");
    assert.equal(storedKakao(row(p, { kakao_place_id: "1", expires_at: new Date(NOW - 1).toISOString() }), p, NOW).state, "stale");
    assert.equal(storedKakao(row(p, { kakao_place_id: "1", source_fingerprint: "v1-old" }), p, NOW).state, "stale");
    // 유저가 '연결 해제' 한 기록: 카카오 id 없음 + 확인됨 → 검색 링크로 고정
    const cleared = storedKakao(row(p, { kakao_verified_at: "2026-01-01T00:00:00Z" }), p, NOW);
    assert.equal(cleared.state, "user");
    assert.equal(cleared.state === "user" && cleared.candidate, null);
    // 오류로 끝난 기록은 '검색 끝남' 이 아니다 → 브라우저가 지도 SDK 로 한 번 더
    const errored = storedKakao(row(p, { last_error_code: "api-error" }), p, NOW);
    assert.equal(errored.state === "fresh" && errored.searched, false);
  });

  it("저장 기간: 찾음 30일 · 못 찾음 7일 · 오류 1시간 · 키 없음은 저장 안 함", () => {
    assert.equal(ttlSecondsFor(meta(), true), 30 * 86400);
    assert.equal(ttlSecondsFor(meta({ fallbackReason: "below-threshold" }), false), 7 * 86400);
    assert.equal(ttlSecondsFor(meta({ fallbackReason: "api-error" }), false), 3600);
    assert.equal(ttlSecondsFor(meta({ fallbackReason: "not-configured" }), false), null);
  });

  it("자동 매칭 기록: 찾은 검색어를 대체 검색어로, 원래 이름과 같으면 남기지 않음", () => {
    const store = near(CASES.A, "애슐리퀸즈 동아쇼핑점", 90);
    const rec = autoRecordOf(ID, CASES.A, store, meta({ matchedBy: "keyword@150m:tier1", query: "애슐리퀸즈 동아쇼핑점", confidence: 0.9234 }));
    assert.equal(rec?.p_kakao_place_id, store.id);
    assert.equal(rec?.p_alias_query, "애슐리퀸즈 동아쇼핑점");
    assert.equal(rec?.p_kakao_confidence, 0.92);
    assert.equal(rec?.p_error_code, null);
    const same = autoRecordOf(ID, CASES.A, store, meta({ query: CASES.A.name }));
    assert.equal(same?.p_alias_query, null);
    const missed = autoRecordOf(ID, CASES.A, null, meta({ fallbackReason: "no-candidates" }));
    assert.equal(missed?.p_kakao_place_id, null);
    assert.equal(missed?.p_error_code, "no-candidates");
  });
});

describe("유저가 정한 네이버 연결 (buildExternalLinks + stored)", () => {
  it("저장한 네이버 지도 링크가 최우선 — 스킴 없이 https 그대로 (iOS 오류 팝업 없음)", () => {
    const url = "https://naver.me/5abcDEF";
    const links = buildExternalLinks(CASES.D, { kakao: null, naver: null }, ORIGIN, row(CASES.D, { naver_place_url_override: url, naver_verified_by_user: true }));
    assert.deepEqual(links.naver, { appUrl: null, webUrl: url });
    assert.equal(links.matched.naver, true);
    assert.equal(links.info?.naverUrl, url);
    // MapAppButtons 와 같은 규칙: appUrl 이 없으면 iOS 도 그 https 주소
    const link = { ...links.naver, androidPackage: "com.nhn.android.nmap", iosWebUrl: links.naver.appUrl ? naverMapIosUrl(links.naver.appUrl, false) : links.naver.webUrl };
    assert.equal(iosWebUrlOf(link, "ios"), url);
    assert.equal(navigationTarget(link, "ios"), url);
    assert.equal(navigationTarget(link, "android"), url, "Android 도 intent 없이 웹 링크 (앱이 있으면 앱 링크로 열림)");
  });

  it("저장한 검색어: 네이버 검색어로, 카카오를 못 찾았으면 카카오 검색어로도", () => {
    const stored = row(CASES.B, { naver_query_override: "하이디라오 대구동성로점", naver_verified_by_user: true });
    const links = buildExternalLinks(CASES.B, { kakao: null, naver: null }, ORIGIN, stored);
    assert.equal(decoded(links.naver.webUrl), "https://map.naver.com/p/search/하이디라오 대구동성로점");
    assert.equal(decoded(links.kakao.webUrl), "https://map.kakao.com/link/search/하이디라오 대구동성로점");
    assert.equal(storedNaver(stored)?.query, "하이디라오 대구동성로점");
  });

  it("저장한 링크가 잘못된 값이면 무시하고 기본 규칙 (DB 를 직접 고쳤을 때 대비)", () => {
    const links = buildExternalLinks(CASES.D, { kakao: null, naver: null }, ORIGIN, row(CASES.D, { naver_place_url_override: "https://evil.example/" }));
    assert.equal(decoded(links.naver.webUrl), "https://map.naver.com/p/search/팔도국밥 알파시티점");
    assert.equal(links.info?.naverVerified, false);
  });
});

describe("3단 조회 (resolveExternalLinks: 메모리 → DB → API)", () => {
  it("키·DB 가 모두 없어도 에러 없이 정제한 검색 링크 (네이버 API 미설정)", async () => {
    const links = await resolveExternalLinks(ID, CASES.A, ORIGIN, {});
    assert.equal(links.matched.kakao, false);
    assert.equal(links.kakaoSearched, false, "브라우저 지도 SDK 가 대신 찾도록");
    assert.equal(links.meta?.naver?.fallbackReason, "not-configured");
    assert.equal(decoded(links.naver.webUrl), "https://map.naver.com/p/search/애슐리퀸즈 동아쇼핑점");
    assert.equal(decoded(links.kakao.webUrl), "https://map.kakao.com/link/search/애슐리퀸즈 동아쇼핑점");
    assert.ok(!links.kakao.webUrl.includes("/link/map/"), "좌표 핀 링크를 쓰지 않는다");
  });

  it("유저가 확인한 연결: 외부 API 0회, 상세로 바로", async () => {
    const stored = row(CASES.A, { kakao_place_id: "27541", kakao_place_name: "애슐리퀸즈 동아쇼핑점", kakao_verified_at: "2026-12-01T00:00:00Z", expires_at: null, source_fingerprint: null });
    const links = await resolveExternalLinks(ID, CASES.A, ORIGIN, {
      readStore: async () => stored,
      kakao: { search: failIfCalled, nearby: async () => assert.fail("주변 조회도 하면 안 돼요") },
    });
    assert.equal(links.kakao.webUrl, "https://place.map.kakao.com/27541");
    assert.equal(links.meta?.source?.kakao, "user");
    assert.equal(links.info?.kakaoVerified, true);
    assert.equal(links.kakaoSearched, true);
  });

  it("유저가 연결을 해제했으면 API 가 찾을 수 있어도 검색 링크로", async () => {
    const { search, calls } = counting([near(CASES.D, "팔도국밥 알파시티점", 10)]);
    const links = await resolveExternalLinks(ID, CASES.D, ORIGIN, {
      readStore: async () => row(CASES.D, { kakao_verified_at: "2026-12-01T00:00:00Z", kakao_matched_by: "user-cleared" }),
      kakao: { search },
    });
    assert.equal(calls.length, 0);
    assert.equal(links.matched.kakao, false);
    assert.equal(links.meta?.kakao?.fallbackReason, "user-cleared");
  });

  it("DB 에 유효한 자동 매칭: API 0회", async () => {
    const links = await resolveExternalLinks(ID, CASES.C, ORIGIN, {
      readStore: async () => row(CASES.C, { kakao_place_id: "998877", kakao_place_name: "적동국수 강창역점", kakao_matched_by: "keyword@150m:tier1" }),
      kakao: { search: failIfCalled },
      now: () => NOW,
    });
    assert.equal(links.kakao.webUrl, "https://place.map.kakao.com/998877");
    assert.equal(links.meta?.source?.kakao, "db");
    assert.equal(links.meta?.kakao?.matchedBy, "db:keyword@150m:tier1");
  });

  it("DB 에 '못 찾음' 기록이 유효하면 다시 찾지 않고 검색 링크", async () => {
    const links = await resolveExternalLinks(ID, CASES.C, ORIGIN, {
      readStore: async () => row(CASES.C, { last_error_code: "no-candidates" }),
      kakao: { search: failIfCalled },
      now: () => NOW,
    });
    assert.equal(links.matched.kakao, false);
    assert.equal(links.kakaoSearched, true);
    assert.equal(decoded(links.kakao.webUrl), "https://map.kakao.com/link/search/적동국수 강창역점");
  });

  it("매장 정보가 바뀌었으면(지문 다름) 다시 찾아 DB 에 저장, 두 번째는 메모리에서 (API 추가 호출 0)", async () => {
    const { search, calls } = counting([near(CASES.D, "팔도국밥 알파시티점", 40)]);
    const writes: AutoRecord[] = [];
    const memory = new TtlMemory<MatchResult>();
    const deps = {
      readStore: async () => row(CASES.D, { kakao_place_id: "1", source_fingerprint: "v1-old" }),
      writeStore: async (r: AutoRecord) => void writes.push(r),
      kakao: { search },
      memory,
      now: () => NOW,
    };
    const first = await resolveExternalLinks(ID, CASES.D, ORIGIN, deps);
    assert.equal(first.matched.kakao, true);
    assert.equal(first.meta?.source?.kakao, "api");
    assert.equal(writes.length, 1);
    assert.equal(writes[0].p_fingerprint, fingerprintOf(CASES.D));
    assert.equal(writes[0].p_ttl_seconds, 30 * 86400);
    const used = calls.length;

    const second = await resolveExternalLinks(ID, CASES.D, ORIGIN, deps);
    assert.equal(second.meta?.source?.kakao, "memory");
    assert.equal(calls.length, used, "같은 매장은 API 를 다시 부르지 않는다");
    assert.equal(writes.length, 1, "메모리에서 꺼낸 결과는 다시 저장하지 않는다");
    assert.equal(second.kakao.webUrl, first.kakao.webUrl);
  });

  it("DB 읽기·쓰기가 실패해도 링크는 나온다 (SQL 미실행 등)", async () => {
    const errors: string[] = [];
    const { search } = counting([near(CASES.D, "팔도국밥 알파시티점", 40)]);
    const links = await resolveExternalLinks(ID, CASES.D, ORIGIN, {
      readStore: async () => {
        throw new Error("relation does not exist");
      },
      writeStore: async () => {
        throw new Error("function does not exist");
      },
      kakao: { search },
      onError: (label) => errors.push(label),
    });
    assert.equal(links.matched.kakao, true);
    assert.deepEqual(errors, ["DB 연결 조회", "DB 연결 저장"]);
  });

  it("네이버 키가 있어도 유저가 정한 링크가 있으면 네이버 API 를 부르지 않는다", async () => {
    const links = await resolveExternalLinks(ID, CASES.A, ORIGIN, {
      readStore: async () => row(CASES.A, { naver_place_url_override: "https://naver.me/abc", naver_verified_by_user: true, source_fingerprint: null, expires_at: null }),
      naver: failIfCalled,
    });
    assert.equal(links.naver.webUrl, "https://naver.me/abc");
    assert.equal(links.meta?.source?.naver, "user");
  });

  it("네이버 키가 있으면(선택) 보조 신호로 — 찾은 정식 상호명 + 도로명", async () => {
    const official = { ...near(CASES.B, "하이디라오 대구동성로점", 30), id: null, roadAddress: "대구광역시 중구 동성로1길 15" };
    const { search } = counting([official]);
    const links = await resolveExternalLinks(ID, CASES.B, ORIGIN, { naver: search });
    assert.equal(links.meta?.source?.naver, "api");
    assert.equal(decoded(links.naver.webUrl), "https://map.naver.com/p/search/하이디라오 대구동성로점 대구광역시 중구 동성로1길 15");
  });

  for (const [label, place, listed] of [
    ["A 이랜드이츠애슐리퀸즈동아쇼핑 대구점", CASES.A, "애슐리퀸즈 동아쇼핑점"],
    ["B 하이디라오대구지점 코리아", CASES.B, "하이디라오 대구동성로점"],
    ["C 성서맛집적동국수강창역점", CASES.C, "적동국수 강창역점"],
    ["D 팔도국밥알파시티점", CASES.D, "팔도국밥 알파시티점"],
  ] as const) {
    it(`Case ${label}: API 로 찾아 DB 에 저장 → 다음 요청은 DB 에서 (API 0회)`, async () => {
      const store = near(place, listed, 60);
      const { search, calls } = counting([store]);
      let saved: StoredExternalLink | null = null;
      const deps = {
        readStore: async () => saved,
        writeStore: async (r: AutoRecord) => {
          saved = row(place, {
            kakao_place_id: r.p_kakao_place_id,
            kakao_place_name: r.p_kakao_place_name,
            kakao_confidence: r.p_kakao_confidence,
            kakao_matched_by: r.p_kakao_matched_by,
            alias_queries: r.p_alias_query ? [r.p_alias_query] : [],
            source_fingerprint: r.p_fingerprint,
            last_error_code: r.p_error_code,
            expires_at: new Date(NOW + r.p_ttl_seconds * 1000).toISOString(),
          });
        },
        kakao: { search },
        now: () => NOW,
      };
      const first = await resolveExternalLinks(ID, place, ORIGIN, deps);
      assert.equal(first.kakao.webUrl, `https://place.map.kakao.com/${store.id}`);
      assert.ok(saved, "DB 에 저장");
      const used = calls.length;
      const again = await resolveExternalLinks(ID, place, ORIGIN, deps);
      assert.equal(again.meta?.source?.kakao, "db");
      assert.equal(calls.length, used);
      assert.equal(again.kakao.webUrl, first.kakao.webUrl);
      // 네이버(키 없음)도 카카오에서 찾은 정식 상호명으로 상세가 열리는 검색어
      assert.equal(again.matched.naver, true);
      assert.ok(decoded(again.naver.webUrl)?.includes(listed));
    });
  }
});
