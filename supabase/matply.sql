-- 맛플리 v1 — Supabase SQL Editor 에서 한 번 실행 (여러 번 실행해도 안전)
-- 먼저 supervisor_reports.sql · notifications.sql · review_multi.sql · users_privacy.sql · input_guards.sql 이 실행돼 있어야 한다.
--
--  · matplies / matply_places: 맛플리와 담긴 가게. 읽기·쓰기 모두 아래 RPC 로만 (테이블 직접 접근 권한 없음)
--    → '링크만' 맛플리가 목록 조회로 새지 않고, 3~50곳 · 협찬 필수 선택 · 본인 사진 규칙을 앱에서 우회할 수 없다
--  · 별점은 저장하지 않는다. 볼 때마다 만든 사람의 '가장 최근 리뷰'(visited_at → created_at) 별점을 붙인다
--  · matply_exports: 이미지로 뽑은 가게와 그때의 별점을 snapshot 에 그대로 보관 (수정 불가)
--  · 팔로우는 기존 follows, 신고는 기존 reports 를 쓴다 (target_type 에 'matply' · 'matply_comment' 추가)

begin;

-- ─────────────────────────────────────────────
-- 1. 테이블
-- ─────────────────────────────────────────────
create table if not exists public.matplies (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users(id) on delete cascade,
  title text not null default '' check (char_length(title) <= 18),
  description text check (description is null or char_length(description) <= 200),
  visibility text not null default 'private' check (visibility in ('public', 'link', 'private')),
  status text not null default 'draft' check (status in ('draft', 'published')),
  is_sponsored boolean not null default false,   -- 한 곳이라도 협찬이면 true. 올린 뒤에는 false 로 돌아가지 않는다
  is_team_pick boolean not null default false,   -- 스푼마크 팀 추천 (운영자만)
  published_at timestamp with time zone,
  created_at timestamp with time zone not null default now(),
  updated_at timestamp with time zone not null default now()
);
create index if not exists matplies_user_idx on public.matplies (user_id, updated_at desc);
create index if not exists matplies_public_idx on public.matplies (published_at desc)
  where status = 'published' and visibility = 'public';

create table if not exists public.matply_places (
  matply_id uuid not null references public.matplies(id) on delete cascade,
  place_id uuid not null references public.places(id) on delete cascade,
  position integer not null check (position >= 1),
  memo text check (memo is null or char_length(memo) <= 40),
  photo_url text,                 -- 직접 고른 대표 사진 (비우면 만든 사람의 최근 리뷰 사진)
  is_sponsored boolean,           -- null = 아직 고르지 않음 (올리기 전에는 반드시 골라야 한다)
  created_at timestamp with time zone not null default now(),
  primary key (matply_id, place_id)
);
create index if not exists matply_places_place_idx on public.matply_places (place_id);

create table if not exists public.matply_likes (
  user_id uuid not null default auth.uid() references public.users(id) on delete cascade,
  matply_id uuid not null references public.matplies(id) on delete cascade,
  created_at timestamp with time zone not null default now(),
  primary key (user_id, matply_id)
);
create index if not exists matply_likes_matply_idx on public.matply_likes (matply_id);

-- 통째로 담기 기록 (가게 자체는 bookmarks 에 들어간다)
create table if not exists public.matply_saves (
  user_id uuid not null default auth.uid() references public.users(id) on delete cascade,
  matply_id uuid not null references public.matplies(id) on delete cascade,
  created_at timestamp with time zone not null default now(),
  primary key (user_id, matply_id)
);
create index if not exists matply_saves_matply_idx on public.matply_saves (matply_id);

create table if not exists public.matply_comments (
  id uuid primary key default gen_random_uuid(),
  matply_id uuid not null references public.matplies(id) on delete cascade,
  user_id uuid not null default auth.uid() references public.users(id) on delete cascade,
  body text not null check (char_length(btrim(body)) between 1 and 300),
  created_at timestamp with time zone not null default now()
);
create index if not exists matply_comments_matply_idx on public.matply_comments (matply_id, created_at);
create index if not exists matply_comments_user_idx on public.matply_comments (user_id);

-- 숨기기: 내 둘러보기 목록에서만 안 보인다
create table if not exists public.matply_hides (
  user_id uuid not null default auth.uid() references public.users(id) on delete cascade,
  matply_id uuid not null references public.matplies(id) on delete cascade,
  created_at timestamp with time zone not null default now(),
  primary key (user_id, matply_id)
);
create index if not exists matply_hides_matply_idx on public.matply_hides (matply_id);

