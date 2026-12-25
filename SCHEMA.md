# Spoonmark DB 스키마 (Supabase)

> DB 쿼리를 작성할 때는 반드시 이 문서의 테이블·컬럼명을 그대로 사용한다.
> 원본 SQL: `supabase/schema.sql`, `supabase/storage.sql` (추가분만 따로: 메뉴·가격 `supabase/menus.sql`, 명예의 전당 `supabase/hall_of_fame.sql`, 칭호·뱃지 `supabase/badges.sql`, 스푼 등급·가중치 별점 `supabase/spoon_grade.sql` (9단계 개편 `supabase/spoon_grade_9.sql`), 검색 인덱스 `supabase/search_perf.sql`, 상호명 검색용 정규화 칸 `supabase/search_normalized.sql` (4단계로 나눠 실행), 메뉴판 사진·AI 추출 기록 `supabase/menu_photos.sql`, 리뷰·가게 신고 `supabase/reports.sql`, 참고 별점 공개 `supabase/reference_rating.sql`, 메뉴 누구나 수정 `supabase/menus_open_edit.sql`, 탈퇴 점검 `supabase/withdraw_fix.sql`, 술집 분류 `supabase/bar_category.sql`, 가게 정보 수정 `supabase/place_edits.sql`, 고깃집·해산물·회 분류 `supabase/meat_seafood_categories.sql`, 베타 별점(베이지안 보정·평점 가중치 분리) `supabase/beta_rating.sql` — place_stats · recalc_reviewer_grade 최신 정의, 리뷰 사진 여러 장·추천 메뉴 2개 `supabase/review_multi.sql`, 기타→술집 보강 분류 `supabase/bar_from_other.sql`, 빠른 별점 날짜 미지정·가중치 하향 `supabase/quick_rating.sql` — **place_stats 최신 정의**, 별점 보정 기준점 3.20 → 3.00 `supabase/rating_prior_3.sql` — **rating_prior_score 최신 정의** (운영 DB 에는 이 파일만 실행), 내 기록 수 상위 % `supabase/record_percentile.sql`, 치킨·햄버거·피자 분류 `supabase/menu_categories_chicken_burger_pizza.sql` — **update_place_info 최신 정의**, 영업시간 `supabase/business_hours.sql`, 운영자 권한·신고 처리 `supabase/supervisor_reports.sql`, 운영자 닉네임 초기화 `supabase/supervisor_nickname_reset.sql`, 초기화 이력·재사용 금지·되돌리기 `supabase/nickname_reset_logs.sql` — **reset_user_nickname 최신 정의**, 알림함·운영자 알림 발송·신고 처리 결과 알림 `supabase/notifications.sql`, 이용 제한(리뷰 작성·닉네임 변경) `supabase/user_sanctions.sql`, 이용 제한 알림 `supabase/sanction_notifications.sql`, 탈퇴 속도용 작성자 칸 인덱스 `supabase/withdraw_perf.sql`, 회원 비공개 칸 보호·신고 접수 칸 제한 `supabase/users_privacy.sql` (schema.sql 을 다시 실행했다면 이것도 다시), 메뉴 변경 기록·닉네임/사진 주소/가게 값 DB 검사·AI 횟수 선차감 `supabase/input_guards.sql` (**맨 마지막에 실행**), 신고 처리한 운영자 탈퇴 실패 수정(`stamp_report_review` 최신 정의) `supabase/withdraw_report_fix.sql`, 약관·개인정보처리방침 동의 버전·시각 `supabase/terms_consent.sql`, 우리 동네 설정 `supabase/my_town.sql`, 내 주변 반경 매장 거리순 RPC `nearby_places(p_lat, p_lng, p_radius_km)` → places 기본 칸 + `distance_m` (누구나 실행, 앱은 `.lte('distance_m')·.order('distance_m')·.range()` 로 100곳씩) `supabase/nearby_places.sql`, '요즘 핫' 매장별 최근 북마크 수 RPC `recent_bookmark_counts(p_since timestamptz)` → `place_id, bookmark_count` (security definer — bookmarks 는 본인만 조회 가능해서 개수만 돌려줌, 최대 90일, anon·authenticated 실행) + 매장별 전체 찜 수 RPC `place_bookmark_counts(p_place_ids uuid[])` → `place_id, bookmark_count` (한 번에 최대 1000곳, '찜 많은 순' 정렬 · "찜 N" — /hot · /explore · /search, `lib/placeRankings.ts` `fetchBookmarkCounts`) `supabase/hot_bookmarks.sql`, 맛플리 `supabase/matply.sql` — **`notify_report_result` · reports 신고 추가 정책 최신 정의**, 위 파일들 다음에 실행, 맛플리 액자 카드·새 인스타 이미지 `supabase/matply_frames.sql` — **`list_matplies` · `create_matply_export` 최신 정의**, matply.sql 다음에 실행, 외부 지도 연결 캐시·유저 확인 `supabase/external_links.sql` (`supervisor_reports.sql` 이후), 테스트 계정 표시·감사 로그 `supabase/account_separation.sql` — **`send_notification` · users 조회 정책 최신 정의**, 운영자 2단계 인증 강제 `supabase/supervisor_mfa.sql` — **`is_supervisor` 최신 정의** (운영자가 인증 앱을 등록한 뒤 맨 마지막에. `supervisor_reports.sql` 을 다시 실행했다면 이것도 다시))

> **외래키 인덱스 규칙**: users 를 참조하는 칸을 새로 만들면 그 칸 인덱스도 함께 만든다 (탈퇴 시 cascade·set null 이 테이블 전체를 훑지 않도록). 작성자·처리자처럼 null 이 많은 칸은 `where … is not null` 부분 인덱스. 점검 쿼리는 `withdraw_perf.sql` 맨 아래.

## 테이블

### users — 유저 프로필
소셜 로그인으로 `auth.users`에 가입되면 트리거(`on_auth_user_created`)가 자동으로 한 줄을 만든다. 앱에서 직접 insert 하지 않는다.

