-- 회원탈퇴 속도: users 를 참조하는 외래키 칸 인덱스 — Supabase SQL Editor 에서 한 번 실행 (여러 번 실행해도 안전)
--
-- 탈퇴(auth.users 삭제) 때 DB 는 users 를 가리키는 모든 칸에서 그 회원의 줄을 찾아 지우거나(cascade) 비운다(set null).
-- 그 칸에 인덱스가 없으면 테이블 전체를 훑는다 — 특히 가게(places, CSV 로 대량 적재)와 알림(notifications, 전체 발송이 쌓임)이 크다.
--
-- 이미 인덱스(또는 앞쪽 칸이 같은 PK·unique)가 있어 추가하지 않는 칸:
--   reviews.user_id · bookmarks(user_id, place_id) · follows PK(follower_id, …) · follows.following_id
--   review_likes PK(user_id, …) · place_menu_photos.user_id · menu_extract_logs.user_id
--   reports unique(reporter_id, …) · notifications.user_id · nickname_reset_logs.target_user_id
--   user_sanction_logs.target_user_id

-- 작성자 칸 (탈퇴 시 null 로 바뀜)
-- places 는 80만 행이라 부분 인덱스가 만들어지지 않거나 쓰이지 않으면 탈퇴 1번에 수십 초 → 일반 인덱스로 (withdraw_report_fix.sql 아래 참고)
create index if not exists places_created_by_idx on public.places (created_by);
create index if not exists place_menus_created_by_idx on public.place_menus (created_by) where created_by is not null;
create index if not exists place_edit_logs_user_idx on public.place_edit_logs (user_id) where user_id is not null;

-- 운영자 칸 (운영자가 탈퇴할 때 null 로 바뀜)
create index if not exists notifications_created_by_idx on public.notifications (created_by) where created_by is not null;
create index if not exists reports_reviewed_by_idx on public.reports (reviewed_by) where reviewed_by is not null;
create index if not exists nickname_reset_logs_reset_by_idx on public.nickname_reset_logs (reset_by) where reset_by is not null;
create index if not exists nickname_reset_logs_reverted_by_idx on public.nickname_reset_logs (reverted_by) where reverted_by is not null;
create index if not exists user_sanction_logs_created_by_idx on public.user_sanction_logs (created_by) where created_by is not null;

-- 점검: users / auth.users 를 참조하는데 첫 칸이 같은 인덱스가 없는 외래키 (결과가 0줄이면 정상)
select c.conrelid::regclass as 테이블, a.attname as 칸, c.conname as 외래키
from pg_constraint c
join pg_attribute a on a.attrelid = c.conrelid and a.attnum = c.conkey[1]
where c.contype = 'f'
  and c.confrelid in ('public.users'::regclass, 'auth.users'::regclass)
  and c.connamespace = 'public'::regnamespace
  and not exists (
    select 1 from pg_index i
    where i.indrelid = c.conrelid and i.indkey[0] = c.conkey[1]
  );
