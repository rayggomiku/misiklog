-- ============================================================================
-- 빠른 별점: 방문 날짜 미지정 + 평점 가중치 하향 — Supabase SQL Editor 에서 한 번 실행 (여러 번 실행해도 안전)
-- beta_rating.sql 다음에 실행. ⚠️ 이 파일이 place_stats 뷰의 최신 정의다
--    (beta_rating.sql · reference_rating.sql 등을 다시 실행했다면 이 파일도 다시 실행할 것).
--
-- 1) 방문 날짜 미지정
--    - reviews.visited_precision 에 'none' 추가 ('day' 연·월·일 / 'month' 연·월 / 'none' 미지정)
--    - 'none' 이어도 visited_at 은 저장한 날로 채워 둔다 → '유저당 최신 리뷰 1개' 정렬(visited_at → created_at)은 그대로
--    - 나중에 리뷰 수정 화면에서 날짜를 넣으면 'day' / 'month' 로 바뀐다
--
-- 2) 빠른 별점 가중치
--    - reviews.is_quick   : 빠른 별점 화면에서 저장한 기록이면 true
--    - reviews.quick_only : is_quick 이면서 코멘트도 사진도 없을 때 true (DB 가 자동 계산하는 칸 → 앱에서 쓰지 않음)
--      → 나중에 코멘트나 사진을 넣어 수정하면 자동으로 false = 일반 가중치로 돌아감
--    - place_stats: 리뷰어 가중치 = trust_weight(모르면 0.60) × (quick_only 면 quick_rating_factor() = 0.5, 아니면 1)
--      앱 계산(lib/spoonGrade.ts QUICK_RATING_FACTOR · weightedAverage, lib/placeScores.ts)과 같은 식
--    - 리뷰어 수(reviewer_count), 3명 이상 공식 별점 규칙, 유저당 최신 1개 규칙은 그대로
-- ============================================================================

-- ① 방문 날짜 정밀도에 'none' 추가 (기존 check 제약을 찾아 바꾼다)
do $$
declare c record;
begin
  for c in
    select conname from pg_constraint
    where conrelid = 'public.reviews'::regclass and contype = 'c'
      and pg_get_constraintdef(oid) like '%visited_precision%'
  loop
    execute format('alter table public.reviews drop constraint %I', c.conname);
  end loop;
end $$;

alter table public.reviews add constraint reviews_visited_precision_check
  check (visited_precision in ('day', 'month', 'none'));

-- ② 빠른 별점 표시 · 자동 판정 칸
alter table public.reviews add column if not exists is_quick boolean not null default false;

alter table public.reviews add column if not exists quick_only boolean
  generated always as (is_quick and coalesce(btrim(comment), '') = '' and photo_url is null) stored;

-- ③ 빠른 별점 가중치 계수 (여기만 바꾸면 place_stats 전체에 반영 — 앱 QUICK_RATING_FACTOR 도 함께)
create or replace function public.quick_rating_factor()
returns numeric language sql immutable as $$ select 0.5::numeric $$;

grant execute on function public.quick_rating_factor() to anon, authenticated, service_role;

-- ④ 공식 별점 뷰 (컬럼 이름·순서·타입은 그대로 → 앱 쿼리 변경 없음)
create or replace view public.place_stats
with (security_invoker = on) as
with latest_user_reviews as (
  select distinct on (r.place_id, r.user_id)
    r.place_id,
    r.user_id,
    r.rating,
    r.quick_only
  from public.reviews r
  order by r.place_id, r.user_id, r.visited_at desc, r.created_at desc
),
weighted as (
  select
    l.place_id,
    l.rating,
    coalesce(u.trust_weight, 0.60)
      * (case when l.quick_only then public.quick_rating_factor() else 1 end) as w
  from latest_user_reviews l
  left join public.users u on u.id = l.user_id
)
select
  place_id,
  count(*)::int as reviewer_count,
  round(
    (public.rating_prior_weight() * public.rating_prior_score() + sum(w * rating))
    / (public.rating_prior_weight() + sum(w)),
    2
  ) as avg_rating
from weighted
group by place_id;

grant select on public.place_stats to anon, authenticated, service_role;

-- ⑤ 확인 (선택): 빠른 별점 기록 수 / 그중 코멘트·사진 없는 것
-- select count(*) filter (where is_quick) as 빠른별점, count(*) filter (where quick_only) as 가중치_하향 from public.reviews;