| 컬럼 | 타입 | 비고 |
| --- | --- | --- |
| id | uuid | PK, `auth.users.id` 참조 (유저 삭제 시 함께 삭제) |
| nickname | text | **중복 허용**(동명이인 가능), 첫 로그인 시 `미식가_xxxx` 자동 배정. 화면에는 닉네임만 표시 (식별 태그 없음 — 프로필 이동·팔로우 등은 모두 id 기준). 저장 전 화면에서 형식(2~12자) + 금지어·도배 검사 (`lib/nickname.ts` → `lib/nicknameFilter.ts`) |
| avatar_url | text | 소셜 프로필 이미지 |
| agreed_terms | boolean | 기본 false, not null. 온보딩 완료(필수 동의) 판정용 |
| terms_version | text | 동의한 이용약관 버전 (1~20자, `lib/terms.ts` `TERMS_OF_SERVICE.version`, `terms_consent.sql`). 온보딩 [시작하기] 때 저장 |
| terms_agreed_at | timestamptz | 이용약관 동의 시각. **앱이 보낸 값 무시** — 로그인 유저 요청으로 terms_version 이 바뀔 때 트리거(`users_stamp_consent`)가 now() 로 기록, 그대로면 원래 값 유지 |
| privacy_version | text | 동의한 개인정보처리방침 버전 (`PRIVACY_POLICY.version`) |
| privacy_agreed_at | timestamptz | 개인정보처리방침 동의 시각 (terms_agreed_at 과 같은 방식). 버전 칸은 로그인 유저가 null 로 지울 수 없음 |
| equipped_badge | text | 이름 옆 대표 항목 1개. 히든 뱃지 `'badge:<id>'` / 활동 칭호 `'title:<id>'` / 미장착 null. 형식 check: `badge:` 또는 `title:` + 영문 소문자·숫자·밑줄 1~40자. id 목록은 `lib/badges.ts`, `lib/activityTitles.ts` |
| reviewer_level | integer | not null, 기본 1, 1~9. 스푼 등급 — 활동 전반 점수(리뷰 활동 + 메뉴 등록 + 메뉴판 사진 제보) 기준 (1 새싹 · 2 오렌지 · 3 실버 · 4 골드 · 5 플래티넘 · 6 에메랄드 · 7 다이아 · 8 블랙 · 9 마스터 — 신뢰도 0·30·100·250·500·800·1800·3500·6000점부터, 기본 가중치 0.60·0.80·1.00·1.20·1.40·1.55·1.70·1.85·2.00, `spoon_grade_9.sql`). **앱에서 수정 불가** — DB가 자동 계산 |
| trust_weight | numeric(3,2) | not null, 기본 0.60, 0.30~2.00. 공식 별점 가중치. **리뷰 활동 점수만**(방문 식당 수·사진·30자 이상 리뷰·받은 좋아요, 복붙 제외)으로 스푼 단계표를 적용한 기본 가중치 − 복붙(20자 이상 3회+)·편향(리뷰 5개+ 표준편차 0.2 미만) 패널티 각 0.30. 메뉴 등록·메뉴판 사진은 반영 안 함 (`beta_rating.sql`). **앱에서 수정 불가** — DB가 자동 계산 |
| role | text | not null, 기본 `'user'`. `'user'` / `'supervisor'`(운영자) (`supervisor_reports.sql`). **앱에서 수정 불가** — 로그인 유저 요청으로 바꾸면 트리거(`users_guard_role`)가 원래 값으로 되돌림. 지정·해제는 SQL Editor 에서 `update public.users set role = 'supervisor' where id = '…'` (서버 키 service_role 로도 불가 — 42501, `account_separation.sql`) |
| is_test_account | boolean | not null, 기본 false. 테스트 계정 표시 (`account_separation.sql`). **비공개 칸, SQL Editor 에서만 변경**. true 면 운영자가 될 수 없고(check `users_test_account_not_supervisor`) 프로필이 본인·운영자에게만 보인다. 남긴 별점은 place_stats 에 그대로 포함 |
| review_suspended_until | timestamptz | 리뷰 작성 제한 만료 시각 (`user_sanctions.sql`). 이 시각이 지나면 자동으로 풀림 (now() 와 비교) |
| review_suspended_permanently | boolean | not null, 기본 false. true 면 영구 리뷰 작성 제한 |
| nickname_lock_until | timestamptz | 닉네임 변경 제한 만료 시각. 지나면 자동으로 풀림 |
| nickname_lock_permanently | boolean | not null, 기본 false. true 면 영구 닉네임 변경 제한 |
| town_sido | text | '우리 동네' 시·도 (예 `대구광역시`, `my_town.sql`). 홈 [우리 동네] 탭 · /explore 동네 리스트. 미설정이면 town_* 6칸 모두 null, 설정이면 모두 채움 (check `users_town_check`) |
| town_sigungu | text | 우리 동네 시·군·구 (예 `수성구`, `수원시 장안구`) |
| town_dong | text | 우리 동네 읍·면·동 이름 (예 `고산1동`, 법정동 이름 묶음 `성수동`). 화면 탭 표시 "고산1동 ▾" |
| town_lat | double precision | 동 중심 위도 (33~39). **매장 조회 기준** — 동 이름이 아니라 이 좌표 + 반경으로 찾는다 |
| town_lng | double precision | 동 중심 경도 (124~132) |
| town_step | smallint | 범위 단계 1~4: 1 내 동네만(1km) · 2 가까운 동네(2.5km, 기본) · 3 주변 동네까지(5km) · 4 넓은 동네(9km) (`lib/myTown.ts` `TOWN_STEPS`) |
| created_at | timestamptz | 기본 now() |

> **공개 칸 / 비공개 칸** (`users_privacy.sql`): users 에서 직접 select 할 수 있는 칸은 `id, nickname, avatar_url, agreed_terms, equipped_badge, reviewer_level, trust_weight, created_at` 뿐이다. 나머지(role · is_test_account · town_* · 이용 제한 4칸 · 약관 동의 버전·시각)를 select·필터에 쓰거나 `select('*')` 하면 **42501** 로 실패한다. 새 칸은 기본이 비공개 — 공개하려면 그 파일의 GRANT 에 추가.
> - **RPC `get_my_account()`** (security definer, `authenticated` 만): 본인의 role · town_* 6칸 · 이용 제한 4칸 한 줄. 앱은 `lib/myAccount.ts` `fetchMyAccount` 로만 부른다.
> - **RPC `get_user_sanctions(p_user_ids uuid[])`** → `id` + 이용 제한 4칸 (security definer, **운영자만** — 아니면 42501). 신고 관리 화면용.

> **우리 동네**(`lib/myTown.ts`): 비로그인은 이 기기 localStorage(`spoonmark:my-town`)에만, 로그인하면 town_* 칸에도 저장(본인 수정 RLS 그대로). 접속 시 계정 값이 있으면 기기 값을 덮어쓰고, 계정에 없고 기기에만 있으면 계정으로 올린다 (`syncMyTown`). 읍·면·동 목록은 정적 파일 `public/geo/korea-dong.json` (`scripts/build-dongs.mjs`, vuski/admdongkor 행정동 중심 좌표 + '성수1가1동…' → '성수동' 같은 법정동 이름 묶음). /explore 주소: `?region=우리동네&town=&sido=&sgg=&lat=&lng=&step=` (옛 `우리 동네` 값도 인식).
> **다른 지역**(`lib/otherRegion.ts`, 홈 4번째 탭): 여행·약속용 임시 지역이라 **DB 에 저장하지 않는다** — sessionStorage(`spoonmark:other-region`)와 /explore 주소(`?region=다른 지역&rk=&rname=&rsido=&rsgg=&olat=&olng=&okm=`)에만. town_* 칸·우리동네 localStorage 는 건드리지 않는다. 시·도/시·군·구 판정은 매장 좌표에서 가장 가까운 행정동(`korea-dong.json`) 기준.

> **이용 제한 칸 4개는 앱에서 수정 불가** — 로그인 유저 요청으로 바꾸면 트리거(`users_guard_sanctions`)가 원래 값으로 되돌림. 운영자는 `apply_user_sanction` / `lift_user_sanction` RPC 로만 바꾼다. 사유는 users 가 아니라 `user_sanction_logs` 에.
> 판정 함수 `sanction_active(permanent, until)` = 영구이거나 until > now(). 화면 판정·안내는 `lib/sanctions.ts` (`fetchUserSanctions`, `activeSanctions`), 안내 박스 `components/SanctionNotice.tsx`.

> **운영자 확인**: DB 함수 `is_supervisor()` (security definer, 지금 로그인한 유저가 supervisor 인지) — RLS 정책·운영자 RPC 의 단일 기준. `supervisor_mfa.sql` 실행 후에는 **2단계 인증을 마친 로그인(토큰 `aal` = `aal2`)일 때만 true**. `anon` 은 실행 권한이 없으므로 정책에 쓸 땐 `to authenticated` 로 나눈다. 화면에서는 `fetchMyAccount` 로 본인 role 을 읽어 설정 > 운영 메뉴 노출, `/admin/*` 는 서버에서 role + aal 확인 (`lib/adminGuard.ts`, `components/admin/AdminPage.tsx`). 이메일로 판정하지 않는다. 계정 분리 기준은 `docs/account-separation.md`.

**RPC `reset_user_nickname(p_user_id uuid, p_report_id uuid default null, p_note text default null)` → text** (`supervisor_nickname_reset.sql`, security definer, `authenticated` 만 실행 · anon 불가)
- **운영자만** (아니면 42501) 다른 유저의 nickname 을 `미식가_xxxx`(앱 `generateRandomNickname` 과 같은 글자 규칙, 다른 유저와 겹치면 재생성)로 바꾸고 새 닉네임을 돌려준다. 회원 없음 P0002 / 메모 500자 초과 22023.
- `p_report_id` 를 주면 그 신고를 `resolved` 로 바꾸고 `resolution_note` = p_note (비우면 기본 문구). 처리자·시각은 `reports_stamp_review` 트리거가 기록.
- 일반 유저의 users 수정은 여전히 '본인만', role 은 `users_guard_role` 로 보호. 화면: 신고 관리 리뷰 신고 카드의 [닉네임 초기화].
- 최신 정의(`nickname_reset_logs.sql`): 원래 닉네임을 `nickname_reset_logs` 에 남기고, 새 닉네임은 차단 닉네임도 피한다.

### nickname_reset_logs — 운영자 닉네임 초기화 이력 (`nickname_reset_logs.sql`)
| 컬럼 | 타입 | 비고 |
| --- | --- | --- |
| id | uuid | PK, 자동 생성 |
| target_user_id | uuid | not null, 초기화된 유저, `users.id` 참조 (cascade) |
| previous_nickname | text | not null, 초기화 전 닉네임 — **되돌리기 전까지 누구도 다시 쓸 수 없음** |
| reset_nickname | text | not null, 바뀐 랜덤 닉네임 (`미식가_xxxx`) |
| reset_by | uuid | 초기화한 운영자, `users.id` 참조, 유저 삭제 시 null |
| reset_at | timestamptz | not null, 기본 now() |
| reverted_at | timestamptz | 되돌린 시각 (null = 아직 차단 중) |
| reverted_by | uuid | 되돌린 운영자, `users.id` 참조, 유저 삭제 시 null |
| report_id | uuid | 근거 신고, `reports.id` 참조, 신고 삭제 시 null |

