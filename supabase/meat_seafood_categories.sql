-- ============================================================================
-- 업종 카테고리 추가: '고깃집' · '해산물·회'  (앱: lib/categories.ts — 홈 업종별 그리드에는 고깃집만)
--
-- [1단계] 이 파일 전체를 SQL Editor 에서 한 번 Run
--         → ① update_place_info RPC 허용 목록 갱신  ② 일괄 분류 함수 생성 (DB 매장 내용은 아직 안 바뀜)
--         (이전 버전을 이미 실행했어도 이 파일을 다시 Run 하면 된다 — create or replace)
-- [2단계] 새 쿼리 탭에서 아래 한 줄만 Run → 16묶음(매장 id 첫 글자 0~f)을 차례로 전부 처리하고 묶음별 건수를 보여 준다
--     select * from public.classify_meat_seafood_all();
--   각 묶음은 id 기본키 범위로 찾으므로(전체 훑기 X) 빠르다. 여러 번 실행해도 안전 (이미 바뀐 매장은 대상이 아님).
--   혹시 시간 초과로 끊기면 묶음 하나씩:  select * from public.classify_meat_seafood('0');  … 'f' 까지
-- [3단계] 맨 아래 '카테고리별 매장 수' SELECT 로 확인 → 함수 삭제:
--     drop function public.classify_meat_seafood_all();  drop function public.classify_meat_seafood(text);
--
-- 분류 규칙 (상호명에서 공백을 지우고 비교)
--  - 대상: 지금 카테고리가 한식 · 중식 · 일식 · 술집 · 기타 인 매장만 (카페 · 분식 · 양식은 건드리지 않음)
--  - ① 고깃집 먼저 → ② 해산물·회 (둘 다 걸리면 고깃집. ①에서 바뀐 매장은 ②의 대상이 아님)
--  - 각 키워드 목록에 걸려도 '다른 음식' 표현(닭갈비 · 갈비탕 · 한우국밥 · 해물칼국수 · 해물짬뽕 …)이 있으면 제외
-- ============================================================================

-- ① 가게 정보 수정 RPC: 허용 카테고리에 '고깃집' · '해산물·회' 추가 (나머지 동작은 place_edits.sql 과 동일)
create or replace function public.update_place_info(
  p_place_id uuid,
  p_category text,
  p_name text,
  p_address text
)
returns public.places
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_old public.places%rowtype;
  v_new public.places%rowtype;
  v_category text;
  v_name text;
  v_address text;
begin
  if v_uid is null then
    raise exception '로그인이 필요해요' using errcode = '42501';
  end if;

  select * into v_old from public.places where id = p_place_id for update;
  if not found then
    raise exception '매장을 찾을 수 없어요' using errcode = 'P0002';
  end if;

  v_category := coalesce(nullif(btrim(p_category), ''), v_old.category);
  v_name := coalesce(nullif(btrim(p_name), ''), v_old.name);
  v_address := coalesce(nullif(btrim(p_address), ''), v_old.address);

  if v_category not in ('한식', '고깃집', '중식', '일식', '해산물·회', '양식', '분식', '카페', '술집', '기타') then
    raise exception '허용되지 않은 카테고리예요' using errcode = '22023';
  end if;
  if char_length(v_name) not between 1 and 60 then
    raise exception '상호명은 1~60자로 입력해 주세요' using errcode = '22023';
  end if;
  if v_address is not null and char_length(v_address) > 200 then
    raise exception '주소는 200자 이하로 입력해 주세요' using errcode = '22023';
  end if;

  if v_category = v_old.category
     and v_name = v_old.name
     and v_address is not distinct from v_old.address then
    return v_old;
  end if;

  update public.places
     set category = v_category,
         name = v_name,
         address = v_address
   where id = p_place_id
  returning * into v_new;

  insert into public.place_edit_logs
    (place_id, user_id, prev_category, new_category, prev_name, new_name, prev_address, new_address)
  values (
    p_place_id,
    v_uid,
    case when v_new.category is distinct from v_old.category then v_old.category end,
    case when v_new.category is distinct from v_old.category then v_new.category end,
    case when v_new.name is distinct from v_old.name then v_old.name end,
    case when v_new.name is distinct from v_old.name then v_new.name end,
    case when v_new.address is distinct from v_old.address then v_old.address end,
    case when v_new.address is distinct from v_old.address then v_new.address end
  );

  return v_new;
end;
$$;

revoke all on function public.update_place_info(uuid, text, text, text) from public;
revoke all on function public.update_place_info(uuid, text, text, text) from anon;
grant execute on function public.update_place_info(uuid, text, text, text) to authenticated;


