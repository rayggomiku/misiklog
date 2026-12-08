-- 닉네임 초기화 이력 · 재사용 금지 · 되돌리기 — Supabase SQL Editor 에서 한 번 실행 (여러 번 실행해도 안전)
-- 먼저 supervisor_reports.sql, supervisor_nickname_reset.sql 이 실행돼 있어야 한다.
--
--  · nickname_reset_logs: 운영자가 초기화한 기록 (운영자만 조회, 쓰기는 아래 RPC 만)
--  · 되돌리지 않은(reverted_at is null) 기록의 previous_nickname 은 누구도 다시 쓸 수 없다
--    (users 트리거가 막음 — 앱 검사를 건너뛰어도 DB 가 거부, 에러 코드 SM001)
--  · reset_user_nickname: 이력을 남기도록 다시 정의 (반환·인자는 그대로)
--  · revert_nickname_reset: 원래 닉네임으로 복구 + 차단 해제 + 연결된 신고를 '미처리'로 (다른 유저가 쓰고 있으면 SM002, 아무것도 바뀌지 않음)
--  · is_nickname_blocked: 화면에서 저장 전에 미리 확인용 (true/false 만)

-- ─────────────────────────────────────────────
-- 1. 이력 테이블
-- ─────────────────────────────────────────────
create table if not exists public.nickname_reset_logs (
  id uuid primary key default gen_random_uuid(),
  target_user_id uuid not null references public.users(id) on delete cascade,
  previous_nickname text not null,
  reset_nickname text not null,
  reset_by uuid references public.users(id) on delete set null,
  reset_at timestamp with time zone not null default now(),
  reverted_at timestamp with time zone,
  reverted_by uuid references public.users(id) on delete set null,
  report_id uuid references public.reports(id) on delete set null
);

create index if not exists nickname_reset_logs_target_idx on public.nickname_reset_logs (target_user_id, reset_at desc);
-- 차단 확인용 (대소문자·앞뒤 공백 무시)
create index if not exists nickname_reset_logs_blocked_idx
  on public.nickname_reset_logs (lower(btrim(previous_nickname)))
  where reverted_at is null;

alter table public.nickname_reset_logs enable row level security;

drop policy if exists "운영자만 닉네임 초기화 이력 조회" on public.nickname_reset_logs;
create policy "운영자만 닉네임 초기화 이력 조회" on public.nickname_reset_logs for select using (public.is_supervisor());
-- 추가·수정·삭제 정책 없음 (아래 security definer RPC 만 기록)

revoke all on public.nickname_reset_logs from anon;
revoke insert, update, delete on public.nickname_reset_logs from authenticated;
grant select on public.nickname_reset_logs to authenticated;
grant all on public.nickname_reset_logs to service_role;

-- ─────────────────────────────────────────────
-- 2. 차단 닉네임 확인 + users 트리거
-- ─────────────────────────────────────────────
create or replace function public.is_nickname_blocked(p_nickname text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.nickname_reset_logs
     where reverted_at is null
       and lower(btrim(previous_nickname)) = lower(btrim(coalesce(p_nickname, '')))
  );
$$;

revoke execute on function public.is_nickname_blocked(text) from public, anon;
grant execute on function public.is_nickname_blocked(text) to authenticated, service_role;

-- 로그인 유저(anon/authenticated) 요청으로 닉네임을 바꿀 때만 검사 (운영자 RPC · SQL Editor 는 통과)
create or replace function public.guard_blocked_nickname()
returns trigger
language plpgsql
as $$
begin
  if current_user in ('anon', 'authenticated')
     and new.nickname is not null
     and (tg_op = 'INSERT' or new.nickname is distinct from old.nickname)
     and public.is_nickname_blocked(new.nickname) then
    raise exception '운영 정책으로 사용할 수 없는 닉네임이에요.' using errcode = 'SM001';
  end if;
  return new;
end;
$$;

drop trigger if exists users_guard_blocked_nickname on public.users;
create trigger users_guard_blocked_nickname
  before insert or update of nickname on public.users
  for each row execute function public.guard_blocked_nickname();