- **운영자만 조회**, 쓰기 정책 없음 — `reset_user_nickname` · `revert_nickname_reset` RPC 만 기록한다.
- **재사용 금지**: `reverted_at is null` 인 기록의 previous_nickname 과 같은 닉네임(대소문자·앞뒤 공백 무시)으로 바꾸면 users 트리거(`users_guard_blocked_nickname`)가 에러 **SM001** 로 거부 (로그인 유저 요청만 검사 — 운영자 RPC·SQL Editor 는 통과). 화면 안내 문구·판별은 `lib/nickname.ts` (`BLOCKED_NICKNAME_MESSAGE`, `isBlockedNicknameError`, 저장 전 확인 `isNicknameBlocked`).
- **RPC `is_nickname_blocked(p_nickname text)` → boolean** (security definer, `authenticated` 만): 차단 닉네임인지 true/false 만 (마이페이지에서 닉네임 저장 직전에 사용).
- **RPC `revert_nickname_reset(p_log_id uuid)` → text** (security definer, `authenticated` 만, **운영자만** — 아니면 42501): reverted_at = now(), reverted_by = auth.uid() 로 차단 해제 + 대상 유저 nickname 을 previous_nickname 으로 복구, 복구한 닉네임 반환. 기록 없음 P0002 / 이미 되돌림 22023 / 다른 유저가 그 닉네임을 쓰는 중 **SM002** (에러 시 아무것도 바뀌지 않음). 기록에 report_id 가 있으면 그 신고를 `status = 'pending'`, `resolution_note = null` 로 되돌린다 (reviewed_by·reviewed_at 은 `reports_stamp_review` 트리거가 비움).
- 화면: 신고 관리 리뷰 신고 카드 — 작성자의 되돌리지 않은 최신 기록이 있으면 "원래 → 새 닉네임" 박스 + [되돌리기].

> **스푼 등급 자동 계산**: 리뷰 작성·수정·삭제, 받은 좋아요 추가·취소, 메뉴 등록·삭제, 메뉴판 사진 추가·삭제 때 트리거가 `recalc_reviewer_grade(user_id)` 를 실행해 `reviewer_level`·`trust_weight` 를 갱신한다.
> 신뢰도 점수 자체는 저장하지 않는다(비공개). 규칙·등급 이름·영향력 문구는 `lib/spoonGrade.ts` (숫자를 바꿀 땐 SQL 도 함께).
> 로그인 유저가 users 를 update 해도 이 두 칸은 트리거(`users_guard_reviewer_grade`)가 원래 값으로 되돌린다. `recalc_reviewer_grade` 는 앱에서 직접 호출 불가.

> 리뷰 작성자에 장착 항목을 함께 붙일 때: `user:users!reviews_user_id_fkey(nickname, avatar_url, equipped_badge)`

**RPC `get_my_record_percentile()` → int** (`record_percentile.sql`, security definer, `authenticated` 만 실행 · anon 불가): 로그인 유저의 리뷰 수가 전체 가입자(users) 중 상위 몇 %인지 1~100 정수만 반환 (순위 = 나보다 리뷰가 많은 유저 수 + 1, `ceil(순위×100/가입자 수)`, 가입자 1명·1등이면 1). 비로그인이면 null. 화면: 마이페이지 [나의 기록] 활동 칭호 아래 "… · 상위 M%"

### places — 식당
| 컬럼 | 타입 | 비고 |
| --- | --- | --- |
| id | uuid | PK, 자동 생성 |
| name | text | not null, 인덱스 |
| normalized_name | text (collate "C") | **검색 전용, 화면에 표시하지 않음** (`search_normalized.sql`). name 에서 공백·기호·법인 표시·운영사 이름을 빼고 브랜드 표기를 통일한 값 (지점명은 유지). 트리거(`places_set_normalized_name`)가 자동 계산 — 앱이 보낸 값 무시. DB 함수 `normalize_place_name` 과 앱 `lib/searchNormalize.ts` `normalizePlaceName` 의 규칙이 같아야 함. 검색은 `lib/placeSearch.ts` `fetchPlacesByName` (칸이 없으면 name 으로 검색) |
| category | text | not null, 기본 '기타'. 저장 값: 한식·고깃집·중식·일식·해산물·회·양식·치킨·햄버거·피자·분식·카페·술집·기타 (`lib/categories.ts`, 술집은 세부 분류 없음 — `supabase/bar_category.sql`, 보강 `supabase/bar_from_other.sql`). 고깃집·해산물·회는 상호명 키워드로 한식·중식·일식·술집·기타에서 일괄 분류 (`supabase/meat_seafood_categories.sql`), 홈 업종별 그리드에는 고깃집만 노출. 고깃집 보강 분류(한식·기타 → 고깃집, 갈비탕·국밥·곰탕·설렁탕·삼계탕·갈비찜·육개장·추어탕 등 탕/국밥/찜 위주 제외)는 `scripts/meat-rules.mjs` 규칙으로 `scripts/fix-meat-categories.mjs --dry-run / --apply` (CSV 재적재 시 `scripts/import-places.mjs` 에도 같은 규칙). 치킨·햄버거·피자는 상호명 키워드(버거·맥도날드… / 피자·도미노… / 치킨·통닭·교촌…)로 양식·기타·분식·한식·술집·일식·중식에서 햄버거 → 피자 → 치킨 순 일괄 분류 (`supabase/menu_categories_chicken_burger_pizza.sql`), 글로벌·아시안 목록에서는 제외. **화면에서는 '기타' 를 '글로벌·아시안' 으로 표시** — 저장은 계속 '기타', 조회는 `category = '글로벌·아시안'` + (술집·카페·치킨·햄버거·피자·해산물·회가 아니고) 상호명에 이국 음식 키워드(베트남·인도·태국·중동·지중해·멕시칸 등)가 있고 제외어(호프·주점·포차·펍·노래·당구·PC·참치·횟집·활어 등)가 없는 매장 (`categoryOrFilter` · `inCategory`). '기타' 라는 이유만으로는 넣지 않음. **화면에서는 '카페' 를 '카페/디저트' 로 표시** — 저장은 계속 '카페'(`categoryDbValue`), 조회는 '카페/디저트' · 옛 '카페'(링크·쿼리 파라미터) 모두 `category = '카페'` 로 (`categoryLabel` · `categoryOrFilter` · `inCategory`, `lib/categories.ts` `CAFE_CATEGORY` · `LEGACY_CAFE`). update_place_info 에는 '카페' 로 보내므로 SQL 변경 없음. 한식·일식·양식·분식으로 잘못 저장된 쌀국수·베트남·팟타이 전문점은 `scripts/fix-global-categories.mjs --dry-run / --apply` 로 '기타'(= 글로벌·아시안)로 보정 (규칙 `scripts/global-rules.mjs`, CSV 재적재 시 `scripts/import-places.mjs` 에도 같은 규칙). 홈 [메뉴별]은 칸 없이 상호명 키워드로 찾음 (`lib/menuCategories.ts`) |
| address | text | 지번 주소 |
| road_address | text | 도로명 주소 |
| lat | double precision | not null, (lat, lng) 인덱스 |
| lng | double precision | not null |
| is_user_created | boolean | 유저가 직접 등록한 식당이면 true (기본 false) |
| image_url | text | 매장 대표 사진 공개 URL (직접 등록 시 선택, `review-photos/{user_id}/places/...`) |
| created_by | uuid | `users.id` 참조, 유저 삭제 시 null |
| business_hours | text | 영업시간 자유 텍스트 (최대 300자, 줄바꿈 가능, `business_hours.sql`). 유저가 매장 안내문·검색 등으로 확인해 직접 입력, 없으면 null → "영업시간 정보 없음". 장소 직접 등록 때 함께 입력 가능(선택, 새 매장 insert 시에만 — `components/AddPlacePanel.tsx`). 등록 후에는 **`update_place_hours` RPC 로만 수정** |
| created_at | timestamptz | 기본 now() |

