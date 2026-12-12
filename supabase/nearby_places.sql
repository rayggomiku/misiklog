-- 내 주변 매장 거리순 조회 — Supabase SQL Editor 에서 한 번 실행 (여러 번 실행해도 안전)
--
-- 홈 '내 주변' 리스트(components/explore/ExploreView.tsx)는 반경 10km 안 매장을 가까운 순으로 100곳씩 나눠 받는다.
-- (서울 도심은 10km 안에 매장이 10만 곳이 넘어 한 번에 받을 수 없고, 앱에서는 거리순 정렬을 DB 에 맡겨야 한다)
--
--  · nearby_places(p_lat, p_lng, p_radius_km): 기준 좌표의 네모 범위(반경) 안 매장 + 직선거리(m, distance_m)
--  · 앱에서는 결과에 그대로 필터·정렬·페이지를 붙인다:
--      .or(업종·메뉴 조건) .lte('distance_m', 반경m) .order('distance_m') .range(시작, 끝)
--  · 단순 SQL 함수(security definer · set 없음)라 Postgres 가 쿼리 안으로 펼쳐(inline) (lat, lng) 인덱스와 위 조건을 함께 쓴다
--  · places 는 누구나 조회 가능하므로 비로그인(anon)도 실행 가능 (RLS 그대로 적용)

create or replace function public.nearby_places(
  p_lat double precision,
  p_lng double precision,
  p_radius_km double precision default 10
)
returns table (
  id uuid,
  name text,
  category text,
  road_address text,
  address text,
  lat double precision,
  lng double precision,
  image_url text,
  distance_m double precision
)
language sql
stable
as $$
  select
    p.id, p.name, p.category, p.road_address, p.address, p.lat, p.lng, p.image_url,
    -- 하버사인 직선거리 (m) — 앱 lib/places.ts distanceMeters 와 같은 공식
    6371000 * 2 * asin(sqrt(
      power(sin(radians(p.lat - p_lat) / 2), 2)
      + cos(radians(p_lat)) * cos(radians(p.lat)) * power(sin(radians(p.lng - p_lng) / 2), 2)
    )) as distance_m
  from public.places p
  where p_radius_km > 0
    and p_radius_km <= 30
    and p.lat between p_lat - p_radius_km / 111.0 and p_lat + p_radius_km / 111.0
    and p.lng between p_lng - p_radius_km / (111.0 * cos(radians(p_lat)))
                  and p_lng + p_radius_km / (111.0 * cos(radians(p_lat)))
$$;

grant execute on function public.nearby_places(double precision, double precision, double precision) to anon, authenticated;
