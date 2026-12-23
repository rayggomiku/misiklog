# 외부 지도(카카오맵 · 네이버 지도) 연결

가게의 [카카오맵] [네이버 지도] 버튼이 **그 지도에 등록된 같은 가게의 상세 화면**으로 가도록 하는 구조.
못 찾으면 원래의 긴 공공데이터 상호명이 아니라 **정제한 짧은 검색어**로 검색 화면을 연다.

네 가지 축 — 네이버 검색 API 는 **선택(기본 꺼짐)**, 없어도 모든 기능이 동작한다:

| 축 | 내용 |
| --- | --- |
| A 카카오 로컬 | `KAKAO_REST_API_KEY` 키워드 + 반경 확장 + 주변 음식점·카페 전수 비교 (키가 없으면 브라우저 지도 SDK 로 같은 파이프라인) |
| B DB 캐시·보정 | `place_external_links` — 자동 매칭 결과 · 유저 확인/수정 · 네이버 링크/검색어를 저장해 같은 매장은 외부 API 0회 |
| C 상호명 엔진 | 붙여 쓴 이름 분해 · 운영사 떼기 · 브랜드 별칭 · Tier 1~5 검색어 (`lib/externalMapMatcher.ts`) |
| D 열기·보정 UX | iOS 스킴 원천 차단 · 정제 검색 URL 폴백 · [이 연결이 맞나요?] → [맞아요] / [수정] |

## 버튼이 있는 곳 (모두 같은 컴포넌트)

| 화면 | 파일 | 사용 |
| --- | --- | --- |
| 지도 탭 `/map` 바텀시트 | `components/PlaceSheet.tsx` → `components/place/PlaceActions.tsx` | `MapAppLinks` + `ExternalLinkCheck` |
| 가게 상세 `/places/[id]` [홈] 탭 | `components/PlaceDetail.tsx` → `components/place/PlaceHomeTab.tsx` → `MapAppButtons` | `MapAppLinks` + `ExternalLinkCheck` |
| 검색 결과 `/search` · 장소 직접 등록(`AddPlacePanel`) | (외부 지도 버튼 없음 — 가게를 누르면 상세로) | — |

두 화면은 같은 브라우저 저장소(`lib/externalLinksClient.ts` `useExternalLinks`)를 보므로, 한쪽에서 고치면 다른 쪽도 함께 바뀐다.

링크·매칭 코드:

| 파일 | 역할 |
| --- | --- |
| `lib/externalMapMatcher.ts` | 매칭 엔진: 상호명 분해 → 검색어 후보 → 같은 가게 판정 → 반경 확장·주변 전수 비교 파이프라인 |
| `lib/searchNormalize.ts` | 브랜드 사전(`FRANCHISE_BRANDS`) · 별칭(`brandAliases`) · 운영사 떼기(`stripOperatorPrefix`) |
| `lib/externalPlace.ts` | 찾은 결과 + DB 보정 → 버튼 링크(앱 주소 · 웹 주소) · 연결 상태(`info`) |
| `lib/externalLinkStore.ts` | DB 캐시 판정(지문·만료·유저 확인) · 저장 기간 · 네이버 링크/검색어 검사 (서버·브라우저 공용) |
| `lib/externalLinkResolver.ts` | 3단 조회 L1 메모리 → L2 DB → L3 API (의존성 주입 — 테스트는 가짜로) |
| `lib/externalLinksClient.ts` | 브라우저 저장소 · 지도 SDK 대체 매칭 · 유저 확인/수정 저장 |
| `components/place/ExternalLinkCheck.tsx` · `ExternalLinkSheet.tsx` | [이 연결이 맞나요?] 줄 · 지도 연결 수정 시트 |
| `supabase/external_links.sql` | `place_external_links` · `place_external_link_logs` 테이블 · RPC 2개 |
| `lib/places.ts` | 카카오·네이버 웹/앱/iOS 주소 모양 |
| `lib/openMapApp.ts` | 환경(PC·iOS·Android·앱 안 브라우저)별 여는 방법 |
| `lib/kakao.ts` | 브라우저의 카카오 지도 SDK 검색(키워드 · 주변 음식점) |
| `app/api/places/external-link/route.ts` | 서버: DB 에서 매장을 읽어 3단 조회 실행 (카카오 REST · 선택 네이버 API) |

