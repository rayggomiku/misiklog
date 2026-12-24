-- 운영자 · 테스트 · 문의 계정 분리 + 감사 로그 — Supabase SQL Editor 에서 한 번 실행 (여러 번 실행해도 안전)
-- 먼저 supervisor_reports.sql · notifications.sql · user_sanctions.sql · nickname_reset_logs.sql · users_privacy.sql · matply.sql 이 실행돼 있어야 한다.
-- 운영자 2단계 인증 강제는 이 파일이 아니라 supervisor_mfa.sql (운영자가 인증 앱을 등록한 뒤 실행).
--
--  · users.is_test_account: 테스트 계정 표시. 테스트 계정은 운영자가 될 수 없고(제약), 다른 사람에게 프로필이 보이지 않는다
--  · users.role: 앱(anon·authenticated)뿐 아니라 서버 키(service_role)로도 바꿀 수 없다 → SQL Editor 에서만
--  · admin_audit_logs: 운영자 지정·해제, 이용 제한, 닉네임 초기화, 신고 처리, 알림 발송, 남의 글 삭제를 DB 트리거가 자동 기록
--    (기존 RPC 를 고치지 않아 앱·SQL 어느 쪽에서 바꿔도 빠지지 않는다. 고치거나 지울 수 없음)
--  · send_notification: 받는 사람 목록이 빈 배열이면 전체 발송이 되던 동작을 막음 (이 파일이 최신 정의)
--
-- 운영자 지정 / 해제 (SQL Editor 에서만, 닉네임은 중복될 수 있으니 id 로):
--   update public.users set role = 'supervisor' where id = '<유저 uuid>';
--   update public.users set role = 'user'       where id = '<유저 uuid>';
-- 테스트 계정 표시 (운영자라면 먼저 해제해야 한다):
--   update public.users set is_test_account = true where id = '<유저 uuid>';

begin;

-- ─────────────────────────────────────────────
-- 1. 테스트 계정 칸 (users_privacy.sql 규칙대로 비공개 — 조회 GRANT 를 주지 않는다)
-- ─────────────────────────────────────────────
alter table public.users add column if not exists is_test_account boolean not null default false;

alter table public.users drop constraint if exists users_test_account_not_supervisor;
alter table public.users add constraint users_test_account_not_supervisor
  check (not (is_test_account and role = 'supervisor'));

-- 앱 요청은 원래 값으로 되돌리고(프로필 수정은 그대로 성공), 서버 키로 바꾸려 하면 거부한다.
-- 앱 요청의 role 은 기존 users_guard_role 트리거가 되돌린다 (supervisor_reports.sql).
create or replace function public.guard_account_kind()
returns trigger
language plpgsql
as $$
declare
  v_old_role text := case when tg_op = 'INSERT' then 'user' else old.role end;
  v_old_test boolean := case when tg_op = 'INSERT' then false else old.is_test_account end;
begin
  if current_user in ('anon', 'authenticated') then
    new.is_test_account := v_old_test;
  elsif current_user = 'service_role'
        and (new.role is distinct from v_old_role or new.is_test_account is distinct from v_old_test) then
    raise exception '운영자·테스트 계정 지정은 SQL Editor 에서만 할 수 있어요.' using errcode = '42501';
  end if;
  return new;
end;
$$;

drop trigger if exists users_guard_account_kind on public.users;
create trigger users_guard_account_kind
  before insert or update on public.users
  for each row execute function public.guard_account_kind();

-- 테스트 계정 프로필은 본인과 운영자에게만 보인다.
-- is_supervisor() 는 anon 에게 실행 권한이 없으므로 반드시 authenticated 전용 정책으로 나눈다.
drop policy if exists "누구나 유저 프로필 조회 가능" on public.users;
create policy "누구나 유저 프로필 조회 가능" on public.users for select
  using (not is_test_account or id = auth.uid());
drop policy if exists "운영자는 테스트 계정도 조회 가능" on public.users;
create policy "운영자는 테스트 계정도 조회 가능" on public.users for select to authenticated
  using ((select public.is_supervisor()));

