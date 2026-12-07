-- 스푼 등급 7단계 → 9단계 개편 (Supabase SQL Editor 에서 한 번 실행, 여러 번 실행해도 안전)
-- ⚠️ place_stats 뷰 · recalc_reviewer_grade 의 최신 정의는 supabase/beta_rating.sql (베이지안 보정 · 평점 가중치 분리).
--    이 파일을 다시 실행했다면 beta_rating.sql 도 다시 실행할 것.
-- Lv.1 새싹 0 · 2 오렌지 30 · 3 실버 100 · 4 골드 250 · 5 플래티넘 500 · 6 에메랄드 800
-- · 7 다이아 1800 · 8 블랙 3500 · 9 마스터 6000 (점 이상) / 기본 가중치 0.60~2.00 (lib/spoonGrade.ts 와 동일)
-- 배점 · 복붙/편향 패널티(-0.30) · 가중치 범위(0.30~2.00) 는 그대로.

-- 1) 등급 범위 제약 1~7 → 1~9 (자동으로 붙은 이름이 다를 수 있어 reviewer_level 검사 제약을 모두 찾아 지운다)
do $$
declare c record;
begin
  for c in
    select conname from pg_constraint
    where conrelid = 'public.users'::regclass and contype = 'c'
      and pg_get_constraintdef(oid) ilike '%reviewer_level%'
  loop
    execute format('alter table public.users drop constraint %I', c.conname);
  end loop;
end $$;
alter table public.users add constraint users_reviewer_level_check check (reviewer_level between 1 and 9);

-- 2) 등급 재계산 함수 교체 (9단계 기준)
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
  v_menus int;         -- 직접 등록한 메뉴 수
  v_menu_photo numeric := 0; -- 메뉴판 사진 제보 보너스 (첫 제보 8 · 갱신 4, 최대 120)
  v_dupes int;         -- 20자 이상 복붙 리뷰 수
  v_count int;         -- 전체 리뷰 수
  v_stddev numeric;    -- 별점 표준편차
  v_score numeric;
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

  -- 신뢰도 점수 (lib/spoonGrade.ts TRUST_POINTS 와 동일)
  v_score := v_places * 10
           + v_photo
           + v_long * 5
           + least(v_menus, 30) * 3
           + v_likes
           + least(v_menu_photo, 120);

  -- 등급 (lib/spoonGrade.ts SPOON_GRADES.minScore 와 동일)
  v_level := case
    when v_score >= 6000 then 9
    when v_score >= 3500 then 8
    when v_score >= 1800 then 7
    when v_score >= 800  then 6
    when v_score >= 500  then 5
    when v_score >= 250  then 4
    when v_score >= 100  then 3
    when v_score >= 30   then 2
    else 1
  end;

  -- 기본 가중치
  v_weight := case v_level
    when 9 then 2.00 when 8 then 1.85 when 7 then 1.70 when 6 then 1.55 when 5 then 1.40
    when 4 then 1.20 when 3 then 1.00 when 2 then 0.80 else 0.60
  end;

  -- 패널티: 20자 이상 복붙 3회 이상 → -0.3
  if v_dupes >= 3 then
    v_weight := v_weight - 0.3;
  end if;
  -- 패널티: 리뷰 5개 이상인데 별점 표준편차 0.2 미만 (5.0 이나 1.0 만 도배 등) → -0.3
  if v_count >= 5 and coalesce(v_stddev, 0) < 0.2 then
    v_weight := v_weight - 0.3;
  end if;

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

-- 3) 기존 유저 전체 다시 계산
select public.recalc_reviewer_grade(id) from public.users;

-- 4) 확인: 등급별 인원
select reviewer_level as 등급, count(*) as 인원, min(trust_weight) as 최소가중치, max(trust_weight) as 최대가중치
from public.users group by reviewer_level order by reviewer_level;