-- ─────────────────────────────────────────────
-- 3. 초기화 (이력 기록 + 차단 닉네임 회피) — 기존 함수 교체
-- ─────────────────────────────────────────────
create or replace function public.reset_user_nickname(
  p_user_id uuid,
  p_report_id uuid default null,
  p_note text default null
)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  chars constant text := 'abcdefghijkmnpqrstuvwxyz23456789';
  old_nickname text;
  new_nickname text;
  len int := 4;
  tries int := 0;
  note text := nullif(btrim(coalesce(p_note, '')), '');
begin
  if auth.uid() is null or not public.is_supervisor() then
    raise exception '운영자만 닉네임을 초기화할 수 있어요.' using errcode = '42501';
  end if;
  select nickname into old_nickname from public.users where id = p_user_id for update;
  if not found then
    raise exception '회원을 찾을 수 없어요.' using errcode = 'P0002';
  end if;
  if note is not null and char_length(note) > 500 then
    raise exception '처리 메모는 500자까지 쓸 수 있어요.' using errcode = '22023';
  end if;

  -- 다른 유저와 겹치지 않고 차단 목록에도 없는 미식가_xxxx (20번 넘게 겹치면 6자리로)
  loop
    tries := tries + 1;
    if tries > 20 then len := 6; end if;
    select '미식가_' || string_agg(substr(chars, 1 + floor(random() * length(chars))::int, 1), '')
      into new_nickname
      from generate_series(1, len);
    exit when not exists (select 1 from public.users where nickname = new_nickname and id <> p_user_id)
          and not public.is_nickname_blocked(new_nickname);
    if tries > 60 then
      raise exception '새 닉네임을 만들지 못했어요. 다시 시도해 주세요.' using errcode = 'P0001';
    end if;
  end loop;

  update public.users set nickname = new_nickname where id = p_user_id;

  -- 원래 닉네임이 비어 있었으면 기록할 이름이 없으니 이력은 남기지 않는다
  if nullif(btrim(coalesce(old_nickname, '')), '') is not null then
    insert into public.nickname_reset_logs (target_user_id, previous_nickname, reset_nickname, reset_by, report_id)
    values (p_user_id, old_nickname, new_nickname, auth.uid(), p_report_id);
  end if;

  if p_report_id is not null then
    update public.reports
       set status = 'resolved',
           resolution_note = coalesce(note, '부적절한 닉네임을 초기화했어요.')
     where id = p_report_id;
  end if;

  return new_nickname;
end;
$$;

revoke execute on function public.reset_user_nickname(uuid, uuid, text) from public, anon;
grant execute on function public.reset_user_nickname(uuid, uuid, text) to authenticated, service_role;

-- ─────────────────────────────────────────────
-- 4. 되돌리기: 원래 닉네임 복구 + 차단 해제 → 복구한 닉네임 반환
-- ─────────────────────────────────────────────
create or replace function public.revert_nickname_reset(p_log_id uuid)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  rec public.nickname_reset_logs%rowtype;
begin
  if auth.uid() is null or not public.is_supervisor() then
    raise exception '운영자만 되돌릴 수 있어요.' using errcode = '42501';
  end if;
  select * into rec from public.nickname_reset_logs where id = p_log_id for update;
  if not found then
    raise exception '초기화 기록을 찾을 수 없어요.' using errcode = 'P0002';
  end if;
  if rec.reverted_at is not null then
    raise exception '이미 되돌린 기록이에요.' using errcode = '22023';
  end if;
  if exists (
    select 1 from public.users
     where id <> rec.target_user_id
       and lower(btrim(nickname)) = lower(btrim(rec.previous_nickname))
  ) then
    raise exception '다른 회원이 이미 이 닉네임을 쓰고 있어 되돌릴 수 없어요.' using errcode = 'SM002';
  end if;

  update public.nickname_reset_logs
     set reverted_at = now(), reverted_by = auth.uid()
   where id = p_log_id;
  update public.users set nickname = rec.previous_nickname where id = rec.target_user_id;

  -- 연결된 신고는 다시 '미처리'로 (처리자·처리 시각은 reports_stamp_review 트리거가 비움, 처리 메모도 비움)
  if rec.report_id is not null then
    update public.reports
       set status = 'pending', resolution_note = null
     where id = rec.report_id;
  end if;

  return rec.previous_nickname;
end;
$$;

revoke execute on function public.revert_nickname_reset(uuid) from public, anon;
grant execute on function public.revert_nickname_reset(uuid) to authenticated, service_role;