-- ─────────────────────────────────────────────
-- 2. 감사 로그
--    actor_id · target_id 는 일부러 외래키를 걸지 않는다 (탈퇴해도 기록이 바뀌지 않게). 닉네임·글 내용은 적지 않는다
-- ─────────────────────────────────────────────
create table if not exists public.admin_audit_logs (
  id bigint generated always as identity primary key,
  actor_id uuid,
  actor_kind text not null check (actor_kind in ('user', 'service', 'database')),
  actor_aal text,
  action text not null check (action ~ '^[a-z_]+\.[a-z_]+$'),
  target_type text,
  target_id uuid,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamp with time zone not null default now()
);
create index if not exists admin_audit_logs_created_idx on public.admin_audit_logs (created_at desc);
create index if not exists admin_audit_logs_actor_idx on public.admin_audit_logs (actor_id, created_at desc) where actor_id is not null;
create index if not exists admin_audit_logs_target_idx on public.admin_audit_logs (target_id, created_at desc) where target_id is not null;

alter table public.admin_audit_logs enable row level security;
drop policy if exists "운영자만 감사 로그 조회" on public.admin_audit_logs;
create policy "운영자만 감사 로그 조회" on public.admin_audit_logs for select to authenticated
  using ((select public.is_supervisor()));

revoke all on public.admin_audit_logs from public, anon, authenticated, service_role;
grant select on public.admin_audit_logs to authenticated, service_role;

-- 한 번 적힌 기록은 누구도 고치거나 지울 수 없다 (SQL Editor 포함 — 정말 필요하면 트리거를 먼저 꺼야 한다)
create or replace function public.block_audit_log_change()
returns trigger
language plpgsql
as $$
begin
  raise exception '감사 로그는 고치거나 지울 수 없어요.' using errcode = '42501';
end;
$$;
drop trigger if exists admin_audit_logs_append_only on public.admin_audit_logs;
create trigger admin_audit_logs_append_only
  before update or delete on public.admin_audit_logs
  for each row execute function public.block_audit_log_change();
drop trigger if exists admin_audit_logs_no_truncate on public.admin_audit_logs;
create trigger admin_audit_logs_no_truncate
  before truncate on public.admin_audit_logs
  for each statement execute function public.block_audit_log_change();

-- 기록 함수: 행위자는 인자로 받지 않고 지금 세션에서 읽는다 (다른 사람 이름으로 적을 수 없게).
-- 아래 트리거 함수와 서버(service_role)만 부를 수 있다
create or replace function public.log_admin_action(
  p_action text, p_target_type text, p_target_id uuid, p_metadata jsonb default '{}'::jsonb
)
returns void
language sql
security definer
set search_path = public
as $$
  insert into public.admin_audit_logs (actor_id, actor_kind, actor_aal, action, target_type, target_id, metadata)
  values (
    auth.uid(),
    case when auth.uid() is not null then 'user' when auth.role() = 'service_role' then 'service' else 'database' end,
    auth.jwt() ->> 'aal',
    p_action, p_target_type, p_target_id, coalesce(p_metadata, '{}'::jsonb)
  );
