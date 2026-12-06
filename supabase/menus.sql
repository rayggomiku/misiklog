-- ============================================================
-- 스푼마크: 고객 참여형 메뉴·가격 + 리뷰 추천 메뉴·가격대
-- Supabase SQL Editor 에서 이 파일 전체를 한 번 실행한다. (여러 번 실행해도 안전)
-- 같은 내용이 supabase/schema.sql 의 11번 섹션에도 들어 있다.
-- ============================================================

-- 1) 매장 메뉴 (유저가 직접 등록)
create table if not exists public.place_menus (
  id uuid default gen_random_uuid() primary key,
  place_id uuid references public.places(id) on delete cascade not null,
  name text not null check (char_length(btrim(name)) between 1 and 30),
  price integer check (price is null or price >= 0),          -- 원 단위, 모르면 null
  note text check (note is null or char_length(note) <= 50),  -- 짧은 메모
  created_by uuid references public.users(id) on delete set null default auth.uid(),
  created_at timestamp with time zone default timezone('utc'::text, now()) not null
);
create index if not exists place_menus_place_id_idx on public.place_menus (place_id);
-- 같은 매장 안에서 '공백 제거 + 소문자' 기준 같은 이름은 한 번만 (예: '김치 찌개' = '김치찌개')
create unique index if not exists place_menus_place_name_key
  on public.place_menus (place_id, lower(regexp_replace(name, '\s+', '', 'g')));

alter table public.place_menus enable row level security;

-- 권한: 조회는 누구나, 추가는 로그인 유저(created_by 는 본인 또는 null), 수정·삭제도 로그인 유저 누구나
-- (함께 고치는 메뉴판. 처음 등록한 사람·시각은 menus_open_edit.sql 의 트리거가 고정)
drop policy if exists "누구나 메뉴 조회 가능" on public.place_menus;
drop policy if exists "로그인 유저 메뉴 추가 가능" on public.place_menus;
drop policy if exists "본인 메뉴만 수정 가능" on public.place_menus;
drop policy if exists "본인 메뉴만 삭제 가능" on public.place_menus;
create policy "누구나 메뉴 조회 가능" on public.place_menus for select using (true);
create policy "로그인 유저 메뉴 추가 가능" on public.place_menus for insert
  with check (auth.role() = 'authenticated' and (created_by is null or created_by = auth.uid()));
-- 수정·삭제: 로그인 유저 누구나 (처음 등록한 사람은 트리거로 고정 — menus_open_edit.sql)
drop policy if exists "로그인 유저 누구나 메뉴 수정 가능" on public.place_menus;
drop policy if exists "로그인 유저 누구나 메뉴 삭제 가능" on public.place_menus;
create policy "로그인 유저 누구나 메뉴 수정 가능" on public.place_menus for update
  using (auth.role() = 'authenticated') with check (auth.role() = 'authenticated');
create policy "로그인 유저 누구나 메뉴 삭제 가능" on public.place_menus for delete
  using (auth.role() = 'authenticated');

grant select on public.place_menus to anon;
grant select, insert, update, delete on public.place_menus to authenticated, service_role;

-- 2) 리뷰: 추천 메뉴 · 1인당 가격대
alter table public.reviews add column if not exists recommended_menu text;
alter table public.reviews add column if not exists price_range text;
alter table public.reviews drop constraint if exists reviews_recommended_menu_len;
alter table public.reviews add constraint reviews_recommended_menu_len
  check (recommended_menu is null or char_length(recommended_menu) <= 30);
-- 예전 구간 '1~2만원' 으로 저장된 값은 새 구간 중 어디인지 알 수 없어 비운다
update public.reviews set price_range = null where price_range = '1~2만원';
alter table public.reviews drop constraint if exists reviews_price_range_check;
alter table public.reviews add constraint reviews_price_range_check
  check (price_range is null or price_range in ('1만원 미만', '1~1.5만원', '1.5~2만원', '2~3만원', '3~5만원', '5만원 이상'));

-- 3) 리뷰 코멘트 최대 500자 (기존 100자는 화면에서만 제한했음)
alter table public.reviews drop constraint if exists reviews_comment_len;
alter table public.reviews add constraint reviews_comment_len
  check (comment is null or char_length(comment) <= 500);

-- PostgREST 가 새 테이블·컬럼을 바로 알도록
notify pgrst, 'reload schema';
