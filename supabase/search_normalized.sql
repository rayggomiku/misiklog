-- 상호명 검색용 정규화 칸 (places.normalized_name) — Supabase SQL Editor 에서 실행
--
-- 화면에 보이는 places.name 은 바꾸지 않는다. 검색만 이 칸으로 비교한다.
--   "한국맥도날드장안 사거리점" → "맥도날드장안사거리점" / "메가엠지씨커피 방학점" → "메가커피방학점" / "케이에프씨KFC목동점 코리아" → "kfc목동점코리아"
-- 지점명(○○점)은 남겨 둔다 (지점 구분은 앱의 검색 순위에서).
--
-- ⚠️ 1 → 2 → 3 → 4단계를 "한 단계씩 드래그로 선택해서" 실행한다. 새 앱 코드를 배포하기 전에 3단계까지 끝낸다
--    (칸이 없으면 앱이 예전 name 검색을 쓰지만, 칸만 있고 백필·인덱스가 덜 됐으면 검색에서 빠지는 매장이 생긴다).
-- 여러 번 실행해도 안전하다. 파일 전체를 한 번에 실행하지 않는다.

-- ═════════════════════════════════════════════
-- 1단계. 정규화 함수 + 칸 + 자동 갱신 트리거 (금방 끝남)
-- ═════════════════════════════════════════════
create extension if not exists pg_trgm;

-- 앱 lib/searchNormalize.ts normalizePlaceName 과 규칙·순서가 같아야 한다. 규칙을 바꾸면 맨 아래 '다시 백필' 도 실행
create or replace function public.normalize_place_name(p_name text)
returns text
language plpgsql
immutable
parallel safe
as $$
declare
  symbols constant text := '[][\s!"#$%&''()*+,./:;<=>?@\\^_`{|}~·•ㆍ・…‘’“”、。，．（）［］＆／～－–—®™©★☆♡♥-]+';
  n text := lower(p_name);
begin
  -- 법인 표시 → 띄어쓰기·기호 → 앞에 붙은 운영사 이름(뒤에 브랜드가 올 때만)
  n := regexp_replace(n, '㈜|㈕|\([주유]\)|주식회사|유한회사', '', 'g');
  n := regexp_replace(n, symbols, '', 'g');
  n := regexp_replace(n, '^(?:한국|비케이알|에이치에프앤비|제너시스|롯데지알에스|씨제이푸드빌|cj푸드빌|신세계푸드|빅바이트컴퍼니|파리크라상|엠즈씨드|비알코리아|비알|앤하우스)(?=맥도날드|파파존스|버거킹|비비큐|bbq|롯데리아|엔제리너스|크리스피크림|뚜레쥬르|뚜레주르|투썸|노브랜드버거|쉐이크쉑|파스쿠|파리바게|폴바셋|던킨|배스킨|베스킨|메가)', '');
  -- 같은 브랜드의 다른 표기 → 한 가지로
  n := regexp_replace(n, '(?:케이에프씨|kfc)+', 'kfc', 'g');
  n := regexp_replace(n, '(?:비에이치씨|bhc)+', 'bhc', 'g');
  n := regexp_replace(n, '(?:비비큐|bbq)+', 'bbq', 'g');
  n := regexp_replace(n, '메가(?:엠지씨|mgc)(?:커피)?', '메가커피', 'g');
  n := replace(n, '베스킨라빈스', '배스킨라빈스');
  n := replace(n, '써브웨이', '서브웨이');
  n := replace(n, '파리바게트', '파리바게뜨');
  n := replace(n, '뚜레주르', '뚜레쥬르');
  n := replace(n, '파스쿠치', '파스쿠찌');
  n := regexp_replace(n, '엔젤리너스|앤제리너스', '엔제리너스', 'g');
  n := regexp_replace(n, '던킨(?:도너츠|도넛츠)', '던킨도넛', 'g');
  n := regexp_replace(n, '본죽[앤엔]비빔밥', '본죽비빔밥', 'g');
  -- 이름이 "주식회사" 뿐인 경우처럼 다 지워지면 기호만 뺀 이름
  return coalesce(nullif(n, ''), regexp_replace(lower(p_name), symbols, '', 'g'));
end;
$$;

-- collate "C": 글자 코드 순서로 저장 → 일반 인덱스 하나로 '시작 일치' 검색과 정렬을 함께 처리
alter table public.places add column if not exists normalized_name text collate "C";

-- 매장 등록·이름 수정 때 자동 계산 (앱이 보낸 값은 무시)
create or replace function public.set_place_normalized_name()
returns trigger
language plpgsql
as $$
begin
  new.normalized_name := public.normalize_place_name(new.name);
  return new;
end;
$$;

drop trigger if exists places_set_normalized_name on public.places;
create trigger places_set_normalized_name
  before insert or update of name, normalized_name on public.places
  for each row execute function public.set_place_normalized_name();

-- PostgREST 가 새 칸을 바로 알아보도록
notify pgrst, 'reload schema';

-- ═════════════════════════════════════════════
-- 2단계. 기존 매장 채우기 — DB 안에서 5천 건씩 자동으로 (pg_cron)
--   SQL Editor 는 한 번의 실행이 길어지면 "Unable to reach the server" 로 연결이 끊긴다.
--   그래서 예약만 걸어 두고 DB 가 10초마다 조금씩 채운다. 브라우저를 닫아도 계속되고, 다 채우면 예약이 스스로 사라진다.
--   이미 채운 매장은 건너뛰므로 중간에 멈췄던 DB 에서도 그대로 실행하면 된다.
-- ═════════════════════════════════════════════

