import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  analyzeName,
  buildQueryPlan,
  fallbackSearchQuery,
  jaroWinkler,
  levenshteinRatio,
  bigramDice,
  matchExternalPlace,
  naverQueryPlan,
  pickSamePlace,
  rankCandidates,
  type ExternalCandidate,
  type LinkPlace,
} from "@/lib/externalMapMatcher";
import { stripOperatorPrefix, findFranchiseBrands, brandAliases } from "@/lib/searchNormalize";
import { CASES, near } from "@/tests/fixtures";

const queries = (p: LinkPlace) => buildQueryPlan(p).map((c) => c.q);

describe("상호명 분해 (analyzeName)", () => {
  it("Case A: 운영사 + 브랜드 + 건물 + 지역 (띄어쓰기 있든 없든)", () => {
    for (const name of ["이랜드이츠애슐리퀸즈동아쇼핑 대구점", "이랜드이츠애슐리퀸즈동아쇼핑대구점"]) {
      const a = analyzeName({ ...CASES.A, name });
      assert.equal(a.operator, "이랜드이츠");
      assert.equal(a.brand, "애슐리퀸즈");
      assert.equal(a.branch, "동아쇼핑");
      assert.equal(a.branchExtra, "대구");
      assert.equal(a.canonical, "애슐리퀸즈 동아쇼핑점");
    }
  });

  it("Case B: '○○지점 코리아' · '대구동성로' (점 생략)", () => {
    const db = analyzeName(CASES.B);
    assert.equal(db.brand, "하이디라오");
    assert.equal(db.branch, "대구");
    assert.equal(db.branchIsWide, true, "시·도 이름뿐인 지점은 약한 지점으로 본다");
    const typed = analyzeName({ ...CASES.B, name: "하이디라오 대구동성로" });
    assert.equal(typed.brand, "하이디라오");
    assert.equal(typed.branch, "동성로");
    assert.equal(typed.branchExtra, "대구");
  });

  it("Case C: 앞 수식어(○○맛집) + 붙여 쓴 역 지점 — 띄어 써도 같다", () => {
    for (const name of ["성서맛집적동국수강창역점", "성서맛집 적동국수 강창역점"]) {
      const c = analyzeName({ ...CASES.C, name });
      assert.equal(c.modifier, "성서맛집");
      assert.equal(c.brand, "적동국수");
      assert.equal(c.branch, "강창역");
      assert.equal(c.canonical, "적동국수 강창역점");
    }
  });

  it("Case D: 도로명 주소의 상권 이름으로 붙여 쓴 지점 찾기", () => {
    const d = analyzeName(CASES.D);
    assert.equal(d.brand, "팔도국밥");
    assert.equal(d.branch, "알파시티");
    assert.equal(d.canonical, "팔도국밥 알파시티점");
  });

  it("지점 표기 변형: 동 이름 · 거리 이름 · 띄어 쓴 지점", () => {
    const dong = analyzeName({ name: "팔도국밥상매점", road_address: "대구광역시 동구 이노밸리로 3", address: "대구광역시 동구 상매동 505-10" });
    assert.deepEqual([dong.brand, dong.branch], ["팔도국밥", "상매"]);
    const street = analyzeName({ name: "대구중구맛집적동국수북성로 직영점", road_address: "대구광역시 중구 달성로22길 7", address: "대구광역시 중구 수창동 166" });
    assert.deepEqual([street.brand, street.branch], ["적동국수", "북성로"]);
    const spaced = analyzeName({ name: "스타벅스 강남역점", road_address: "서울 강남구 강남대로 390", address: "서울 강남구 역삼동 825" });
    assert.deepEqual([spaced.brand, spaced.branch], ["스타벅스", "강남역"]);
  });

  it("나누면 안 되는 이름은 그대로", () => {
    const plain = { road_address: "대구광역시 중구 동성로1길 15", address: "대구광역시 중구 동성로3가 91-9" };
    assert.equal(analyzeName({ ...plain, name: "할매동성로떡볶이" }).split, false, "지점(점)으로 끝나지 않으면 상권 이름이 들어 있어도 자르지 않는다");
    assert.equal(analyzeName({ ...plain, name: "한국관" }).brand, "한국관");
    assert.equal(analyzeName({ ...plain, name: "적동국수" }).split, false);
  });
});

