-- 스푼 등급(9단계 신뢰도 레벨 — Lv.7 다이아부터 고난도) + 가중치 별점 — Supabase SQL Editor 에서 한 번 실행
-- ⚠️ place_stats 뷰 · recalc_reviewer_grade 의 최신 정의는 supabase/beta_rating.sql (베이지안 보정 · 평점 가중치 분리).
--    이 파일을 다시 실행했다면 beta_rating.sql 도 다시 실행할 것.
-- 여러 번 실행해도 안전하다 (if not exists / create or replace / drop trigger if exists).
-- 계산 규칙 숫자는 lib/spoonGrade.ts 와 같다. 바꿀 때는 두 곳을 함께 바꾼다. (실제 반영은 이 SQL 이 기준)
-- menu_photos.sql 을 실행한 뒤 이 파일을 한 번 더 실행하면 메뉴판 사진 보너스까지 반영된다.

-- ─────────────────────────────────────────────
-- 1. 컬럼 추가
-- ─────────────────────────────────────────────
alter table public.users
  add column if not exists reviewer_level integer not null default 1,
  add column if not exists trust_weight numeric(3,2) not null default 0.60
    check (trust_weight between 0.30 and 2.00);

-- 등급 범위 1~9 (예전 1~7 제약이 있으면 지우고 다시 — 여러 번 실행해도 안전)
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

alter table public.reviews
  add column if not exists photo_tag text
    check (photo_tag is null or photo_tag in ('음식', '메뉴판', '가게 내·외부'));

-- ─────────────────────────────────────────────
-- 2. 공식 별점 뷰: 리뷰어 가중치(trust_weight) 가중 평균
--    (유저당 매장별 가장 최근 리뷰 1개만 · 리뷰어 1명 이상이면 계산: 1~2명 참고 별점 / 3명 이상 공식 별점)
-- ─────────────────────────────────────────────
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
  -- 1명 이상이면 계산 (1~2명 = 참고 별점, 3명 이상 = 공식 별점 — 구분은 화면에서 reviewer_count 로, reference_rating.sql)
  round(sum(coalesce(u.trust_weight, 0.60) * l.rating) / nullif(sum(coalesce(u.trust_weight, 0.60)), 0), 2) as avg_rating
from latest_user_reviews l
left join public.users u on u.id = l.user_id
group by l.place_id;

grant select on public.place_stats to anon, authenticated, service_role;

-- ─────────────────────────────────────────────
-- 3. 등급 재계산 함수 (신뢰도 점수는 저장하지 않는 비공개 내부 값)
-- ─────────────────────────────────────────────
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

-- ─────────────────────────────────────────────
-- 4. 자동 재계산 트리거
-- ─────────────────────────────────────────────
-- 리뷰 작성·수정·삭제 → 작성자
create or replace function public.trg_recalc_grade_reviews()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    perform recalc_reviewer_grade(new.user_id);
  elsif tg_op = 'DELETE' then
    perform recalc_reviewer_grade(old.user_id);
  else
    perform recalc_reviewer_grade(old.user_id);
    if new.user_id is distinct from old.user_id then
      perform recalc_reviewer_grade(new.user_id);
    end if;
  end if;
  return null;
end;
$$;

drop trigger if exists reviews_recalc_grade on public.reviews;
create trigger reviews_recalc_grade
  after insert or update or delete on public.reviews
  for each row execute function public.trg_recalc_grade_reviews();

-- 좋아요 추가·취소 → 그 리뷰의 작성자
create or replace function public.trg_recalc_grade_likes()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_author uuid;
begin
  if tg_op = 'INSERT' then
    select user_id into v_author from reviews where id = new.review_id;
  else
    select user_id into v_author from reviews where id = old.review_id;
  end if;
  perform recalc_reviewer_grade(v_author); -- 리뷰가 함께 삭제되는 중이면 null → 아무것도 안 함
  return null;
end;
$$;

drop trigger if exists review_likes_recalc_grade on public.review_likes;
create trigger review_likes_recalc_grade
  after insert or delete on public.review_likes
  for each row execute function public.trg_recalc_grade_likes();

-- 메뉴 등록·삭제 → 등록한 사람
create or replace function public.trg_recalc_grade_menus()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    perform recalc_reviewer_grade(new.created_by);
  elsif tg_op = 'DELETE' then
    perform recalc_reviewer_grade(old.created_by);
  else
    perform recalc_reviewer_grade(new.created_by);
    if old.created_by is distinct from new.created_by then
      perform recalc_reviewer_grade(old.created_by);
    end if;
  end if;
  return null;
end;
$$;

drop trigger if exists place_menus_recalc_grade on public.place_menus;
create trigger place_menus_recalc_grade
  after insert or update of created_by or delete on public.place_menus
  for each row execute function public.trg_recalc_grade_menus();

revoke execute on function public.trg_recalc_grade_reviews() from public, anon, authenticated;
revoke execute on function public.trg_recalc_grade_likes() from public, anon, authenticated;
revoke execute on function public.trg_recalc_grade_menus() from public, anon, authenticated;

-- ─────────────────────────────────────────────
-- 5. 등급·가중치 직접 수정 방지
--    users 는 '본인 수정 가능' 정책이라, 앱에서 trust_weight 를 2.0 으로 바꿔 보내면 그대로 저장될 수 있다.
--    로그인 유저(authenticated/anon) 요청으로 온 수정이면 두 칸은 원래 값으로 되돌린다.
--    (위 재계산 함수는 security definer 라 소유자 권한으로 실행되어 이 검사에 걸리지 않는다)
-- ─────────────────────────────────────────────
create or replace function public.guard_reviewer_grade()
returns trigger
language plpgsql
as $$
begin
  if current_user in ('anon', 'authenticated') then
    new.reviewer_level := old.reviewer_level;
    new.trust_weight := old.trust_weight;
  end if;
  return new;
end;
$$;

drop trigger if exists users_guard_reviewer_grade on public.users;
create trigger users_guard_reviewer_grade
  before update on public.users
  for each row execute function public.guard_reviewer_grade();

-- ─────────────────────────────────────────────
-- 6. 기존 유저 전체 한 번 계산
-- ─────────────────────────────────────────────
select public.recalc_reviewer_grade(id) from public.users;
