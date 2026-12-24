-- 운영자(슈퍼바이저) 권한 + 신고 처리 상태 — Supabase SQL Editor 에서 한 번 실행 (여러 번 실행해도 안전)
--  · users.role: 'user'(기본) / 'supervisor'. 앱(로그인 유저)에서는 바꿀 수 없고, SQL Editor 에서만 부여한다
--  · reports: 처리 상태(status) · 처리자(reviewed_by) · 처리 시각(reviewed_at) · 처리 메모(resolution_note)
--  · 슈퍼바이저는 모든 신고 조회 + 처리 상태·메모 수정, 신고된 리뷰 삭제 가능
--  · 기존 규칙(본인 신고만 조회·본인 이름으로만 신고, 본인 리뷰만 수정·삭제)은 그대로
--
-- 슈퍼바이저 지정 (SQL Editor 에서 직접 — 닉네임은 중복될 수 있으니 id 로):
--   update public.users set role = 'supervisor' where id = '<유저 uuid>';
-- 해제:
--   update public.users set role = 'user' where id = '<유저 uuid>';

-- ─────────────────────────────────────────────
-- 1. users.role
-- ─────────────────────────────────────────────
alter table public.users
  add column if not exists role text not null default 'user';

alter table public.users drop constraint if exists users_role_check;
alter table public.users add constraint users_role_check check (role in ('user', 'supervisor'));

-- 로그인 유저(anon/authenticated) 요청으로는 role 을 바꿀 수 없다 — 프로필 수정 때 보내도 원래 값으로 되돌림
-- (SQL Editor · service_role · security definer 함수는 이 검사에 걸리지 않는다)
create or replace function public.guard_user_role()
returns trigger
language plpgsql
as $$
begin
  if current_user in ('anon', 'authenticated') then
    if tg_op = 'INSERT' then
      new.role := 'user';
    else
      new.role := old.role;
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists users_guard_role on public.users;
create trigger users_guard_role
  before insert or update on public.users
  for each row execute function public.guard_user_role();

-- 지금 로그인한 유저가 슈퍼바이저인가 (RLS 정책에서 사용)
-- ⚠️ 최신 정의는 supervisor_mfa.sql (2단계 인증 필수). 이 파일을 다시 실행했다면 supervisor_mfa.sql 도 다시 실행할 것
create or replace function public.is_supervisor()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (select 1 from public.users where id = auth.uid() and role = 'supervisor');
$$;

revoke execute on function public.is_supervisor() from public, anon;
grant execute on function public.is_supervisor() to authenticated, service_role;

-- ─────────────────────────────────────────────
-- 2. reports 처리 상태
-- ─────────────────────────────────────────────
alter table public.reports
  add column if not exists status text not null default 'pending',
  add column if not exists reviewed_by uuid references public.users(id) on delete set null,
  add column if not exists reviewed_at timestamp with time zone,
  add column if not exists resolution_note text;

alter table public.reports drop constraint if exists reports_status_check;
alter table public.reports add constraint reports_status_check check (status in ('pending', 'resolved', 'dismissed'));
alter table public.reports drop constraint if exists reports_resolution_note_check;
alter table public.reports add constraint reports_resolution_note_check
  check (resolution_note is null or char_length(resolution_note) <= 500);

create index if not exists reports_status_created_idx on public.reports (status, created_at desc);

-- 처리자·처리 시각은 DB 가 기록 (앱이 보낸 값은 무시). 미처리로 되돌리면 비운다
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
  else
    new.reviewed_by := old.reviewed_by;
    new.reviewed_at := old.reviewed_at;
  end if;
  return new;
end;
$$;

drop trigger if exists reports_stamp_review on public.reports;
create trigger reports_stamp_review
  before update on public.reports
  for each row execute function public.stamp_report_review();

-- 슈퍼바이저: 모든 신고 조회 + 처리 (기존 '본인 신고만 조회 가능' · '본인 이름으로만 신고 가능' 은 유지)
drop policy if exists "슈퍼바이저는 모든 신고 조회 가능" on public.reports;
drop policy if exists "슈퍼바이저만 신고 처리 가능" on public.reports;
create policy "슈퍼바이저는 모든 신고 조회 가능" on public.reports for select using (public.is_supervisor());
create policy "슈퍼바이저만 신고 처리 가능" on public.reports for update
  using (public.is_supervisor())
  with check (public.is_supervisor());

-- 수정은 처리 관련 칸만 (신고 내용·신고자·대상은 슈퍼바이저도 못 바꿈)
revoke update on public.reports from authenticated;
grant update (status, reviewed_by, reviewed_at, resolution_note) on public.reports to authenticated;

-- ─────────────────────────────────────────────
-- 3. 슈퍼바이저: 신고된 리뷰 삭제 (기존 '본인 리뷰만 삭제 가능' 은 유지)
--    리뷰가 지워지면 작성자 스푼 등급은 기존 트리거가 다시 계산한다
-- ─────────────────────────────────────────────
drop policy if exists "슈퍼바이저는 리뷰 삭제 가능" on public.reviews;
create policy "슈퍼바이저는 리뷰 삭제 가능" on public.reviews for delete using (public.is_supervisor());
