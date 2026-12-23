-- 외부 지도(카카오맵 · 네이버 지도) 연결 캐시 · 별칭 · 유저 확인/수정 — Supabase SQL Editor 에서 한 번 실행.
-- 여러 번 실행해도 안전하다 (if not exists / create or replace / drop policy if exists).
--
-- place_external_links: 매장마다 한 줄.
--   - 서버가 자동으로 찾은 카카오 매장 id(+ 못 찾은 결과도 '없음'으로)를 저장해 같은 매장은 외부 API 를 다시 부르지 않는다
--   - 유저가 [맞아요]로 확인했거나 직접 고른 연결은 자동 매칭이 덮어쓰지 않는다 (kakao_verified_at · naver_verified_by_user)
--   - 네이버는 공식 API 없이도: 유저가 붙여 넣은 네이버 지도 링크 · 검색어를 최우선으로 쓴다
-- 쓰기는 두 RPC 로만:
--   record_place_external_auto  — 서버(service_role) 전용: 자동 매칭 결과 저장
--   set_place_external_link     — 로그인 유저: 맞아요 / 다른 매장으로 수정 / 연결 해제 (place_external_link_logs 에 기록)

-- 1) 연결 캐시
create table if not exists public.place_external_links (
  place_id uuid primary key references public.places(id) on delete cascade,
  -- 카카오맵
  kakao_place_id text,
  kakao_place_url text generated always as (
    case when kakao_place_id is null then null else 'https://place.map.kakao.com/' || kakao_place_id end
  ) stored,
  kakao_place_name text,
  kakao_confidence numeric(3, 2),
  kakao_matched_by text,
  kakao_verified_at timestamptz,
  kakao_verified_by uuid references public.users(id) on delete set null,
  -- 네이버 지도 (공식 API 없이도 동작: 유저가 확인한 링크·검색어)
  naver_query_override text,
  naver_place_url_override text,
  naver_verified_by_user boolean not null default false,
  naver_verified_by uuid references public.users(id) on delete set null,
  -- 공통
  alias_queries text[] not null default '{}',
  source_fingerprint text,
  last_error_code text,
  expires_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint place_external_links_kakao_id_check check (kakao_place_id is null or kakao_place_id ~ '^[0-9]{1,20}$'),
  constraint place_external_links_kakao_name_check check (kakao_place_name is null or char_length(kakao_place_name) between 1 and 100),
  constraint place_external_links_confidence_check check (kakao_confidence is null or kakao_confidence between 0 and 1),
  constraint place_external_links_matched_by_check check (kakao_matched_by is null or char_length(kakao_matched_by) <= 60),
  constraint place_external_links_naver_query_check check (naver_query_override is null or char_length(naver_query_override) between 1 and 60),
  constraint place_external_links_naver_url_check check (
    naver_place_url_override is null or (
      char_length(naver_place_url_override) <= 300
      and naver_place_url_override ~ '^https://(map\.naver\.com|m\.map\.naver\.com|naver\.me|m\.place\.naver\.com|pcmap\.place\.naver\.com|place\.map\.naver\.com)/'
    )
  ),
  constraint place_external_links_alias_check check (cardinality(alias_queries) <= 10),
  constraint place_external_links_error_check check (last_error_code is null or char_length(last_error_code) <= 40),
  constraint place_external_links_fingerprint_check check (source_fingerprint is null or char_length(source_fingerprint) <= 64)
);

-- 외래키 인덱스 규칙 (탈퇴 시 set null 이 전체를 훑지 않게)
create index if not exists place_external_links_kakao_verified_by_idx
  on public.place_external_links (kakao_verified_by) where kakao_verified_by is not null;
create index if not exists place_external_links_naver_verified_by_idx
  on public.place_external_links (naver_verified_by) where naver_verified_by is not null;

alter table public.place_external_links enable row level security;