describe("운영사 · 브랜드 사전 (searchNormalize)", () => {
  it("공백 없이 붙은 운영사를 떼고, 흔한 낱말은 브랜드가 뒤에 올 때만", () => {
    assert.equal(stripOperatorPrefix("이랜드이츠애슐리퀸즈동아쇼핑대구점"), "애슐리퀸즈동아쇼핑대구점");
    assert.equal(stripOperatorPrefix("㈜신세계푸드 노브랜드버거 대구점"), "노브랜드버거 대구점");
    assert.equal(stripOperatorPrefix("교촌에프앤비교촌치킨 수성점"), "교촌치킨 수성점");
    assert.equal(stripOperatorPrefix("대교횟집"), "대교횟집");
    assert.equal(stripOperatorPrefix("한국관"), "한국관");
    assert.equal(stripOperatorPrefix("한국맥도날드 동성로점"), "맥도날드 동성로점");
  });

  it("브랜드 별칭은 양방향", () => {
    assert.ok(brandAliases("하이디라오").includes("해저로"));
    assert.ok(brandAliases("비비큐").includes("bbq"));
    assert.ok(brandAliases("써브웨이").includes("서브웨이"));
    assert.deepEqual(findFranchiseBrands("애슐리퀸즈동아쇼핑"), ["애슐리퀸즈", "애슐리"]);
  });
});

describe("검색어 후보 (buildQueryPlan)", () => {
  it("Tier 1 은 정제한 상호명 — 운영사 붙은 원래 이름은 맨 뒤(Tier 5)", () => {
    const plan = buildQueryPlan(CASES.A);
    assert.equal(plan[0].q, "애슐리퀸즈 동아쇼핑점");
    assert.equal(plan[0].tier, 1);
    assert.ok(queries(CASES.A).includes("애슐리퀸즈 동아쇼핑"));
    assert.ok(queries(CASES.A).includes("애슐리퀸즈"), "Tier 4 브랜드 단독");
    const original = plan.find((c) => c.q === CASES.A.name);
    assert.equal(original?.tier, 5);
    for (let i = 1; i < plan.length; i++) assert.ok(plan[i - 1].tier <= plan[i].tier, "우선순위 순서");
  });

  it("Case B: 지점이 시·도 이름뿐이면 브랜드 + 상권(동성로)이 먼저, '코리아' 같은 군더더기 검색어는 없음", () => {
    const q = queries(CASES.B);
    assert.equal(q[0], "하이디라오 동성로");
    assert.ok(q.includes("해저로 동성로"), "별칭");
    assert.ok(!q.includes("코리아"));
  });

  it("Case C · D: 정제명 → +구 → 브랜드+지점 → +동 → 브랜드", () => {
    assert.deepEqual(queries(CASES.C).slice(0, 5), ["적동국수 강창역점", "적동국수 강창역점 달서구", "적동국수 강창역", "적동국수 호산동", "적동국수 강창역점 호산동"]);
    assert.equal(queries(CASES.D)[0], "팔도국밥 알파시티점");
    assert.ok(queries(CASES.D).includes("팔도국밥 시지동"));
  });

  it("네이버 검색어에는 지역 이름이 꼭 들어간다 (API 가 좌표 반경을 모른다)", () => {
    for (const q of naverQueryPlan(CASES.A)) assert.match(q, /동아쇼핑|덕산|중구|대구/);
    assert.ok(naverQueryPlan(CASES.A).includes("애슐리퀸즈 중구"));
    assert.ok(naverQueryPlan(CASES.A).length <= 8);
  });

  it("못 찾았을 때 검색 링크용 짧은 검색어", () => {
    assert.equal(fallbackSearchQuery(CASES.A), "애슐리퀸즈 동아쇼핑점");
    assert.equal(fallbackSearchQuery(CASES.B), "하이디라오 동성로");
    assert.equal(fallbackSearchQuery(CASES.C), "적동국수 강창역점");
    assert.equal(fallbackSearchQuery(CASES.D), "팔도국밥 알파시티점");
    // 평범한 이름은 원래 규칙(상호명 + 구 + 동)
    assert.equal(fallbackSearchQuery({ name: "적동국수", road_address: "대구광역시 동구 송라로 55-2", address: "대구광역시 동구 신천동 690-11", lat: null, lng: null }), "적동국수 동구 신천동");
  });
});