### reviews — 리뷰 (같은 식당에 여러 번 작성 가능)
| 컬럼 | 타입 | 비고 |
| --- | --- | --- |
| id | uuid | PK, 자동 생성 |
| user_id | uuid | not null, `users.id` 참조 (cascade) |
| place_id | uuid | not null, `places.id` 참조 (cascade) |
| rating | numeric(2,1) | not null, 0.5 ~ 5.0 |
| comment | text | 최대 500자 |
| photo_url | text | `review-photos` 버킷의 공개 URL. 사진이 여러 장이면 **첫 번째(대표) 사진** |
| photo_urls | text[] | 첨부 사진 전체 (첫 번째 포함, 최대 10장, `review_multi.sql`). 예전 리뷰는 null → 화면에서 `[photo_url]` 로 읽음 (`lib/reviewMedia.ts` `reviewPhotosOf`) |
| photo_tag | text | 사진 종류: `'음식'` / `'메뉴판'` / `'가게 내·외부'` 또는 null. **작성 화면의 분류 UI 는 없앴다** — 새 리뷰는 null, 예전 값은 신뢰도 가산에 그대로 반영 |
| visited_at | date | not null, 기본 오늘 (월까지만 입력한 경우 그 달 1일, 날짜 미지정이면 저장한 날 — 정렬용, 같은 매장에 더 이른 날짜를 적은 리뷰를 저장하면 그 날짜로 맞춰 앞서지 않게 함 `lib/reviews.ts` `keepUndatedBehind`) |
| visited_precision | text | not null, 기본 'day'. `'day'`=연·월·일 / `'month'`=월까지만 / `'none'`=날짜 미지정(빠른 별점, `quick_rating.sql`) → 화면 표시 "2026.12.05" / "2026.12" / "날짜 미지정" (`lib/visitDate.ts`). 미지정 기록은 리뷰 수정 화면에서 언제든 날짜 입력 가능 |
| is_quick | boolean | not null, 기본 false. 빠른 별점 화면에서 저장한 기록이면 true (`quick_rating.sql`) |
| quick_only | boolean | **DB 자동 계산 칸(generated)** = is_quick 이고 comment 가 비어 있고 photo_url 이 null. 앱에서 쓰지 않음. 나중에 코멘트·사진을 넣으면 자동으로 false |
| visit_count | integer | not null, 기본 1, 1 이상 (작성 시 내 기존 리뷰 수 + 1 로 자동 고정). 별점만 있는 빠른 별점(날짜 미지정 · 코멘트·사진·메뉴·가격대 없음)은 세지 않으며, 같은 매장에 정식 리뷰를 쓰면 새 행을 만들지 않고 그 행을 정식 리뷰로 바꾼다 (is_quick = false, `isBareQuickRating`) |
| recommended_menu | text | 추천 메뉴명 (선택, 최대 30자) — 첫 번째. place_menus 에 없으면 리뷰 저장 시 메뉴로도 자동 등록 |
| recommended_menu_2 | text | 두 번째 추천 메뉴 (선택, 최대 30자, `review_multi.sql`). 리뷰당 최대 2개 — 읽을 때는 `reviewMenusOf` |
| price_range | text | 1인당 가격대 (선택): `'1만원 미만'` / `'1~1.5만원'` / `'1.5~2만원'` / `'2~3만원'` / `'3~5만원'` / `'5만원 이상'` |
| hall_of_fame_note | text | 명예의 전당 전용 한 줄 평 (최대 40자). comment 와 별개. 5.0점 매장의 **내 최신 리뷰**에 저장 |
| hall_of_fame_photo_url | text | 명예의 전당에 보여줄 사진 (직접 선택). 내 리뷰 사진 URL 또는 갤러리 업로드 `review-photos/{user_id}/hall-of-fame/...`. 비우면 매장 사진 → 내 리뷰 사진 순으로 자동 |
| created_at | timestamptz | 기본 now() |

**5.0점 슬롯(인생 맛집, 최대 5곳)**: 내 리뷰 중 매장별 가장 최근 리뷰(`visited_at` → `created_at` 순)의 rating 이 5.0 인 서로 다른 매장 수. 계산은 `lib/ratingGuide.ts` (DB 제약 없음, 화면에서 관리).

### place_menus — 매장 메뉴 (유저 직접 등록)
| 컬럼 | 타입 | 비고 |
| --- | --- | --- |
| id | uuid | PK, 자동 생성 |
| place_id | uuid | not null, `places.id` 참조 (cascade) |
| name | text | not null, 1~30자 |
| price | integer | 원 단위, 0 이상. 모르면 null → "가격 정보 없음" |
| note | text | 짧은 메모, 최대 50자 |
| created_by | uuid | 처음 등록한 사람. 기본 `auth.uid()`, `users.id` 참조, 유저 삭제 시 null. **수정해도 바뀌지 않음** (트리거 `place_menus_keep_creator`) |
| created_at | timestamptz | 기본 now() (수정해도 고정) |

**로그인 유저라면 누구나 추가·수정·삭제** (함께 고치는 메뉴판, `menus_open_edit.sql`). 수정 시 created_by·created_at·place_id 는 트리거가 원래 값으로 고정.
같은 매장 안에서 **공백 제거 + 소문자 기준 같은 이름은 한 번만** (unique index `place_menus_place_name_key`, 중복 시 에러 23505).
메뉴의 '추천 N' 은 그 매장 reviews.recommended_menu 를 같은 기준(공백 제거·소문자)으로 세어 화면에서 계산한다.

### place_menu_logs — 메뉴 수정·삭제 기록 (`input_guards.sql`)
| 컬럼 | 타입 | 비고 |
| --- | --- | --- |
| id | uuid | PK, 자동 생성 |
| place_id | uuid | not null, `places.id` 참조 (cascade) |
| menu_id | uuid | not null, 대상 메뉴 id (외래키 없음 — 지워져도 기록은 남음) |
| user_id | uuid | 고치거나 지운 사람, `users.id` 참조, 유저 삭제 시 null |
| action | text | not null, `'update'` / `'delete'` |
| prev_name / new_name | text | 변경 전·후 이름 (삭제면 new_* 는 모두 null) |
| prev_price / new_price | integer | 변경 전·후 가격 |
| prev_note / new_note | text | 변경 전·후 메모 |
| menu_created_by | uuid | 처음 등록한 사람 (복구용), `users.id` 참조, 유저 삭제 시 null |
| menu_created_at | timestamptz | 메뉴를 처음 등록한 시각 (복구용) |
| created_at | timestamptz | not null, 기본 now() |

**운영자만 조회**, 쓰기는 트리거(`place_menus_log_change`)만. 로그인 유저의 변경만 남는다. 대량 삭제 복구 쿼리는 `input_guards.sql` 맨 아래.

> **DB 입력 검사** (`input_guards.sql`, 로그인 유저가 새로 넣거나 바꾼 값만): 닉네임 형식·금지어 **SM005** (`lib/nicknameFilter.ts` 와 단어 목록을 함께 관리) / 사진 주소(avatar_url · photo_url · photo_urls · hall_of_fame_photo_url · image_url)는 우리 `review-photos` 공개 URL 만 **SM006** (가입 때 avatar_url 은 카카오·구글 주소도 허용) / 리뷰 place_id 변경 불가 **SM007** / places 이름 1~60자 · 주소 200자 · 표준 분류 · 위도 33~39 · 경도 124~132 **22023**.

### place_menu_photos — 메뉴판 사진 제보
| 컬럼 | 타입 | 비고 |
| --- | --- | --- |
| id | uuid | PK, 자동 생성 |
| place_id | uuid | not null, `places.id` 참조 (cascade) |
| user_id | uuid | 올린 사람, 기본 `auth.uid()`, `users.id` 참조, 유저 삭제 시 null (사진은 남고 "탈퇴한 회원 제보") |
| photo_url | text | not null. `review-photos/{user_id}/menus/{uuid}.jpg` 공개 URL |
| bonus_type | text | `first` / `refresh` / `none` (기본 none). **DB 트리거가 저장 시 자동 결정** — 앱이 보낸 값은 무시 |
| created_at | timestamptz | not null, 기본 now() (트리거가 now() 로 고정) |

- 보너스 판정(`set_menu_photo_bonus`): 그 매장 메뉴판 사진 0장 → `first` (+8점) / 마지막 사진이 6개월 이상 전 → `refresh` (+4점) / 그 외 → `none` (0점, 등록은 가능). 보너스 합계는 최대 120점까지 신뢰도 점수에 반영.
- 수정 불가(정책 없음). 추가·삭제 시 올린 사람의 스푼 등급 재계산.
- 명예 크레딧 표시: `user:users!place_menu_photos_user_id_fkey(nickname)` → "YYYY.MM · @닉네임 님 제보"

### menu_extract_logs — AI 메뉴판 추출 호출 기록 (호출 제한용)
| 컬럼 | 타입 | 비고 |
| --- | --- | --- |
| id | bigint | PK, identity |
| user_id | uuid | not null, 기본 `auth.uid()`, `users.id` 참조 (cascade) |
| created_at | timestamptz | not null, 기본 now() |

