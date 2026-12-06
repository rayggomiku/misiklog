-- 회원탈퇴 점검·수정 (Supabase SQL Editor 에서 실행)
-- 1) 메뉴 '작성자 고정' 트리거가 탈퇴 시 작성자 칸 비우기(on delete set null)를 되돌리던 문제 수정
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
  new.place_id := old.place_id;
  return new;
end;
$$;

drop trigger if exists place_menus_keep_creator on public.place_menus;
create trigger place_menus_keep_creator
  before update on public.place_menus
  for each row execute function public.place_menus_keep_creator();

-- 2) 이미 탈퇴한 회원을 가리키는 메뉴 작성자 정리
update public.place_menus m set created_by = null
where created_by is not null and not exists (select 1 from public.users u where u.id = m.created_by);

-- 3) 점검: users / auth.users 를 참조하는데 cascade·set null 이 아닌 외래키 (결과가 0줄이면 정상)
select c.conrelid::regclass as 테이블, c.conname as 외래키, c.confrelid::regclass as 참조,
       case c.confdeltype when 'a' then 'no action' when 'r' then 'restrict' when 'd' then 'set default' end as 삭제시동작
from pg_constraint c
where c.contype = 'f'
  and c.confrelid in ('public.users'::regclass, 'auth.users'::regclass)
  and c.confdeltype not in ('c', 'n')
  and c.connamespace <> 'auth'::regnamespace;