-- 2-1) 끊긴 예전 실행이 아직 돌고 있는지 확인. 줄이 나오면 사라질 때까지 기다렸다가 2-2 로
select pid, state, now() - query_start as running_for, left(query, 80) as query
  from pg_stat_activity
 where query ilike '%normalized_name%' and state <> 'idle' and pid <> pg_backend_pid();

-- 2-2) 예약 걸기 (여기부터 2-3 앞까지 한 번에 선택해서 한 번 실행)
set lock_timeout = '10s';
create extension if not exists pg_cron;

-- 아직 안 채운 매장만 담는 임시 인덱스 (매번 전체를 훑지 않게. 3단계에서 지운다)
create index if not exists places_normalized_todo_idx on public.places (created_at) where normalized_name is null;

create or replace function public.backfill_normalized_names(p_limit int default 5000)
returns int
language plpgsql
set enable_seqscan = off
as $$
declare
  n int;
begin
  -- 이름을 그대로 다시 저장 → 트리거(places_set_normalized_name)가 normalized_name 을 채운다 (정규화 계산 1번만)
  -- 지금 수정 중인 매장은 기다리지 않고 다음 차례로 미룬다 (skip locked)
  with batch as (
    select id from public.places where normalized_name is null limit p_limit for update skip locked
  )
  update public.places p set name = p.name from batch where p.id = batch.id;
  get diagnostics n = row_count;
  if not exists (select 1 from public.places where normalized_name is null) then
    perform cron.unschedule(jobid) from cron.job where jobname = 'places-normalized-backfill';
  end if;
  return n;
end;
$$;
-- 앱(API)에서 부를 수 없게
revoke all on function public.backfill_normalized_names(int) from public, anon, authenticated;

select cron.schedule('places-normalized-backfill', '10 seconds', 'select public.backfill_normalized_names(5000)');

-- 2-3) 진행 확인 (가끔 실행). remaining 이 0 이면 3단계로
select count(*) as remaining from public.places where normalized_name is null;

-- 2-4) 숫자가 줄지 않을 때만: 최근 실행 결과와 오류 메시지
select d.status, d.return_message, d.start_time, d.end_time - d.start_time as took
  from cron.job_run_details d
 where d.command like '%normalized%'
 order by d.start_time desc limit 10;

-- (참고) 멈추기:            select cron.unschedule('places-normalized-backfill');
-- (참고) pg_cron 을 못 쓰면: select public.backfill_normalized_names(5000);  ← remaining 이 0 이 될 때까지 반복

-- ═════════════════════════════════════════════
-- 3단계. 인덱스 — remaining 이 0 이 된 뒤 한 번. 이것도 DB 안에서 만든다
--   만드는 동안 조회는 되고 매장 등록·수정만 잠시 기다린다
-- ═════════════════════════════════════════════

-- 3-1) 예약 걸기
--   places_normalized_name_idx: 시작 일치 + 정렬 like '교촌%' — trigram 을 못 타는 2글자 브랜드도 빠르다
--   places_normalized_name_trgm_idx: 포함 일치 like '%강남역%' (3글자 이상)
select cron.schedule('places-normalized-index', '10 seconds', $job$
  set statement_timeout = '30min';
  create index if not exists places_normalized_name_idx on public.places (normalized_name);
  create index if not exists places_normalized_name_trgm_idx on public.places using gin (normalized_name gin_trgm_ops);
  drop index if exists public.places_normalized_todo_idx;
  drop function if exists public.backfill_normalized_names(int);
  analyze public.places;
  select cron.unschedule('places-normalized-index');
$job$);

-- 3-2) 완료 확인: 두 줄(places_normalized_name_idx, places_normalized_name_trgm_idx)만 나오면 끝
select indexname from pg_indexes where schemaname = 'public' and indexname like 'places_normalized%';

-- ═════════════════════════════════════════════
-- 4단계. '내 주변' 첫 검색 속도용 인덱스 — 3단계가 끝난 뒤 한 번 (이것도 DB 안에서 만든다)
--   이름 + 좌표를 한 인덱스에 묶어, 전국의 그 브랜드 매장을 다 읽지 않고 근처 것만 읽는다
--   시작 일치·정렬도 이 인덱스가 대신하므로 이름만 있던 places_normalized_name_idx 는 지운다
-- ═════════════════════════════════════════════

-- 4-1) 예약 걸기
select cron.schedule('places-normalized-geo-index', '10 seconds', $job$
  set statement_timeout = '30min';
  create index if not exists places_normalized_name_geo_idx on public.places (normalized_name, lat, lng);
  drop index if exists public.places_normalized_name_idx;
  analyze public.places;
  select cron.unschedule('places-normalized-geo-index');
$job$);

-- 4-2) 완료 확인: places_normalized_name_geo_idx, places_normalized_name_trgm_idx 두 줄이면 끝
select indexname from pg_indexes where schemaname = 'public' and indexname like 'places_normalized%';

-- ═════════════════════════════════════════════
-- (참고) 확인
--   select name, normalized_name from public.places where normalized_name like '메가커피%' order by normalized_name limit 20;
-- (참고) 나중에 규칙을 바꿨을 때: 1단계를 다시 실행한 뒤 바뀐 브랜드만 골라 다시 저장한다 (한 번에 5천 건 정도씩)
--   update public.places set name = name
--    where id in (select id from public.places where name like '%바뀐브랜드%'
--                 and normalized_name is distinct from public.normalize_place_name(name) limit 5000);
-- ═════════════════════════════════════════════
