-- 입력 검사·메뉴 변경 기록 보강 — Supabase SQL Editor 에서 한 번 실행 (여러 번 실행해도 안전)
-- 먼저 users_privacy.sql 까지 실행돼 있어야 한다. 앱 배포와 순서는 상관없다.
--
--  1. place_menu_logs: 메뉴 수정·삭제 기록 (누구나 수정·삭제는 그대로, 수량 제한 없음)
--  2. 닉네임 형식·금지어를 DB 에서도 검사 (에러 SM005)
--  3. 사진 주소는 우리 저장소(review-photos)만 허용 (에러 SM006)
--  4. 리뷰의 가게 변경 금지 — 작성 제한 우회 방지 (에러 SM007)
--  5. 가게 이름·주소 길이, 분류, 좌표 범위 검사 (에러 22023)
--  6. AI 메뉴 읽기 횟수를 호출 전에 먼저 차감 (동시 요청으로 하루 5회를 넘기지 못하게)
--
--  2~5 는 로그인 유저 요청에서 '새로 넣거나 바뀐 값'만 검사한다 (기존 데이터 · SQL Editor · 운영자 RPC 는 통과)

begin;

-- ─────────────────────────────────────────────
-- 1. 메뉴 수정·삭제 기록 (운영자만 조회, 쓰기는 트리거만)
-- ─────────────────────────────────────────────
create table if not exists public.place_menu_logs (
  id uuid primary key default gen_random_uuid(),
  place_id uuid not null references public.places(id) on delete cascade,
  menu_id uuid not null, -- 지워진 메뉴도 남도록 외래키 없음
  user_id uuid references public.users(id) on delete set null,         -- 고치거나 지운 사람
  action text not null check (action in ('update', 'delete')),
  prev_name text not null,
  new_name text,
  prev_price integer,
  new_price integer,
  prev_note text,
  new_note text,
  menu_created_by uuid references public.users(id) on delete set null, -- 처음 등록한 사람 (복구용)
  menu_created_at timestamp with time zone,
  created_at timestamp with time zone not null default now()
);
create index if not exists place_menu_logs_place_idx on public.place_menu_logs (place_id, created_at desc);
create index if not exists place_menu_logs_user_idx on public.place_menu_logs (user_id, created_at desc) where user_id is not null;
create index if not exists place_menu_logs_menu_creator_idx on public.place_menu_logs (menu_created_by) where menu_created_by is not null;

alter table public.place_menu_logs enable row level security;
drop policy if exists "운영자만 메뉴 변경 기록 조회" on public.place_menu_logs;
create policy "운영자만 메뉴 변경 기록 조회" on public.place_menu_logs for select using (public.is_supervisor());

revoke all on public.place_menu_logs from anon, authenticated;
grant select on public.place_menu_logs to authenticated;
grant all on public.place_menu_logs to service_role;

create or replace function public.log_place_menu_change()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  -- 로그인 유저의 변경만 기록 (탈퇴 처리 · SQL Editor · 매장 삭제에 딸린 삭제는 제외)
  if auth.uid() is null then
    return null;
  end if;
  if tg_op = 'DELETE' then
    insert into place_menu_logs (place_id, menu_id, user_id, action, prev_name, prev_price, prev_note, menu_created_by, menu_created_at)
    values (old.place_id, old.id, auth.uid(), 'delete', old.name, old.price, old.note, old.created_by, old.created_at);
  elsif (new.name, new.price, new.note) is distinct from (old.name, old.price, old.note) then
    insert into place_menu_logs (place_id, menu_id, user_id, action, prev_name, new_name, prev_price, new_price, prev_note, new_note, menu_created_by, menu_created_at)
    values (old.place_id, old.id, auth.uid(), 'update', old.name, new.name, old.price, new.price, old.note, new.note, old.created_by, old.created_at);
  end if;
  return null;
end;
$$;
revoke execute on function public.log_place_menu_change() from public, anon, authenticated;

drop trigger if exists place_menus_log_change on public.place_menus;
create trigger place_menus_log_change
  after update or delete on public.place_menus
  for each row execute function public.log_place_menu_change();