-- 상세 열림 · 링크로 열림 · 길찾기. 같은 사람은 하루에 한 번만 센다 (viewer 는 되돌릴 수 없는 해시)
create table if not exists public.matply_events (
  id bigint generated always as identity primary key,
  matply_id uuid not null references public.matplies(id) on delete cascade,
  place_id uuid references public.places(id) on delete cascade,
  kind text not null check (kind in ('open', 'link_open', 'directions')),
  viewer text not null,
  day date not null default ((now() at time zone 'Asia/Seoul')::date)
);
create unique index if not exists matply_events_once_idx
  on public.matply_events (matply_id, kind, coalesce(place_id, '00000000-0000-0000-0000-000000000000'::uuid), viewer, day);
create index if not exists matply_events_place_idx on public.matply_events (place_id) where place_id is not null;

create table if not exists public.matply_exports (
  id uuid primary key default gen_random_uuid(),
  matply_id uuid not null references public.matplies(id) on delete cascade,
  user_id uuid not null references public.users(id) on delete cascade,
  kind text not null check (kind in ('feed', 'story', 'sticker')),
  place_ids uuid[] not null check (cardinality(place_ids) between 1 and 5),
  snapshot jsonb not null,        -- 뽑을 당시의 제목·별점·메뉴·메모·사진·협찬 (이후 별점이 바뀌어도 그대로)
  created_at timestamp with time zone not null default now()
);
create index if not exists matply_exports_matply_idx on public.matply_exports (matply_id, created_at desc);
create index if not exists matply_exports_user_idx on public.matply_exports (user_id);

-- ─────────────────────────────────────────────
-- 2. 볼 수 있는지 판정
-- ─────────────────────────────────────────────
create or replace function public.can_view_matply(p_id uuid)
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (
    select 1 from matplies m
     where m.id = p_id
       and (m.user_id = auth.uid()
            or (m.status = 'published' and (m.visibility in ('public', 'link') or public.is_supervisor())))
  );
$$;
create or replace function public.owns_matply(p_id uuid)
returns boolean
language sql stable security definer set search_path = public
as $$ select exists (select 1 from matplies where id = p_id and user_id = auth.uid()); $$;

-- ─────────────────────────────────────────────
-- 3. RLS · 권한
-- ─────────────────────────────────────────────
alter table public.matplies enable row level security;
alter table public.matply_places enable row level security;
alter table public.matply_likes enable row level security;
alter table public.matply_saves enable row level security;
alter table public.matply_comments enable row level security;
alter table public.matply_hides enable row level security;
alter table public.matply_events enable row level security;
alter table public.matply_exports enable row level security;

revoke all on public.matplies, public.matply_places, public.matply_likes, public.matply_saves, public.matply_comments,
  public.matply_hides, public.matply_events, public.matply_exports from anon, authenticated;
grant all on public.matplies, public.matply_places, public.matply_likes, public.matply_saves, public.matply_comments,
  public.matply_hides, public.matply_events, public.matply_exports to service_role;

-- 좋아요: 본인 것만 보고 바꾼다 (개수는 RPC). 내 맛플리에는 불가
drop policy if exists "본인 맛플리 좋아요 조회" on public.matply_likes;
drop policy if exists "본인 맛플리 좋아요 추가" on public.matply_likes;
drop policy if exists "본인 맛플리 좋아요 취소" on public.matply_likes;
create policy "본인 맛플리 좋아요 조회" on public.matply_likes for select using (auth.uid() = user_id);
create policy "본인 맛플리 좋아요 추가" on public.matply_likes for insert
  with check (auth.uid() = user_id and public.can_view_matply(matply_id) and not public.owns_matply(matply_id));
create policy "본인 맛플리 좋아요 취소" on public.matply_likes for delete using (auth.uid() = user_id);
grant select, delete on public.matply_likes to authenticated;
grant insert (user_id, matply_id) on public.matply_likes to authenticated;

-- 담은 기록: 추가는 save_all_matply_places RPC 만
drop policy if exists "본인 담은 맛플리 조회" on public.matply_saves;
drop policy if exists "본인 담은 맛플리 빼기" on public.matply_saves;
create policy "본인 담은 맛플리 조회" on public.matply_saves for select using (auth.uid() = user_id);
create policy "본인 담은 맛플리 빼기" on public.matply_saves for delete using (auth.uid() = user_id);
grant select, delete on public.matply_saves to authenticated;

-- 댓글: 목록은 RPC. 삭제는 쓴 사람 · 맛플리 주인 · 운영자
drop policy if exists "댓글 조회" on public.matply_comments;
drop policy if exists "본인 이름으로 댓글 작성" on public.matply_comments;
drop policy if exists "댓글 삭제" on public.matply_comments;
create policy "댓글 조회" on public.matply_comments for select
  using (auth.uid() = user_id or public.owns_matply(matply_id) or public.is_supervisor());