describe("유사도 함수", () => {
  it("Dice · Levenshtein · Jaro-Winkler 기본값", () => {
    assert.equal(bigramDice("적동국수", "적동국수"), 1);
    assert.equal(levenshteinRatio("abcd", "abcf"), 0.75);
    assert.ok(Math.abs(jaroWinkler("martha", "marhta") - 0.961) < 0.001);
    assert.equal(jaroWinkler("", "a"), 0);
  });
});

describe("같은 가게 판정 (judgeCandidate · pickSamePlace)", () => {
  it("Case A: 50m · 200m(쇼핑몰 좌표 오차) 모두 연결, 건물 자체 '동아쇼핑'은 고르지 않는다", () => {
    assert.equal(pickSamePlace(CASES.A, [near(CASES.A, "애슐리퀸즈 동아쇼핑점", 50)])?.name, "애슐리퀸즈 동아쇼핑점");
    assert.equal(pickSamePlace(CASES.A, [near(CASES.A, "애슐리퀸즈 동아쇼핑점", 200)])?.name, "애슐리퀸즈 동아쇼핑점");
    assert.equal(pickSamePlace(CASES.A, [near(CASES.A, "동아쇼핑", 30, { isFood: false })]), null);
    const both = rankCandidates(CASES.A, [near(CASES.A, "동아쇼핑", 30, { isFood: false }), near(CASES.A, "애슐리퀸즈 동아쇼핑점", 220)]);
    assert.equal(both[0]?.candidate.name, "애슐리퀸즈 동아쇼핑점");
  });

  it("Case B: '대구동성로점' · 별칭 '해저로' · 250m 상가 오차", () => {
    assert.equal(pickSamePlace(CASES.B, [near(CASES.B, "하이디라오 대구동성로점", 40)])?.name, "하이디라오 대구동성로점");
    assert.equal(pickSamePlace(CASES.B, [near(CASES.B, "하이디라오 대구동성로점", 250)])?.name, "하이디라오 대구동성로점");
    assert.equal(pickSamePlace(CASES.B, [near(CASES.B, "해저로 동성로점", 100)])?.name, "해저로 동성로점");
    // 같은 브랜드라도 다른 도시 이름 지점이 멀리 있으면 아니다
    assert.equal(pickSamePlace(CASES.B, [near(CASES.B, "하이디라오 서면점", 900)]), null);
  });

  it("Case C · D: 지도 등록명(띄어 씀·수식어 없음)과 연결, 300m 오차까지", () => {
    for (const [p, name] of [
      [CASES.C, "적동국수 강창역점"],
      [CASES.C, "성서맛집 적동국수 강창역점"],
      [CASES.D, "팔도국밥 알파시티점"],
    ] as const) {
      assert.equal(pickSamePlace(p, [near(p, name, 60)])?.name, name);
      assert.equal(pickSamePlace(p, [near(p, name, 280)])?.name, name);
    }
    // 우리 동네 이름으로 등록된 같은 지점 ("알파시티점" ↔ "시지점")
    assert.equal(pickSamePlace(CASES.D, [near(CASES.D, "팔도국밥 시지점", 40)])?.name, "팔도국밥 시지점");
  });

  it("상가 좌표 오차 1.2km: 지점명까지 똑같을 때만", () => {
    assert.equal(pickSamePlace(CASES.C, [near(CASES.C, "적동국수 강창역점", 900)])?.name, "적동국수 강창역점");
    assert.equal(pickSamePlace(CASES.C, [near(CASES.C, "적동국수 강창점", 900)]), null);
    assert.equal(pickSamePlace(CASES.C, [near(CASES.C, "적동국수 강창역점", 1500)]), null);
  });

  it("도로명 주소 + 건물 번호가 같으면 이름이 조금 달라도", () => {
    const sameRoad = near(CASES.D, "팔도국밥 알파시티", 700, { roadAddress: "대구 수성구 알파시티2로 23" });
    assert.equal(pickSamePlace(CASES.D, [sameRoad])?.name, "팔도국밥 알파시티");
  });

  it("오매칭 방지: 옆 지점 · 다른 가게 · 같은 건물 다른 가게 · 부속 시설 · 좌표 없음", () => {
    const sb = { name: "스타벅스 강남역점", road_address: "서울 강남구 강남대로 390", address: "서울 강남구 역삼동 825", lat: 37.4979, lng: 127.0276 };
    assert.equal(pickSamePlace(sb, [near(sb, "스타벅스 강남R점", 33)])?.name, "스타벅스 강남R점", "같은 자리의 표기 차이");
    assert.equal(pickSamePlace(sb, [near(sb, "스타벅스 신논현역점", 120)]), null, "지점명이 겹치지 않는 옆 지점");
    assert.equal(pickSamePlace(sb, [near(sb, "스타벅스 신논현역점", 200)]), null);
    assert.equal(pickSamePlace({ ...sb, name: "국수 맛있는집" }, [near(sb, "국수나무 강남점", 20)]), null);
    assert.equal(pickSamePlace(CASES.D, [near(CASES.D, "팔도식당", 30)]), null);
    assert.equal(pickSamePlace(CASES.A, [near(CASES.A, "애슐리퀸즈 동아쇼핑점 주차장", 20)]), null);
    assert.equal(pickSamePlace({ ...CASES.C, name: "롯데시네마율하" }, [near(CASES.C, "폰스타일 롯데시네마 율하점", 10)]), null);
    assert.equal(pickSamePlace({ ...CASES.D, lat: null, lng: null }, [near(CASES.D, "팔도국밥 알파시티점", 10)]), null, "좌표가 없으면 주소가 같을 때만");
  });
});

