-- ============================================================================
-- 치킨 · 햄버거 · 피자 독립 카테고리 — Supabase SQL Editor 에서 실행
--
-- [1단계] 이 파일 전체를 Run
--         → ① update_place_info RPC 허용 목록에 '치킨' · '햄버거' · '피자' 추가  ② 일괄 분류 함수 생성
--         (DB 매장 내용은 아직 안 바뀜, 여러 번 실행해도 안전 — create or replace)
-- [2단계] 새 쿼리 탭에서 아래 한 줄만 Run → 최대 20초씩 처리하고 멈춘다. 상태가 '완료' 가 될 때까지 같은 줄을 반복 Run
--     select * from public.classify_menu_types_all();
--   (진행 위치를 저장하므로 끊겨도 이어서 처리, 이미 바뀐 매장은 다시 건드리지 않음)
-- [3단계] 맨 아래 '카테고리별 매장 수' SELECT 로 확인 → ⑤ 정리 SQL 로 함수 · 진행 표 삭제
--
-- 분류 규칙 (상호명에서 공백을 지우고, 영문은 대소문자 무시)
--  - 대상: 지금 카테고리가 양식 · 기타 · 분식 · 한식 · 술집 · 일식 · 중식 인 매장
--          (카페 · 고깃집 · 해산물·회 · 이미 치킨/햄버거/피자인 매장은 건드리지 않음)
--  - ① 햄버거 → ② 피자 → ③ 치킨 순서 (치킨버거 = 햄버거, 피자나라치킨공주 같은 피자+치킨 = 피자)
--  - 치킨은 닭갈비 · 삼계탕 · 찜닭 · 닭한마리처럼 '치킨집이 아닌 닭 요리' 표현이 있으면 제외
-- ============================================================================

-- ① 가게 정보 수정 RPC: 허용 카테고리에 '치킨' · '햄버거' · '피자' 추가 (나머지 동작은 그대로)
create or replace function public.update_place_info(
  p_place_id uuid,
  p_category text,
  p_name text,
  p_address text
)
returns public.places
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_old public.places%rowtype;
  v_new public.places%rowtype;
  v_category text;
  v_name text;
  v_address text;
begin
  if v_uid is null then
    raise exception '로그인이 필요해요' using errcode = '42501';
  end if;

  select * into v_old from public.places where id = p_place_id for update;
  if not found then
    raise exception '매장을 찾을 수 없어요' using errcode = 'P0002';
  end if;

  v_category := coalesce(nullif(btrim(p_category), ''), v_old.category);
  v_name := coalesce(nullif(btrim(p_name), ''), v_old.name);
  v_address := coalesce(nullif(btrim(p_address), ''), v_old.address);

  if v_category not in ('한식', '고깃집', '중식', '일식', '해산물·회', '양식', '치킨', '햄버거', '피자', '분식', '카페', '술집', '기타') then
    raise exception '허용되지 않은 카테고리예요' using errcode = '22023';
  end if;
  if char_length(v_name) not between 1 and 60 then
    raise exception '상호명은 1~60자로 입력해 주세요' using errcode = '22023';
  end if;
  if v_address is not null and char_length(v_address) > 200 then
    raise exception '주소는 200자 이하로 입력해 주세요' using errcode = '22023';
  end if;

  if v_category = v_old.category
     and v_name = v_old.name
     and v_address is not distinct from v_old.address then
    return v_old;
  end if;

  update public.places
     set category = v_category,
         name = v_name,
         address = v_address
   where id = p_place_id
  returning * into v_new;

  insert into public.place_edit_logs
    (place_id, user_id, prev_category, new_category, prev_name, new_name, prev_address, new_address)
  values (
    p_place_id,
    v_uid,
    case when v_new.category is distinct from v_old.category then v_old.category end,
    case when v_new.category is distinct from v_old.category then v_new.category end,
    case when v_new.name is distinct from v_old.name then v_old.name end,
    case when v_new.name is distinct from v_old.name then v_new.name end,
    case when v_new.address is distinct from v_old.address then v_old.address end,
    case when v_new.address is distinct from v_old.address then v_new.address end
  );

  return v_new;
end;
$$;

revoke all on function public.update_place_info(uuid, text, text, text) from public;
revoke all on function public.update_place_info(uuid, text, text, text) from anon;
grant execute on function public.update_place_info(uuid, text, text, text) to authenticated;


-- ② 일괄 분류 (시간 초과 방지판)
--  - 진행 위치(마지막으로 본 매장 id)를 표에 저장 → Run 할 때마다 이어서 처리, 같은 매장을 다시 읽지 않는다
--  - 한 묶음 = 기본키 순서로 매장 p_limit 개(기본 2000)만 읽고, 그중 바꿀 매장만 UPDATE 한 번으로 고친다
--    (상호명 정리 1번 + 정규식 판정 1번 → 예전처럼 3번 훑지 않음, 잠기는 행도 그 묶음에서 바뀌는 매장뿐)
--  - 이미 햄버거 · 피자 · 치킨(= 목표 카테고리)인 매장, 카페 · 고깃집 · 해산물·회 는 대상이 아님
--  - classify_menu_types_all() 은 한 번 Run 에 최대 p_seconds 초(기본 20초)만 돌고 멈춘다

-- 이전 버전 함수 정리 (반환 형식이 바뀌어 create or replace 만으로는 안 된다)
drop function if exists public.classify_menu_types_all();
drop function if exists public.classify_menu_types_all(int, int);
drop function if exists public.classify_menu_types(text);
drop function if exists public.classify_menu_types(int);