-- ─────────────────────────────────────────────
-- 2. 닉네임 형식·금지어·도배 (lib/nickname.ts · lib/nicknameFilter.ts 와 같은 규칙 — 단어를 바꿀 땐 함께)
-- ─────────────────────────────────────────────
create or replace function public.is_valid_nickname(p_nickname text)
returns boolean
language sql
immutable
as $$
  with forms as (
    select regexp_replace(lower(p_nickname), '[^가-힣a-z]', '', 'g') as letters,
           regexp_replace(translate(lower(p_nickname), '0134578', 'oieastb'), '[^가-힣a-z]', '', 'g') as leet
  )
  select p_nickname ~ '^[가-힣a-zA-Z0-9_]{2,12}$'
     and p_nickname !~ '__'
     and p_nickname !~ '^_|_$'
     and p_nickname !~ '(.)\1{3,}'
     and p_nickname ~ '[가-힣a-zA-Z]'
     and not exists (
       select 1
         from forms, unnest(array[
    -- 욕설·비속어
    '시발', '씨발', '씨빨', '시빨', '씨팔', '시팔', '씨벌', '씨부랄', '십새', '십쌔', '씹새', '씹년', '씹할', '씹창', '좆', '존나', '졸라게', '병신', '븅신', '빙신', '등신', '개새끼', '개새', '개색', '개쌔', '개놈', '개년', '썅', '쌍놈', '쌍년', '미친놈', '미친년', '미친새', '또라이', '돌아이', '지랄', '염병', '엠창', '느금', '니애미', '니애비', '느금마', '호로새', '호로자식', '후레자식', '닥쳐', '꺼져', '엿먹', 'fuck', 'fuk', 'fck', 'shit', 'bitch', 'bastard', 'asshole', 'motherf', 'dickhead', 'cunt', 'wtf',
    -- 성적 표현
    '섹스', '섹1스', '보지', '자지', '야동', '창녀', '걸레년', '강간', 'sex', 'porn', 'pussy', 'penis', 'boobs',
    -- 혐오·비하
    '한남충', '한녀', '김치녀', '된장녀', '맘충', '틀딱', '급식충', '짱깨', '쪽바리', '조센징', '흑형', '깜둥', '장애새', 'nigger', 'nigga', 'faggot', 'retard', 'nazi', 'hitler',
    -- 운영자·서비스 사칭
    '관리자', '운영자', '운영진', '운영팀', '스푼마크', '고객센터', '공식계정', 'admin', 'spoonmark', 'official', 'moderator'
         ]) as w(word)
        where strpos(forms.letters, w.word) > 0 or strpos(forms.leet, w.word) > 0
     );
$$;

create or replace function public.guard_nickname_format()
returns trigger
language plpgsql
as $$
begin
  if current_user in ('anon', 'authenticated')
     and new.nickname is distinct from old.nickname
     and (new.nickname is null or not public.is_valid_nickname(new.nickname)) then
    raise exception '사용할 수 없는 닉네임이에요.' using errcode = 'SM005';
  end if;
  return new;
end;
$$;

drop trigger if exists users_guard_nickname_format on public.users;
create trigger users_guard_nickname_format
  before update of nickname on public.users
  for each row execute function public.guard_nickname_format();

-- ─────────────────────────────────────────────
-- 3. 사진 주소: 우리 저장소만
--    ⚠️ Supabase 프로젝트(또는 도메인)를 바꾸면 아래 주소도 함께 바꾼다
-- ─────────────────────────────────────────────
create or replace function public.is_own_photo_url(p_url text)
returns boolean
language sql
immutable
as $$
  select p_url is null
      or p_url ~ '^https://gzrzrjyvdjrikactrsqr\.supabase\.co/storage/v1/object/public/review-photos/[A-Za-z0-9_-]+(/[A-Za-z0-9_-]+)*\.[A-Za-z0-9]{1,5}$'
         and char_length(p_url) <= 500;
$$;

-- 프로필 사진. 가입 때는 카카오·구글이 준 주소도 허용하고, 그 밖의 주소면 비운다 (가입은 막지 않는다)
create or replace function public.guard_avatar_url()
returns trigger
language plpgsql
as $$
begin
  if tg_op = 'INSERT' then
    if not public.is_own_photo_url(new.avatar_url)
       and (new.avatar_url !~ '^https?://([a-z0-9-]+\.)*(googleusercontent\.com|kakaocdn\.net)/' or char_length(new.avatar_url) > 1000) then
      new.avatar_url := null;
    end if;
  elsif current_user in ('anon', 'authenticated')
     and new.avatar_url is distinct from old.avatar_url
     and not public.is_own_photo_url(new.avatar_url) then
    raise exception '앱에서 올린 사진만 쓸 수 있어요.' using errcode = 'SM006';
  end if;
  return new;
end;
$$;

drop trigger if exists users_guard_avatar_url on public.users;
create trigger users_guard_avatar_url
  before insert or update of avatar_url on public.users
  for each row execute function public.guard_avatar_url();

-- ─────────────────────────────────────────────
-- 3·4. 리뷰: 사진 주소 + 가게 변경 금지
-- ─────────────────────────────────────────────
create or replace function public.guard_review_fields()
returns trigger
language plpgsql
as $$
declare
  is_new boolean := tg_op = 'INSERT';
begin
  if current_user not in ('anon', 'authenticated') then
    return new;
  end if;
  if not is_new and new.place_id is distinct from old.place_id then
    raise exception '리뷰의 가게는 바꿀 수 없어요.' using errcode = 'SM007';
  end if;
  if ((is_new or new.photo_url is distinct from old.photo_url) and not public.is_own_photo_url(new.photo_url))
     or ((is_new or new.hall_of_fame_photo_url is distinct from old.hall_of_fame_photo_url) and not public.is_own_photo_url(new.hall_of_fame_photo_url))
     or ((is_new or new.photo_urls is distinct from old.photo_urls)
         and exists (select 1 from unnest(new.photo_urls) u where u is null or not public.is_own_photo_url(u))) then
    raise exception '앱에서 올린 사진만 쓸 수 있어요.' using errcode = 'SM006';
  end if;
  return new;
