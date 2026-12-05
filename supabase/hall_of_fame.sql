-- ============================================================
-- 스푼마크: 마이페이지 '명예의 전당' 전용 한 줄 평 + 대표 사진
-- Supabase SQL Editor 에서 이 파일 전체를 한 번 실행한다. (여러 번 실행해도 안전)
-- 같은 내용이 supabase/schema.sql 의 12번 섹션에도 들어 있다.
-- ============================================================

-- 5.0점 매장(인생 맛집)에 남기는 나만의 한 줄 평. 일반 리뷰(comment, 500자)와 완전히 별개, 최대 40자
alter table public.reviews add column if not exists hall_of_fame_note text;
alter table public.reviews drop constraint if exists reviews_hall_of_fame_note_len;
alter table public.reviews add constraint reviews_hall_of_fame_note_len
  check (hall_of_fame_note is null or char_length(hall_of_fame_note) <= 40);

-- 명예의 전당에 보여줄 사진 (직접 고른 것): 내 리뷰 사진 URL 또는
-- 갤러리에서 올린 review-photos 버킷 {user_id}/hall-of-fame/... 공개 URL
alter table public.reviews add column if not exists hall_of_fame_photo_url text;

-- PostgREST 가 새 컬럼을 바로 알도록
notify pgrst, 'reload schema';
