-- 알림함 — Supabase SQL Editor 에서 한 번 실행 (여러 번 실행해도 안전)
-- 먼저 supervisor_reports.sql (users.role · is_supervisor · reports.status) 이 실행되어 있어야 한다.
--  · notifications: 받는 사람(user_id)별 알림. 본인 것만 조회·읽음 처리 가능
--  · 일반 유저는 알림을 만들 수 없다 (insert 정책 없음 + 권한 회수)
--    → 운영자 RPC send_notification, 신고 처리 트리거만 알림을 만든다
--  · 신고가 처리 완료(resolved)·반려(dismissed)로 바뀌면 신고자에게 결과 알림이 자동으로 간다

-- ─────────────────────────────────────────────
-- 1. 테이블
-- ─────────────────────────────────────────────
create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users(id) on delete cascade,
  kind text not null default 'announcement',
  title text not null,
  body text not null,
  link text,
  is_read boolean not null default false,
  read_at timestamp with time zone,
  created_by uuid references public.users(id) on delete set null,
  created_at timestamp with time zone not null default now()
);

alter table public.notifications drop constraint if exists notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check
  check (kind in ('announcement', 'report_result'));
alter table public.notifications drop constraint if exists notifications_title_check;
alter table public.notifications add constraint notifications_title_check
  check (char_length(title) between 1 and 50);
alter table public.notifications drop constraint if exists notifications_body_check;
alter table public.notifications add constraint notifications_body_check
  check (char_length(body) between 1 and 500);
-- 이동 경로는 앱 안 경로만 ('/' 로 시작, '//' 로 시작하는 외부 주소 금지)
alter table public.notifications drop constraint if exists notifications_link_check;
alter table public.notifications add constraint notifications_link_check
  check (link is null or (link ~ '^/' and link !~ '^//' and char_length(link) <= 200));

create index if not exists notifications_user_created_idx on public.notifications (user_id, created_at desc);
create index if not exists notifications_user_unread_idx on public.notifications (user_id) where not is_read;

-- ─────────────────────────────────────────────
-- 2. 보안 (RLS)
-- ─────────────────────────────────────────────
alter table public.notifications enable row level security;

drop policy if exists "본인 알림만 조회 가능" on public.notifications;
drop policy if exists "본인 알림만 읽음 처리 가능" on public.notifications;
create policy "본인 알림만 조회 가능" on public.notifications for select
  using (auth.uid() = user_id);
create policy "본인 알림만 읽음 처리 가능" on public.notifications for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);
-- insert · delete 정책은 만들지 않는다 → 앱(로그인 유저)에서는 알림 생성·삭제 불가

-- 앱에서 바꿀 수 있는 칸은 읽음 여부·읽은 시각뿐
revoke insert, update, delete on public.notifications from anon, authenticated;
grant select on public.notifications to authenticated;
grant update (is_read, read_at) on public.notifications to authenticated;

-- ─────────────────────────────────────────────
-- 3. 운영자 알림 발송 RPC — ⚠️ 최신 정의는 account_separation.sql (빈 배열이면 거부). 이 파일을 다시 실행했다면 그것도 다시
--    p_user_ids 가 null 이거나 비어 있으면 전체 사용자에게. 보낸 알림 수를 돌려준다
--    에러: 비로그인·운영자 아님 42501 / 값 검사 실패 22023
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

  if p_user_ids is null or cardinality(p_user_ids) = 0 then
    insert into public.notifications (user_id, kind, title, body, link, created_by)
    select u.id, 'announcement', v_title, v_body, v_link, auth.uid()
    from public.users u;
  else
    insert into public.notifications (user_id, kind, title, body, link, created_by)
    select u.id, 'announcement', v_title, v_body, v_link, auth.uid()
    from public.users u
    where u.id = any (p_user_ids);
  end if;

  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

revoke execute on function public.send_notification(text, text, text, uuid[]) from public, anon;
grant execute on function public.send_notification(text, text, text, uuid[]) to authenticated;

-- ─────────────────────────────────────────────
-- 4. 신고 처리 결과 알림 (reports.status 가 resolved / dismissed 로 바뀔 때)
--    reset_user_nickname RPC 로 처리된 신고도 같은 트리거로 알림이 간다
-- ─────────────────────────────────────────────
create or replace function public.notify_report_result()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_target text := case when new.target_type = 'place' then '가게' else '리뷰' end;
  v_body text;
begin
  if new.status in ('resolved', 'dismissed') and new.status is distinct from old.status then
    if new.status = 'resolved' then
      v_body := '신고하신 ' || v_target || '(' || new.reason || ')를 검토해 조치했어요. 함께 지켜 주셔서 감사해요.';
    else
      v_body := '신고하신 ' || v_target || '(' || new.reason || ')를 검토했지만 운영 정책 위반이 확인되지 않아 반려되었어요.';
    end if;
    insert into public.notifications (user_id, kind, title, body, link, created_by)
    values (
      new.reporter_id,
      'report_result',
      case when new.status = 'resolved' then '신고가 처리되었어요' else '신고가 반려되었어요' end,
      left(v_body, 500),
      '/settings/reports',
      auth.uid()
    );
  end if;
  return new;
end;
$$;

revoke execute on function public.notify_report_result() from public, anon, authenticated;

drop trigger if exists reports_notify_result on public.reports;
create trigger reports_notify_result
  after update of status on public.reports
  for each row execute function public.notify_report_result();