-- 누구나 조회 (버튼 링크를 만들 때 비로그인도 읽는다). 추가·수정·삭제 정책 없음 → RPC · service_role 만 쓴다
drop policy if exists "누구나 외부 지도 연결 조회" on public.place_external_links;
create policy "누구나 외부 지도 연결 조회" on public.place_external_links for select using (true);

grant select on public.place_external_links to anon, authenticated;
grant all on public.place_external_links to service_role;

-- 2) 유저 확인·수정 기록 (운영자만 조회 — 잘못된 수정 되돌리기용)
create table if not exists public.place_external_link_logs (
  id uuid primary key default gen_random_uuid(),
  place_id uuid not null references public.places(id) on delete cascade,
  user_id uuid references public.users(id) on delete set null default auth.uid(),
  provider text not null check (provider in ('kakao', 'naver')),
  action text not null check (action in ('confirm', 'set', 'clear')),
  prev_value jsonb,
  new_value jsonb,
  created_at timestamptz not null default now()
);

create index if not exists place_external_link_logs_place_idx on public.place_external_link_logs (place_id, created_at desc);
create index if not exists place_external_link_logs_user_idx
  on public.place_external_link_logs (user_id) where user_id is not null;

alter table public.place_external_link_logs enable row level security;

drop policy if exists "운영자만 외부 지도 연결 기록 조회" on public.place_external_link_logs;
create policy "운영자만 외부 지도 연결 기록 조회" on public.place_external_link_logs
  for select using (public.is_supervisor());

grant select on public.place_external_link_logs to authenticated;
grant all on public.place_external_link_logs to service_role;

-- 3) 자동 매칭 저장 (서버 전용 — service_role 만 실행)
--  - 유저가 확인한 카카오 연결(kakao_verified_at)이 있으면 카카오 칸은 그대로 두고 기록 칸만 갱신
--  - p_alias_query: 매장을 찾게 해 준 검색어 → alias_queries 맨 앞에 (중복 없이 최대 10개)
--  - p_ttl_seconds: 다시 확인할 때까지 (찾음 30일 · 못 찾음 7일 · 오류 1시간 — 앱이 정한다)
create or replace function public.record_place_external_auto(
  p_place_id uuid,
  p_fingerprint text,
  p_kakao_place_id text,
  p_kakao_place_name text,
  p_kakao_confidence numeric,
  p_kakao_matched_by text,
  p_alias_query text,
  p_error_code text,
  p_ttl_seconds integer
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_alias text := nullif(btrim(left(p_alias_query, 60)), '');
  v_ttl integer := greatest(60, least(coalesce(p_ttl_seconds, 3600), 60 * 60 * 24 * 90));
begin
  if not exists (select 1 from public.places where id = p_place_id) then
    return;
  end if;

  insert into public.place_external_links as t (
    place_id, kakao_place_id, kakao_place_name, kakao_confidence, kakao_matched_by,
    alias_queries, source_fingerprint, last_error_code, expires_at, updated_at
  )
  values (
    p_place_id,
    nullif(p_kakao_place_id, ''),
    nullif(left(p_kakao_place_name, 100), ''),
    case when p_kakao_confidence is null then null else least(1, greatest(0, round(p_kakao_confidence, 2))) end,
    nullif(left(p_kakao_matched_by, 60), ''),
    case when v_alias is null then '{}'::text[] else array[v_alias] end,
    left(p_fingerprint, 64),
    nullif(left(p_error_code, 40), ''),
    now() + make_interval(secs => v_ttl),
    now()
  )
  on conflict (place_id) do update set
    kakao_place_id = case when t.kakao_verified_at is null then excluded.kakao_place_id else t.kakao_place_id end,
    kakao_place_name = case when t.kakao_verified_at is null then excluded.kakao_place_name else t.kakao_place_name end,
    kakao_confidence = case when t.kakao_verified_at is null then excluded.kakao_confidence else t.kakao_confidence end,
    kakao_matched_by = case when t.kakao_verified_at is null then excluded.kakao_matched_by else t.kakao_matched_by end,
    alias_queries = case
      when v_alias is null or v_alias = any (t.alias_queries) then t.alias_queries
      else (array_prepend(v_alias, t.alias_queries))[1:10]
    end,
    source_fingerprint = excluded.source_fingerprint,
    last_error_code = excluded.last_error_code,
    expires_at = excluded.expires_at,
    updated_at = now();
end;
$$;

revoke all on function public.record_place_external_auto(uuid, text, text, text, numeric, text, text, text, integer) from public;
revoke all on function public.record_place_external_auto(uuid, text, text, text, numeric, text, text, text, integer) from anon, authenticated;
grant execute on function public.record_place_external_auto(uuid, text, text, text, numeric, text, text, text, integer) to service_role;

-- 4) 유저 확인·수정 (로그인 유저)
--  p_provider 'kakao':
--    confirm — 지금 연결된 카카오 매장이 맞아요 (연결이 없으면 22023)
--    set     — 다른 매장으로 연결: p_kakao_place_id(숫자) + p_kakao_place_name(1~100자)
--    clear   — 연결 해제(검색으로 열기). 자동 매칭이 다시 채우지 않는다
--  p_provider 'naver':
--    set     — p_naver_url(네이버 지도 링크) 또는 p_naver_query(1~60자) 중 하나 이상
--    confirm — 지금 검색어(p_naver_query)로 열리는 결과가 맞아요
--    clear   — 저장한 링크·검색어 지우기
--  에러: 비로그인 42501 / 매장 없음 P0002 / 값 검사 실패 22023
create or replace function public.set_place_external_link(
  p_place_id uuid,
  p_provider text,
  p_action text,
  p_kakao_place_id text default null,
  p_kakao_place_name text default null,
  p_naver_url text default null,
  p_naver_query text default null
)
returns public.place_external_links
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_old public.place_external_links%rowtype;
  v_new public.place_external_links%rowtype;
  v_kakao_id text := nullif(btrim(p_kakao_place_id), '');
  v_kakao_name text := nullif(btrim(p_kakao_place_name), '');
  v_naver_url text := nullif(btrim(p_naver_url), '');
  v_naver_query text := nullif(regexp_replace(btrim(coalesce(p_naver_query, '')), '\s+', ' ', 'g'), '');
