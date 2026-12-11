-- 이용 제한(제재): 리뷰 작성 제한 · 닉네임 변경 제한 — Supabase SQL Editor 에서 한 번 실행 (여러 번 실행해도 안전)
-- 먼저 supervisor_reports.sql (is_supervisor · reports.status) 이 실행돼 있어야 한다.
--
--  · users 에 제한 상태 4칸: review_suspended_until / review_suspended_permanently / nickname_lock_until / nickname_lock_permanently
--    (기간 제한은 until 시각이 지나면 자동으로 풀린다 — 매번 now() 와 비교하므로 따로 지울 필요 없음)
--  · 로그인 유저 요청으로는 이 4칸을 바꿀 수 없다 (트리거가 원래 값으로 되돌림, role 보호와 같은 방식)
--  · 리뷰 작성 제한 중: reviews INSERT 거부 (에러 SM003) — 기존 리뷰 수정·삭제는 그대로 가능
--  · 닉네임 변경 제한 중: 본인 요청의 nickname 변경 거부 (에러 SM004) — 운영자 닉네임 초기화·되돌리기(RPC)는 통과
--  · user_sanction_logs: 적용·해제 이력 + 사유 (본인 · 운영자만 조회, 쓰기는 아래 RPC 만)
--  · apply_user_sanction / lift_user_sanction: 운영자만 (아니면 42501)

-- ─────────────────────────────────────────────
-- 1. users 제한 상태 칸
-- ─────────────────────────────────────────────
alter table public.users
  add column if not exists review_suspended_until timestamp with time zone,
  add column if not exists review_suspended_permanently boolean not null default false,
  add column if not exists nickname_lock_until timestamp with time zone,
  add column if not exists nickname_lock_permanently boolean not null default false;

-- 영구 여부 또는 만료 시각으로 '지금 제한 중' 인지
create or replace function public.sanction_active(p_permanent boolean, p_until timestamp with time zone)
returns boolean
language sql
stable
as $$
  select coalesce(p_permanent, false) or (p_until is not null and p_until > now());
$$;

-- ─────────────────────────────────────────────
-- 2. 이력 테이블 (사유는 여기에 — users 는 누구나 조회 가능하므로 사유를 두지 않는다)
-- ─────────────────────────────────────────────
create table if not exists public.user_sanction_logs (
  id uuid primary key default gen_random_uuid(),
  target_user_id uuid not null references public.users(id) on delete cascade,
  sanction_type text not null check (sanction_type in ('review', 'nickname')),
  action text not null check (action in ('apply', 'lift')),
  duration_days integer check (duration_days is null or duration_days in (3, 7, 14, 30)),
  permanent boolean not null default false,
  ends_at timestamp with time zone,
  reason text check (reason is null or char_length(reason) <= 200),
  report_id uuid references public.reports(id) on delete set null,
  created_by uuid references public.users(id) on delete set null,
  created_at timestamp with time zone not null default now()
);

create index if not exists user_sanction_logs_target_idx
  on public.user_sanction_logs (target_user_id, sanction_type, created_at desc);

alter table public.user_sanction_logs enable row level security;

drop policy if exists "본인과 운영자만 제재 이력 조회" on public.user_sanction_logs;
create policy "본인과 운영자만 제재 이력 조회" on public.user_sanction_logs for select
  using (target_user_id = auth.uid() or public.is_supervisor());
-- 추가·수정·삭제 정책 없음 (아래 security definer RPC 만 기록)

revoke all on public.user_sanction_logs from anon;
revoke insert, update, delete on public.user_sanction_logs from authenticated;
grant select on public.user_sanction_logs to authenticated;
grant all on public.user_sanction_logs to service_role;

-- ─────────────────────────────────────────────
-- 3. 제한 칸 보호: 로그인 유저 요청으로는 바꿀 수 없다 (SQL Editor · service_role · security definer RPC 는 통과)
-- ─────────────────────────────────────────────
create or replace function public.guard_user_sanctions()
returns trigger
language plpgsql
as $$
begin
  if current_user in ('anon', 'authenticated') then
    if tg_op = 'INSERT' then
      new.review_suspended_until := null;
      new.review_suspended_permanently := false;
      new.nickname_lock_until := null;
      new.nickname_lock_permanently := false;
    else
      new.review_suspended_until := old.review_suspended_until;
      new.review_suspended_permanently := old.review_suspended_permanently;
      new.nickname_lock_until := old.nickname_lock_until;
      new.nickname_lock_permanently := old.nickname_lock_permanently;
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists users_guard_sanctions on public.users;
create trigger users_guard_sanctions
  before insert or update on public.users
  for each row execute function public.guard_user_sanctions();

-- ─────────────────────────────────────────────
-- 4. 닉네임 변경 제한 (본인 요청만 검사 — 처음 닉네임을 채우는 경우(old 가 null)는 허용)
-- ─────────────────────────────────────────────
create or replace function public.guard_nickname_lock()
returns trigger
language plpgsql
as $$
begin
  if current_user in ('anon', 'authenticated')
     and old.nickname is not null
     and new.nickname is distinct from old.nickname
     and public.sanction_active(old.nickname_lock_permanently, old.nickname_lock_until) then
    raise exception '닉네임 변경이 제한된 계정이에요.' using errcode = 'SM004';
  end if;
  return new;
end;
$$;

drop trigger if exists users_guard_nickname_lock on public.users;
create trigger users_guard_nickname_lock
  before update of nickname on public.users
  for each row execute function public.guard_nickname_lock();

-- ─────────────────────────────────────────────
-- 5. 리뷰 작성 제한 (새 리뷰 INSERT 만 — 기존 리뷰 수정·삭제는 그대로)
-- ─────────────────────────────────────────────
create or replace function public.is_review_suspended(p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.users
     where id = p_user_id
       and public.sanction_active(review_suspended_permanently, review_suspended_until)
  );
