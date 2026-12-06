-- ============================================================================
-- 카테고리 보정 1차 (상호명 키워드) — ① 미리보기 (DB 는 바뀌지 않음)
-- Supabase SQL Editor 에 통째로 붙여넣고 Run.
-- 결과: [합계] 바뀔 카테고리별 건수 → [변경 전→후] 조합별 건수 → [샘플] 30건 (카테고리별 6건)
-- 실제 반영은 fix_categories_apply.sql (규칙은 두 파일이 똑같아야 한다)
--
-- 규칙
--  1) 상호명 공백 제거·소문자 후, 지명·지점명(해운대 우동점, 중화동, ○○호반점), 비음식 카페(키즈카페 등),
--     한식 메뉴(순대국밥, 한우오마카세, 돼지스테이크)를 먼저 지운다.
--  2) 한식 메뉴 단어(국밥·찌개·칼국수·순두부·갈비·고기 …)가 함께 있으면 건너뛴다.
--  3) 한 업종만 걸리면 그 업종. 두 업종이면 양식+카페 → 카페, 분식+(일식·카페·양식) → 분식, 나머지는 건너뛴다.
--  4) 약한 키워드(우동·소바 / 타코 / 순대)만 걸리면 지금 '기타'인 매장만 바꾼다.
--  ※ '중화'는 단독 키워드로 쓰지 않는다 ("봄마중화덕생선구이" 오탐) — '중화요리'만.
--  ※ '밥버거'는 분식, '타코야키'는 일식 ('버거'·'타코'로 양식 처리되지 않게).
-- ============================================================================
set statement_timeout = '5min';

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
)
select "구분", "변경 전", "변경 후", "건수", "상호명"
from (
  select 1 as ord, '합계' as "구분", null::text as "변경 전", new_category as "변경 후", count(*)::int as "건수", null::text as "상호명"
  from changes group by new_category
  union all
  select 2, '변경 전→후', old_category, new_category, count(*)::int, null
  from changes group by old_category, new_category
  union all
  select 3, '샘플', old_category, new_category, null, name
  from (
    select *, row_number() over (partition by new_category order by md5(id::text)) as rn from changes
  ) x
  where rn <= 6
) r
order by ord, "건수" desc nulls last, "변경 후", "상호명";
