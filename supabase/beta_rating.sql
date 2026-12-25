-- ============================================================================
-- 베타 별점 산출 — 약한 베이지안 평균 + '평점 가중치'와 '스푼 레벨' 역할 분리
-- Supabase SQL Editor 에서 이 파일 전체를 한 번 Run. 여러 번 실행해도 안전 (create or replace).
-- 규칙 숫자는 lib/spoonGrade.ts 와 같다 (RATING_PRIOR · SPOON_GRADES · TRUST_POINTS · TRUST_GUARDS). 바꿀 땐 두 곳 함께.
--
-- ⚠️ 이 파일이 recalc_reviewer_grade 의 최신 정의다. (place_stats 뷰의 최신 정의는 quick_rating.sql — 이 파일 다음에 실행)
--    spoon_grade.sql / spoon_grade_9.sql / reference_rating.sql 을 다시 실행했다면 이 파일도 다시 실행할 것.
--
-- 1) 공식 별점 (place_stats.avg_rating)
--      ( prior_weight × prior_score + SUM(effective_weight × rating) ) / ( prior_weight + SUM(effective_weight) )
--    - 유저당 그 매장 가장 최근 리뷰 1개만 (visited_at → created_at)
--    - effective_weight = users.trust_weight (모르면 0.60)
--    - 3명 이상 = 공식 별점 / 1~2명 = 참고 별점 / 0명 = 행 없음 '평가 중' — 구분은 화면 (lib/ratingTier.ts), 그대로
--    - 베타 보정: prior_weight 2.0 · prior_score 3.00 (= 앱 기준점 3.0 '충분히 맛있는 집', 아래 함수 두 개만 바꾸면 사이트 전체에 반영)
--      3.20 → 3.00 변경(2026-12)은 운영 DB 에 rating_prior_3.sql 만 실행해 반영 — 이 파일을 다시 실행하면 place_stats 가 옛 정의로 돌아간다
--      성숙기 목표 분포(4.5+ 약 0.07% · 4.0~4.49 약 3%)에 맞춰 나중에 prior_weight 를 올리거나 prior_score 를 조정
--
-- 2) 유저 가중치 (users.trust_weight) — 평점 반영용, 리뷰 활동만으로
--    - 리뷰 점수 = 서로 다른 식당 ×10 + 사진(5, 메뉴판·가게 사진 +3) + 30자 이상 리뷰 ×5 + 받은 좋아요(리뷰당 10개까지, 사진 리뷰 1.5배)
--      (복붙 리뷰 제외) → 스푼 등급표(0·30·100·…·6000)로 단계를 정해 그 단계의 기본 가중치 0.60~2.00
--    - 메뉴 등록 · 메뉴판 사진 제보는 스푼 레벨(reviewer_level)만 올리고 평점 가중치에는 넣지 않는다
--    - 패널티: 20자 이상 복붙 3회 이상 -0.30 / 리뷰 5개 이상인데 별점 표준편차 0.2 미만 -0.30 → 0.30~2.00 으로 자르기
--    - 베타 보류(0): 초저성실 단문 감점 · 장르별 가중치 — 표본이 쌓이면 도입
--
-- 3) 스푼 레벨 (users.reviewer_level) — 활동 전반 (리뷰 점수 + 메뉴 ×3(30개까지) + 메뉴판 사진 보너스(120까지)), 기존과 동일
-- ============================================================================

-- ① 베이지안 보정 상수 (여기만 바꾸면 place_stats 전체에 반영)
create or replace function public.rating_prior_weight()
returns numeric language sql immutable as $$ select 2.0::numeric $$;

create or replace function public.rating_prior_score()
returns numeric language sql immutable as $$ select 3.00::numeric $$;

grant execute on function public.rating_prior_weight() to anon, authenticated, service_role;
grant execute on function public.rating_prior_score() to anon, authenticated, service_role;

-- ② 공식 별점 뷰 (컬럼 이름·순서·타입은 그대로 → 앱 쿼리 변경 없음)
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
  round(
    (public.rating_prior_weight() * public.rating_prior_score() + sum(coalesce(u.trust_weight, 0.60) * l.rating))
    / (public.rating_prior_weight() + sum(coalesce(u.trust_weight, 0.60))),
    2
  ) as avg_rating
from latest_user_reviews l
left join public.users u on u.id = l.user_id
group by l.place_id;

grant select on public.place_stats to anon, authenticated, service_role;

-- ③ 점수 → 스푼 단계 / 단계 → 기본 가중치 (lib/spoonGrade.ts SPOON_GRADES 와 동일)
create or replace function public.spoon_level_for_score(p_score numeric)
returns int language sql immutable as $$
  select case
    when p_score >= 6000 then 9
    when p_score >= 3500 then 8
    when p_score >= 1800 then 7
    when p_score >= 800  then 6
    when p_score >= 500  then 5
    when p_score >= 250  then 4
    when p_score >= 100  then 3
    when p_score >= 30   then 2
    else 1
  end
$$;

create or replace function public.spoon_base_weight(p_level int)
returns numeric language sql immutable as $$
  select case p_level
    when 9 then 2.00 when 8 then 1.85 when 7 then 1.70 when 6 then 1.55 when 5 then 1.40
    when 4 then 1.20 when 3 then 1.00 when 2 then 0.80 else 0.60
  end::numeric
$$;

