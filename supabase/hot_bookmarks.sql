-- '요즘 핫' 최근 북마크 수 + 매장별 전체 찜 수 집계 — Supabase SQL Editor 에서 한 번 실행 (여러 번 실행해도 안전)
--
--  · bookmarks 는 RLS 로 '본인 것만' 조회할 수 있어 화면에서 매장별 북마크 수를 셀 수 없다.
--  · recent_bookmark_counts(p_since): p_since 이후 생긴 북마크를 매장별 '개수'로만 돌려준다 (누가 했는지는 돌려주지 않음).
--  · 최대 90일 전까지만 (그보다 이른 값이 오면 90일 전으로 자른다) — 넓은 기간 집계로 DB 를 오래 붙잡지 않도록.
--  · 앱: lib/placeRankings.ts fetchHotData (실행 전이면 북마크 점수 없이 계산)

create index if not exists bookmarks_created_at_idx on public.bookmarks (created_at);

create or replace function public.recent_bookmark_counts(p_since timestamptz)
returns table (place_id uuid, bookmark_count integer)
language sql
stable
security definer
set search_path = public
as $$
  select b.place_id, count(*)::integer as bookmark_count
  from public.bookmarks b
  where b.created_at >= greatest(p_since, now() - interval '90 days')
  group by b.place_id
$$;

revoke all on function public.recent_bookmark_counts(timestamptz) from public;
grant execute on function public.recent_bookmark_counts(timestamptz) to anon, authenticated;

-- ── 매장별 전체 찜(북마크) 수 — '찜 많은 순' 정렬 · "찜 N" 표시 (/hot, /explore) ──
--  · place_bookmark_counts(p_place_ids): 넘긴 매장들의 전체 북마크 수 (0 인 매장은 행 없음). 누가 찜했는지는 돌려주지 않는다.
--  · 한 번에 최대 1000곳 (넘으면 앞 1000곳만) — 앱은 500곳씩 나눠 부른다 (lib/placeRankings.ts fetchBookmarkCounts)
--  · bookmarks (user_id, place_id) unique 인덱스는 user_id 가 앞이라 place_id 인덱스를 따로 둔다
create index if not exists bookmarks_place_id_idx on public.bookmarks (place_id);

create or replace function public.place_bookmark_counts(p_place_ids uuid[])
returns table (place_id uuid, bookmark_count integer)
language sql
stable
security definer
set search_path = public
as $$
  select b.place_id, count(*)::integer as bookmark_count
  from public.bookmarks b
  where b.place_id = any (p_place_ids[1:1000])
  group by b.place_id
$$;

revoke all on function public.place_bookmark_counts(uuid[]) from public;
grant execute on function public.place_bookmark_counts(uuid[]) to anon, authenticated;
