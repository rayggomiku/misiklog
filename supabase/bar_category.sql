-- '술집' 카테고리 분류 (Supabase SQL Editor 에서 실행)
-- 카테고리가 '기타'인 매장 중 상호명에 술집 키워드가 있으면 category = '술집' 으로 옮긴다. 세부 분류(호프/바/포차)는 없음.
-- 여러 번 실행해도 안전 (이미 술집인 곳은 건드리지 않음).

-- 1) 미리보기 (몇 곳이 바뀌는지 + 샘플)
select count(*) as 바뀔_매장수
from public.places
where category = '기타'
  and (name ~* '(호프|주점|포차|포장마차|맥주|비어|막걸리|와인|이자카야|술집|칵테일|펍|pub|beer|wine)'
       or name ~ '바$' or name ~* '(^|\s)(bar|바)(\s|$)');

-- 2) 실제 반영
update public.places
set category = '술집'
where category = '기타'
  and (name ~* '(호프|주점|포차|포장마차|맥주|비어|막걸리|와인|이자카야|술집|칵테일|펍|pub|beer|wine)'
       or name ~ '바$' or name ~* '(^|\s)(bar|바)(\s|$)');
