// 별점 보정 기준점 3.0 — 앱 계산(lib/spoonGrade weightedAverage)과 SQL(rating_prior_score) 값 확인.
// 계산식은 place_stats 뷰(supabase/quick_rating.sql)와 같다: (2.0 × 3.0 + Σ w×별점) / (2.0 + Σ w), w = trust_weight × (빠른 별점이면 0.5)
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { OFFICIAL_MIN_REVIEWERS, QUICK_RATING_FACTOR, RATING_PRIOR, weightedAverage } from "@/lib/spoonGrade";
import { myLatestRating, RATING_ANCHORS, SOLO_FIVE_REFERENCE } from "@/lib/ratingGuide";

const one = (rating: number, weight: number, quickOnly = false) => ({ rating, weight, quickOnly });
/** 참고 별점까지 (리뷰어 1명부터) */
const ref = (entries: ReturnType<typeof one>[]) => weightedAverage(entries, 1);

describe("별점 보정 기준점 3.0", () => {
  test("바꾸지 않는 값: 보정 강도 2.0 · 빠른 별점 0.5배 · 공식 별점 3명", () => {
    assert.equal(RATING_PRIOR.weight, 2.0);
    assert.equal(QUICK_RATING_FACTOR, 0.5);
    assert.equal(OFFICIAL_MIN_REVIEWERS, 3);
  });

  test("가중치 0.6, 3.0점 1명 → 3.00", () => assert.equal(ref([one(3.0, 0.6)]), 3.0));
  test("가중치 0.8, 3.5점 1명 → 3.14", () => assert.equal(ref([one(3.5, 0.8)]), 3.14));
  test("가중치 0.6, 빠른 별점 5.0 1명 → 3.26", () => assert.equal(ref([one(5.0, 0.6, true)]), 3.26));
  test("가중치 0.6, 2.0점 1명 → 2.77", () => assert.equal(ref([one(2.0, 0.6)]), 2.77));
  test("가중치 0.6, 4.0점 3명 → 3.47", () => {
    const three = [one(4.0, 0.6), one(4.0, 0.6), one(4.0, 0.6)];
    assert.equal(weightedAverage(three), 3.47); // 공식 별점 기준(3명)으로도 같은 값
    assert.equal(ref(three), 3.47);
  });
  test("리뷰어 2명을 공식 별점 기준(최소 3명)으로 계산하면 null", () => {
    assert.equal(weightedAverage([one(4.0, 0.6), one(3.0, 1.0)], OFFICIAL_MIN_REVIEWERS), null);
  });

  test("혼자 준 빠른 별점 5.0 안내 숫자 → 약 3.3", () => assert.equal(SOLO_FIVE_REFERENCE, "3.3"));

  test("앱 RATING_PRIOR.score 와 SQL 두 파일의 rating_prior_score() 가 모두 3.0", () => {
    assert.equal(RATING_PRIOR.score, 3.0);
    assert.equal(RATING_ANCHORS.base.score, RATING_PRIOR.score.toFixed(1)); // 안내 기준점 = 보정 기준점
    for (const file of ["beta_rating", "rating_prior_3"]) {
      const sql = readFileSync(`supabase/${file}.sql`, "utf8");
      const defs = [...sql.matchAll(/^create or replace function public\.rating_prior_score\(\)\s*returns numeric[^$]*\$\$\s*select\s+([\d.]+)::numeric\s*\$\$/gm)];
      assert.equal(defs.length, 1, `${file}.sql 에 rating_prior_score 정의가 하나`);
      assert.equal(Number(defs[0][1]), 3.0, `${file}.sql`);
    }
  });

  test("rating_prior_3.sql 은 rating_prior_score 만 바꾼다 (place_stats · prior weight 는 그대로)", () => {
    const code = readFileSync("supabase/rating_prior_3.sql", "utf8")
      .split(/\r?\n/)
      .filter((line) => !line.trim().startsWith("--"))
      .join("\n");
    assert.doesNotMatch(code, /place_stats|rating_prior_weight|quick_rating_factor/);
    assert.match(code, /grant execute on function public\.rating_prior_score\(\) to anon, authenticated, service_role;/);
  });
});

describe("내 별점 (내 최신 리뷰 1개의 원래 점수)", () => {
  const ME = "me";
  const row = (user_id: string, rating: number, visited_at: string, created_at: string) => ({ user_id, rating, visited_at, created_at });

  test("visited_at → created_at 순으로 가장 최근 리뷰", () => {
    const rows = [
      row(ME, 4.0, "2026-10-01", "2026-10-01T00:00:00Z"),
      row(ME, 3.5, "2026-12-01", "2026-12-01T00:00:00Z"),
      row(ME, 2.0, "2026-12-01", "2026-11-01T00:00:00Z"), // 같은 방문일이면 나중에 쓴 것
      row("other", 5.0, "2026-12-20", "2026-12-20T00:00:00Z"),
    ];
    assert.equal(myLatestRating(rows, ME), 3.5);
  });
  test("비로그인 · 평가하지 않았으면 null", () => {
    const rows = [row("other", 5.0, "2026-12-20", "2026-12-20T00:00:00Z")];
    assert.equal(myLatestRating(rows, null), null);
    assert.equal(myLatestRating(rows, undefined), null);
    assert.equal(myLatestRating(rows, ME), null);
  });
});

test("맛플리 공유 문구도 3.0 기준 문구와 같다", () => {
  const phrase = `${RATING_ANCHORS.base.score}부터 ${RATING_ANCHORS.base.label}이에요`;
  const texts = JSON.stringify(JSON.parse(readFileSync("content/matply-copy.json", "utf8")));
  assert.ok(texts.includes(phrase), phrase);
  assert.ok(!texts.includes("3.0부터 맛집이에요"));
});