create policy "본인 이름으로 댓글 작성" on public.matply_comments for insert
  with check (auth.uid() = user_id and public.can_view_matply(matply_id));
create policy "댓글 삭제" on public.matply_comments for delete
  using (auth.uid() = user_id or public.owns_matply(matply_id) or public.is_supervisor());
grant select, delete on public.matply_comments to authenticated;
grant insert (user_id, matply_id, body) on public.matply_comments to authenticated;

drop policy if exists "본인 숨김 조회" on public.matply_hides;
drop policy if exists "본인 숨김 추가" on public.matply_hides;
drop policy if exists "본인 숨김 해제" on public.matply_hides;
create policy "본인 숨김 조회" on public.matply_hides for select using (auth.uid() = user_id);
create policy "본인 숨김 추가" on public.matply_hides for insert
  with check (auth.uid() = user_id and public.can_view_matply(matply_id));
create policy "본인 숨김 해제" on public.matply_hides for delete using (auth.uid() = user_id);
grant select, delete on public.matply_hides to authenticated;
grant insert (user_id, matply_id) on public.matply_hides to authenticated;

-- 내보내기 기록: 본인만 조회, 추가는 RPC 만, 수정·삭제 없음
drop policy if exists "본인 내보내기 기록 조회" on public.matply_exports;
create policy "본인 내보내기 기록 조회" on public.matply_exports for select using (auth.uid() = user_id);
grant select on public.matply_exports to authenticated;

-- ─────────────────────────────────────────────
-- 4. 담긴 가게 + 만든 사람의 최신 별점 (내부용 — 앱에서 직접 호출 불가)
-- ─────────────────────────────────────────────
create or replace function public.matply_place_rows(p_matply uuid)
returns table (
  place_id uuid, "position" integer, name text, category text, road_address text, address text,
  lat double precision, lng double precision, memo text, photo_url text, custom_photo_url text,
  is_sponsored boolean, rating numeric, menu text
)
language sql stable security definer set search_path = public
as $$
  select p.id, mp.position, p.name, p.category, p.road_address, p.address, p.lat, p.lng,
         mp.memo, coalesce(mp.photo_url, ph.photo_url), mp.photo_url, mp.is_sponsored, r.rating, r.recommended_menu
    from matply_places mp
    join matplies m on m.id = mp.matply_id
    join places p on p.id = mp.place_id
    left join lateral (
      select rv.rating, rv.recommended_menu from reviews rv
       where rv.user_id = m.user_id and rv.place_id = mp.place_id
       order by rv.visited_at desc, rv.created_at desc limit 1
    ) r on true
    left join lateral (
      select rv.photo_url from reviews rv
       where rv.user_id = m.user_id and rv.place_id = mp.place_id and rv.photo_url is not null
         and rv.photo_tag is distinct from '메뉴판'
       order by rv.visited_at desc, rv.created_at desc limit 1
    ) ph on true
   where mp.matply_id = p_matply
   order by mp.position;
$$;

-- ─────────────────────────────────────────────
-- 5. 만들기 · 고치기 · 지우기
--    p_places: [{ place_id, memo, photo_url, is_sponsored }] — 배열 순서가 곧 순서
--    한 번 올린 맛플리는 임시저장으로 돌아가지 않는다 (p_publish = false 여도 올린 상태의 규칙으로 검사)
-- ─────────────────────────────────────────────
create or replace function public.save_matply(
  p_id uuid, p_title text, p_description text, p_visibility text, p_publish boolean, p_places jsonb
)
returns uuid
language plpgsql security definer set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_old matplies%rowtype;
  v_id uuid := p_id;
  v_publish boolean := coalesce(p_publish, false);
  v_title text := btrim(regexp_replace(coalesce(p_title, ''), '\s+', ' ', 'g'));
  v_desc text := nullif(btrim(coalesce(p_description, '')), '');
  v_count integer;
  v_sponsored boolean;
