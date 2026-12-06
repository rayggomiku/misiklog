-- 메뉴판 사진 제보 + 스푼 등급 보너스 + AI 메뉴 추출 호출 기록 — Supabase SQL Editor 에서 한 번 실행
-- 여러 번 실행해도 안전하다. 실행한 뒤 supabase/spoon_grade.sql 도 한 번 더 실행해야 보너스 점수가 등급에 반영된다.

-- ─────────────────────────────────────────────
-- 1. 메뉴판 사진
-- ─────────────────────────────────────────────
create table if not exists public.place_menu_photos (
  id uuid default gen_random_uuid() primary key,
  place_id uuid references public.places(id) on delete cascade not null,
  user_id uuid references public.users(id) on delete set null default auth.uid(),
  photo_url text not null,
  bonus_type text default 'none' check (bonus_type in ('first', 'refresh', 'none')),
  created_at timestamp with time zone default now() not null
);
create index if not exists place_menu_photos_place_idx on public.place_menu_photos (place_id, created_at desc);
create index if not exists place_menu_photos_user_idx on public.place_menu_photos (user_id);

alter table public.place_menu_photos enable row level security;

drop policy if exists "누구나 메뉴판 사진 조회 가능" on public.place_menu_photos;
drop policy if exists "로그인 유저 메뉴판 사진 추가 가능" on public.place_menu_photos;
drop policy if exists "본인 메뉴판 사진만 삭제 가능" on public.place_menu_photos;
create policy "누구나 메뉴판 사진 조회 가능" on public.place_menu_photos for select using (true);
create policy "로그인 유저 메뉴판 사진 추가 가능" on public.place_menu_photos for insert
  with check (auth.role() = 'authenticated' and user_id = auth.uid());
create policy "본인 메뉴판 사진만 삭제 가능" on public.place_menu_photos for delete using (auth.uid() = user_id);
-- 수정 정책은 없음 (보너스 종류·날짜를 바꿀 수 없게)

grant select on public.place_menu_photos to anon;
grant select, insert, delete on public.place_menu_photos to authenticated, service_role;

-- 보너스 종류는 서버(DB)가 정한다 — 앱이 보낸 bonus_type · created_at 은 무시
--  · 이 매장 메뉴판 사진이 0장 → 'first'
--  · 마지막 메뉴판 사진이 6개월 이상 전 → 'refresh'
--  · 그 외 → 'none' (등록은 가능, 보너스 없음)
create or replace function public.set_menu_photo_bonus()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_last timestamptz;
begin
  -- 같은 매장에 동시에 올라와도 '첫 제보'가 두 번 나오지 않게 매장 단위로 줄 세운다
  perform pg_advisory_xact_lock(hashtext('menu_photo:' || new.place_id::text));
  new.created_at := now();
  select max(created_at) into v_last from place_menu_photos where place_id = new.place_id;
  if v_last is null then
    new.bonus_type := 'first';
  elsif v_last <= now() - interval '6 months' then
    new.bonus_type := 'refresh';
  else
    new.bonus_type := 'none';
  end if;
  return new;
end;
$$;

drop trigger if exists place_menu_photos_set_bonus on public.place_menu_photos;
create trigger place_menu_photos_set_bonus
  before insert on public.place_menu_photos
  for each row execute function public.set_menu_photo_bonus();

-- 추가·삭제 → 올린 사람 스푼 등급 재계산
create or replace function public.trg_recalc_grade_menu_photos()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    perform recalc_reviewer_grade(new.user_id);
  else
    perform recalc_reviewer_grade(old.user_id);
  end if;
  return null;
end;
$$;

drop trigger if exists place_menu_photos_recalc_grade on public.place_menu_photos;
create trigger place_menu_photos_recalc_grade
  after insert or delete on public.place_menu_photos
  for each row execute function public.trg_recalc_grade_menu_photos();

revoke execute on function public.set_menu_photo_bonus() from public, anon, authenticated;
revoke execute on function public.trg_recalc_grade_menu_photos() from public, anon, authenticated;

-- ─────────────────────────────────────────────
-- 2. AI 메뉴 추출 호출 기록 (유저당 24시간 5회 제한용, /api/extract-menu 가 기록)
-- ─────────────────────────────────────────────
create table if not exists public.menu_extract_logs (
  id bigint generated always as identity primary key,
  user_id uuid not null default auth.uid() references public.users(id) on delete cascade,
  created_at timestamp with time zone default now() not null
);
create index if not exists menu_extract_logs_user_idx on public.menu_extract_logs (user_id, created_at desc);

alter table public.menu_extract_logs enable row level security;

drop policy if exists "본인 추출 기록만 조회" on public.menu_extract_logs;
drop policy if exists "본인 추출 기록만 추가" on public.menu_extract_logs;
create policy "본인 추출 기록만 조회" on public.menu_extract_logs for select using (auth.uid() = user_id);
create policy "본인 추출 기록만 추가" on public.menu_extract_logs for insert with check (auth.uid() = user_id);
-- 수정·삭제 정책 없음 (기록을 지워 제한을 피할 수 없게)

grant select, insert on public.menu_extract_logs to authenticated, service_role;