begin
  if v_uid is null then
    raise exception '로그인이 필요해요' using errcode = '42501';
  end if;
  if not exists (select 1 from public.places where id = p_place_id) then
    raise exception '매장을 찾을 수 없어요' using errcode = 'P0002';
  end if;
  if p_provider not in ('kakao', 'naver') or p_action not in ('confirm', 'set', 'clear') then
    raise exception '잘못된 요청이에요' using errcode = '22023';
  end if;

  insert into public.place_external_links (place_id) values (p_place_id) on conflict (place_id) do nothing;
  select * into v_old from public.place_external_links where place_id = p_place_id for update;

  if p_provider = 'kakao' then
    if p_action = 'confirm' then
      if v_old.kakao_place_id is null then
        raise exception '확인할 카카오맵 연결이 없어요' using errcode = '22023';
      end if;
      update public.place_external_links
         set kakao_verified_at = now(), kakao_verified_by = v_uid, updated_at = now()
       where place_id = p_place_id returning * into v_new;
    elsif p_action = 'set' then
      if v_kakao_id is null or v_kakao_id !~ '^[0-9]{1,20}$' then
        raise exception '카카오맵 매장 번호가 올바르지 않아요' using errcode = '22023';
      end if;
      if v_kakao_name is null or char_length(v_kakao_name) > 100 then
        raise exception '매장 이름을 확인해 주세요' using errcode = '22023';
      end if;
      update public.place_external_links
         set kakao_place_id = v_kakao_id, kakao_place_name = v_kakao_name, kakao_confidence = 1,
             kakao_matched_by = 'user', kakao_verified_at = now(), kakao_verified_by = v_uid,
             last_error_code = null, updated_at = now()
       where place_id = p_place_id returning * into v_new;
    else
      update public.place_external_links
         set kakao_place_id = null, kakao_place_name = null, kakao_confidence = null,
             kakao_matched_by = 'user-cleared', kakao_verified_at = now(), kakao_verified_by = v_uid, updated_at = now()
       where place_id = p_place_id returning * into v_new;
    end if;
  else
    if p_action = 'set' then
      if v_naver_url is null and v_naver_query is null then
        raise exception '네이버 지도 링크나 검색어를 입력해 주세요' using errcode = '22023';
      end if;
      if v_naver_url is not null and (
        char_length(v_naver_url) > 300
        or v_naver_url !~ '^https://(map\.naver\.com|m\.map\.naver\.com|naver\.me|m\.place\.naver\.com|pcmap\.place\.naver\.com|place\.map\.naver\.com)/'
      ) then
        raise exception '네이버 지도 링크만 붙여 넣을 수 있어요' using errcode = '22023';
      end if;
      if v_naver_query is not null and char_length(v_naver_query) > 60 then
        raise exception '검색어는 60자 이하로 입력해 주세요' using errcode = '22023';
      end if;
      update public.place_external_links
         set naver_place_url_override = v_naver_url, naver_query_override = v_naver_query,
             naver_verified_by_user = true, naver_verified_by = v_uid, updated_at = now()
       where place_id = p_place_id returning * into v_new;
    elsif p_action = 'confirm' then
      v_naver_query := coalesce(v_naver_query, v_old.naver_query_override);
      if v_naver_query is null and v_old.naver_place_url_override is null then
        raise exception '확인할 네이버 지도 검색어가 없어요' using errcode = '22023';
      end if;
      if v_naver_query is not null and char_length(v_naver_query) > 60 then
        raise exception '검색어는 60자 이하로 입력해 주세요' using errcode = '22023';
      end if;
      update public.place_external_links
         set naver_query_override = v_naver_query, naver_verified_by_user = true, naver_verified_by = v_uid, updated_at = now()
       where place_id = p_place_id returning * into v_new;
    else
      update public.place_external_links
         set naver_place_url_override = null, naver_query_override = null,
             naver_verified_by_user = false, naver_verified_by = null, updated_at = now()
       where place_id = p_place_id returning * into v_new;
    end if;
  end if;

  insert into public.place_external_link_logs (place_id, user_id, provider, action, prev_value, new_value)
  values (
    p_place_id, v_uid, p_provider, p_action,
    case when p_provider = 'kakao'
      then jsonb_build_object('kakao_place_id', v_old.kakao_place_id, 'kakao_place_name', v_old.kakao_place_name, 'kakao_verified_at', v_old.kakao_verified_at)
      else jsonb_build_object('naver_place_url_override', v_old.naver_place_url_override, 'naver_query_override', v_old.naver_query_override, 'naver_verified_by_user', v_old.naver_verified_by_user)
    end,
    case when p_provider = 'kakao'
      then jsonb_build_object('kakao_place_id', v_new.kakao_place_id, 'kakao_place_name', v_new.kakao_place_name, 'kakao_verified_at', v_new.kakao_verified_at)
      else jsonb_build_object('naver_place_url_override', v_new.naver_place_url_override, 'naver_query_override', v_new.naver_query_override, 'naver_verified_by_user', v_new.naver_verified_by_user)
    end
  );

  return v_new;
end;
$$;

revoke all on function public.set_place_external_link(uuid, text, text, text, text, text, text) from public;
revoke all on function public.set_place_external_link(uuid, text, text, text, text, text, text) from anon;
grant execute on function public.set_place_external_link(uuid, text, text, text, text, text, text) to authenticated, service_role;

-- 5) 점검 (실행 후 확인용)
-- select place_id, kakao_place_name, kakao_matched_by, kakao_verified_at, naver_query_override, alias_queries, expires_at
--   from public.place_external_links order by updated_at desc limit 20;
-- 잘못된 유저 수정 되돌리기: place_external_link_logs 의 prev_value 를 보고 set_place_external_link 또는 SQL 로 복구