begin
  if v_uid is null then raise exception '로그인이 필요해요' using errcode = '42501'; end if;
  if p_id is not null then
    select * into v_old from matplies where id = p_id and user_id = v_uid for update;
    if not found then raise exception '맛플리를 찾을 수 없어요' using errcode = 'P0002'; end if;
    v_publish := v_publish or v_old.status = 'published';
  end if;
  if p_visibility is null or p_visibility not in ('public', 'link', 'private') then
    raise exception '공개 범위를 골라 주세요' using errcode = '22023';
  end if;
  if char_length(v_title) > 18 then raise exception '제목은 18자까지 쓸 수 있어요' using errcode = '22023'; end if;
  if char_length(v_desc) > 200 then raise exception '소개는 200자까지 쓸 수 있어요' using errcode = '22023'; end if;
  if p_places is null or jsonb_typeof(p_places) <> 'array' then
    raise exception '가게 목록이 올바르지 않아요' using errcode = '22023';
  end if;
  v_count := jsonb_array_length(p_places);
  if v_count > 50 then raise exception '가게는 50곳까지 담을 수 있어요' using errcode = '22023'; end if;
  if (select count(distinct x->>'place_id') from jsonb_array_elements(p_places) x) <> v_count then
    raise exception '같은 가게가 두 번 담겨 있어요' using errcode = '22023';
  end if;
  if exists (select 1 from jsonb_array_elements(p_places) x where char_length(btrim(x->>'memo')) > 40) then
    raise exception '한 줄 메모는 40자까지 쓸 수 있어요' using errcode = '22023';
  end if;
  -- 대표 사진은 우리 저장소의 '내 폴더' 사진만
  if exists (
    select 1 from jsonb_array_elements(p_places) x
     where nullif(x->>'photo_url', '') is not null
       and not (public.is_own_photo_url(x->>'photo_url')
                and strpos(x->>'photo_url', '/review-photos/' || v_uid::text || '/') > 0)
  ) then
    raise exception '내가 올린 사진만 쓸 수 있어요.' using errcode = 'SM006';
  end if;
  if v_publish then
    if v_title = '' then raise exception '제목을 써 주세요' using errcode = '22023'; end if;
    if v_count < 3 then raise exception '가게를 3곳 이상 담아 주세요' using errcode = '22023'; end if;
    if exists (select 1 from jsonb_array_elements(p_places) x where jsonb_typeof(x->'is_sponsored') is distinct from 'boolean') then
      raise exception '가게마다 협찬 여부를 골라 주세요' using errcode = 'SM008';
    end if;
  end if;
  select coalesce(bool_or((x->>'is_sponsored')::boolean), false) into v_sponsored from jsonb_array_elements(p_places) x;
  -- 올린 뒤에는 협찬 표시를 끌 수 없다 (가게를 빼거나 답을 바꿔도 유지)
  if v_old.status = 'published' and v_old.is_sponsored then v_sponsored := true; end if;

  if v_id is null then
    if (select count(*) from matplies where user_id = v_uid) >= 300 then
      raise exception '맛플리는 300개까지 만들 수 있어요' using errcode = '22023';
    end if;
    insert into matplies (user_id, title, description, visibility, status, is_sponsored, published_at)
    values (v_uid, v_title, v_desc, p_visibility, case when v_publish then 'published' else 'draft' end, v_sponsored,
            case when v_publish then now() end)
    returning id into v_id;
  else
    update matplies
       set title = v_title, description = v_desc, visibility = p_visibility, is_sponsored = v_sponsored,
           status = case when v_publish then 'published' else 'draft' end,
           published_at = case when v_publish then coalesce(published_at, now()) end,
           updated_at = now()
     where id = v_id;
    delete from matply_places where matply_id = v_id;
  end if;

  insert into matply_places (matply_id, place_id, position, memo, photo_url, is_sponsored)
  select v_id, (x->>'place_id')::uuid, ord::integer, nullif(btrim(x->>'memo'), ''), nullif(x->>'photo_url', ''),
         (x->>'is_sponsored')::boolean
    from jsonb_array_elements(p_places) with ordinality as t(x, ord);
  return v_id;
end;
$$;

-- 지우기: 만든 사람 또는 운영자(신고 처리)
create or replace function public.delete_matply(p_id uuid)
returns void
language plpgsql security definer set search_path = public
as $$
begin
  delete from matplies where id = p_id and (user_id = auth.uid() or public.is_supervisor());
  if not found then raise exception '맛플리를 찾을 수 없어요' using errcode = 'P0002'; end if;
end;
$$;

-- 가게 상세 [맛플리에 담기]: 내 맛플리 여러 개에 한 번에. 이미 담긴 곳·50곳이 찬 곳은 건너뛰고, 담은 개수를 돌려준다
create or replace function public.add_place_to_matplies(p_place_id uuid, p_matply_ids uuid[], p_is_sponsored boolean)
returns integer
language plpgsql security definer set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_id uuid;
  v_added integer := 0;
begin
  if v_uid is null then raise exception '로그인이 필요해요' using errcode = '42501'; end if;
  if p_is_sponsored is null then raise exception '협찬 여부를 골라 주세요' using errcode = 'SM008'; end if;
  for v_id in
    select id from matplies where user_id = v_uid and id = any (p_matply_ids) order by id for update
  loop
    if (select count(*) from matply_places where matply_id = v_id) >= 50 then continue; end if;
    insert into matply_places (matply_id, place_id, position, is_sponsored)
    select v_id, p_place_id, coalesce(max(position), 0) + 1, p_is_sponsored from matply_places where matply_id = v_id
    on conflict do nothing;
    if found then
      v_added := v_added + 1;
      update matplies set is_sponsored = is_sponsored or p_is_sponsored, updated_at = now() where id = v_id;
    end if;
  end loop;
  return v_added;
