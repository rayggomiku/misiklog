-- 가게 정보 수정 (카테고리 · 상호명 · 지번 주소) — Supabase SQL Editor 에서 한 번 실행.
-- 여러 번 실행해도 안전하다 (if not exists / create or replace).
--
-- 로그인 유저라면 누구나 오분류(술집인데 '기타' 등)·오타를 바로잡을 수 있다.
-- 앱은 places 를 직접 update 하지 않고 반드시 update_place_info() RPC 로만 고친다
-- (places 의 update RLS 는 '본인이 등록한 식당만' 이라, 이 함수가 security definer 로 정해진 칸만 대신 고친다).

-- 1) 수정 기록
create table if not exists public.place_edit_logs (
  id uuid primary key default gen_random_uuid(),
  place_id uuid not null references public.places(id) on delete cascade,
  user_id uuid references public.users(id) on delete set null default auth.uid(),
  prev_category text,
  new_category text,
  prev_name text,
  new_name text,
  prev_address text,
  new_address text,
  created_at timestamptz not null default now()
);

create index if not exists place_edit_logs_place_idx on public.place_edit_logs (place_id, created_at desc);

alter table public.place_edit_logs enable row level security;

-- 누구나 조회 (어떤 수정이 있었는지 투명하게). 추가·수정·삭제 정책은 없음 → 앱에서 직접 쓰기 불가, RPC 만 기록
drop policy if exists "누구나 가게 수정 기록 조회" on public.place_edit_logs;
create policy "누구나 가게 수정 기록 조회" on public.place_edit_logs for select using (true);

-- 2) 가게 정보 수정 RPC
--  - 로그인 유저만 (auth.uid() 없으면 거절)
--  - p_category: 표준 10개만 / p_name: 앞뒤 공백 제거 후 1~60자 / p_address: 앞뒤 공백 제거 후 최대 200자
--  - null 또는 빈 값은 '그대로 둠'
--  - 실제로 바뀐 칸이 있을 때만 places 를 고치고 place_edit_logs 에 한 줄 기록 (바뀐 칸만 prev/new 를 채움)
--  - category · name · address 외의 칸(lat, lng, id, created_by, is_user_created, image_url …)은 절대 건드리지 않는다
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

  -- 고깃집 · 해산물·회 는 meat_seafood_categories.sql 에서 추가 (두 파일의 목록을 같게 유지)
  if v_category not in ('한식', '고깃집', '중식', '일식', '해산물·회', '양식', '분식', '카페', '술집', '기타') then
    raise exception '허용되지 않은 카테고리예요' using errcode = '22023';
  end if;
  if char_length(v_name) not between 1 and 60 then
    raise exception '상호명은 1~60자로 입력해 주세요' using errcode = '22023';
  end if;
  if v_address is not null and char_length(v_address) > 200 then
    raise exception '주소는 200자 이하로 입력해 주세요' using errcode = '22023';
  end if;

  -- 바뀐 게 없으면 그대로 돌려준다 (기록도 남기지 않음)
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

-- 3) 실행 권한: 로그인 유저(authenticated)만
revoke all on function public.update_place_info(uuid, text, text, text) from public;
revoke all on function public.update_place_info(uuid, text, text, text) from anon;
grant execute on function public.update_place_info(uuid, text, text, text) to authenticated;