$$;

revoke execute on function public.is_review_suspended(uuid) from public, anon;
grant execute on function public.is_review_suspended(uuid) to authenticated, service_role;

create or replace function public.guard_review_suspension()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if public.is_review_suspended(new.user_id) then
    raise exception '리뷰 작성이 제한된 계정이에요.' using errcode = 'SM003';
  end if;
  return new;
end;
$$;

drop trigger if exists reviews_guard_suspension on public.reviews;
create trigger reviews_guard_suspension
  before insert on public.reviews
  for each row execute function public.guard_review_suspension();

-- ─────────────────────────────────────────────
-- 6. 운영자 RPC: 제한 적용
--    p_types: {'review'} / {'nickname'} / 둘 다, p_days: 3·7·14·30 또는 null(영구)
--    p_report_id 를 주면 이력에 연결하고 그 신고를 '처리 완료'로 (메모 = p_note, 비우면 기본 문구)
-- ─────────────────────────────────────────────
create or replace function public.apply_user_sanction(
  p_user_id uuid,
  p_types text[],
  p_days integer default null,
  p_reason text default null,
  p_report_id uuid default null,
  p_note text default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  reason text := nullif(btrim(coalesce(p_reason, '')), '');
  note text := nullif(btrim(coalesce(p_note, '')), '');
  is_permanent boolean := p_days is null;
  ends timestamp with time zone := case when p_days is null then null else now() + make_interval(days => p_days) end;
  target_role text;
  t text;
begin
  if auth.uid() is null or not public.is_supervisor() then
    raise exception '운영자만 이용 제한을 적용할 수 있어요.' using errcode = '42501';
  end if;
  if p_types is null or cardinality(p_types) = 0
     or exists (select 1 from unnest(p_types) x where x not in ('review', 'nickname')) then
    raise exception '제한 종류를 골라 주세요.' using errcode = '22023';
  end if;
  if p_days is not null and p_days not in (3, 7, 14, 30) then
    raise exception '제한 기간은 3·7·14·30일 또는 영구만 고를 수 있어요.' using errcode = '22023';
  end if;
  if reason is not null and char_length(reason) > 200 then
    raise exception '제한 사유는 200자까지 쓸 수 있어요.' using errcode = '22023';
  end if;
  if note is not null and char_length(note) > 500 then
    raise exception '처리 메모는 500자까지 쓸 수 있어요.' using errcode = '22023';
  end if;
  if p_user_id = auth.uid() then
    raise exception '내 계정은 제한할 수 없어요.' using errcode = '22023';
  end if;
  select role into target_role from public.users where id = p_user_id for update;
  if not found then
    raise exception '회원을 찾을 수 없어요.' using errcode = 'P0002';
  end if;
  if target_role = 'supervisor' then
    raise exception '운영자 계정은 제한할 수 없어요.' using errcode = '22023';
  end if;

  if 'review' = any(p_types) then
    update public.users
       set review_suspended_permanently = is_permanent, review_suspended_until = ends
     where id = p_user_id;
  end if;
  if 'nickname' = any(p_types) then
    update public.users
       set nickname_lock_permanently = is_permanent, nickname_lock_until = ends
     where id = p_user_id;
  end if;

  foreach t in array (select array_agg(distinct x) from unnest(p_types) x) loop
    insert into public.user_sanction_logs
      (target_user_id, sanction_type, action, duration_days, permanent, ends_at, reason, report_id, created_by)
    values (p_user_id, t, 'apply', p_days, is_permanent, ends, reason, p_report_id, auth.uid());
  end loop;

  if p_report_id is not null then
    update public.reports
       set status = 'resolved',
           resolution_note = coalesce(note, '운영 정책에 따라 이용을 제한했어요.')
     where id = p_report_id;
  end if;
end;
$$;

revoke execute on function public.apply_user_sanction(uuid, text[], integer, text, uuid, text) from public, anon;
grant execute on function public.apply_user_sanction(uuid, text[], integer, text, uuid, text) to authenticated, service_role;

-- ─────────────────────────────────────────────
-- 7. 운영자 RPC: 제한 해제
-- ─────────────────────────────────────────────
create or replace function public.lift_user_sanction(p_user_id uuid, p_types text[])
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  t text;
begin
  if auth.uid() is null or not public.is_supervisor() then
    raise exception '운영자만 이용 제한을 해제할 수 있어요.' using errcode = '42501';
  end if;
  if p_types is null or cardinality(p_types) = 0
     or exists (select 1 from unnest(p_types) x where x not in ('review', 'nickname')) then
    raise exception '해제할 제한 종류를 골라 주세요.' using errcode = '22023';
  end if;
  perform 1 from public.users where id = p_user_id for update;
  if not found then
    raise exception '회원을 찾을 수 없어요.' using errcode = 'P0002';
  end if;

  if 'review' = any(p_types) then
    update public.users
       set review_suspended_permanently = false, review_suspended_until = null
     where id = p_user_id;
  end if;
  if 'nickname' = any(p_types) then
    update public.users
       set nickname_lock_permanently = false, nickname_lock_until = null
     where id = p_user_id;
  end if;

  foreach t in array (select array_agg(distinct x) from unnest(p_types) x) loop
    insert into public.user_sanction_logs (target_user_id, sanction_type, action, created_by)
    values (p_user_id, t, 'lift', auth.uid());
  end loop;
end;
$$;

revoke execute on function public.lift_user_sanction(uuid, text[]) from public, anon;
grant execute on function public.lift_user_sanction(uuid, text[]) to authenticated, service_role;
