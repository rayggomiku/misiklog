-- '우리 동네' 설정 (홈 지역 탭 · /explore 동네 리스트) — Supabase SQL Editor 에서 한 번 실행 (여러 번 실행해도 안전)
--  · 로그인 유저가 고른 읍·면·동과 범위 단계(1~4)를 users 에 저장해 다른 기기 · 재접속에서도 유지한다
--  · 비로그인 유저는 이 기기 localStorage 에만 저장 (lib/myTown.ts)
--  · 매장 조회는 동 이름이 아니라 중심 좌표(town_lat, town_lng) + 범위 반경(km)으로 한다 → 행정동 · 법정동 이름 차이로 빠지는 매장 없음
--  · 범위 단계: 1 내 동네만(1km) · 2 가까운 동네(2.5km, 기본) · 3 주변 동네까지(5km) · 4 넓은 동네(9km) — lib/myTown.ts TOWN_STEPS
--  · 기존 RLS(users 수정은 본인만)는 그대로 — 새 정책 없음

alter table public.users
  add column if not exists town_sido text,
  add column if not exists town_sigungu text,
  add column if not exists town_dong text,
  add column if not exists town_lat double precision,
  add column if not exists town_lng double precision,
  add column if not exists town_step smallint;

alter table public.users drop constraint if exists users_town_check;
alter table public.users add constraint users_town_check check (
  -- 모두 비었거나(미설정) 모두 채워져 있어야 한다
  (town_dong is null and town_sido is null and town_sigungu is null and town_lat is null and town_lng is null and town_step is null)
  or (
    char_length(town_sido) between 1 and 20
    and char_length(town_sigungu) between 1 and 30
    and char_length(town_dong) between 1 and 30
    and town_lat between 33 and 39
    and town_lng between 124 and 132
    and town_step between 1 and 4
  )
);