end;
$$;

drop trigger if exists reviews_guard_fields on public.reviews;
create trigger reviews_guard_fields
  before insert or update on public.reviews
  for each row execute function public.guard_review_fields();

-- 메뉴판 사진 제보 (수정은 원래 불가)
create or replace function public.guard_menu_photo_url()
returns trigger
language plpgsql
as $$
begin
  if current_user in ('anon', 'authenticated') and not public.is_own_photo_url(new.photo_url) then
    raise exception '앱에서 올린 사진만 쓸 수 있어요.' using errcode = 'SM006';
  end if;
  return new;
end;
$$;

drop trigger if exists place_menu_photos_guard_url on public.place_menu_photos;
create trigger place_menu_photos_guard_url
  before insert on public.place_menu_photos
  for each row execute function public.guard_menu_photo_url();

-- ─────────────────────────────────────────────
-- 3·5. 가게: 사진 주소 + 이름·주소 길이, 분류, 좌표 범위 (분류 목록은 update_place_info 와 같다)
-- ─────────────────────────────────────────────
create or replace function public.guard_place_fields()
returns trigger
language plpgsql
as $$
declare
  is_new boolean := tg_op = 'INSERT';
begin
  if current_user not in ('anon', 'authenticated') then
    return new;
  end if;
  if (is_new or new.image_url is distinct from old.image_url) and not public.is_own_photo_url(new.image_url) then
    raise exception '앱에서 올린 사진만 쓸 수 있어요.' using errcode = 'SM006';
  end if;
  if (is_new or new.name is distinct from old.name)
     and (btrim(new.name) = '' or char_length(new.name) > 60) then
    raise exception '가게 이름은 1~60자로 입력해 주세요' using errcode = '22023';
  end if;
  if ((is_new or new.address is distinct from old.address) and char_length(new.address) > 200)
     or ((is_new or new.road_address is distinct from old.road_address) and char_length(new.road_address) > 200) then
    raise exception '주소는 200자 이하로 입력해 주세요' using errcode = '22023';
  end if;
  if (is_new or new.category is distinct from old.category)
     and new.category not in ('한식', '고깃집', '중식', '일식', '해산물·회', '양식', '치킨', '햄버거', '피자', '분식', '카페', '술집', '기타') then
    raise exception '알 수 없는 분류예요' using errcode = '22023';
  end if;
  if (is_new or new.lat is distinct from old.lat or new.lng is distinct from old.lng)
     and not (new.lat between 33 and 39 and new.lng between 124 and 132) then
    raise exception '국내 위치만 등록할 수 있어요' using errcode = '22023';
  end if;
  return new;
end;
$$;

drop trigger if exists places_guard_fields on public.places;
create trigger places_guard_fields
  before insert or update on public.places
  for each row execute function public.guard_place_fields();

-- ─────────────────────────────────────────────
-- 6. AI 메뉴 읽기: 횟수 먼저 차감 → 기록 id 반환, 24시간 5회를 이미 썼으면 null
--    같은 유저의 동시 요청은 줄을 세워 하나씩 센다. AI 가 실패하면 서버(secret key)가 그 기록을 지워 돌려준다
-- ─────────────────────────────────────────────
create or replace function public.claim_menu_extract()
returns bigint
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_id bigint;
begin
  if v_uid is null then
    raise exception '로그인이 필요해요' using errcode = '42501';
  end if;
  perform pg_advisory_xact_lock(hashtext('menu_extract:' || v_uid::text));
  if (select count(*) from menu_extract_logs where user_id = v_uid and created_at >= now() - interval '24 hours') >= 5 then
    return null;
  end if;
  insert into menu_extract_logs (user_id) values (v_uid) returning id into v_id;
  return v_id;
end;
$$;
revoke all on function public.claim_menu_extract() from public, anon;
grant execute on function public.claim_menu_extract() to authenticated;
grant delete on public.menu_extract_logs to service_role;

commit;

notify pgrst, 'reload schema';

-- 점검: 트리거 6개가 나오면 정상
select tgrelid::regclass as table_name, tgname
  from pg_trigger
 where tgname in ('place_menus_log_change', 'users_guard_nickname_format', 'users_guard_avatar_url',
                  'reviews_guard_fields', 'place_menu_photos_guard_url', 'places_guard_fields');

-- ─────────────────────────────────────────────
-- (참고) 누가 메뉴를 대량으로 지웠을 때 되살리기 — 필요할 때만, 값을 채워 따로 실행
-- insert into public.place_menus (id, place_id, name, price, note, created_by, created_at)
-- select menu_id, place_id, prev_name, prev_price, prev_note, menu_created_by, menu_created_at
--   from public.place_menu_logs
--  where action = 'delete' and user_id = '<지운 사람 uuid>' and created_at >= '<시작 시각>'
-- on conflict do nothing;