/** 가짜 카카오 검색: 매장이 등록된 이름·좌표를 정해 두고, 검색어·반경에 맞게 돌려준다 (실제 API 와 같은 규칙: 반경 밖은 안 나온다) */
function fakeKakao(listed: ExternalCandidate[], origin: LinkPlace, matches: (q: string, c: ExternalCandidate) => boolean) {
  const calls: { q: string; radius: number }[] = [];
  const search = async (q: string, radius: number) => {
    calls.push({ q, radius });
    return listed.filter((c) => matches(q, c) && distance(origin, c) <= radius);
  };
  return { search, calls };
}
const distance = (a: LinkPlace, b: ExternalCandidate) => Math.abs((b.lat - (a.lat ?? 0)) * 111_000);
/** 카카오처럼: 검색어의 모든 단어가 이름에 들어 있어야 나온다 */
const allWords = (q: string, c: ExternalCandidate) => q.split(" ").every((w) => c.name.replace(/\s/g, "").includes(w.replace(/점$/, "")));

describe("파이프라인 (matchExternalPlace)", () => {
  it("Case A: 원래 이름으로는 0건 → 정제 검색어 Tier 1 에서 바로 찾음", async () => {
    const store = near(CASES.A, "애슐리퀸즈 동아쇼핑점", 90);
    const { search, calls } = fakeKakao([store], CASES.A, allWords);
    const { match, meta } = await matchExternalPlace(CASES.A, { search });
    assert.equal(match?.name, "애슐리퀸즈 동아쇼핑점");
    assert.match(meta.matchedBy ?? "", /^keyword@150m:tier1$/);
    assert.ok(meta.confidence > 0.6);
    assert.ok(calls.length <= 3, `검색 ${calls.length}번`);
  });

  it("Case B: 좌표가 450m 어긋나도 반경을 넓혀(600m) 찾음", async () => {
    const store = near(CASES.B, "하이디라오 대구동성로점", 450);
    const { search, calls } = fakeKakao([store], CASES.B, allWords);
    const { match, meta } = await matchExternalPlace(CASES.B, { search });
    assert.equal(match?.name, "하이디라오 대구동성로점");
    assert.equal(meta.matchedBy, "keyword@600m");
    assert.ok(calls.some((c) => c.radius === 300) && calls.some((c) => c.radius === 600));
  });

  it("키워드로 0건 → 좌표 주변 음식점·카페 전수 비교로 찾음", async () => {
    const nearby = async (radius: number) =>
      [near(CASES.C, "김밥천국 호산점", 20), near(CASES.C, "성서 적동국수 강창역점", 150), near(CASES.C, "카페 호산", 60)].filter(
        (c) => distance(CASES.C, c) <= radius,
      );
    const { match, meta } = await matchExternalPlace(CASES.C, { search: async () => [], nearby });
    assert.equal(match?.name, "성서 적동국수 강창역점");
    assert.equal(meta.matchedBy, "nearby-scan@300m");
  });

  it("전혀 다른 가게뿐이면 연결하지 않고 이유를 남긴다", async () => {
    const nearby = async () => [near(CASES.D, "김밥천국 시지점", 20), near(CASES.D, "팔도식당", 50)];
    const { match, meta } = await matchExternalPlace(CASES.D, { search: async () => [], nearby });
    assert.equal(match, null);
    assert.equal(meta.fallbackReason, "below-threshold");
    assert.equal(meta.matchedBy, null);
  });

  it("API 가 모두 실패하면 api-error (멈추지 않고 끝까지)", async () => {
    const { match, meta } = await matchExternalPlace(CASES.D, {
      search: async () => {
        throw new Error("HTTP 500");
      },
    });
    assert.equal(match, null);
    assert.equal(meta.fallbackReason, "api-error");
    assert.ok(meta.candidatesTried > 3);
  });

  it("제한 시간을 넘기면 budget-exceeded", async () => {
    const slow = () => new Promise<ExternalCandidate[]>((r) => setTimeout(() => r([]), 30));
    const { meta } = await matchExternalPlace(CASES.A, { search: slow, budgetMs: 40 });
    assert.equal(meta.fallbackReason, "budget-exceeded");
  });

  it("네이버 모드: 지역 붙인 검색어로 찾고, 전국 결과 중 먼 동명 지점은 거른다", async () => {
    const seoul = { ...near(CASES.A, "애슐리퀸즈 동아쇼핑점", 0), lat: 37.5, lng: 127.0, id: null };
    const daegu = { ...near(CASES.A, "애슐리퀸즈 동아쇼핑점", 120), id: null };
    const seen: string[] = [];
    const { match, meta } = await matchExternalPlace(CASES.A, {
      mode: "naver",
      search: async (q) => {
        seen.push(q);
        return q.includes("동아쇼핑") ? [seoul, daegu] : [];
      },
    });
    assert.equal(match, daegu);
    assert.equal(meta.matchedBy, "keyword:naver");
    assert.ok(seen.every((q) => /동아쇼핑|덕산|중구|대구/.test(q)));
  });
});