end;
$$;

-- ─────────────────────────────────────────────
-- 6. 읽기: 상세 · 목록 · 댓글
-- ─────────────────────────────────────────────
-- 볼 수 없거나 없는 맛플리면 null (둘을 구분해 알려 주지 않는다)
create or replace function public.get_matply(p_id uuid)
returns jsonb
language sql stable security definer set search_path = public
as $$
  select jsonb_build_object(
    'id', m.id, 'title', m.title, 'description', m.description, 'visibility', m.visibility, 'status', m.status,
    'is_sponsored', m.is_sponsored, 'is_team_pick', m.is_team_pick, 'published_at', m.published_at,
    'is_mine', coalesce(m.user_id = auth.uid(), false),
    'author', jsonb_build_object('id', u.id, 'nickname', u.nickname, 'avatar_url', u.avatar_url),
    'following', exists (select 1 from follows f where f.follower_id = auth.uid() and f.following_id = m.user_id),
    'like_count', (select count(*) from matply_likes l where l.matply_id = m.id),
    'liked', exists (select 1 from matply_likes l where l.matply_id = m.id and l.user_id = auth.uid()),
    'save_count', (select count(*) from matply_saves s where s.matply_id = m.id),
    'saved', exists (select 1 from matply_saves s where s.matply_id = m.id and s.user_id = auth.uid()),
    'hidden', exists (select 1 from matply_hides h where h.matply_id = m.id and h.user_id = auth.uid()),
    'comment_count', (select count(*) from matply_comments c where c.matply_id = m.id),
    'places', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', r.place_id, 'name', r.name, 'category', r.category, 'road_address', r.road_address, 'address', r.address,
        'lat', r.lat, 'lng', r.lng, 'memo', r.memo, 'photo_url', r.photo_url,
        'custom_photo_url', case when m.user_id = auth.uid() then r.custom_photo_url end,
        'is_sponsored', r.is_sponsored, 'rating', r.rating, 'menu', r.menu,
        'my_rating', (select rv.rating from reviews rv where rv.user_id = auth.uid() and rv.place_id = r.place_id
                       order by rv.visited_at desc, rv.created_at desc limit 1),
        'bookmarked', exists (select 1 from bookmarks b where b.user_id = auth.uid() and b.place_id = r.place_id)
      ) order by r.position) from public.matply_place_rows(m.id) r), '[]'::jsonb)
  )
  from matplies m join users u on u.id = m.user_id
  where m.id = p_id and public.can_view_matply(p_id);
$$;