-- ② 일괄 분류 함수 (id 첫 글자 묶음 하나씩)
create or replace function public.classify_meat_seafood(p_prefix text)
returns table ("바뀐 카테고리" text, "건수" int)
language plpgsql
as $fn$
declare
  v_meat int;
  v_sea int;
  -- 묶음 = id 가 'p_prefix0000000-…' 이상 · 다음 글자 미만 (기본키 인덱스로 그 범위만 읽는다)
  v_p text := lower(p_prefix);
  v_lo uuid;
  v_hi uuid;
begin
  if v_p !~ '^[0-9a-f]$' then
    raise exception '0~f 중 한 글자를 넣어 주세요';
  end if;
  v_lo := (v_p || '0000000-0000-0000-0000-000000000000')::uuid;
  if v_p <> 'f' then
    v_hi := (substr('0123456789abcdef', strpos('0123456789abcdef', v_p) + 1, 1) || '0000000-0000-0000-0000-000000000000')::uuid;
  end if;

  -- 1) 고깃집
  update public.places
     set category = '고깃집'
   where id >= v_lo and (v_hi is null or id < v_hi)
     and category in ('한식', '중식', '일식', '술집', '기타')
     and regexp_replace(name, '\s', '', 'g') ~
         '(삼겹살|오겹살|갈비|한우|곱창|막창|대창|양꼬치|소고기|돼지고기|정육식당|숯불구이|목살|차돌|항정살|갈매기살|안창살|흑돼지|생고기|고기집|고깃집)'
     and regexp_replace(name, '\s', '', 'g') !~
         '(닭갈비|갈비탕|갈비찜|국밥|곰탕|설렁탕|해장국|칼국수|국수|짬뽕|짜장|돈까스|돈가스|돈카츠|카츠|버거|스테이크|도시락)';
  get diagnostics v_meat = row_count;

  -- 2) 해산물·회 (①에서 고깃집이 된 매장은 category 조건에서 빠진다)
  update public.places
     set category = '해산물·회'
   where id >= v_lo and (v_hi is null or id < v_hi)
     and category in ('한식', '중식', '일식', '술집', '기타')
     and regexp_replace(name, '\s', '', 'g') ~
         '(횟집|활어|회센터|회센타|회수산|생선회|해산물|조개구이|조개|대게|킹크랩|꽃게|아구|아귀|낙지|쭈꾸미|주꾸미|과메기|물회|해물)'
     and regexp_replace(name, '\s', '', 'g') !~
         '(칼국수|국수|짬뽕|짜장|라면|우동|국밥|감자탕|해장국|떡볶이|돈까스|돈가스|스시|초밥|오마카세|파스타|피자)';
  get diagnostics v_sea = row_count;

  return query select '고깃집'::text, v_meat union all select '해산물·회'::text, v_sea;
end;
$fn$;

-- ②-1 16묶음 한 번에: 0~f 를 차례로 돌며 묶음별 바뀐 건수를 한 줄씩 보여 준다
create or replace function public.classify_meat_seafood_all()
returns table ("묶음" text, "고깃집" int, "해산물·회" int)
language plpgsql
as $fn$
declare
  v_p text;
  v_row record;
  v_meat int;
  v_sea int;
begin
  foreach v_p in array string_to_array('0,1,2,3,4,5,6,7,8,9,a,b,c,d,e,f', ',') loop
    v_meat := 0;
    v_sea := 0;
    -- 묶음 하나 처리 (고깃집 → 해산물·회), 결과 두 줄에서 건수만 꺼낸다
    for v_row in select * from public.classify_meat_seafood(v_p) loop
      if v_row."바뀐 카테고리" = '고깃집' then v_meat := v_row."건수"; else v_sea := v_row."건수"; end if;
    end loop;
    return query select v_p, v_meat, v_sea;
  end loop;
end;
$fn$;

-- 앱(anon · 로그인 유저)에서는 호출 불가 — SQL Editor 에서만
revoke all on function public.classify_meat_seafood(text) from public;
revoke all on function public.classify_meat_seafood(text) from anon;
revoke all on function public.classify_meat_seafood(text) from authenticated;
revoke all on function public.classify_meat_seafood_all() from public;
revoke all on function public.classify_meat_seafood_all() from anon;
revoke all on function public.classify_meat_seafood_all() from authenticated;

-- ③ 확인용: 카테고리별 매장 수 (16묶음을 모두 실행한 뒤)
-- select category, count(*) as 매장수 from public.places group by category order by 매장수 desc;
