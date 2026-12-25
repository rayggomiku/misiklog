-- ============================================================================
-- 별점 보정 기준점 3.20 → 3.00 (앱 기준점 3.0 '충분히 맛있는 집' 과 맞춤)
-- Supabase SQL Editor 에서 이 파일 전체를 한 번 Run. 여러 번 실행해도 안전 (create or replace · grant 만).
--
-- ⚠️ 운영 DB 에는 이 파일만 실행한다. beta_rating.sql 전체를 다시 실행하지 말 것
--    — 그 파일의 place_stats 정의는 옛 버전이라, 다시 실행하면 빠른 별점 0.5배(quick_rating.sql)가 빠진 뷰로 돌아간다.
--
-- 바꾸는 것: rating_prior_score() 의 값 하나. place_stats 뷰 · rating_prior_weight()(2.0) · 빠른 별점 배수(0.5)
--           · trust_weight · 리뷰 원본 별점은 그대로. 뷰가 이 함수를 부르므로 실행 즉시 모든 매장 별점에 반영된다.
-- 앱 쪽 같은 값: lib/spoonGrade.ts RATING_PRIOR.score (= 3.0). 바꿀 땐 두 곳 함께.
-- ============================================================================

create or replace function public.rating_prior_score()
returns numeric language sql immutable as $$ select 3.00::numeric $$;

grant execute on function public.rating_prior_score() to anon, authenticated, service_role;

-- ── 확인용 (실행 후 따로 Run) ─────────────────────────────────────────────
-- select public.rating_prior_weight() as prior_weight, public.rating_prior_score() as prior_score;  -- 2.0 · 3.00
-- select place_id, reviewer_count, avg_rating from public.place_stats order by reviewer_count desc limit 20;

-- ── 되돌리기 (3.20 으로) ─────────────────────────────────────────────────
-- create or replace function public.rating_prior_score()
-- returns numeric language sql immutable as $$ select 3.20::numeric $$;
-- grant execute on function public.rating_prior_score() to anon, authenticated, service_role;
-- (앱도 lib/spoonGrade.ts RATING_PRIOR.score 를 3.2 로 되돌려 배포)