`/api/extract-menu` 가 AI 호출 **전에** RPC `claim_menu_extract()` → bigint (`input_guards.sql`, `authenticated` 만) 로 한 줄 기록한다. 최근 24시간에 5줄 이상이면 null(거절). AI 가 실패하면 서버(secret key)가 그 줄을 지워 돌려준다. 본인 기록만 조회·추가, 수정·삭제 불가.
AI 는 서버 환경변수 `GEMINI_API_KEY` (모델 기본 gemini-3.5-flash-lite, `GEMINI_MODEL` 로 변경 가능) 사용 — **NEXT_PUBLIC_ 금지**. 키가 없거나 실패해도 메뉴판 사진 업로드는 그대로 완료.

### reports — 리뷰·가게 신고
| 컬럼 | 타입 | 비고 |
| --- | --- | --- |
| id | uuid | PK, 자동 생성 |
| reporter_id | uuid | not null, 신고한 사람, 기본 `auth.uid()`, `users.id` 참조 (cascade — 탈퇴하면 신고 내역도 삭제) |
| target_type | text | not null, `'review'` / `'place'` / `'matply'` / `'matply_comment'` (`matply.sql`) |
| target_id | uuid | not null, 신고 대상 id (reviews.id · places.id · matplies.id · matply_comments.id, 외래키 없음 — 대상이 지워져도 신고는 남음) |
| reason | text | not null, 1~30자. 리뷰 사유: `'욕설·비방'` / `'광고·홍보성 리뷰'` / `'허위 정보'` / `'부적절한 사진'` / `'기타'` (`components/ReportSheet.tsx`) |
| detail | text | 추가 내용 (선택, 최대 500자) |
| created_at | timestamptz | 기본 now() |
| status | text | not null, 기본 `'pending'`. `'pending'` 미처리 / `'resolved'` 처리 완료 / `'dismissed'` 반려 (`supervisor_reports.sql`) |
| reviewed_by | uuid | 처리한 운영자, `users.id` 참조, 유저 삭제 시 null. **DB 트리거(`reports_stamp_review`)가 기록** — 앱이 보낸 값 무시 |
| reviewed_at | timestamptz | 처리 시각. 트리거가 기록, 미처리로 되돌리면 null |
| resolution_note | text | 처리 메모 (선택, 최대 500자) |

unique `(reporter_id, target_type, target_id)` — 같은 대상을 두 번 신고할 수 없다 (중복 시 에러 23505). **내 리뷰는 신고 불가** (RLS).
일반 유저는 본인 신고만 조회 가능 → 화면에서 '신고함' 표시용. **운영자(supervisor)는 모든 신고 조회 + status·resolution_note 수정** (수정 가능 칸은 status·reviewed_by·reviewed_at·resolution_note 만 GRANT). 화면: `app/admin/reports/page.tsx`.
신고자 닉네임을 붙일 때는 외래키 지정: `reporter:users!reports_reporter_id_fkey(nickname)` (reviewed_by 때문에 users 와 두 갈래).

### notifications — 알림함 (`notifications.sql`)
| 컬럼 | 타입 | 비고 |
| --- | --- | --- |
| id | uuid | PK, 자동 생성 |
| user_id | uuid | not null, 받는 사람, `users.id` 참조 (cascade) |
| kind | text | not null, 기본 `'announcement'`. `'announcement'` 운영자 발송 / `'report_result'` 신고 처리 결과 / `'sanction'` 이용 제한 적용·해제 (`sanction_notifications.sql`) |
| title | text | not null, 1~50자 |
| body | text | not null, 1~500자 |
| link | text | 누르면 이동할 앱 안 경로 (선택, `/` 로 시작 · `//` 금지 · 최대 200자) |
| is_read | boolean | not null, 기본 false |
| read_at | timestamptz | 읽은 시각 |
| created_by | uuid | 보낸 운영자(신고 결과는 처리한 운영자), `users.id` 참조, 유저 삭제 시 null |
| created_at | timestamptz | not null, 기본 now() |

- **본인 알림만 조회**, 앱에서 바꿀 수 있는 칸은 `is_read`·`read_at` 뿐(본인 것만). **insert·delete 정책 없음** — 일반 유저는 알림을 만들 수 없다.
- **RPC `send_notification(p_title text, p_body text, p_link text default null, p_user_ids uuid[] default null)` → int** (security definer, `authenticated` 만 · anon 불가): **운영자만** (아니면 42501). `p_user_ids` 가 null 이면 전체 사용자, 목록이면 그 유저들에게, **빈 배열이면 거부**(22023). 보낸 알림 수 반환. 값 검사 실패 22023.
- **신고 처리 결과 자동 알림**: reports.status 가 `resolved`/`dismissed` 로 바뀌면 트리거(`reports_notify_result`)가 신고자에게 `report_result` 알림(이동 경로 `/settings/reports`)을 만든다 (`reset_user_nickname` 으로 처리된 신고 포함).
- **이용 제한 알림** (`sanction_notifications.sql`): `user_sanction_logs` 에 기록이 생기면 트리거(`user_sanction_logs_notify`)가 대상 유저에게 `sanction` 알림을 만든다. 적용 = 제한 종류 · "기간: N일 (YYYY.MM.DD HH:mm 까지, KST)" 또는 "영구 제한" · 사유(있으면), 해제 = 해제 안내. 이동 경로: 리뷰 작성 제한 `/write`, 닉네임 변경 제한 `/mypage?edit=1`. 두 종류를 한 번에 적용하면 알림도 2개.
- 화면: 홈 상단 🔔(안 읽은 수 배지) → `app/notifications/page.tsx` (열면 모두 읽음 처리) / 운영자 발송 `app/admin/notifications/page.tsx` (설정 > 운영 > 알림 발송, 알림함 [알림 발송]). 유틸 `lib/notifications.ts`.

### admin_audit_logs — 운영자 행위 감사 로그 (`account_separation.sql`)
| 컬럼 | 타입 | 비고 |
| --- | --- | --- |
| id | bigint | PK, identity |
| actor_id | uuid | 한 사람 (`auth.uid()`). SQL Editor·서버면 null. 탈퇴해도 남도록 **외래키 없음** |
| actor_kind | text | not null, `'user'` / `'service'`(서버 키) / `'database'`(SQL Editor 등) |
| actor_aal | text | 그때의 인증 단계 (`aal1` / `aal2`) |
| action | text | not null, `account.role_changed` · `account.test_flag_changed` · `account.supervisor_deleted` · `sanction.applied` · `sanction.lifted` · `nickname.reset` · `nickname.reverted` · `report.reviewed` · `notification.sent` · `content.review_deleted` · `content.matply_deleted` · `content.comment_deleted` · `content.team_pick_changed` |
| target_type / target_id | text / uuid | 대상 (외래키 없음) |
| metadata | jsonb | not null, 기본 `{}`. 바뀐 값·기록 번호·받은 사람 수 등 (닉네임·글 내용은 적지 않음) |
| created_at | timestamptz | not null, 기본 now() |

- **운영자만 조회**. 기록은 각 테이블의 DB 트리거가 자동으로 (`log_admin_action`, 앱에서 호출 불가 · service_role 만). **수정·삭제·truncate 는 누구도 불가** (트리거가 42501).
- 새 운영자 기능을 만들면 감사 로그 트리거도 함께 추가한다.

### user_sanction_logs — 이용 제한 이력·사유 (`user_sanctions.sql`)
| 컬럼 | 타입 | 비고 |
| --- | --- | --- |
| id | uuid | PK, 자동 생성 |
| target_user_id | uuid | not null, 제한 대상, `users.id` 참조 (cascade) |
| sanction_type | text | not null, `'review'` 리뷰 작성 제한 / `'nickname'` 닉네임 변경 제한 |
| action | text | not null, `'apply'` 적용 / `'lift'` 해제 |
| duration_days | integer | 3·7·14·30 또는 null (영구·해제) |
| permanent | boolean | not null, 기본 false |
| ends_at | timestamptz | 만료 시각 (영구·해제면 null) |
| reason | text | 제한 사유 (최대 200자, **제한된 본인에게 보여줌**) |
| report_id | uuid | 근거 신고, `reports.id` 참조, 신고 삭제 시 null |
| created_by | uuid | 처리한 운영자, `users.id` 참조, 유저 삭제 시 null |
| created_at | timestamptz | not null, 기본 now() |