-- p_scope: popular(동네 필터, 담은 수 순) / following / team / mine / draft / saved
-- 동네 필터: 담긴 가게의 절반 이상이 반경 안에 있는 맛플리
create or replace function public.list_matplies(
  p_scope text, p_lat double precision default null, p_lng double precision default null, p_km double precision default null,
  p_limit integer default 20, p_offset integer default 0
)
returns jsonb
language plpgsql stable security definer set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_result jsonb;
begin
  if p_scope is null or p_scope not in ('popular', 'following', 'team', 'mine', 'draft', 'saved') then
    raise exception '알 수 없는 목록이에요' using errcode = '22023';
  end if;
  if v_uid is null and p_scope not in ('popular', 'team') then return '[]'::jsonb; end if;

  with picked as (
    select m.*,
           (select count(*) from matply_saves s where s.matply_id = m.id) as save_count,
           (m.description is not null and exists (select 1 from matply_places mp where mp.matply_id = m.id and mp.memo is not null)) as has_story,
           (select s.created_at from matply_saves s where s.matply_id = m.id and s.user_id = v_uid) as saved_at
      from matplies m
     where case p_scope
             when 'mine' then m.user_id = v_uid and m.status = 'published'
             when 'draft' then m.user_id = v_uid and m.status = 'draft'
             when 'saved' then m.status = 'published' and m.visibility in ('public', 'link')
               and exists (select 1 from matply_saves s where s.matply_id = m.id and s.user_id = v_uid)
             else m.status = 'published' and m.visibility = 'public'
               and not exists (select 1 from matply_hides h where h.matply_id = m.id and h.user_id = v_uid)
               and (p_scope <> 'team' or m.is_team_pick)
               and (p_scope <> 'following' or exists (
                 select 1 from follows f where f.follower_id = v_uid and f.following_id = m.user_id))
           end
       and (p_scope <> 'popular' or p_lat is null or p_lng is null or p_km is null or (
         select count(*) filter (where 6371 * acos(least(1, greatest(-1,
                  sin(radians(p_lat)) * sin(radians(p.lat))
                  + cos(radians(p_lat)) * cos(radians(p.lat)) * cos(radians(p.lng - p_lng))))) <= p_km) * 2 >= count(*)
                and count(*) > 0
           from matply_places mp join places p on p.id = mp.place_id where mp.matply_id = m.id))
  ), page as (
    select * , row_number() over (order by
        case when p_scope = 'popular' then save_count end desc nulls last,
        case when p_scope = 'popular' then has_story end desc nulls last,
        case p_scope when 'saved' then saved_at when 'draft' then updated_at else published_at end desc nulls last, id) as rn
      from picked
     order by rn
     limit least(greatest(coalesce(p_limit, 20), 1), 50) offset greatest(coalesce(p_offset, 0), 0)
  )
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', m.id, 'title', m.title, 'description', m.description, 'visibility', m.visibility, 'status', m.status,
      'is_sponsored', m.is_sponsored, 'updated_at', m.updated_at,
      'author', jsonb_build_object('id', u.id, 'nickname', u.nickname, 'avatar_url', u.avatar_url),
      'save_count', m.save_count,
      'like_count', (select count(*) from matply_likes l where l.matply_id = m.id),
      'place_count', pl.n, 'covers', pl.covers, 'names', pl.names, 'place_ids', case when p_scope in ('mine', 'draft') then pl.ids end,
      -- 만든 사람에게만: 길찾기 수 · 1위 가게 · 이미지를 뽑아 본 적 있는지
      'direction_count', case when p_scope = 'mine' then
        (select count(*) from matply_events e where e.matply_id = m.id and e.kind = 'directions') end,
      'top_place', case when p_scope = 'mine' then (
        select jsonb_build_object('id', p.id, 'name', p.name, 'count', count(*))
          from matply_events e join matply_places mp on mp.matply_id = e.matply_id and mp.place_id = e.place_id
          join places p on p.id = e.place_id
         where e.matply_id = m.id and e.kind = 'directions'
         group by p.id, p.name order by count(*) desc, min(mp.position) limit 1) end,
      'exported', case when p_scope = 'mine' then
        exists (select 1 from matply_exports x where x.user_id = v_uid) end
    ) order by m.rn), '[]'::jsonb)
    into v_result
    from page m
    join users u on u.id = m.user_id
    cross join lateral (
      select count(*) as n,
             coalesce((jsonb_agg(r.photo_url order by r.position) filter (where r.photo_url is not null)), '[]'::jsonb) as covers,
             coalesce(jsonb_agg(coalesce(r.menu, r.name) order by r.position), '[]'::jsonb) as names,
             coalesce(jsonb_agg(r.place_id order by r.position), '[]'::jsonb) as ids
        from public.matply_place_rows(m.id) r
    ) pl;
  return v_result;
end;
$$;

create or replace function public.list_matply_comments(p_matply uuid, p_limit integer default 100)
returns table (id uuid, body text, created_at timestamp with time zone, user_id uuid, nickname text, avatar_url text)
language sql stable security definer set search_path = public
as $$
  select c.id, c.body, c.created_at, c.user_id, u.nickname, u.avatar_url
    from matply_comments c join users u on u.id = c.user_id
   where c.matply_id = p_matply and public.can_view_matply(p_matply)
   order by c.created_at desc
   limit least(greatest(coalesce(p_limit, 100), 1), 200);
$$;

-- ─────────────────────────────────────────────
-- 7. 통째로 담기 · 행동 집계 · 팀 추천
-- ─────────────────────────────────────────────
-- 모든 가게를 내 북마크에 넣고 담은 기록을 남긴다. 새로 들어간 가게 수를 돌려준다
create or replace function public.save_all_matply_places(p_matply uuid)
returns integer
language plpgsql security definer set search_path = public
as $$
declare
  v_added integer;
begin
  if auth.uid() is null then raise exception '로그인이 필요해요' using errcode = '42501'; end if;
  if not public.can_view_matply(p_matply) then raise exception '맛플리를 찾을 수 없어요' using errcode = 'P0002'; end if;
  insert into bookmarks (user_id, place_id)
  select auth.uid(), mp.place_id from matply_places mp where mp.matply_id = p_matply
  on conflict do nothing;
  get diagnostics v_added = row_count;
  if not public.owns_matply(p_matply) then
    insert into matply_saves (user_id, matply_id) values (auth.uid(), p_matply) on conflict do nothing;
  end if;
  return v_added;
end;
$$;

-- 만든 사람 본인의 행동은 세지 않는다. 비로그인은 앱이 만든 기기 표시(p_viewer)로 하루 한 번만
create or replace function public.log_matply_event(p_matply uuid, p_kind text, p_place uuid default null, p_viewer text default null)
returns void
language plpgsql security definer set search_path = public
as $$
declare
  v_viewer text := coalesce(auth.uid()::text, left(nullif(btrim(p_viewer), ''), 64));
