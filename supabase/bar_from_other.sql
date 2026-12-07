-- ============================================================================
-- '기타' 에 섞인 술집(호프 · 펍 · 바 · 포차 · 주점 …)을 '술집' 으로 옮기기 — Supabase SQL Editor
-- (bar_category.sql 의 보강판: 키워드를 늘리고 '바' 로 끝나는 비(非)술집 이름을 제외. 여러 번 실행해도 안전)
--
-- [1단계] 아래 ① 을 Run → 판정 함수 생성 + 실행 전 건수 · 바뀔 매장 예시 확인
-- [2단계] ② UPDATE 를 Run (시간 초과가 나면 ②-a · ②-b 두 줄로 나눠서)
-- [3단계] ③ 으로 실행 후 건수 확인 → 함수 삭제
--
-- 판정 (상호명, 공백 무시 · 영문 대소문자 무시)
--  - 술집 키워드: 호프 · 맥주 · 비어 · 펍 · 와인바 · 와인 · 포차 · 포장마차 · 술집 · 막걸리 · 이자카야 · 선술집
--                 · 칵테일 · 하이볼 · 위스키 · pub · beer · wine · bar
--  - '주점' : 지점 이름(아주점 · 영주점 · 여주점 · 원주점 · 전주점 …)과 헷갈리므로 그런 경우는 빼고
--           노래주점 · 단란주점 · 가요주점 · 민속주점 · 유흥주점 처럼 확실한 건 항상 포함
--  - '바' : 이름이 '바' 로 끝나거나(○○바) 띄어 쓴 '바' 단어일 때만
--           단, 샐러드바 · 주스바 · 디저트바 · 포케바 · 스시바 · 커피바 · 브런치바 같은 음식점 · 카페는 제외
-- ============================================================================

-- ① 판정 함수 + 실행 전 확인 ------------------------------------------------
create or replace function public.is_bar_name(p_name text)
returns boolean
language sql
immutable
as $$
  select
    regexp_replace(p_name, '\s', '', 'g') ~*
      '(호프|맥주|비어|펍|와인|포차|포장마차|술집|막걸리|이자카야|선술집|칵테일|하이볼|위스키|pub|beer|wine|bar)'
    or regexp_replace(p_name, '\s', '', 'g') ~ '(가요|노래|단란|유흥|민속|라이브|실내)주점'
    or (
      regexp_replace(p_name, '\s', '', 'g') ~ '주점'
      and regexp_replace(p_name, '\s', '', 'g') !~ '(아|영|여|원|전|광|청|충|경|상|나|공|진|양|제|파|김|천|온)주점'
    )
    or (
      (p_name ~ '바\s*$' or p_name ~ '(^|\s)바(\s|$)')
      and regexp_replace(p_name, '\s', '', 'g') !~
        '(샐러드|주스|쥬스|디저트|요거트|요거|포케|스시|초밥|누들|샌드위치|브런치|커피|에스프레소|티|젤라또|밀크|아이스크림|과일|빙수|오니기리|라멘|우동|덮밥|김밥|샤브|알|크로|클로|죠스|라)바$'
    )
$$;

-- 실행 전: '기타' · '술집' 매장 수
select category, count(*) as 매장수
from public.places
where category in ('기타', '술집')
group by category;

-- 실행 전: '술집' 으로 바뀔 매장 수
select count(*) as 바뀔_매장수
from public.places
where category = '기타' and public.is_bar_name(name);

-- 실행 전: 바뀔 매장 예시 50곳
select name, address
from public.places
where category = '기타' and public.is_bar_name(name)
limit 50;


-- ② 실제 반영 ---------------------------------------------------------------
update public.places
   set category = '술집'
 where category = '기타'
   and public.is_bar_name(name);

-- ②-a · ②-b : ② 가 시간 초과로 끊기면 이 두 줄을 하나씩 (매장 id 앞 절반 / 뒤 절반)
-- update public.places set category = '술집' where id <  '80000000-0000-0000-0000-000000000000' and category = '기타' and public.is_bar_name(name);
-- update public.places set category = '술집' where id >= '80000000-0000-0000-0000-000000000000' and category = '기타' and public.is_bar_name(name);


-- ③ 실행 후 확인 · 정리 -----------------------------------------------------
-- select category, count(*) as 매장수 from public.places where category in ('기타', '술집') group by category;
-- select count(*) as 남은_술집후보 from public.places where category = '기타' and public.is_bar_name(name);  -- 0 이면 완료
-- drop function public.is_bar_name(text);
