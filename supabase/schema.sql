-- Spoonmark 3단계: 핵심 테이블 4개 + 자동 가입 트리거 + 별점 뷰 + RLS
-- Supabase SQL Editor에서 한 번 실행한다. (이미 실행했다면 다시 실행하지 말 것)

-- 1. 유저 테이블 (users)
create table public.users (
  id uuid references auth.users on delete cascade not null primary key,
  nickname text, -- 중복 허용 (동명이인 가능, 계정 구분은 id = auth.uid() 기준)
  avatar_url text,
  agreed_terms boolean default false not null,
  created_at timestamp with time zone default timezone('utc'::text, now()) not null
);

-- 소셜 로그인 최초 가입 시 public.users에 자동 생성하는 트리거
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.users (id, avatar_url)
  values (new.id, new.raw_user_meta_data->>'avatar_url');
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute procedure public.handle_new_user();

-- 2. 식당 테이블 (places)
create table public.places (
  id uuid default gen_random_uuid() primary key,
  name text not null,
  category text not null default '기타',
  address text,
  road_address text,
  lat double precision not null,
  lng double precision not null,
  is_user_created boolean default false not null,
  created_by uuid references public.users(id) on delete set null,
  created_at timestamp with time zone default timezone('utc'::text, now()) not null
);

create index places_lat_lng_idx on public.places (lat, lng);
create index places_name_idx on public.places (name);

-- 3. 리뷰 테이블 (reviews)
create table public.reviews (
  id uuid default gen_random_uuid() primary key,
  user_id uuid references public.users(id) on delete cascade not null,
  place_id uuid references public.places(id) on delete cascade not null,
  rating numeric(2,1) not null check (rating >= 0.5 and rating <= 5.0),
  comment text,
  photo_url text,
  visited_at date default current_date not null,
  visit_count integer default 1 not null check (visit_count >= 1),
  created_at timestamp with time zone default timezone('utc'::text, now()) not null
);

create index reviews_place_id_idx on public.reviews (place_id);
create index reviews_user_id_idx on public.reviews (user_id);

-- 4. 가고 싶은 곳 북마크 테이블 (bookmarks)
create table public.bookmarks (
  id uuid default gen_random_uuid() primary key,
  user_id uuid references public.users(id) on delete cascade not null,
  place_id uuid references public.places(id) on delete cascade not null,
  created_at timestamp with time zone default timezone('utc'::text, now()) not null,
  unique(user_id, place_id)
);

-- 5. 식당별 별점 뷰 — 처음 만들 때의 기본형 (1인당 가장 최근 별점 1개만 반영 + 3명 미만 시 null)
-- ⚠️ 실제 운영 규칙(작성자 가중치 trust_weight 가중 평균 + 1~2명 참고 별점)은 spoon_grade.sql · reference_rating.sql 이 이 뷰를 덮어쓴다.
--    이 파일을 다시 실행했다면 반드시 supabase/reference_rating.sql 을 이어서 실행할 것.
create or replace view public.place_stats
with (security_invoker = on) as
with latest_user_reviews as (
  select distinct on (place_id, user_id)
    place_id,
    user_id,
    rating
  from public.reviews
  order by place_id, user_id, visited_at desc, created_at desc
)
select
  place_id,
  count(*)::int as reviewer_count,
  case
    when count(*) >= 3 then round(avg(rating), 2)
    else null
  end as avg_rating
from latest_user_reviews
group by place_id;

-- 6. 보안 규칙 (RLS) 활성화 및 권한 설정
alter table public.users enable row level security;
alter table public.places enable row level security;
alter table public.reviews enable row level security;
alter table public.bookmarks enable row level security;

-- users 권한
create policy "누구나 유저 프로필 조회 가능" on public.users for select using (true);
create policy "본인 프로필만 수정 가능" on public.users for update using (auth.uid() = id);

-- places 권한
create policy "누구나 식당 조회 가능" on public.places for select using (true);
-- created_by 는 본인(auth.uid()) 또는 null 만 허용 (다른 사람 이름으로 등록 방지)
create policy "로그인 유저만 신규 식당 등록 가능" on public.places for insert
  with check (auth.role() = 'authenticated' and (created_by is null or created_by = auth.uid()));
create policy "본인이 등록한 식당만 수정 가능" on public.places for update using (auth.uid() = created_by);

-- reviews 권한
create policy "누구나 리뷰 조회 가능" on public.reviews for select using (true);
create policy "본인 리뷰만 작성 가능" on public.reviews for insert with check (auth.uid() = user_id);
create policy "본인 리뷰만 수정 가능" on public.reviews for update using (auth.uid() = user_id);
create policy "본인 리뷰만 삭제 가능" on public.reviews for delete using (auth.uid() = user_id);

-- bookmarks 권한
create policy "본인 북마크만 조회 가능" on public.bookmarks for select using (auth.uid() = user_id);
create policy "본인 북마크만 추가 가능" on public.bookmarks for insert with check (auth.uid() = user_id);
create policy "본인 북마크만 삭제 가능" on public.bookmarks for delete using (auth.uid() = user_id);

