-- 회원탈퇴 실패 수정: 신고를 처리한 적 있는 운영자가 탈퇴하지 못하던 문제 — Supabase SQL Editor 에서 한 번 실행 (여러 번 실행해도 안전)
--
-- 원인: 탈퇴 시 reports.reviewed_by 는 외래키(on delete set null)로 null 이 되는데,
--       '처리자 기록' 트리거(reports_stamp_review, supervisor_reports.sql)가 상태가 그대로면 예전 처리자로 되돌려
--       외래키 위반 → auth 계정 삭제 전체가 실패("Database error deleting user").
-- 수정: 처리자가 탈퇴해 외래키가 null 로 바꾸는 경우는 그대로 둔다 (place_menus_keep_creator 와 같은 방식, withdraw_fix.sql).

create or replace function public.stamp_report_review()
returns trigger
language plpgsql
as $$
begin
  if new.status = 'pending' then
    new.reviewed_by := null;
    new.reviewed_at := null;
  elsif new.status is distinct from old.status
     or new.resolution_note is distinct from old.resolution_note then
    new.reviewed_by := auth.uid();
    new.reviewed_at := now();
  elsif new.reviewed_by is null and old.reviewed_by is not null
        and not exists (select 1 from public.users where id = old.reviewed_by) then
    -- 처리한 운영자가 탈퇴 중 (on delete set null) → 처리자 칸만 비우고 처리 시각은 남긴다
    new.reviewed_at := old.reviewed_at;
  else
    new.reviewed_by := old.reviewed_by;
    new.reviewed_at := old.reviewed_at;
  end if;
  return new;
end;
$$;

-- 탈퇴 속도: places(약 80만 행) 작성자 칸 인덱스를 일반 인덱스로 다시 만든다
-- (없거나 쓰이지 않으면 탈퇴 때 places 전체를 훑어 20초 넘게 걸린다)
drop index if exists public.places_created_by_idx;
create index places_created_by_idx on public.places (created_by);
analyze public.places;

-- 점검 1: users / auth.users 를 참조하는데 cascade·set null 이 아닌 외래키 (0줄이면 정상)
select c.conrelid::regclass as 테이블, c.conname as 외래키, c.confrelid::regclass as 참조
from pg_constraint c
where c.contype = 'f'
  and c.confrelid in ('public.users'::regclass, 'auth.users'::regclass)
  and c.confdeltype not in ('c', 'n')
  and c.connamespace <> 'auth'::regnamespace;
