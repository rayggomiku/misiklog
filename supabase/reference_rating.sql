-- ============================================================================
-- 참고 별점(1~2명) 공개: place_stats 뷰가 리뷰어 1명 이상이면 avg_rating 을 계산해서 내려준다.
-- ⚠️ place_stats 뷰 · recalc_reviewer_grade 의 최신 정의는 supabase/beta_rating.sql (베이지안 보정 · 평점 가중치 분리).
--    이 파일을 다시 실행했다면 beta_rating.sql 도 다시 실행할 것.
--  - 가중 평균 식은 그대로: round( SUM(coalesce(trust_weight,0.60) × rating) / SUM(coalesce(trust_weight,0.60)), 2 )
--  - 유저당 그 매장 최신 리뷰 1개만 (visited_at → created_at) — 그대로
--  - 공식 별점(3명 이상) / 참고 별점(1~2명) 구분은 화면이 reviewer_count 로 한다 (lib/ratingTier.ts)
-- Supabase SQL Editor 에서 실행. 여러 번 실행해도 안전 (컬럼 이름·순서가 같아 create or replace 가능).
-- spoon_grade.sql 의 같은 뷰 정의도 함께 바꿔 두었다 (나중에 spoon_grade.sql 을 다시 실행해도 유지).
-- ============================================================================
create or replace view public.place_stats
with (security_invoker = on) as
with latest_user_reviews as (
  select distinct on (r.place_id, r.user_id)
    r.place_id,
    r.user_id,
    r.rating
  from public.reviews r
  order by r.place_id, r.user_id, r.visited_at desc, r.created_at desc
)
select
  l.place_id,
  count(*)::int as reviewer_count,
  round(sum(coalesce(u.trust_weight, 0.60) * l.rating) / nullif(sum(coalesce(u.trust_weight, 0.60)), 0), 2) as avg_rating
from latest_user_reviews l
left join public.users u on u.id = l.user_id
group by l.place_id;

grant select on public.place_stats to anon, authenticated, service_role;