-- 7. 테이블 사용 권한 (GRANT)
-- 최근 Supabase는 SQL로 만든 테이블에 API 권한을 자동으로 주지 않으므로 직접 부여한다.
-- 실제 접근 제한은 위 RLS 정책이 담당한다.
-- ⚠️ 아래 users 조회 권한은 마지막에 users_privacy.sql 이 '공개 칸만'으로 줄인다. 이 부분을 다시 실행했다면 users_privacy.sql 도 다시 실행할 것
grant usage on schema public to anon, authenticated, service_role;
grant select on public.users, public.places, public.reviews, public.place_stats to anon;
grant select, insert, update, delete on public.users, public.places, public.reviews, public.bookmarks to authenticated, service_role;
grant select on public.place_stats to authenticated, service_role;

-- 8. 추가 컬럼 (9단계 개선) — 이미 만들어진 DB에서도 그대로 실행 가능
-- 방문일 정밀도: 'day' = 연·월·일까지 기억 / 'month' = 월까지만 (visited_at 은 그 달 1일로 저장)
alter table public.reviews
  add column if not exists visited_precision text not null default 'day'
  check (visited_precision in ('day', 'month'));

-- 매장 대표 사진 (직접 등록 시 첨부, review-photos 버킷의 {user_id}/places/... 공개 URL)
alter table public.places
  add column if not exists image_url text;

-- 9. 닉네임 중복 허용 — 이미 만들어진 DB에서 UNIQUE 제약 제거 (계정 구분은 id = auth.uid())
alter table public.users drop constraint if exists users_nickname_key;

-- 10. 소셜 (9-1단계): 개인 간 팔로우 + 리뷰 좋아요 — 이미 만들어진 DB에서 이 섹션만 실행
-- 팔로우: follower_id(나) → following_id(상대). 같은 쌍은 한 번만, 자기 자신은 팔로우 불가
create table if not exists public.follows (
  follower_id uuid references public.users(id) on delete cascade not null default auth.uid(),
  following_id uuid references public.users(id) on delete cascade not null,
  created_at timestamp with time zone default timezone('utc'::text, now()) not null,
  primary key (follower_id, following_id),
  check (follower_id <> following_id)
);
create index if not exists follows_following_id_idx on public.follows (following_id);

-- 리뷰 좋아요: 한 유저가 한 리뷰에 한 번만
create table if not exists public.review_likes (
  user_id uuid references public.users(id) on delete cascade not null default auth.uid(),
  review_id uuid references public.reviews(id) on delete cascade not null,
  created_at timestamp with time zone default timezone('utc'::text, now()) not null,
  primary key (user_id, review_id)
);
create index if not exists review_likes_review_id_idx on public.review_likes (review_id);

alter table public.follows enable row level security;
alter table public.review_likes enable row level security;

-- follows 권한: 조회는 누구나(팔로워/팔로잉 목록 공개), 추가·삭제는 본인 팔로우만
drop policy if exists "누구나 팔로우 조회 가능" on public.follows;
drop policy if exists "본인 팔로우만 추가 가능" on public.follows;
drop policy if exists "본인 팔로우만 삭제 가능" on public.follows;
create policy "누구나 팔로우 조회 가능" on public.follows for select using (true);
create policy "본인 팔로우만 추가 가능" on public.follows for insert with check (auth.uid() = follower_id);
create policy "본인 팔로우만 삭제 가능" on public.follows for delete using (auth.uid() = follower_id);

-- review_likes 권한: 조회는 누구나(좋아요 수 공개), 추가는 본인 + 내 리뷰가 아닌 것만, 삭제는 본인 것만
drop policy if exists "누구나 좋아요 조회 가능" on public.review_likes;
drop policy if exists "본인 좋아요만 추가 가능" on public.review_likes;
drop policy if exists "본인 좋아요만 삭제 가능" on public.review_likes;
create policy "누구나 좋아요 조회 가능" on public.review_likes for select using (true);
create policy "본인 좋아요만 추가 가능" on public.review_likes for insert
  with check (
    auth.uid() = user_id
    and not exists (select 1 from public.reviews r where r.id = review_id and r.user_id = auth.uid())
  );
create policy "본인 좋아요만 삭제 가능" on public.review_likes for delete using (auth.uid() = user_id);

grant select on public.follows, public.review_likes to anon;
grant select, insert, delete on public.follows, public.review_likes to authenticated, service_role;