-- ④ 등급 · 가중치 재계산 (트리거가 리뷰·좋아요·메뉴·메뉴판 사진 변경 때 부른다 — 트리거는 그대로)
create or replace function public.recalc_reviewer_grade(p_user uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_places int;        -- 방문 다양성: 서로 다른 식당 수 (복붙 리뷰 제외)
  v_photo numeric;     -- 사진 점수
  v_long int;          -- 30자 이상 리뷰 수 (복붙 리뷰 제외)
  v_likes numeric;     -- 좋아요 점수 (리뷰당 최대 10개, 사진 리뷰는 1.5배)
  v_menus int;         -- 직접 등록한 메뉴 수 (스푼 레벨에만)
  v_menu_photo numeric := 0; -- 메뉴판 사진 제보 보너스 (스푼 레벨에만, 최대 120)
  v_dupes int;         -- 20자 이상 복붙 리뷰 수
  v_count int;         -- 전체 리뷰 수
  v_stddev numeric;    -- 별점 표준편차
  v_review_score numeric; -- 리뷰 활동 점수 → 평점 가중치
  v_score numeric;        -- 활동 전반 점수 → 스푼 레벨
  v_level int;
  v_weight numeric;
begin
  -- 회원 탈퇴로 유저와 리뷰가 함께 지워지는 중이면 계산할 필요 없음 (탈퇴가 실패하지 않도록)
  if p_user is null or not exists (select 1 from users where id = p_user) then
    return;
  end if;

  with r as (
    select
      id, place_id, rating, photo_url, photo_tag, created_at,
      char_length(btrim(coalesce(comment, ''))) as len,
      -- 공백·특수문자 제거 + 소문자 (복붙 판정용)
      regexp_replace(lower(coalesce(comment, '')), '[^0-9a-z가-힣]', '', 'g') as norm
    from reviews
    where user_id = p_user
  ),
  flagged as (
    -- 20자 이상 본문을 '먼저 쓴 다른 식당 리뷰'와 똑같이 붙여넣었으면 복붙(경험치 0)
    select r.*,
      (char_length(r.norm) >= 20 and exists (
        select 1 from r r2
        where r2.norm = r.norm
          and r2.place_id <> r.place_id
          and (r2.created_at, r2.id) < (r.created_at, r.id)
      )) as is_dupe
    from r
  ),
  valid as (
    select * from flagged where not is_dupe
  ),
  liked as (
    select v.id, least(count(l.review_id), 10) as n, (v.photo_url is not null) as has_photo
    from valid v
    left join review_likes l on l.review_id = v.id
    group by v.id, v.photo_url
  )
  select
    (select count(distinct place_id) from valid),
    (select coalesce(sum(
        case when photo_url is null then 0
             else 5 + case when photo_tag in ('메뉴판', '가게 내·외부') then 3 else 0 end
        end), 0) from valid),
    (select count(*) from valid where len >= 30),
    (select coalesce(sum(n * case when has_photo then 1.5 else 1 end), 0) from liked),
    (select count(*) from flagged where is_dupe),
    (select count(*) from r),
    (select stddev_pop(rating) from r)
  into v_places, v_photo, v_long, v_likes, v_dupes, v_count, v_stddev;

  select count(*) into v_menus from place_menus where created_by = p_user;

  -- 메뉴판 사진 보너스 (menu_photos.sql 실행 전이면 테이블이 없으니 0 — 동적 SQL 로 안전하게)
  if to_regclass('public.place_menu_photos') is not null then
    execute $q$
      select coalesce(sum(case bonus_type when 'first' then 8 when 'refresh' then 4 else 0 end), 0)
      from public.place_menu_photos where user_id = $1
    $q$ into v_menu_photo using p_user;
  end if;

  -- 리뷰 활동 점수 (평점 가중치용) / 활동 전반 점수 (스푼 레벨용) — lib/spoonGrade.ts computeTrust 와 동일
  v_review_score := v_places * 10 + v_photo + v_long * 5 + v_likes;
  v_score := v_review_score + least(v_menus, 30) * 3 + least(v_menu_photo, 120);

  v_level := spoon_level_for_score(v_score);
  v_weight := spoon_base_weight(spoon_level_for_score(v_review_score));

  -- 패널티: 20자 이상 복붙 3회 이상 → -0.3
  if v_dupes >= 3 then
    v_weight := v_weight - 0.3;
  end if;
  -- 패널티: 리뷰 5개 이상인데 별점 표준편차 0.2 미만 (5.0 이나 1.0 만 도배 등) → -0.3
  if v_count >= 5 and coalesce(v_stddev, 0) < 0.2 then
    v_weight := v_weight - 0.3;
  end if;
  -- (베타 보류: 초저성실 단문 감점 · 장르별 가중치 = 0)

  v_weight := greatest(0.30, least(2.00, v_weight));

  update users
  set reviewer_level = v_level,
      trust_weight = v_weight
  where id = p_user
    and (reviewer_level is distinct from v_level or trust_weight is distinct from v_weight);
end;
$$;

-- 앱(브라우저)에서 직접 부르지 못하게 (트리거로만 실행)
revoke execute on function public.recalc_reviewer_grade(uuid) from public, anon, authenticated;

-- ⑤ 기존 유저 전체 다시 계산 (가중치가 바뀐 유저만 update → place_stats 는 뷰라 즉시 새 기준으로 계산됨)
select public.recalc_reviewer_grade(id) from public.users;

-- ⑥ 확인용 (선택)
-- select reviewer_level, trust_weight, count(*) from public.users group by 1, 2 order by 1, 2;
-- select reviewer_count >= 3 as 공식, count(*), min(avg_rating), max(avg_rating) from public.place_stats group by 1;
