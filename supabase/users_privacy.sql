-- 회원 비공개 칸 보호 + 신고 접수 칸 제한 — Supabase SQL Editor 에서 한 번 실행 (여러 번 실행해도 안전)
-- 먼저 my_town.sql · user_sanctions.sql · terms_consent.sql · supervisor_reports.sql 이 실행돼 있어야 한다.
-- ⚠️ 실행 순서: 새 앱 코드(lib/myAccount.ts)를 먼저 배포한 뒤 실행한다.
--    (예전 앱은 비공개 칸을 users 에서 직접 읽어서, 먼저 실행하면 운영자 메뉴·동네 동기화가 잠시 동작하지 않는다)
-- ⚠️ 나중에 schema.sql 의 users GRANT 를 다시 실행했다면 이 파일도 다시 실행한다.
--
--  · users 는 누구나 조회 가능(RLS)이라 동네 좌표 · 이용 제한 · 운영자 여부 · 동의 기록까지 공개되고 있었다
--    → 공개 칸만 조회 권한을 주고, 나머지는 아래 RPC 로 본인(제한 상태는 운영자도)만 읽는다
--  · reports 는 접수할 때 처리 상태·처리자까지 적어 보낼 수 있었다 → 접수에 필요한 칸만 허용

begin;

-- ─────────────────────────────────────────────
-- 1. users: 공개 칸만 조회 (새 칸을 추가하면 기본이 비공개 — 공개하려면 여기에 추가)
--    수정 권한(본인만, RLS)은 그대로
-- ─────────────────────────────────────────────
revoke select on public.users from anon, authenticated;
grant select (id, nickname, avatar_url, agreed_terms, equipped_badge, reviewer_level, trust_weight, created_at)
  on public.users to anon, authenticated;

-- ─────────────────────────────────────────────
-- 2. 내 비공개 정보 (로그인한 본인 한 줄만, 비로그인이면 0줄)
-- ─────────────────────────────────────────────
create or replace function public.get_my_account()
returns table (
  role text,
  town_sido text,
  town_sigungu text,
  town_dong text,
  town_lat double precision,
  town_lng double precision,
  town_step smallint,
  review_suspended_until timestamp with time zone,
  review_suspended_permanently boolean,
  nickname_lock_until timestamp with time zone,
  nickname_lock_permanently boolean
)
language sql
stable
security definer
set search_path = public
as $$
  select u.role, u.town_sido, u.town_sigungu, u.town_dong, u.town_lat, u.town_lng, u.town_step,
         u.review_suspended_until, u.review_suspended_permanently, u.nickname_lock_until, u.nickname_lock_permanently
    from public.users u
   where u.id = auth.uid();
$$;

revoke all on function public.get_my_account() from public, anon;
grant execute on function public.get_my_account() to authenticated;

-- ─────────────────────────────────────────────
-- 3. 운영자: 여러 회원의 이용 제한 상태 (신고 관리 화면)
-- ─────────────────────────────────────────────
create or replace function public.get_user_sanctions(p_user_ids uuid[])
returns table (
  id uuid,
  review_suspended_until timestamp with time zone,
  review_suspended_permanently boolean,
  nickname_lock_until timestamp with time zone,
  nickname_lock_permanently boolean
)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if auth.uid() is null or not public.is_supervisor() then
    raise exception '운영자만 볼 수 있어요.' using errcode = '42501';
  end if;
  return query
    select u.id, u.review_suspended_until, u.review_suspended_permanently, u.nickname_lock_until, u.nickname_lock_permanently
      from public.users u
     where u.id = any (p_user_ids);
end;
$$;

revoke all on function public.get_user_sanctions(uuid[]) from public, anon;
grant execute on function public.get_user_sanctions(uuid[]) to authenticated;

-- ─────────────────────────────────────────────
-- 4. reports: 접수할 때 쓸 수 있는 칸만 (상태는 항상 'pending' 으로 시작)
-- ─────────────────────────────────────────────
revoke insert on public.reports from authenticated;
grant insert (reporter_id, target_type, target_id, reason, detail) on public.reports to authenticated;

commit;

-- API 가 새 함수를 바로 알아보게
notify pgrst, 'reload schema';

-- 점검: 비공개 칸이 아직 공개인지 (모두 false 면 정상)
select r.role_name, c.column_name, has_column_privilege(r.role_name, 'public.users', c.column_name, 'select') as readable
  from (values ('anon'), ('authenticated')) r(role_name)
 cross join (values ('role'), ('town_lat'), ('town_dong'), ('review_suspended_until'), ('terms_agreed_at')) c(column_name);