$$;
revoke all on function public.log_admin_action(text, text, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.log_admin_action(text, text, uuid, jsonb) to service_role;

-- ─────────────────────────────────────────────
-- 3. 자동 기록 트리거
-- ─────────────────────────────────────────────
-- 3-1. 계정: 운영자 지정·해제, 테스트 표시, 운영자 탈퇴
create or replace function public.audit_users()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'DELETE' then
    if old.role = 'supervisor' then
      perform public.log_admin_action('account.supervisor_deleted', 'user', old.id);
    end if;
    return null;
  end if;
  if tg_op = 'INSERT' then
    if new.role <> 'user' then
      perform public.log_admin_action('account.role_changed', 'user', new.id, jsonb_build_object('from', null, 'to', new.role));
    end if;
    return null;
  end if;
  if new.role is distinct from old.role then
    perform public.log_admin_action('account.role_changed', 'user', new.id, jsonb_build_object('from', old.role, 'to', new.role));
  end if;
  if new.is_test_account is distinct from old.is_test_account then
    perform public.log_admin_action('account.test_flag_changed', 'user', new.id,
      jsonb_build_object('from', old.is_test_account, 'to', new.is_test_account));
  end if;
  return null;
end;
$$;
drop trigger if exists users_audit on public.users;
create trigger users_audit
  after insert or delete or update of role, is_test_account on public.users
  for each row execute function public.audit_users();

-- 3-2. 이용 제한 적용·해제 (사유 글은 user_sanction_logs 에 있으므로 기록 번호만)
create or replace function public.audit_user_sanction()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.log_admin_action(
    case when new.action = 'apply' then 'sanction.applied' else 'sanction.lifted' end, 'user', new.target_user_id,
    jsonb_strip_nulls(jsonb_build_object('type', new.sanction_type, 'days', new.duration_days, 'permanent', new.permanent,
      'report_id', new.report_id, 'log_id', new.id)));
  return null;
end;
$$;
drop trigger if exists user_sanction_logs_audit on public.user_sanction_logs;
create trigger user_sanction_logs_audit
  after insert on public.user_sanction_logs
  for each row execute function public.audit_user_sanction();

-- 3-3. 닉네임 초기화·되돌리기
create or replace function public.audit_nickname_reset()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    perform public.log_admin_action('nickname.reset', 'user', new.target_user_id,
      jsonb_strip_nulls(jsonb_build_object('log_id', new.id, 'report_id', new.report_id)));
  elsif old.reverted_at is null and new.reverted_at is not null then
    perform public.log_admin_action('nickname.reverted', 'user', new.target_user_id, jsonb_build_object('log_id', new.id));
  end if;
  return null;
end;
$$;
drop trigger if exists nickname_reset_logs_audit on public.nickname_reset_logs;
create trigger nickname_reset_logs_audit
  after insert or update of reverted_at on public.nickname_reset_logs
  for each row execute function public.audit_nickname_reset();

-- 3-4. 신고 처리 (상태·메모가 실제로 바뀐 경우만)
create or replace function public.audit_report_review()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.status is distinct from old.status or new.resolution_note is distinct from old.resolution_note then
    perform public.log_admin_action('report.reviewed', 'report', new.id,
      jsonb_build_object('from', old.status, 'to', new.status, 'note_changed', new.resolution_note is distinct from old.resolution_note,
        'reported_type', new.target_type, 'reported_id', new.target_id));
  end if;
  return null;
end;
$$;
drop trigger if exists reports_audit on public.reports;
create trigger reports_audit
  after update on public.reports
  for each row execute function public.audit_report_review();

-- 3-5. 운영자 알림 발송 — 전체 발송도 한 줄로 (받은 사람 수). 한 명에게만 보냈으면 그 사람을 대상으로
create or replace function public.audit_announcement()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_count integer;
  v_title text;
  v_link text;
  v_only uuid;
begin
  select count(*), min(title), min(link), case when count(*) = 1 then min(user_id::text)::uuid end
    into v_count, v_title, v_link, v_only
    from sent where kind = 'announcement';
  if v_count > 0 then
    perform public.log_admin_action('notification.sent', case when v_only is null then 'users' else 'user' end, v_only,
      jsonb_strip_nulls(jsonb_build_object('recipients', v_count, 'title', v_title, 'link', v_link)));
  end if;
  return null;
end;
$$;
drop trigger if exists notifications_audit on public.notifications;
create trigger notifications_audit
  after insert on public.notifications
  referencing new table as sent
  for each statement execute function public.audit_announcement();

-- 3-6. 남이 쓴 글을 지움 (본인 삭제·탈퇴로 함께 지워진 것은 기록하지 않음)
create or replace function public.audit_content_delete()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null or auth.uid() = old.user_id then return null; end if;
  if tg_table_name = 'reviews' then
    perform public.log_admin_action('content.review_deleted', 'review', old.id,
      jsonb_build_object('author_id', old.user_id, 'place_id', old.place_id));
  elsif tg_table_name = 'matplies' then
    perform public.log_admin_action('content.matply_deleted', 'matply', old.id, jsonb_build_object('author_id', old.user_id));
  -- 댓글: 맛플리 주인이 지웠거나, 맛플리가 지워지며 함께 사라진 경우는 뺀다
  elsif exists (select 1 from public.matplies m where m.id = old.matply_id and m.user_id <> auth.uid()) then
    perform public.log_admin_action('content.comment_deleted', 'matply_comment', old.id,
      jsonb_build_object('author_id', old.user_id, 'matply_id', old.matply_id));
  end if;
  return null;
end;
$$;
drop trigger if exists reviews_audit_delete on public.reviews;
create trigger reviews_audit_delete after delete on public.reviews
  for each row execute function public.audit_content_delete();
drop trigger if exists matplies_audit_delete on public.matplies;
create trigger matplies_audit_delete after delete on public.matplies
  for each row execute function public.audit_content_delete();
drop trigger if exists matply_comments_audit_delete on public.matply_comments;
create trigger matply_comments_audit_delete after delete on public.matply_comments
  for each row execute function public.audit_content_delete();

-- 3-7. 맛플리 팀 추천
create or replace function public.audit_team_pick()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.log_admin_action('content.team_pick_changed', 'matply', new.id, jsonb_build_object('to', new.is_team_pick));
  return null;
end;
$$;
drop trigger if exists matplies_audit_team_pick on public.matplies;
create trigger matplies_audit_team_pick
  after update of is_team_pick on public.matplies
  for each row when (old.is_team_pick is distinct from new.is_team_pick)
  execute function public.audit_team_pick();

-- 트리거 함수는 직접 부를 수 없게
revoke execute on function public.guard_account_kind(), public.block_audit_log_change(), public.audit_users(),
  public.audit_user_sanction(), public.audit_nickname_reset(), public.audit_report_review(), public.audit_announcement(),
  public.audit_content_delete(), public.audit_team_pick() from public, anon, authenticated;

-- ─────────────────────────────────────────────
-- 4. 운영자 알림 발송 (notifications.sql 의 함수 교체)
--    p_user_ids: null = 전체 사용자 / 목록 = 그 유저들 / 빈 배열 = 거부 (화면 오류가 전체 발송이 되지 않게)
-- ─────────────────────────────────────────────
create or replace function public.send_notification(
  p_title text,
  p_body text,
  p_link text default null,
  p_user_ids uuid[] default null
)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_title text := btrim(coalesce(p_title, ''));
  v_body text := btrim(coalesce(p_body, ''));
  v_link text := nullif(btrim(coalesce(p_link, '')), '');
  v_count integer;
begin
  if auth.uid() is null or not public.is_supervisor() then
    raise exception '운영자만 알림을 보낼 수 있어요.' using errcode = '42501';
  end if;
  if char_length(v_title) not between 1 and 50 then
    raise exception '제목은 1~50자로 입력해 주세요.' using errcode = '22023';
  end if;
  if char_length(v_body) not between 1 and 500 then
    raise exception '내용은 1~500자로 입력해 주세요.' using errcode = '22023';
  end if;
  if v_link is not null and (v_link !~ '^/' or v_link ~ '^//' or char_length(v_link) > 200) then
    raise exception '이동 경로는 /로 시작하는 앱 안 주소만 쓸 수 있어요.' using errcode = '22023';
  end if;
  if cardinality(p_user_ids) = 0 then
    raise exception '받는 사람을 골라 주세요.' using errcode = '22023';
  end if;

  insert into public.notifications (user_id, kind, title, body, link, created_by)
  select u.id, 'announcement', v_title, v_body, v_link, auth.uid()
    from public.users u
   where p_user_ids is null or u.id = any (p_user_ids);
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;
revoke execute on function public.send_notification(text, text, text, uuid[]) from public, anon;
grant execute on function public.send_notification(text, text, text, uuid[]) to authenticated;

commit;

notify pgrst, 'reload schema';

-- 점검: 지금 운영자인 계정 (예상한 계정만 나와야 한다. 로그인 이메일이 공개 문의 메일과 같으면 분리 대상)
select u.id, u.nickname, a.email as 로그인_이메일, a.raw_app_meta_data ->> 'provider' as 로그인_방식, u.created_at
  from public.users u join auth.users a on a.id = u.id
 where u.role = 'supervisor';
