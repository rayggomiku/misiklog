-- ============================================================================
-- 매장 메뉴: 로그인한 유저라면 누구나 추가 · 수정 · 삭제 (위키처럼 함께 고치는 메뉴판)
-- 기존: 수정·삭제는 등록한 본인만 ("본인 메뉴만 수정/삭제 가능") → 다른 사람이 등록한 메뉴는 아무도 고칠 수 없었다
--
-- · 수정해도 '처음 등록한 사람'(created_by)·등록 시각은 바뀌지 않는다 (트리거가 원래 값으로 고정)
--   → 메뉴 등록 수로 계산하는 스푼 등급·'메뉴판의 수호자' 뱃지는 처음 등록한 사람에게 그대로
-- · 삭제하면 처음 등록한 사람의 스푼 등급이 다시 계산된다 (기존 트리거)
-- Supabase SQL Editor 에서 실행. 여러 번 실행해도 안전.
-- ============================================================================

-- 1) 권한 정책
drop policy if exists "본인 메뉴만 수정 가능" on public.place_menus;
drop policy if exists "본인 메뉴만 삭제 가능" on public.place_menus;
drop policy if exists "로그인 유저 누구나 메뉴 수정 가능" on public.place_menus;
drop policy if exists "로그인 유저 누구나 메뉴 삭제 가능" on public.place_menus;
create policy "로그인 유저 누구나 메뉴 수정 가능" on public.place_menus for update
  using (auth.role() = 'authenticated') with check (auth.role() = 'authenticated');
create policy "로그인 유저 누구나 메뉴 삭제 가능" on public.place_menus for delete
  using (auth.role() = 'authenticated');

grant select, insert, update, delete on public.place_menus to authenticated, service_role;

-- 2) 수정 시 처음 등록한 사람 · 등록 시각 고정
create or replace function public.place_menus_keep_creator()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  -- 작성자는 고정. 단, 작성자가 탈퇴해 외래키가 null 로 바꾸는 경우(on delete set null)는 그대로 둔다
  if not (new.created_by is null and old.created_by is not null
          and not exists (select 1 from public.users where id = old.created_by)) then
    new.created_by := old.created_by;
  end if;
  new.created_at := old.created_at;
  new.place_id := old.place_id; -- 다른 매장으로 옮기기 금지
  return new;
end;
$$;

drop trigger if exists place_menus_keep_creator on public.place_menus;
create trigger place_menus_keep_creator
  before update on public.place_menus
  for each row execute function public.place_menus_keep_creator();
