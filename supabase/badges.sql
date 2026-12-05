-- ============================================================
-- 스푼마크: 마이페이지 대표 칭호 / 히든 뱃지 장착
-- Supabase SQL Editor 에서 이 파일 전체를 한 번 실행한다. (여러 번 실행해도 안전)
-- 같은 내용이 supabase/schema.sql 의 13번 섹션에도 들어 있다.
-- ============================================================

-- 이름 옆에 다는 대표 항목 1개: 히든 뱃지 'badge:<id>' / 활동 칭호 'title:<id>' / 미장착 null
alter table public.users add column if not exists equipped_badge text;
alter table public.users drop constraint if exists users_equipped_badge_format;
alter table public.users add constraint users_equipped_badge_format
  check (equipped_badge is null or equipped_badge ~ '^(badge|title):[a-z0-9_]{1,40}$');

-- 권한: 기존 정책 "본인 프로필만 수정 가능" (for update using (auth.uid() = id)) 이
-- 행 단위로 적용되므로 새 칸도 본인만 바꿀 수 있다. 조회는 "누구나 유저 프로필 조회 가능" 그대로.

-- PostgREST 가 새 컬럼을 바로 알도록
notify pgrst, 'reload schema';