- **본인 + 운영자만 조회**, 쓰기 정책 없음 — 아래 RPC 만 기록. 화면의 사유는 해당 종류의 가장 최근 `apply` 기록.
- **리뷰 작성 제한 중**: reviews INSERT 를 트리거(`reviews_guard_suspension`)가 에러 **SM003** 로 거부. 기존 리뷰 수정·삭제는 가능. 판정 RPC `is_review_suspended(p_user_id uuid)` → boolean (`authenticated` 만).
- **닉네임 변경 제한 중**: 로그인 유저 요청의 nickname 변경을 트리거(`users_guard_nickname_lock`)가 에러 **SM004** 로 거부. 처음 닉네임을 채우는 경우(이전 값 null)와 운영자 RPC(`reset_user_nickname` · `revert_nickname_reset`)는 통과.
- **RPC `apply_user_sanction(p_user_id uuid, p_types text[], p_days int default null, p_reason text default null, p_report_id uuid default null, p_note text default null)` → void** (security definer, `authenticated` 만, **운영자만** — 아니면 42501): p_types = `{review}` / `{nickname}` / 둘 다, p_days = 3·7·14·30 또는 null(영구). 이미 제한 중이면 새 기간으로 덮어씀. 본인·운영자 계정은 제한 불가 22023, 회원 없음 P0002. p_report_id 를 주면 그 신고를 `resolved` + resolution_note = p_note (비우면 기본 문구).
- **RPC `lift_user_sanction(p_user_id uuid, p_types text[])` → void** (운영자만): 해당 제한 칸을 비우고 `lift` 기록.
- 화면: 신고 관리 리뷰 신고 카드 [이용 제한] (기간 제재 없음/3/7/14/30일/영구 + 종류 + 사유) · 제한 중 표시와 [해제]. 제한된 유저: 기록하기 화면 차단 안내 (`components/WriteForm.tsx`), 마이페이지 프로필 수정·온보딩의 닉네임 입력 잠금.

### place_edit_logs — 가게 정보 수정 기록 (`place_edits.sql`)
| 컬럼 | 타입 | 비고 |
| --- | --- | --- |
| id | uuid | PK, 자동 생성 |
| place_id | uuid | not null, `places.id` 참조 (cascade) |
| user_id | uuid | 고친 사람, 기본 `auth.uid()`, `users.id` 참조, 유저 삭제 시 null |
| prev_category / new_category | text | 카테고리 변경 전·후 (바뀌지 않았으면 둘 다 null) |
| prev_name / new_name | text | 상호명 변경 전·후 (바뀌지 않았으면 null) |
| prev_address / new_address | text | 지번 주소 변경 전·후 (바뀌지 않았으면 null) |
| prev_hours / new_hours | text | 영업시간 변경 전·후 (`business_hours.sql`, 영업시간 수정 기록에만 채움) |
| created_at | timestamptz | not null, 기본 now() |

**앱에서 직접 쓰지 않는다** — 쓰기 정책이 없고, 아래 RPC 만 기록한다. 조회는 누구나.

**RPC `update_place_info(p_place_id uuid, p_category text, p_name text, p_address text)` → `places` 한 행** (security definer, `authenticated` 만 실행 가능 · anon 불가)
- 로그인 유저 누구나 오분류·오타를 고칠 수 있다 (places 의 update RLS 는 '본인 등록'만이라 이 함수로만 고친다).
- `p_category`: 표준 13개(한식·고깃집·중식·일식·해산물·회·양식·치킨·햄버거·피자·분식·카페·술집·기타)만 (화면의 '글로벌·아시안' 칩은 '기타' 로 보낸다) / `p_name`: 앞뒤 공백 제거 후 1~60자 / `p_address`: 최대 200자. null·빈 값은 '그대로'.
- 실제로 바뀐 칸이 있을 때만 places 의 category·name·address 를 고치고 place_edit_logs 에 한 줄 남긴다. **lat·lng·id·created_by 등 다른 칸은 절대 수정하지 않는다.** road_address 도 수정 대상이 아니다.
- 에러: 비로그인 42501 / 매장 없음 P0002 / 값 검사 실패 22023 (메시지는 한국어 안내 문구)
- 화면: 가게 상세 [정보 수정] → `components/place/PlaceEditSheet.tsx`

**RPC `update_place_hours(p_place_id uuid, p_hours text)` → `places` 한 행** (`business_hours.sql`, security definer, `authenticated` 만 실행 가능 · anon 불가)
- 로그인 유저 누구나 영업시간을 추가·수정. `p_hours`: 앞뒤 공백 제거 후 1~300자 (지우기 불가). 바뀌었을 때만 places.business_hours 를 고치고 place_edit_logs 에 prev_hours·new_hours 한 줄 기록. **다른 칸은 절대 수정하지 않는다.**
- 에러: 비로그인 42501 / 매장 없음 P0002 / 값 검사 실패 22023
- 화면: 가게 상세 [정보 수정] 시트의 영업시간 칸 → `components/place/PlaceEditSheet.tsx` ([홈] 탭의 [영업시간 추가]·[수정] 도 이 시트를 연다). 표시는 `components/place/BusinessHours.tsx` (지도 바텀시트는 보기만)

### place_external_links — 외부 지도 연결 캐시·유저 확인 (`external_links.sql`)
매장마다 한 줄. 지도 버튼(카카오맵·네이버 지도)이 같은 가게 상세를 열도록, 한 번 찾은 결과와 유저가 확인·수정한 연결을 저장해 외부 API 를 다시 부르지 않는다. 동작 전체는 `docs/external-map-links.md`.

| 컬럼 | 타입 | 비고 |
| --- | --- | --- |
| place_id | uuid | PK, `places.id` 참조 (cascade) |
| kakao_place_id | text | 카카오맵 매장 번호 (숫자 1~20자). null = 연결 없음(검색 결과로 열림) |
| kakao_place_url | text | **자동 계산 칸(generated)** `https://place.map.kakao.com/{kakao_place_id}` |
| kakao_place_name | text | 카카오맵에 등록된 이름 (1~100자) — [이 연결이 맞나요?] 표시용 |
| kakao_confidence | numeric(3,2) | 자동 매칭 신뢰도 0~1 (유저 선택은 1) |
| kakao_matched_by | text | `keyword@150m:tier1` · `nearby-scan@300m` · `user` · `user-cleared` 등 (60자) |
| kakao_verified_at | timestamptz | 유저가 [맞아요]·직접 선택·해제한 시각. **값이 있으면 자동 매칭이 카카오 칸을 덮어쓰지 않고 만료도 없음** |
| kakao_verified_by | uuid | 확인한 유저, `users.id` 참조, 유저 삭제 시 null (부분 인덱스) |
| naver_query_override | text | 유저가 정한 네이버 지도 검색어 (1~60자) |
| naver_place_url_override | text | 유저가 붙여 넣은 네이버 지도 링크 (300자, `https://` + `map.naver.com` · `m.map.naver.com` · `naver.me` · `m.place.naver.com` · `pcmap.place.naver.com` · `place.map.naver.com` 만, 앱 `NAVER_URL_HOSTS` 와 같게) — 네이버 버튼 최우선 |
| naver_verified_by_user | boolean | not null, 기본 false. 유저가 네이버 링크·검색어를 정했으면 true |
| naver_verified_by | uuid | `users.id` 참조, 유저 삭제 시 null (부분 인덱스) |
| alias_queries | text[] | not null, 기본 `{}`. 원래 상호명 대신 매장을 찾게 해 준 검색어 (최신순, 최대 10개) |
| source_fingerprint | text | 자동 매칭 때 매장 이름·주소·좌표 지문 (`lib/externalLinkStore.ts` `fingerprintOf`) — 매장 정보가 바뀌면 다시 찾는다 |
| last_error_code | text | 자동 매칭이 못 찾은 이유 (`no-candidates` · `below-threshold` · `api-error` · `budget-exceeded` · `no-coords`) |
| expires_at | timestamptz | 자동 매칭 결과를 다시 확인할 시각 (찾음 30일 · 못 찾음 7일 · 오류 1시간) |
| created_at · updated_at | timestamptz | not null, 기본 now() |