begin
  if v_viewer is null or p_kind is null or p_kind not in ('open', 'link_open', 'directions')
     or (p_kind = 'directions') <> (p_place is not null) then return; end if;
  if not public.can_view_matply(p_matply) or public.owns_matply(p_matply) then return; end if;
  if p_place is not null and not exists (select 1 from matply_places where matply_id = p_matply and place_id = p_place) then return; end if;
  insert into matply_events (matply_id, place_id, kind, viewer)
  values (p_matply, p_place, p_kind, md5(p_matply::text || v_viewer))
  on conflict do nothing;
end;
$$;

create or replace function public.set_matply_team_pick(p_id uuid, p_on boolean)
returns void
language plpgsql security definer set search_path = public
as $$
begin
  if auth.uid() is null or not public.is_supervisor() then
    raise exception '운영자만 바꿀 수 있어요.' using errcode = '42501';
  end if;
  update matplies set is_team_pick = coalesce(p_on, false) where id = p_id and status = 'published' and visibility = 'public';
  if not found then raise exception '전체 공개 맛플리만 추천할 수 있어요' using errcode = 'P0002'; end if;
end;
$$;

-- ─────────────────────────────────────────────
-- 8. 이미지 내보내기: 지금 별점을 snapshot 으로 고정
--    피드·스토리 3~5곳, 스티커 1~5곳. p_place_ids 순서대로. 같은 내용이면 앞서 만든 기록을 다시 쓴다
-- ─────────────────────────────────────────────
create or replace function public.create_matply_export(p_matply uuid, p_kind text, p_place_ids uuid[])
returns uuid
language plpgsql security definer set search_path = public
as $$
declare
  v_m matplies%rowtype;
  v_n integer := coalesce(cardinality(p_place_ids), 0);
  v_places jsonb;
  v_snapshot jsonb;
  v_id uuid;
begin
  if auth.uid() is null then raise exception '로그인이 필요해요' using errcode = '42501'; end if;
  select * into v_m from matplies where id = p_matply and user_id = auth.uid() and status = 'published';
  if not found then raise exception '내가 올린 맛플리만 이미지로 만들 수 있어요' using errcode = 'P0002'; end if;
  if p_kind is null or p_kind not in ('feed', 'story', 'sticker') then
    raise exception '알 수 없는 이미지 종류예요' using errcode = '22023';
  end if;
  if v_n > 5 or v_n < (case when p_kind = 'sticker' then 1 else 3 end) then
    raise exception '%', (case when p_kind = 'sticker' then '가게를 1~5곳 골라 주세요' else '가게를 3~5곳 골라 주세요' end) using errcode = '22023';
  end if;
  select jsonb_agg(jsonb_build_object(
           'id', r.place_id, 'name', r.name, 'category', r.category, 'road_address', r.road_address, 'address', r.address,
           'lat', r.lat, 'lng', r.lng, 'memo', r.memo, 'photo_url', r.photo_url, 'is_sponsored', r.is_sponsored,
           'rating', r.rating, 'menu', r.menu) order by t.ord)
    into v_places
    from unnest(p_place_ids) with ordinality as t(pid, ord)
    join public.matply_place_rows(p_matply) r on r.place_id = t.pid;
  if coalesce(jsonb_array_length(v_places), 0) <> v_n or (select count(distinct x) from unnest(p_place_ids) x) <> v_n then
    raise exception '이 맛플리에 담긴 가게만 고를 수 있어요' using errcode = '22023';
  end if;
  v_snapshot := jsonb_build_object(
    'title', v_m.title, 'is_sponsored', v_m.is_sponsored,
    'nickname', (select nickname from users where id = v_m.user_id),
    'place_total', (select count(*) from matply_places where matply_id = p_matply),
    'places', v_places);
  select id into v_id from matply_exports
   where matply_id = p_matply and kind = p_kind and snapshot = v_snapshot order by created_at desc limit 1;
  if v_id is null then
    insert into matply_exports (matply_id, user_id, kind, place_ids, snapshot)
    values (p_matply, auth.uid(), p_kind, p_place_ids, v_snapshot) returning id into v_id;
  end if;
  return v_id;
end;
$$;

-- ─────────────────────────────────────────────
-- 9. 신고: 대상에 맛플리 · 맛플리 댓글 추가
-- ─────────────────────────────────────────────
alter table public.reports drop constraint if exists reports_target_type_check;
alter table public.reports add constraint reports_target_type_check
  check (target_type in ('review', 'place', 'matply', 'matply_comment'));