## 환경별 동작 — OS 경고창이 뜨지 않게

| 환경 | 카카오맵 | 네이버 지도 |
| --- | --- | --- |
| PC | 웹 새 탭 | 웹 새 탭 |
| iOS Safari·Chrome | **https 만** (`place.map.kakao.com/{id}` · `m.map.kakao.com` 검색) — 앱이 있으면 iOS 가 앱으로 넘긴다 | **https 만** (`app.map.naver.com/launchApp` 유니버설 링크, 앱이 없으면 네이버가 모바일 웹으로) |
| iOS 앱 안 브라우저 (카카오톡 등) | https 만 (위와 같음) | 모바일 웹 `m.map.naver.com` 바로 |
| Android Chrome·삼성 인터넷 | `intent://` + 대체 웹 주소 (앱 없으면 웹) | `intent://` + 대체 웹 주소 |
| Android 앱 안 브라우저 (카카오톡·네이버·라인) | `intent://` | `intent://` |
| Android 그 밖의 WebView (인스타그램 등) | 웹 주소 바로 | 웹 주소 바로 |

- iOS 에서는 어떤 경로로도 `kakaomap://` · `nmap://` 을 부르지 않는다 (`navigationTarget` · `openMapApp` 이 이중으로 막음).
- 팝업 차단: 화면이 뜨면 미리 매칭해 둔다(프리패치). 그 전에 누르면 PC 는 누른 순간 빈 새 탭을 열고 링크가 준비되면 주소를 넣는다. 휴대폰은 현재 창에서 이동해서 차단 대상이 아니다. 2.5초 안에 준비되지 않으면 정제한 검색 링크로 연다.

## 매칭 파이프라인

1. **상호명 분해** (`analyzeName`) — 공백이 없어도 나눈다

   | 원래 이름 | 운영사 | 수식어 | 브랜드 | 지점·건물 | 지도 등록 모양 |
   | --- | --- | --- | --- | --- | --- |
   | 이랜드이츠애슐리퀸즈동아쇼핑 대구점 | 이랜드이츠 | | 애슐리퀸즈 | 동아쇼핑 (+대구) | 애슐리퀸즈 동아쇼핑점 |
   | 하이디라오대구지점 코리아 | | | 하이디라오 | 대구 (넓은 지역 → 상권 "동성로" 를 씀) | 하이디라오 동성로 |
   | 성서맛집적동국수강창역점 | | 성서맛집 | 적동국수 | 강창역 | 적동국수 강창역점 |
   | 팔도국밥알파시티점 | | | 팔도국밥 | 알파시티 (도로명 "알파시티2로" 에서) | 팔도국밥 알파시티점 |

   지점 경계는 브랜드 사전, 주소의 동·구·도로명·상권 이름, "○○역", 시·도 이름으로 찾는다. 이름이 '점'으로 끝나지 않으면 붙여 쓴 이름은 자르지 않는다 ("할매동성로떡볶이" 는 그대로).

2. **검색어 후보** (`buildQueryPlan`) — Tier 1 정제 상호명(+시·군·구) → Tier 2 +행정동·상권 → Tier 3 브랜드+지역·별칭·상위 브랜드 → Tier 4 브랜드 단독 → Tier 5 원래 이름 변형. 네이버는 좌표로 좁힐 수 없어 지역 이름을 붙인 검색어 최대 8개(`naverQueryPlan`).

3. **카카오 검색 순서** — 모든 검색어 150m(동시 3개) → 상위 3개 300m → 상위 2개 600m → 1개 1200m → 키워드로 못 찾으면 좌표 주변 음식점(FD6 45곳)·카페(CE7 15곳) 전수 비교 300m → 800m. 아주 비슷한 곳(유사도 0.85+)이 나오면 바로 멈춘다. 전체 제한 6초.

