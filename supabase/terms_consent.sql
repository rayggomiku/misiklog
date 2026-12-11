-- 약관 · 개인정보처리방침 동의 기록 (버전 · 시각) — Supabase SQL Editor 에서 한 번 실행 (여러 번 실행해도 안전)
--  · users 에 동의한 문서 버전과 동의 시각을 남긴다 (기존 agreed_terms 는 그대로 '가입 완료' 판정에 쓴다)
--  · 동의 시각은 앱이 보낸 값을 믿지 않는다: 로그인 유저 요청으로 버전이 바뀌면 DB 가 now() 로 기록,
--    버전이 그대로면 시각도 원래 값 유지 (SQL Editor · service_role 은 검사하지 않음)
--  · 기존 RLS(users 수정은 본인만)는 그대로 — 새 정책 없음
--  · 버전 값은 lib/terms.ts 의 TERMS_OF_SERVICE.version / PRIVACY_POLICY.version (예: '2026-12-11')

alter table public.users
  add column if not exists terms_version text,
  add column if not exists terms_agreed_at timestamp with time zone,
  add column if not exists privacy_version text,
  add column if not exists privacy_agreed_at timestamp with time zone;

alter table public.users drop constraint if exists users_terms_version_check;
alter table public.users add constraint users_terms_version_check
  check (terms_version is null or char_length(terms_version) between 1 and 20);
alter table public.users drop constraint if exists users_privacy_version_check;
alter table public.users add constraint users_privacy_version_check
  check (privacy_version is null or char_length(privacy_version) between 1 and 20);

create or replace function public.stamp_user_consent()
returns trigger
language plpgsql
as $$
begin
  if current_user in ('anon', 'authenticated') then
    if tg_op = 'INSERT' then
      new.terms_agreed_at := case when new.terms_version is null then null else now() end;
      new.privacy_agreed_at := case when new.privacy_version is null then null else now() end;
    else
      -- 버전을 지우는(null) 것은 막고, 바뀌었을 때만 지금 시각으로
      if new.terms_version is null then new.terms_version := old.terms_version; end if;
      if new.privacy_version is null then new.privacy_version := old.privacy_version; end if;
      new.terms_agreed_at := case when new.terms_version is distinct from old.terms_version then now() else old.terms_agreed_at end;
      new.privacy_agreed_at := case when new.privacy_version is distinct from old.privacy_version then now() else old.privacy_agreed_at end;
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists users_stamp_consent on public.users;
create trigger users_stamp_consent
  before insert or update on public.users
  for each row execute function public.stamp_user_consent();