-- 11. 고객 참여형 메뉴·가격 + 리뷰 추천 메뉴·가격대 — 이미 만들어진 DB에서는 supabase/menus.sql 을 실행
-- 1) 매장 메뉴 (유저가 직접 등록)
create table if not exists public.place_menus (
  id uuid default gen_random_uuid() primary key,
  place_id uuid references public.places(id) on delete cascade not null,
  name text not null check (char_length(btrim(name)) between 1 and 30),
  price integer check (price is null or price >= 0),          -- 원 단위, 모르면 null
  note text check (note is null or char_length(note) <= 50),  -- 짧은 메모
  created_by uuid references public.users(id) on delete set null default auth.uid(),
  created_at timestamp with time zone default timezone('utc'::text, now()) not null
);
create index if not exists place_menus_place_id_idx on public.place_menus (place_id);
-- 같은 매장 안에서 '공백 제거 + 소문자' 기준 같은 이름은 한 번만 (예: '김치 찌개' = '김치찌개')
create unique index if not exists place_menus_place_name_key
  on public.place_menus (place_id, lower(regexp_replace(name, '\s+', '', 'g')));

alter table public.place_menus enable row level security;

-- 권한: 조회는 누구나, 추가는 로그인 유저(created_by 는 본인 또는 null), 수정·삭제도 로그인 유저 누구나
-- (함께 고치는 메뉴판. 처음 등록한 사람·시각은 menus_open_edit.sql 의 트리거가 고정)
drop policy if exists "누구나 메뉴 조회 가능" on public.place_menus;
drop policy if exists "로그인 유저 메뉴 추가 가능" on public.place_menus;
drop policy if exists "본인 메뉴만 수정 가능" on public.place_menus;
drop policy if exists "본인 메뉴만 삭제 가능" on public.place_menus;
create policy "누구나 메뉴 조회 가능" on public.place_menus for select using (true);
create policy "로그인 유저 메뉴 추가 가능" on public.place_menus for insert
  with check (auth.role() = 'authenticated' and (created_by is null or created_by = auth.uid()));
-- 수정·삭제: 로그인 유저 누구나 (처음 등록한 사람은 트리거로 고정 — menus_open_edit.sql)
drop policy if exists "로그인 유저 누구나 메뉴 수정 가능" on public.place_menus;
drop policy if exists "로그인 유저 누구나 메뉴 삭제 가능" on public.place_menus;
create policy "로그인 유저 누구나 메뉴 수정 가능" on public.place_menus for update
  using (auth.role() = 'authenticated') with check (auth.role() = 'authenticated');
create policy "로그인 유저 누구나 메뉴 삭제 가능" on public.place_menus for delete
  using (auth.role() = 'authenticated');

grant select on public.place_menus to anon;
grant select, insert, update, delete on public.place_menus to authenticated, service_role;

-- 2) 리뷰: 추천 메뉴 · 1인당 가격대
alter table public.reviews add column if not exists recommended_menu text;
alter table public.reviews add column if not exists price_range text;
alter table public.reviews drop constraint if exists reviews_recommended_menu_len;
alter table public.reviews add constraint reviews_recommended_menu_len
  check (recommended_menu is null or char_length(recommended_menu) <= 30);
-- 예전 구간 '1~2만원' 으로 저장된 값은 새 구간 중 어디인지 알 수 없어 비운다
update public.reviews set price_range = null where price_range = '1~2만원';
alter table public.reviews drop constraint if exists reviews_price_range_check;
alter table public.reviews add constraint reviews_price_range_check
  check (price_range is null or price_range in ('1만원 미만', '1~1.5만원', '1.5~2만원', '2~3만원', '3~5만원', '5만원 이상'));

-- 3) 리뷰 코멘트 최대 500자 (기존 100자는 화면에서만 제한했음)
alter table public.reviews drop constraint if exists reviews_comment_len;
alter table public.reviews add constraint reviews_comment_len
  check (comment is null or char_length(comment) <= 500);

-- 12. 명예의 전당 전용 한 줄 평 + 대표 사진 — 이미 만들어진 DB에서는 supabase/hall_of_fame.sql 을 실행
-- 5.0점 매장(인생 맛집)에 남기는 나만의 한 줄 평. 일반 리뷰(comment, 500자)와 완전히 별개, 최대 40자
alter table public.reviews add column if not exists hall_of_fame_note text;
alter table public.reviews drop constraint if exists reviews_hall_of_fame_note_len;
alter table public.reviews add constraint reviews_hall_of_fame_note_len
  check (hall_of_fame_note is null or char_length(hall_of_fame_note) <= 40);

-- 명예의 전당에 보여줄 사진 (직접 고른 것): 내 리뷰 사진 URL 또는
-- 갤러리에서 올린 review-photos 버킷 {user_id}/hall-of-fame/... 공개 URL
alter table public.reviews add column if not exists hall_of_fame_photo_url text;

-- 13. 대표 칭호 / 히든 뱃지 장착 — 이미 만들어진 DB에서는 supabase/badges.sql 을 실행
-- 이름 옆에 다는 대표 항목 1개: 히든 뱃지 'badge:<id>' / 활동 칭호 'title:<id>' / 미장착 null
-- (수정 권한은 기존 "본인 프로필만 수정 가능" 정책이 그대로 적용)
alter table public.users add column if not exists equipped_badge text;
alter table public.users drop constraint if exists users_equipped_badge_format;
alter table public.users add constraint users_equipped_badge_format
  check (equipped_badge is null or equipped_badge ~ '^(badge|title):[a-z0-9_]{1,40}$');