4. **같은 가게 판정** (`judgeCandidate`) — 이름 유사도 = 포함(겹친 길이 비율) 또는 Dice 0.5 + Levenshtein 0.25 + Jaro-Winkler 0.25. 거리 구간마다 기준이 다르다:

   | 거리 | 인정 조건 |
   | --- | --- |
   | 도로명+건물 번호 같음 | 1.2km 안, 유사도 0.4+ |
   | 60m | 같은 브랜드 (지점 표기 차이 허용) |
   | 150m | 유사도 0.6+ |
   | 300m | 같은 브랜드 + 우리 지점·건물명 포함, 또는 유사도 0.85+ |
   | 600m | 같은 브랜드 + 지점·상권 포함 + 유사도 0.6+ |
   | 1.2km | 같은 브랜드 + 지점명까지 같음 + 유사도 0.75+ |

   모든 구간에서 제외: 지점명이 서로 겹치지 않는 옆 지점(우리 동네 이름으로 등록된 지점은 예외), 주차장·ATM 등 부속 시설, 같은 건물의 다른 가게, (사전 브랜드면) 그 브랜드가 없는 곳 — 예: 입점 건물 자체 "동아쇼핑".

5. **링크** (`buildExternalLinks`) — 카카오 id 를 찾으면 상세, 네이버는 정식 상호명 + 도로명 주소(결과가 한 곳이면 네이버가 상세를 바로 연다). 못 찾으면 정제한 짧은 검색어. 좌표 핀 링크는 이름·주소가 모두 없을 때만.
   네이버는 유저가 저장한 **네이버 지도 링크 → 유저 검색어**가 모든 규칙보다 먼저다 (링크는 앱 스킴 없이 https 그대로 연다).

## 3단 조회 · DB 캐시 (`supabase/external_links.sql`)

| 단계 | 어디 | 내용 |
| --- | --- | --- |
| L0 | 브라우저 메모리 + HTTP 캐시 5분 | 같은 탭에서 다시 열면 바로. 유저가 고치면 `r=` 값을 바꿔 새로 받는다 |
| L1 | 서버 인스턴스 메모리 | 지도별 매칭 결과 (매장 지문별) 6시간, 오류 5분 · 최대 4000개 · 동시 요청 하나로 묶음 |
| L2 | DB `place_external_links` | **매 요청 읽는다(기본키 한 줄)** — 유저 확인·수정이 바로 반영 |
| L3 | 카카오 REST (+ 선택 네이버) | 결과를 DB 에 저장: 찾음 30일 · 못 찾음 7일 · 시간 초과·오류 1시간 (키 없음은 저장 안 함) |

카카오 결정 순서: **유저 확인/선택/해제(만료 없음)** → DB 자동 매칭(지문 같고 만료 전) → L1 → API → (서버 키 없음) 브라우저 지도 SDK.
매장 이름·주소·좌표가 바뀌면 지문이 달라져 자동 매칭을 다시 한다 (유저 확인 연결은 그대로).
자동 저장은 서버 관리자 키(`SUPABASE_SECRET_KEY`)로만 (`record_place_external_auto` 는 service_role 전용). 브라우저 SDK 가 찾은 결과는 저장하지 않는다 — 유저가 [맞아요] 를 누르면 그때 저장된다.

### 유저 확인·수정 (`set_place_external_link` RPC, 로그인 필요)

- 지도 버튼 아래 한 줄: "카카오맵 ‘{매장}’(으)로 연결돼요. 맞나요? [맞아요] [수정]" / 확인됨이면 "확인된 지도 연결이에요 [수정]" / 못 찾았으면 "지도 앱에서 검색 결과로 열려요 [매장 연결]"
- [수정] 시트: 카카오맵은 이 매장 근처(2km → 20km)를 검색해 고르기 · [검색 결과로 열기](연결 해제). 네이버 지도는 [공유]로 복사한 링크(`naver.me` · `map.naver.com` 등만) 또는 검색어 저장 · [되돌리기].
- 모든 변경은 `place_external_link_logs`(운영자만 조회)에 이전·이후 값으로 남는다.
- SQL 을 아직 실행하지 않았으면: 버튼은 그대로 동작하고(DB 캐시 없이), 저장 시 "준비 중(DB 업데이트 필요)" 안내.

## 환경변수 (서버 전용, `NEXT_PUBLIC_` 금지)

