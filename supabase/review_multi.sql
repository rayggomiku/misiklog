-- 리뷰 사진 여러 장 + 추천 메뉴 2개 — Supabase SQL Editor 에서 한 번 실행 (여러 번 실행해도 안전)
--
-- 호환 방식: 예전 칸은 그대로 두고 '첫 번째' 값을 계속 넣는다 → 예전 리뷰 · 기존 화면 · 신뢰도 계산이 그대로 동작
--  - photo_url          : 첫 번째 사진 (기존 칸, 신뢰도 사진 점수 · 썸네일 기준)
--  - photo_urls         : 리뷰에 첨부한 사진 전체 (첫 번째 포함, 최대 10장). 예전 리뷰는 null → 화면에서 [photo_url] 로 본다
--  - recommended_menu   : 첫 번째 추천 메뉴 (기존 칸)
--  - recommended_menu_2 : 두 번째 추천 메뉴 (최대 30자)
--  - photo_tag          : 사진 분류 UI 는 없앴다. 칸은 남겨 두고 새 리뷰는 null (예전 값은 신뢰도 계산에 그대로 반영)

alter table public.reviews add column if not exists photo_urls text[];
alter table public.reviews drop constraint if exists reviews_photo_urls_max;
alter table public.reviews add constraint reviews_photo_urls_max
  check (photo_urls is null or cardinality(photo_urls) <= 10);

alter table public.reviews add column if not exists recommended_menu_2 text;
alter table public.reviews drop constraint if exists reviews_recommended_menu_2_len;
alter table public.reviews add constraint reviews_recommended_menu_2_len
  check (recommended_menu_2 is null or char_length(recommended_menu_2) <= 30);
