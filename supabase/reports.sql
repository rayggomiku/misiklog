-- 리뷰·가게 신고 — Supabase SQL Editor 에서 한 번 실행 (여러 번 실행해도 안전)
--  · 로그인 유저만 신고할 수 있고, 내가 한 신고만 볼 수 있다 (다른 사람의 신고는 보이지 않음)
--  · 같은 대상은 한 사람이 한 번만 신고 (unique)
--  · 내 리뷰는 신고할 수 없다
--  · 신고 내역 확인·처리는 운영자가 Supabase 대시보드(Table Editor)에서 한다 (앱에 관리 화면 없음)

create table if not exists public.reports (
  id uuid default gen_random_uuid() primary key,
  reporter_id uuid not null default auth.uid() references public.users(id) on delete cascade,
  target_type text not null check (target_type in ('review', 'place')),
  target_id uuid not null,
  reason text not null check (char_length(reason) between 1 and 30),
  detail text check (detail is null or char_length(detail) <= 500),
  created_at timestamp with time zone default now() not null,
  constraint reports_reporter_target_key unique (reporter_id, target_type, target_id)
);
-- 운영자가 대상별로 모아 볼 때
create index if not exists reports_target_idx on public.reports (target_type, target_id);

alter table public.reports enable row level security;

drop policy if exists "본인 신고만 조회 가능" on public.reports;
drop policy if exists "본인 이름으로만 신고 가능" on public.reports;
create policy "본인 신고만 조회 가능" on public.reports for select using (auth.uid() = reporter_id);
create policy "본인 이름으로만 신고 가능" on public.reports for insert
  with check (
    auth.role() = 'authenticated'
    and reporter_id = auth.uid()
    -- 내 리뷰는 신고 불가
    and not (
      target_type = 'review'
      and exists (select 1 from public.reviews r where r.id = target_id and r.user_id = auth.uid())
    )
  );
-- 수정·삭제 정책 없음 (한 번 접수한 신고는 바꾸거나 지울 수 없음)

revoke all on public.reports from anon;
-- 접수할 때 쓸 수 있는 칸만 (처리 상태·처리자는 적어 보낼 수 없음 — users_privacy.sql 과 같은 규칙)
revoke insert on public.reports from authenticated;
grant select on public.reports to authenticated;
grant insert (reporter_id, target_type, target_id, reason, detail) on public.reports to authenticated;
grant all on public.reports to service_role;
