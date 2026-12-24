-- ============================================================
-- 맛플리 액자 디자인 · 새 인스타 이미지에 필요한 값 (matply.sql 다음에 실행, 여러 번 실행해도 안전)
--  1) list_matplies        : 카드에 댓글 수(comment_count) · 사진 없는 가게의 메뉴 이름(words) 추가  ← 최신 정의
--  2) create_matply_export : 스냅샷에 담긴 가게 전체(all_places) 추가                              ← 최신 정의
--  3) list_place_matplies  : 가게 상세의 "이 가게가 담긴 맛플리" (새 함수)
-- 테이블 · 저장된 데이터 · RLS 는 바꾸지 않는다. matply.sql 을 다시 실행했다면 이 파일도 다시 실행한다.
-- ============================================================
begin;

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
      'comment_count', (select count(*) from matply_comments c where c.matply_id = m.id),
      'words', pl.words,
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
             coalesce(jsonb_agg(coalesce(r.menu, r.name) order by r.position) filter (where r.photo_url is null), '[]'::jsonb) as words,
             coalesce(jsonb_agg(r.place_id order by r.position), '[]'::jsonb) as ids
        from public.matply_place_rows(m.id) r
    ) pl;
  return v_result;
end;
$$;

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
    'places', v_places,
    -- 피드 마지막 장(전체 목록) · 영수증 평균 별점용: 담긴 가게 전부
    'all_places', (select jsonb_agg(jsonb_build_object('name', r.name, 'road_address', r.road_address, 'address', r.address,
                     'rating', r.rating, 'menu', r.menu) order by r.position) from public.matply_place_rows(p_matply) r));
  select id into v_id from matply_exports
   where matply_id = p_matply and kind = p_kind and snapshot = v_snapshot order by created_at desc limit 1;
  if v_id is null then
    insert into matply_exports (matply_id, user_id, kind, place_ids, snapshot)
    values (p_matply, auth.uid(), p_kind, p_place_ids, v_snapshot) returning id into v_id;
  end if;
  return v_id;
end;
$$;

-- 전체 공개로 올린 맛플리만, 좋아요 많은 순 (내가 숨긴 것은 제외). total = 전체 개수
create or replace function public.list_place_matplies(p_place_id uuid, p_limit integer default 10)
returns jsonb
language sql stable security definer set search_path = public
as $$
  with picked as (
    select m.*, (select count(*) from matply_likes l where l.matply_id = m.id) as like_count
      from matply_places mp join matplies m on m.id = mp.matply_id
     where mp.place_id = p_place_id and m.status = 'published' and m.visibility = 'public'
       and not exists (select 1 from matply_hides h where h.matply_id = m.id and h.user_id = auth.uid())
  ), page as (
    select *, row_number() over (order by like_count desc, published_at desc nulls last, id) as rn
      from picked order by rn limit least(greatest(coalesce(p_limit, 10), 1), 20)
  )
  select jsonb_build_object(
    'total', (select count(*) from picked),
    'items', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', m.id, 'title', m.title, 'is_sponsored', m.is_sponsored, 'like_count', m.like_count,
        'place_count', pl.n, 'covers', pl.covers, 'words', pl.words) order by m.rn)
        from page m
        cross join lateral (
          select count(*) as n,
                 coalesce(jsonb_agg(r.photo_url order by r.position) filter (where r.photo_url is not null), '[]'::jsonb) as covers,
                 coalesce(jsonb_agg(coalesce(r.menu, r.name) order by r.position) filter (where r.photo_url is null), '[]'::jsonb) as words
            from public.matply_place_rows(m.id) r
        ) pl), '[]'::jsonb));
$$;
revoke all on function public.list_place_matplies(uuid, integer) from public;
grant execute on function public.list_place_matplies(uuid, integer) to anon, authenticated;

commit;

notify pgrst, 'reload schema';

-- 점검: 아래가 {"items": [], "total": 0} 이면 정상
select public.list_place_matplies('00000000-0000-0000-0000-000000000000');
