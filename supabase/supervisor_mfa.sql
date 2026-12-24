-- 운영자 2단계 인증 강제 — Supabase SQL Editor 에서 실행 (여러 번 실행해도 안전)
--
-- ⚠️ 순서: ① account_separation.sql 실행 ② 새 앱 배포 ③ 모든 운영자가 앱의 [설정 > 운영 > 운영자 보안] 에서 인증 앱 등록 ④ 이 파일 실행
--    인증 앱을 등록하지 않은 운영자가 있으면 아무것도 바꾸지 않고 멈춘다.
-- ⚠️ 나중에 supervisor_reports.sql 을 다시 실행했다면 이 파일도 다시 실행한다 (is_supervisor 가 예전 정의로 돌아간다).
--
-- 운영자 RLS 정책과 RPC 는 모두 is_supervisor() 하나로 판정하므로, 이 함수만 바꾸면
-- 신고·제재·알림·삭제·감사 로그 전부가 '운영자 + 이번 로그인에서 2단계 인증 완료(aal2)' 일 때만 열린다.
-- 일반 유저 기능은 is_supervisor() 를 쓰지 않거나 false 여도 그대로 동작한다.

begin;

do $$
declare
  v_missing text;
begin
  if not exists (select 1 from public.users where role = 'supervisor') then
    raise exception '운영자로 지정된 계정이 없어요. 먼저 운영자를 지정해 주세요.';
  end if;
  select string_agg(u.id::text, ', ') into v_missing
    from public.users u
   where u.role = 'supervisor'
     and not exists (select 1 from auth.mfa_factors f where f.user_id = u.id and f.status = 'verified');
  if v_missing is not null then
    raise exception '2단계 인증을 등록하지 않은 운영자가 있어요: % (등록하거나 운영자에서 해제한 뒤 다시 실행)', v_missing;
  end if;
end;
$$;

create or replace function public.is_supervisor()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(auth.jwt() ->> 'aal', '') = 'aal2'
     and exists (select 1 from public.users where id = auth.uid() and role = 'supervisor');
$$;
revoke execute on function public.is_supervisor() from public, anon;
grant execute on function public.is_supervisor() to authenticated, service_role;

commit;

-- 점검: true 면 2단계 인증 강제가 켜진 상태
select pg_get_functiondef('public.is_supervisor()'::regprocedure) like '%aal2%' as 운영자_2단계_인증_강제;

-- 되돌리기 (긴급 시에만): supervisor_reports.sql 의 is_supervisor() 정의 부분만 다시 실행한다.
-- 인증 앱을 잃어버렸을 때는 되돌리지 말고, 본인 확인 후 그 운영자의 등록만 지운다 → 다음 접속 때 새로 등록:
--   delete from auth.mfa_factors where user_id = '<운영자 uuid>';
