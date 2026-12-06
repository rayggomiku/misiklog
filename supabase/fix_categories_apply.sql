-- ============================================================================
-- 카테고리 보정 1차 (상호명 키워드) — ② 실제 반영 (16묶음으로 나눠서)
-- 먼저 fix_categories_preview.sql 로 건수·샘플을 확인한 뒤 실행할 것.
--
-- 80만 건을 한 번에 update 하면 SQL Editor 가 시간 초과("Unable to reach the server")로 끊기므로,
-- 매장 id 첫 글자(0~f) 기준 16묶음으로 나눠 처리하는 함수를 만든다.
--
-- [1단계] 이 파일 전체를 SQL Editor 에서 한 번 Run → 함수만 만들어진다 (바로 끝남, DB 내용은 안 바뀜)
-- [2단계] 새 쿼리 탭에서 아래 줄을 하나씩 Run (한 줄 = 약 5만 건 확인, 수 초)
--     select * from public.fix_place_categories('0');
--     select * from public.fix_place_categories('1');
--     … '2' '3' '4' '5' '6' '7' '8' '9' 'a' 'b' 'c' 'd' 'e' 'f' 까지 16번
--   결과: 그 묶음에서 실제로 바뀐 카테고리별 건수 (0행 = 바뀐 것 없음)
--   여러 번 실행해도 이미 바뀐 매장은 다시 바뀌지 않으므로, 중간에 끊겨도 그 글자부터 다시 Run 하면 된다.
-- [3단계] 다 끝나면 함수 삭제:  drop function public.fix_place_categories(text);
--
-- 규칙은 fix_categories_preview.sql 과 똑같다 (바꿀 땐 두 파일 함께).
-- ============================================================================
create or replace function public.fix_place_categories(p_prefix text)
returns table ("바뀐 카테고리" text, "건수" int)
language sql
as $fn$
with norm as (
  -- 상호명: 공백 제거 + 소문자, 그다음 '키워드처럼 보이지만 업종이 아닌 표현'을 지운다
  select id, name, category,
    regexp_replace(regexp_replace(regexp_replace(regexp_replace(
    regexp_replace(regexp_replace(regexp_replace(regexp_replace(
      lower(regexp_replace(name, '\s', '', 'g')),
      '우동(점|역|지점|[0-9]*동)', ' ', 'g'),                    -- 부산 해운대 '우동' 지명·지점
      '중화(동|역|산|중|고|초|읍|리|[0-9]+동)', ' ', 'g'),        -- 서울 중화동 · 중화역 …
      '소바(동|역)', ' ', 'g'),
      '호반(점|지점)', ' ', 'g'),                                 -- ○○호반점 ('반점' 아님)
      '(키즈|스터디|보드게임|만화|룸|pc|애견|고양이|북|코인노래|노래|방탈출|사주|타로|헬스|필라테스)카페', ' ', 'g'),
      '순대(국밥|국|전골|곱창|볶음|타운)|순댓국|병천순대', ' ', 'g'), -- 한식 순대 메뉴
      '(한우|소고기|고기|한식|우)오마카세', ' ', 'g'),
      '(한우|돼지|목살|삼겹)스테이크', ' ', 'g') as s
  from public.places
  where id::text like p_prefix || '%'   -- 이번 묶음 (id 첫 글자)
),
hit as (
  select id, name, category,
    s ~ '반점|짜장|짬뽕|중화요리|마라탕|마라샹궈|훠궈|양꼬치|딤섬|탕수육|깐풍기'                  as zh,
    s ~ '스시|초밥|라멘|카츠|이자카야|오마카세|텐동|야키토리|오코노미야키|타코야키|타코야끼|카이센동' as ja_strong,
    s ~ '우동|소바'                                                                               as ja_weak,
    -- 양식: '타코야키'·'밥버거' 속 '타코'·'버거'는 빼고 본다
    regexp_replace(s, '타코야키|타코야끼|밥버거', ' ', 'g') ~ '파스타|스테이크|피자|버거|리조또|브런치|멕시칸' as we_strong,
    regexp_replace(s, '타코야키|타코야끼|밥버거', ' ', 'g') ~ '타코'                                    as we_weak,
    s ~ '카페|커피|베이커리|로스터스|에스프레소|디저트|케이크|도넛|마카롱'                          as cafe,
    s ~ '떡볶이|김밥|분식|라볶이|밥버거'                                                          as bun_strong,
    s ~ '순대'                                                                                    as bun_weak,
    -- 한식 메뉴 단어가 같이 있으면 한식집일 수 있어 건너뛴다 (예: 순두부짬뽕, 국밥·우동)
    s ~ '국밥|해장국|비빔밥|백반|한정식|죽집|본죽|찌개|수제비|칼국수|순두부|냉면|갈비|삼겹|고기|보쌈|족발|곱창|막창|감자탕|백숙|쌈밥|한식|기사식당|추어탕|설렁탕|곰탕' as korean
  from norm
),
cls as (
  select *,
    (ja_strong or ja_weak) as ja, (we_strong or we_weak) as we, (bun_strong or bun_weak) as bun,
    zh::int + (ja_strong or ja_weak)::int + (we_strong or we_weak)::int + cafe::int + (bun_strong or bun_weak)::int as n
  from hit
),
target as (
  select id, name, category,
    case
      when n = 0 or korean then null
      when n = 1 then case
        when zh  then '중식'
        when cafe then '카페'
        -- 약한 키워드(우동·소바 / 타코 / 순대)만 걸리면 지금 '기타'인 매장만
        when ja  then case when ja_strong  or category = '기타' then '일식' end
        when we  then case when we_strong  or category = '기타' then '양식' end
        when bun then case when bun_strong or category = '기타' then '분식' end
      end
      when n = 2 and we and cafe then '카페'                     -- 브런치카페·케이크
      when n = 2 and bun and (ja or cafe or we) then '분식'      -- 김밥·우동·커피·피자 같이 파는 분식집
    end as new_category,
    (n >= 2 or (n >= 1 and korean)) as ambiguous
  from cls
  where n > 0
),
changes as (
  select id, name, category as old_category, new_category
  from target
  where new_category is not null and new_category <> category
),
updated as (
  update public.places p
  set category = c.new_category
  from changes c
  where p.id = c.id and p.category is distinct from c.new_category
  returning p.category
)
select category, count(*)::int
from updated
group by category
order by count(*) desc;
$fn$;

-- 앱(로그인 유저·비로그인)에서는 호출 불가. SQL Editor(관리자)와 서버 관리자 키만.
revoke all on function public.fix_place_categories(text) from public, anon, authenticated;
grant execute on function public.fix_place_categories(text) to service_role;