-- 진행 위치 저장용 (한 줄짜리 표, 앱에서는 못 읽음)
create table if not exists public.classify_menu_progress (
  id int primary key default 1 check (id = 1),
  last_id uuid,
  done boolean not null default false,
  burger int not null default 0,
  pizza int not null default 0,
  chicken int not null default 0
);
alter table public.classify_menu_progress enable row level security;
revoke all on public.classify_menu_progress from anon, authenticated;
insert into public.classify_menu_progress (id) values (1) on conflict (id) do nothing;

-- 한 묶음 처리
create or replace function public.classify_menu_types(p_limit int default 2000)
returns table ("햄버거" int, "피자" int, "치킨" int, "끝" boolean)
language plpgsql
set search_path = public
as $fn$
declare
  v_last uuid;
  v_done boolean;
  v_next uuid;
  v_b int := 0;
  v_z int := 0;
  v_c int := 0;
begin
  select last_id, done into v_last, v_done
    from public.classify_menu_progress where id = 1 for update;
  if v_done then
    return query select 0, 0, 0, true;
    return;
  end if;

  -- 이번 묶음의 마지막 id (기본키 인덱스로 p_limit 번째만 찾는다, 없으면 끝까지가 마지막 묶음)
  select p.id into v_next
    from public.places p
   where v_last is null or p.id > v_last
   order by p.id
  offset greatest(p_limit, 1) - 1
   limit 1;

  with cand as (
    select p.id,
           case
             when x.n ~* '(버거|맥도날드|롯데리아|맘스터치|파이브가이즈|쉐이크쉑|쉑쉑|다운타우너|크라이치즈|프랭크버거|노브랜드버거)'
               then '햄버거'
             when x.n ~* '(피자|도미노|파파존스|알볼로)'
               then '피자'
             when x.n ~* '(치킨|통닭|닭강정|교촌|비비큐|bbq|bhc|굽네|푸라닭|처갓집|페리카나|60계|지코바|호식이|멕시카나|또래오래|훌랄라)'
              and x.n !~* '(닭갈비|닭한마리|삼계탕|백숙|찜닭|닭볶음탕|닭도리탕|닭곰탕|닭개장|닭발|닭칼국수|칼국수|바베큐|바비큐)'
               then '치킨'
           end as target
      from public.places p
      cross join lateral (select regexp_replace(p.name, '\s', '', 'g') as n) x
     where (v_last is null or p.id > v_last)
       and (v_next is null or p.id <= v_next)
       and p.category in ('양식', '기타', '분식', '한식', '술집', '일식', '중식')
  ),
  upd as (
    update public.places p
       set category = c.target
      from cand c
     where p.id = c.id
       and c.target is not null
       and p.category is distinct from c.target
    returning c.target
  )
  select count(*) filter (where target = '햄버거')::int,
         count(*) filter (where target = '피자')::int,
         count(*) filter (where target = '치킨')::int
    into v_b, v_z, v_c
    from upd;

  update public.classify_menu_progress
     set last_id = coalesce(v_next, last_id),
         done = (v_next is null),
         burger = burger + v_b,
         pizza = pizza + v_z,
         chicken = chicken + v_c
   where id = 1;

  return query select v_b, v_z, v_c, (v_next is null);
end;
$fn$;

-- 여러 묶음을 시간 한도 안에서 이어서 처리 → '완료' 가 나올 때까지 같은 줄을 다시 Run
create or replace function public.classify_menu_types_all(p_seconds int default 20, p_limit int default 2000)
returns table ("이번 햄버거" int, "이번 피자" int, "이번 치킨" int, "누적" text, "상태" text)
language plpgsql
set search_path = public
as $fn$
declare
  v_start timestamptz := clock_timestamp();
  v_row record;
  v_b int := 0;
  v_z int := 0;
  v_c int := 0;
  v_done boolean := false;
  v_p record;
begin
  loop
    select * into v_row from public.classify_menu_types(p_limit);
    v_b := v_b + v_row."햄버거";
    v_z := v_z + v_row."피자";
    v_c := v_c + v_row."치킨";
    v_done := v_row."끝";
    exit when v_done or clock_timestamp() - v_start > make_interval(secs => p_seconds);
  end loop;

  select * into v_p from public.classify_menu_progress where id = 1;
  return query select
    v_b, v_z, v_c,
    format('햄버거 %s · 피자 %s · 치킨 %s', v_p.burger, v_p.pizza, v_p.chicken),
    case when v_done then '완료' else '아직 남음 — 같은 줄을 다시 Run' end;
end;
$fn$;

-- 앱(anon · 로그인 유저)에서는 호출 불가 — SQL Editor 에서만
revoke all on function public.classify_menu_types(int) from public, anon, authenticated;
revoke all on function public.classify_menu_types_all(int, int) from public, anon, authenticated;

-- ③ 확인용: 카테고리별 매장 수 ('완료' 가 나온 뒤)
-- select category, count(*) as 매장수 from public.places group by category order by 매장수 desc;

-- ④ 처음부터 다시 돌리고 싶을 때 (진행 위치 초기화)
-- update public.classify_menu_progress set last_id = null, done = false, burger = 0, pizza = 0, chicken = 0 where id = 1;

-- ⑤ 다 끝나면 정리
-- drop function public.classify_menu_types_all(int, int);
-- drop function public.classify_menu_types(int);
-- drop table public.classify_menu_progress;