- **누구나 조회**, 쓰기 정책 없음 — 아래 RPC 와 service_role 만 쓴다. 앱 조회 칸 목록은 `STORE_COLUMNS`.
- **RPC `record_place_external_auto(p_place_id uuid, p_fingerprint text, p_kakao_place_id text, p_kakao_place_name text, p_kakao_confidence numeric, p_kakao_matched_by text, p_alias_query text, p_error_code text, p_ttl_seconds int)` → void** (security definer, **service_role 만** — 서버 `/api/places/external-link` 가 `SUPABASE_SECRET_KEY` 로): 자동 매칭 결과 저장. 유저 확인 연결이 있으면 카카오 칸은 그대로, 네이버 칸은 절대 건드리지 않음.
- **RPC `set_place_external_link(p_place_id uuid, p_provider text, p_action text, p_kakao_place_id text default null, p_kakao_place_name text default null, p_naver_url text default null, p_naver_query text default null)` → `place_external_links` 한 행** (security definer, `authenticated` 만 · anon 불가): `p_provider` `'kakao'` — `confirm`(지금 연결이 맞아요) / `set`(다른 매장: 번호 + 이름) / `clear`(검색으로 열기) · `'naver'` — `set`(링크 또는 검색어) / `confirm` / `clear`. 에러: 비로그인 42501 / 매장 없음 P0002 / 값 검사 실패 22023. 모든 변경을 `place_external_link_logs` 에 기록.
- 화면: 지도 버튼 아래 [이 연결이 맞나요?] 줄 `components/place/ExternalLinkCheck.tsx`, [수정] 시트 `components/place/ExternalLinkSheet.tsx` (지도 바텀시트 · 가게 상세 [홈] 탭).

### place_external_link_logs — 외부 지도 연결 확인·수정 기록 (`external_links.sql`)
| 컬럼 | 타입 | 비고 |
| --- | --- | --- |
| id | uuid | PK, 자동 생성 |
| place_id | uuid | not null, `places.id` 참조 (cascade) |
| user_id | uuid | 고친 사람, 기본 `auth.uid()`, `users.id` 참조, 유저 삭제 시 null (부분 인덱스) |
| provider | text | not null, `'kakao'` / `'naver'` |
| action | text | not null, `'confirm'` / `'set'` / `'clear'` |
| prev_value · new_value | jsonb | 바뀌기 전·후 값 (카카오: 번호·이름·확인 시각 / 네이버: 링크·검색어·확인 여부) |
| created_at | timestamptz | not null, 기본 now() |

**운영자만 조회** (`is_supervisor()`), 쓰기는 `set_place_external_link` RPC 만. 잘못된 수정 되돌리기용.

### bookmarks — 가고 싶은 곳
| 컬럼 | 타입 | 비고 |
| --- | --- | --- |
| id | uuid | PK, 자동 생성 |
| user_id | uuid | not null, `users.id` 참조 (cascade) |
| place_id | uuid | not null, `places.id` 참조 (cascade) |
| created_at | timestamptz | 기본 now() |

`(user_id, place_id)` unique — 같은 식당을 두 번 북마크할 수 없다.

### follows — 개인 간 팔로우 (9-1단계)
| 컬럼 | 타입 | 비고 |
| --- | --- | --- |
| follower_id | uuid | not null, 팔로우하는 사람(나), 기본 `auth.uid()`, `users.id` 참조 (cascade) |
| following_id | uuid | not null, 팔로우 당하는 사람, `users.id` 참조 (cascade) |
| created_at | timestamptz | 기본 now() |

PK `(follower_id, following_id)` — 같은 사람을 두 번 팔로우할 수 없다. `check (follower_id <> following_id)` — 자기 자신은 팔로우 불가.
- 내가 팔로우한 사람: `follower_id = 내 id` / 나를 팔로우한 사람: `following_id = 내 id`
- 화면에서는 "팔로잉"한 유저의 리뷰를 친구 리뷰로 강조한다.

### review_likes — 리뷰 좋아요 (9-1단계)
| 컬럼 | 타입 | 비고 |
| --- | --- | --- |
| user_id | uuid | not null, 좋아요 누른 사람, 기본 `auth.uid()`, `users.id` 참조 (cascade) |
| review_id | uuid | not null, `reviews.id` 참조 (cascade) |
| created_at | timestamptz | 기본 now() |

PK `(user_id, review_id)` — 한 리뷰에 한 번만. **내가 쓴 리뷰에는 좋아요 불가** (RLS 추가 규칙).
좋아요 수는 `review_id`별로 행 개수를 센다.

> ⚠️ 이 테이블 때문에 reviews ↔ users 가 두 갈래(작성자 / 좋아요 누른 사람)로 이어진다.
> reviews 에서 작성자를 붙일 때는 반드시 외래키 이름을 지정한다: `user:users!reviews_user_id_fkey(nickname, avatar_url)`
> (그냥 `users(...)` 로 쓰면 PGRST201 에러로 리뷰 목록 전체가 실패한다.) follows 에서 붙일 때도 `users!follows_follower_id_fkey` / `users!follows_following_id_fkey` 로 지정한다.

### 맛플리 (`matply.sql`) — 가게 3~50곳을 묶은 목록
> **matplies · matply_places · matply_events 는 앱에서 직접 조회·수정할 수 없다** (권한 없음). 아래 RPC 로만 — '링크만' 맛플리가 목록 조회로 새지 않게 하고, 곳 수·협찬 규칙을 우회하지 못하게.
> **별점은 저장하지 않는다.** 볼 때마다 만든 사람의 최신 리뷰(`visited_at` → `created_at`) 별점을 붙이고, 리뷰가 없으면 "가고 싶은 곳". 이미 뽑은 이미지는 `matply_exports.snapshot` 의 별점 그대로.

**matplies**: id uuid PK · user_id (cascade) · title 최대 18자 · description 최대 200자 · visibility `'public'` 전체 공개 / `'link'` 링크만 / `'private'` 나만 보기 · status `'draft'` / `'published'` (되돌아가지 않음) · is_sponsored (한 곳이라도 협찬이면 true, **올린 뒤에는 false 로 돌아가지 않음**) · is_team_pick (운영자만) · published_at · created_at · updated_at

**matply_places**: PK (matply_id, place_id) · position 1부터 · memo 최대 40자 · photo_url 직접 고른 대표 사진 (**본인 파일만**, null 이면 내 최근 리뷰 사진) · is_sponsored (null = 아직 안 고름, 올릴 때는 필수) · created_at

| 테이블 | 컬럼 | 비고 |
| --- | --- | --- |
| matply_likes | user_id, matply_id (PK), created_at | 내 맛플리에는 좋아요 불가 |
| matply_saves | user_id, matply_id (PK), created_at | 통째로 담은 기록. 가게는 bookmarks 에 저장 |
| matply_comments | id, matply_id, user_id, body(1~300자), created_at | 답글 없음 |
| matply_hides | user_id, matply_id (PK), created_at | 내 둘러보기에서만 숨김 |
| matply_events | id, matply_id, place_id, kind, viewer(해시), day | kind = `'open'` / `'link_open'` / `'directions'`. 같은 사람은 하루 한 번만 |
| matply_exports | id, matply_id, user_id, kind, place_ids(1~5곳), snapshot jsonb, created_at | kind = `'feed'` / `'story'` / `'sticker'`. 만든 순간의 제목·별점·사진·협찬. 수정 불가 |

| RPC | 누가 | 하는 일 |
| --- | --- | --- |
| `get_matply(p_id)` → jsonb | 누구나 | 상세 한 건. 볼 수 없으면 null |
| `list_matplies(p_scope, p_lat, p_lng, p_km, p_limit, p_offset)` → jsonb | 누구나 | p_scope = `popular`(담은 수순) · `following` · `team` · `mine` · `draft` · `saved`. 카드마다 `comment_count`, `words`(사진 없는 가게의 메뉴 이름 — 액자 빈칸용) 포함 |
| `list_place_matplies(p_place_id, p_limit)` → jsonb | 누구나 | 가게 상세 "이 가게가 담긴 맛플리": `{total, items}`. 전체 공개만, 좋아요 많은 순 (`matply_frames.sql`) |
| `list_matply_comments(p_matply, p_limit)` | 누구나 | 댓글 + 작성자, 최신순 |
| `log_matply_event(p_matply, p_kind, p_place, p_viewer)` | 누구나 | 열림·길찾기 집계 |
| `save_matply(p_id, p_title, p_description, p_visibility, p_publish, p_places)` → uuid | 로그인 | 만들기(p_id null)·고치기. p_places = `[{place_id, memo, photo_url, is_sponsored}]` 순서대로 |
| `delete_matply(p_id)` | 본인·운영자 | 삭제 |
| `add_place_to_matplies(p_place_id, p_matply_ids[], p_is_sponsored)` → int | 로그인 | 가게 하나를 내 맛플리 여러 개에 |
| `save_all_matply_places(p_matply)` → int | 로그인 | 통째로 담기 (bookmarks + matply_saves), 새로 담긴 수 |
| `create_matply_export(p_matply, p_kind, p_place_ids[])` → uuid | 본인 | 이미지용 스냅샷. 피드·스토리 3~5곳, 스티커 1~5곳. 스냅샷의 `all_places` = 담긴 가게 전체 (피드 마지막 장·평균 별점용, 예전 이미지에는 없음) |
| `set_matply_team_pick(p_id, p_on)` | 운영자 | 팀 추천 (전체 공개만) |
| `get_matply_report_targets(p_ids[])` | 로그인 (볼 수 있는 것만) | 신고 목록에 보여줄 대상 |

