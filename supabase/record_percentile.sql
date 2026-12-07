-- ============================================================================
-- 내 기록 수 상위 % — Supabase SQL Editor 에서 한 번 실행 (여러 번 실행해도 안전)
--
-- public.get_my_record_percentile() → int (1~100)
--  - 로그인한 유저의 리뷰 수가 전체 가입자(users) 중 상위 몇 % 인지만 돌려준다 (다른 사람 정보는 내보내지 않음)
--  - 순위 = 나보다 리뷰가 많은 유저 수 + 1 (같은 수는 같은 순위) → ceil(순위 × 100 / 전체 가입자 수)
--  - 가입자가 1명이거나 1등이면 최소 1% · 최대 100%
--  - 비로그인이면 null. security definer 라 RLS 와 상관없이 개수만 센다
-- 화면: 마이페이지 [나의 기록] 활동 칭호 아래 (components/mypage/RecordsTab.tsx)
-- ============================================================================

create or replace function public.get_my_record_percentile()
returns int
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_uid   uuid := auth.uid();
  v_mine  int;
  v_total int;
  v_above int;
begin
  if v_uid is null then
    return null;
  end if;

  select count(*) into v_mine from public.reviews where user_id = v_uid;
  select count(*) into v_total from public.users;
  if v_total <= 1 then
    return 1;
  end if;

  select count(*) into v_above
  from (
    select user_id from public.reviews group by user_id having count(*) > v_mine
  ) t;

  return greatest(1, least(100, ceil((v_above + 1) * 100.0 / v_total)::int));
end;
$$;

revoke all on function public.get_my_record_percentile() from public, anon;
grant execute on function public.get_my_record_percentile() to authenticated;