create or replace function public.owns_matply_comment(p_id uuid)
returns boolean
language sql stable security definer set search_path = public
as $$ select exists (select 1 from matply_comments where id = p_id and user_id = auth.uid()); $$;

drop policy if exists "본인 이름으로만 신고 가능" on public.reports;
create policy "본인 이름으로만 신고 가능" on public.reports for insert
  with check (
    auth.role() = 'authenticated'
    and reporter_id = auth.uid()
    -- 내가 쓴 것은 신고 불가
    and not (target_type = 'review' and exists (select 1 from public.reviews r where r.id = target_id and r.user_id = auth.uid()))
    and not (target_type = 'matply' and public.owns_matply(target_id))
    and not (target_type = 'matply_comment' and public.owns_matply_comment(target_id))
  );

-- 신고 화면에서 대상 보여 주기 (볼 수 있는 것만, 운영자는 올린 맛플리 전부)
create or replace function public.get_matply_report_targets(p_ids uuid[])
returns table (id uuid, kind text, matply_id uuid, title text, body text, nickname text)
language sql stable security definer set search_path = public
as $$
  select m.id, 'matply', m.id, m.title, m.description, u.nickname
    from matplies m join users u on u.id = m.user_id
   where m.id = any (p_ids[1:300]) and public.can_view_matply(m.id)
  union all
  select c.id, 'matply_comment', m.id, m.title, c.body, u.nickname
    from matply_comments c join matplies m on m.id = c.matply_id join users u on u.id = c.user_id
   where c.id = any (p_ids[1:300]) and public.can_view_matply(m.id);
$$;

-- 신고 처리 결과 알림 문구 (notifications.sql 의 함수를 대상 이름만 넓혀 다시 정의)
create or replace function public.notify_report_result()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_target text := case new.target_type when 'place' then '가게' when 'matply' then '맛플리' when 'matply_comment' then '댓글' else '리뷰' end;
  v_body text;
begin
  if new.status in ('resolved', 'dismissed') and new.status is distinct from old.status then
    if new.status = 'resolved' then
      v_body := '신고하신 ' || v_target || '(' || new.reason || ')를 검토해 조치했어요. 함께 지켜 주셔서 감사해요.';
    else
      v_body := '신고하신 ' || v_target || '(' || new.reason || ')를 검토했지만 운영 정책 위반이 확인되지 않아 반려되었어요.';
    end if;
    insert into public.notifications (user_id, kind, title, body, link, created_by)
    values (
      new.reporter_id,
      'report_result',
      case when new.status = 'resolved' then '신고가 처리되었어요' else '신고가 반려되었어요' end,
      left(v_body, 500),
      '/settings/reports',
      auth.uid()
    );
  end if;
  return new;
end;
$$;

-- ─────────────────────────────────────────────
-- 10. 함수 실행 권한
-- ─────────────────────────────────────────────
revoke all on function public.matply_place_rows(uuid) from public, anon, authenticated;
revoke all on function public.can_view_matply(uuid), public.owns_matply(uuid), public.owns_matply_comment(uuid) from public;
grant execute on function public.can_view_matply(uuid), public.owns_matply(uuid), public.owns_matply_comment(uuid) to anon, authenticated;

revoke all on function public.get_matply(uuid), public.list_matply_comments(uuid, integer),
  public.list_matplies(text, double precision, double precision, double precision, integer, integer),
  public.log_matply_event(uuid, text, uuid, text) from public;
grant execute on function public.get_matply(uuid), public.list_matply_comments(uuid, integer),
  public.list_matplies(text, double precision, double precision, double precision, integer, integer),
  public.log_matply_event(uuid, text, uuid, text) to anon, authenticated;

revoke all on function public.save_matply(uuid, text, text, text, boolean, jsonb), public.delete_matply(uuid),
  public.add_place_to_matplies(uuid, uuid[], boolean), public.save_all_matply_places(uuid),
  public.set_matply_team_pick(uuid, boolean), public.create_matply_export(uuid, text, uuid[]),
  public.get_matply_report_targets(uuid[]) from public, anon;
grant execute on function public.save_matply(uuid, text, text, text, boolean, jsonb), public.delete_matply(uuid),
  public.add_place_to_matplies(uuid, uuid[], boolean), public.save_all_matply_places(uuid),
  public.set_matply_team_pick(uuid, boolean), public.create_matply_export(uuid, text, uuid[]),
  public.get_matply_report_targets(uuid[]) to authenticated;

commit;

notify pgrst, 'reload schema';

-- 점검: 8줄이 나오고 rowsecurity 가 모두 true 면 정상
select tablename, rowsecurity from pg_tables where schemaname = 'public' and (tablename = 'matplies' or tablename like 'matply\_%') order by 1;