- **협찬 여부는 화면에서 묻지 않는다** — 앱은 `is_sponsored` 에 항상 false(= 표시 없음)를 보내고, 예전에 true 로 저장된 가게만 값과 '협찬' 표시를 유지한다.
- 에러: 협찬 값이 비어 있음 **SM008** / 내 사진이 아님 **SM006** / 곳 수·제목 등 값 22023 / 없음 P0002 / 권한 42501.
- 앱에서는 `lib/matply.ts` · 이미지는 서버에서 `lib/matplyImages.tsx` (`/api/matply/exports/[id]/[file]`, 본인만). 제목·본문·답장 문구는 `content/matply-copy.json`. 화면: `app/matply/`.

## 뷰

### place_stats — 식당별 별점 (읽기 전용)
| 컬럼 | 타입 | 비고 |
| --- | --- | --- |
| place_id | uuid | |
| reviewer_count | int | 리뷰를 남긴 서로 다른 유저 수 |
| avg_rating | numeric | **약한 베이지안 가중 평균**(소수 둘째 자리) = `(prior_weight × prior_score + SUM(w × rating)) / (prior_weight + SUM(w))`, `w = trust_weight(없으면 0.60) × (quick_only 면 quick_rating_factor() = 0.5, 아니면 1)` (앱 `QUICK_RATING_FACTOR`, `quick_rating.sql`). 베타 보정값 prior_weight 2.0 · prior_score 3.00 (앱 기준점 3.0 '충분히 맛있는 집') = DB 함수 `rating_prior_weight()` · `rating_prior_score()` (앱 `RATING_PRIOR`, `beta_rating.sql` · **rating_prior_score 최신 정의 `rating_prior_3.sql`** — 운영 DB 는 이 파일만 실행, beta_rating.sql 을 다시 실행하면 place_stats 가 옛 정의로 돌아감). 리뷰어 1명 이상이면 값이 있다 |

- **공식 / 참고 구분은 reviewer_count 로 화면에서**: 3명 이상 = 공식 별점(오렌지·다크), 1~2명 = 참고 별점(연한 회색), 행 없음 = "평가 중" (`lib/ratingTier.ts`). 순위·강조는 항상 공식 별점 매장을 먼저, 모자랄 때만 참고 별점으로 채운다.
- 한 유저가 같은 식당에 리뷰를 여러 개 남겨도 **가장 최근 것 1개만** 반영된다 (`visited_at` → `created_at` 순으로 최신).
- 리뷰가 하나도 없는 식당은 이 뷰에 행이 없다. 조회 시 left join 하거나 없으면 "평가 중"으로 처리한다.

## 스토리지

- 버킷: `review-photos` (public)
- 누구나 조회, 로그인 유저만 업로드, 본인이 올린 파일만 삭제 가능
- 업로드 경로 **필수**: `{user_id}/{uuid}.jpg` — 첫 폴더가 본인 `auth.uid()`가 아니면 업로드가 거부된다
- 맛플리 대표 사진: `{user_id}/matply/{uuid}.jpg` (탈퇴 시 함께 삭제). 만든 이미지는 저장하지 않고 스냅샷으로 매번 그린다

## 보안 규칙 (RLS) 요약

| 테이블 | 조회 | 추가 | 수정 | 삭제 |
| --- | --- | --- | --- | --- |
| users | 누구나 (테스트 계정은 본인·운영자만, 공개 칸만 — 나머지는 본인이 `get_my_account` RPC 로) | (트리거만) | 본인 (role·스푼 등급·이용 제한 칸은 불가, 동의 시각은 DB 가 기록, 초기화된 닉네임으로는 변경 불가, 닉네임 변경 제한 중이면 nickname 불가) | 불가 |
| places | 누구나 | 로그인 유저 (`created_by`는 본인 또는 null만) | 본인이 등록한 것 (+ 로그인 유저 누구나 `update_place_info` RPC 로 category·name·address 만, `update_place_hours` RPC 로 business_hours 만) | 불가 |
| place_edit_logs | 누구나 | (RPC 만) | 불가 | 불가 |
| place_external_links | 누구나 | (서버 RPC `record_place_external_auto` · 로그인 유저 RPC `set_place_external_link` 만) | (위 RPC 만) | 불가 |
| place_external_link_logs | 운영자만 | (RPC 만) | 불가 | 불가 |
| reviews | 누구나 | 본인(user_id = 로그인 유저, 리뷰 작성 제한 중이면 불가) | 본인 | 본인 + 운영자(신고 처리) |
| bookmarks | 본인 (매장별 개수만 누구나: `recent_bookmark_counts` · `place_bookmark_counts` RPC) | 본인 | 불가 | 본인 |
| follows | 누구나 | 본인(follower_id = 로그인 유저) | 불가 | 본인 |
| review_likes | 누구나 | 본인 + 내 리뷰가 아닌 것만 | 불가 | 본인 |
| place_menus | 누구나 | 로그인 유저 (`created_by`는 본인 또는 null만) | 로그인 유저 누구나 | 로그인 유저 누구나 |
| place_menu_logs | 운영자만 | (트리거만) | 불가 | 불가 |
| place_menu_photos | 누구나 | 로그인 유저 (`user_id` = 본인) | 불가 | 본인이 올린 것 |
| menu_extract_logs | 본인 | 본인 | 불가 | 불가 |
| nickname_reset_logs | 운영자만 | (RPC 만) | (RPC 만) | 불가 |
| user_sanction_logs | 본인 + 운영자 | (운영자 RPC 만) | 불가 | 불가 |
| admin_audit_logs | 운영자만 | (트리거 · service_role RPC 만) | 불가 | 불가 |
| notifications | 본인 | (운영자 RPC `send_notification` · 신고 처리 트리거 · 이용 제한 트리거만) | 본인 (읽음 여부만) | 불가 |
| reports | 본인 + 운영자(전체) | 본인 (내 리뷰는 신고 불가, reporter_id·target_type·target_id·reason·detail 칸만) | 운영자만 (처리 상태·메모) | 불가 |
| matplies · matply_places · matply_events | (RPC 만) | (RPC 만) | (RPC 만) | (RPC 만) |
| matply_likes · matply_hides | 본인 | 본인 (볼 수 있는 맛플리만, 좋아요는 내 것 제외) | 불가 | 본인 |
| matply_saves | 본인 | (RPC 만) | 불가 | 본인 |
| matply_comments | 본인 + 맛플리 주인 + 운영자 (목록은 RPC) | 본인 (볼 수 있는 맛플리만) | 불가 | 본인 + 맛플리 주인 + 운영자 |
| matply_exports | 본인 | (RPC 만) | 불가 | 불가 |

## 환경변수

```
NEXT_PUBLIC_SUPABASE_URL=
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=
# 공개 문의처 (화면에 보임 — 운영자 로그인·테스트·개인 메일 금지, lib/support.ts). 전체 목록은 .env.example
NEXT_PUBLIC_SUPPORT_EMAIL=
SUPPORT_CHANNEL_URL=
# 서버 전용 (AI 메뉴판 읽기, 없으면 이 기능만 꺼짐)
GEMINI_API_KEY=
# 서버 전용 (외부 지도 버튼 → 매장 상세 찾기, 선택. 없으면 카카오는 지도 JS 키로, 네이버는 카카오에서 찾은 상호명 + 주소로)
KAKAO_REST_API_KEY=
# (서버 전용) SUPABASE_SECRET_KEY 가 있으면 외부 지도 자동 매칭 결과를 place_external_links 에 저장 (없으면 서버 메모리에만)
# (선택 · 기본 꺼짐) 네이버 지역 검색: 개발자센터 키(우선) 또는 API HUB 키 중 하나 — 없어도 경고 없이 동작, 자세한 동작은 docs/external-map-links.md
NAVER_CLIENT_ID=
NAVER_CLIENT_SECRET=
NAVER_API_HUB_CLIENT_ID=
NAVER_API_HUB_CLIENT_SECRET=
```

## 연결 유틸

- 파일 위치: `lib/supabase/client.ts`, `lib/supabase/server.ts`
- 클라이언트 컴포넌트: `import { createClient } from "@/lib/supabase/client"`
- 서버 컴포넌트 / Route Handler / Server Action: `import { createClient } from "@/lib/supabase/server"` (`await createClient()`)
- `.env.local`은 GitHub에 올라가지 않는다. 키는 팀 단톡방에서 공유받아 각자 만든다.