| 이름 | 쓰는 곳 | 없으면 |
| --- | --- | --- |
| `KAKAO_REST_API_KEY` | 카카오 로컬 키워드·카테고리 검색 | 브라우저가 카카오 지도 SDK(`NEXT_PUBLIC_KAKAO_MAP_KEY`)로 같은 파이프라인 실행 — 카카오 콘솔에 등록된 도메인에서만 동작 |
| `SUPABASE_SECRET_KEY` | 자동 매칭 결과 DB 저장 | 서버 메모리에만 (인스턴스가 바뀌면 다시 검색) |
| *(선택)* `NAVER_CLIENT_ID` · `NAVER_CLIENT_SECRET` | 네이버 개발자센터 지역 검색 (우선) — 보조 신호 | 아래 API HUB 키 |
| *(선택)* `NAVER_API_HUB_CLIENT_ID` · `NAVER_API_HUB_CLIENT_SECRET` | NAVER API HUB 지역 검색 — 보조 신호 | 네이버는 유저 링크/검색어 → 카카오에서 찾은 정식 상호명 + 도로명 → 정제한 검색어 (경고·에러 없음) |

키가 없어도 버튼은 항상 동작한다(정제한 검색 링크). 네이버 키는 기본으로 두지 않는다 — 넣었을 때만 쓴다.

## 디버그

`GET /api/places/external-link?id={places.id}&debug=1` (개발 환경에서는 항상) 응답의 `meta`:

- `kakao` / `naver`: `matchedBy`(예: `keyword@150m:tier1` · `keyword@600m` · `nearby-scan@300m` · `keyword:naver`), `query`, `confidence`(0~1), `rule`, `distanceM`, `candidatesTried`, `candidatesSeen`, `fallbackReason`(`not-configured` · `no-candidates` · `below-threshold` · `api-error` · `budget-exceeded` · `no-coords`)
  - DB 에서 정해졌으면 `matchedBy` 가 `user` 또는 `db:keyword@150m:tier1` 모양, 유저가 해제했으면 `fallbackReason: user-cleared`
- `source`: 지도별 `user` · `db` · `memory` · `api` · `sdk`(브라우저) · `none`
- `missingEnv`: 있으면 좋은 빠진 환경변수 (`KAKAO_REST_API_KEY` · `SUPABASE_SECRET_KEY`), `optionalEnv`: 선택(네이버)
- `cached`: 동시에 들어온 같은 요청의 결과를 함께 쓴 응답인지

## 테스트

`npm test` — `tests/externalMapMatcher.test.ts` · `tests/externalLinks.test.ts` · `tests/externalLinkStore.test.ts` (Node 내장 테스트 러너, 추가 패키지 없음). 3단 조회는 가짜 DB·가짜 API 로 호출 횟수까지 센다 (유저 확인·DB 유효 → API 0회, 두 번째 요청 → 0회). 실제 4개 사례(DB 값 그대로)의 분해·검색어·판정·파이프라인과 환경별 이동 주소를 검증한다. 실제 카카오·네이버 API 호출은 하지 않는다 — 실기기·실키 확인은 아래.

## 수동 확인 (실기기 · 실키)

- [ ] Supabase SQL Editor 에서 `supabase/external_links.sql` 실행 (`is_supervisor()` 가 있어야 함 — `supervisor_reports.sql` 이후)
- [ ] 배포 환경에 `KAKAO_REST_API_KEY` · `SUPABASE_SECRET_KEY` 가 들어 있는지 (`?debug=1` 의 `missingEnv` 가 빈 배열)
- [ ] 같은 매장을 두 번 열면 두 번째는 `meta.source.kakao` 가 `db` (또는 `memory`)
- [ ] 로그인 후 [맞아요] → 새로고침해도 "확인된 지도 연결이에요" · 다른 기기에서도 같은 상세
- [ ] [수정] 시트에서 네이버 지도 공유 링크(`naver.me/…`) 붙여 넣기 → 네이버 버튼이 그 매장 상세로
- [ ] iPhone Safari · 카카오맵 앱 없음: 버튼 → 경고창 없이 모바일 웹
- [ ] iPhone Safari · 앱 있음: 앱으로 열리는지 (유니버설 링크는 iOS 설정·길게 누르기 이력에 따라 웹으로 열릴 수 있다)
- [ ] iPhone Safari · 네이버 지도 앱 없음: `app.map.naver.com/launchApp` 이 경고창 없이 모바일 웹으로 넘기는지 (네이버 쪽 페이지 동작이라 실기기 확인 필요)
- [ ] Android Chrome · 카카오톡 인앱 · 인스타그램 인앱에서 각각 버튼
- [ ] 4개 사례 매장의 상세 화면에서 `meta.matchedBy` 와 실제 연결된 매장
