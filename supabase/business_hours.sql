-- 영업시간 (유저가 매장 안내문·검색 등으로 확인해 직접 입력하는 자유 텍스트) — Supabase SQL Editor 에서 한 번 실행.
-- 여러 번 실행해도 안전하다 (if not exists / create or replace).
--
-- 로그인 유저라면 누구나 영업시간을 추가·수정할 수 있다.
-- places 의 update RLS 는 '본인이 등록한 식당만' 이라, 앱은 반드시 update_place_hours() RPC 로만 고친다
-- (security definer 로 business_hours 칸만 대신 고치고, place_edit_logs 에 기록을 남긴다).
-- 선행: place_edits.sql (place_edit_logs 테이블)

-- 1) 영업시간 칸 (최대 300자, 줄바꿈 포함 자유 형식)
alter table public.places add column if not exists business_hours text;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'places_business_hours_len') then
    alter table public.places
      add constraint places_business_hours_len check (business_hours is null or char_length(business_hours) <= 300);
  end if;
end $$;

-- 2) 수정 기록 칸
alter table public.place_edit_logs add column if not exists prev_hours text;
alter table public.place_edit_logs add column if not exists new_hours text;

-- 3) 영업시간 수정 RPC
--  - 로그인 유저만 (auth.uid() 없으면 42501)
--  - p_hours: 앞뒤 공백 제거 후 1~300자 (지우기는 받지 않는다 — 22023)
--  - 바뀌었을 때만 places.business_hours 를 고치고 place_edit_logs 에 한 줄 기록
--  - business_hours 외의 칸은 절대 건드리지 않는다
create or replace function public.update_place_hours(p_place_id uuid, p_hours text)
returns public.places
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_old public.places%rowtype;
  v_new public.places%rowtype;
  v_hours text := btrim(coalesce(p_hours, ''));
begin
  if v_uid is null then
    raise exception '로그인이 필요해요' using errcode = '42501';
  end if;

  select * into v_old from public.places where id = p_place_id for update;
  if not found then
    raise exception '매장을 찾을 수 없어요' using errcode = 'P0002';
  end if;

  if char_length(v_hours) not between 1 and 300 then
    raise exception '영업시간은 1~300자로 입력해 주세요' using errcode = '22023';
  end if;

  if v_hours is not distinct from v_old.business_hours then
    return v_old;
  end if;

  update public.places set business_hours = v_hours where id = p_place_id returning * into v_new;

  insert into public.place_edit_logs (place_id, user_id, prev_hours, new_hours)
  values (p_place_id, v_uid, v_old.business_hours, v_new.business_hours);

  return v_new;
end;
$$;

-- 4) 실행 권한: 로그인 유저(authenticated)만
revoke all on function public.update_place_hours(uuid, text) from public;
revoke all on function public.update_place_hours(uuid, text) from anon;
grant execute on function public.update_place_hours(uuid, text) to authenticated;
