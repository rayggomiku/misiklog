-- 검색·지도 이동 속도 최적화 인덱스 (Supabase SQL Editor 에서 한 번 실행)
-- 여러 번 실행해도 안전하다 (if not exists).

-- 1) 부분 일치 검색(ilike '%검색어%')용 trigram 확장
create extension if not exists pg_trgm;

-- 2) 상호명 · 주소 부분 일치 검색 인덱스
create index if not exists places_name_trgm_idx on public.places using gin (name gin_trgm_ops);
create index if not exists places_address_trgm_idx on public.places using gin (address gin_trgm_ops);

-- 3) 지도 영역(위도·경도 범위) 조회용 복합 인덱스
--    schema.sql 에서 같은 이름으로 이미 만들었다면 건너뛴다.
create index if not exists places_lat_lng_idx on public.places (lat, lng);

-- 통계 갱신 (새 인덱스를 바로 쓰도록)
analyze public.places;
