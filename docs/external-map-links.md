# 외부 지도(카카오맵 · 네이버 지도) 연결

가게의 [카카오맵] [네이버 지도] 버튼이 **그 지도에 등록된 같은 가게의 상세 화면**으로 가도록 하는 구조.
못 찾으면 원래의 긴 공공데이터 상호명이 아니라 **정제한 짧은 검색어**로 검색 화면을 연다.

## 버튼이 있는 곳 (모두 같은 컴포넌트)

| 화면 | 파일 | 사용 |
| --- | --- | --- |
| 지도 탭 `/map` 바텀시트 | `components/PlaceSheet.tsx` → `components/place/PlaceActions.tsx` | `MapAppLinks` |
| 가게 상세 `/places/[id]` [홈] 탭 | `components/PlaceDetail.tsx` → `components/place/PlaceHomeTab.tsx` → `MapAppButtons` | `MapAppLinks` |
| 검색 결과 `/search` | (외부 지도 버튼 없음 — 가게를 누르면 상세로) | — |

링크·매칭 코드:

| 파일 | 역할 |
| --- | --- |
| `lib/externalMapMatcher.ts` | 매칭 엔진: 상호명 분해 → 검색어 후보 → 같은 가게 판정 → 반경 확장·주변 전수 비교 파이프라인 |
| `lib/searchNormalize.ts` | 브랜드 사전(`FRANCHISE_BRANDS`) · 별칭(`brandAliases`) · 운영사 떼기(`stripOperatorPrefix`) |
| `lib/externalPlace.ts` | 찾은 결과 → 버튼 링크(앱 주소 · 웹 주소) |
| `lib/places.ts` | 카카오·네이버 웹/앱/iOS 주소 모양 |
| `lib/openMapApp.ts` | 환경(PC·iOS·Android·앱 안 브라우저)별 여는 방법 |
| `lib/kakao.ts` | 브라우저의 카카오 지도 SDK 검색(키워드 · 주변 음식점) |
| `app/api/places/external-link/route.ts` | 서버 매칭(카카오 REST · 네이버 API) + 24시간 캐시 |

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

## 환경변수 (서버 전용, `NEXT_PUBLIC_` 금지)

| 이름 | 쓰는 곳 | 없으면 |
| --- | --- | --- |
| `KAKAO_REST_API_KEY` | 카카오 로컬 키워드·카테고리 검색 | 브라우저가 카카오 지도 SDK(`NEXT_PUBLIC_KAKAO_MAP_KEY`)로 같은 파이프라인 실행 — 카카오 콘솔에 등록된 도메인에서만 동작 |
| `NAVER_CLIENT_ID` · `NAVER_CLIENT_SECRET` | 네이버 개발자센터 지역 검색 (우선) | 아래 API HUB 키 |
| `NAVER_API_HUB_CLIENT_ID` · `NAVER_API_HUB_CLIENT_SECRET` | NAVER API HUB 지역 검색 | 네이버는 매칭 없이 정제한 검색어 링크 (카카오에서 찾았으면 그 정식 상호명 + 도로명 주소) |

키가 없어도 버튼은 항상 동작한다(정제한 검색 링크).

## 디버그

`GET /api/places/external-link?id={places.id}&debug=1` (개발 환경에서는 항상) 응답의 `meta`:

- `kakao` / `naver`: `matchedBy`(예: `keyword@150m:tier1` · `keyword@600m` · `nearby-scan@300m` · `keyword:naver`), `query`, `confidence`(0~1), `rule`, `distanceM`, `candidatesTried`, `candidatesSeen`, `fallbackReason`(`not-configured` · `no-candidates` · `below-threshold` · `api-error` · `budget-exceeded` · `no-coords`)
- `missingEnv`: 빠진 환경변수 이름
- `cached`: 서버 캐시에서 바로 준 응답인지

서버 캐시: 인스턴스 메모리에 24시간(키 없음·오류는 10분), 최대 2000곳. 매장 이름·주소·좌표가 바뀌면 다시 찾는다. 브라우저에는 1시간(private) 보관.

## 테스트

`npm test` — `tests/externalMapMatcher.test.ts` · `tests/externalLinks.test.ts` (Node 내장 테스트 러너, 추가 패키지 없음). 실제 4개 사례(DB 값 그대로)의 분해·검색어·판정·파이프라인과 환경별 이동 주소를 검증한다. 실제 카카오·네이버 API 호출은 하지 않는다 — 실기기·실키 확인은 아래.

## 수동 확인 (실기기 · 실키)

- [ ] 배포 환경에 `KAKAO_REST_API_KEY`, 네이버 키 중 하나가 들어 있는지 (`?debug=1` 의 `missingEnv`)
- [ ] iPhone Safari · 카카오맵 앱 없음: 버튼 → 경고창 없이 모바일 웹
- [ ] iPhone Safari · 앱 있음: 앱으로 열리는지 (유니버설 링크는 iOS 설정·길게 누르기 이력에 따라 웹으로 열릴 수 있다)
- [ ] iPhone Safari · 네이버 지도 앱 없음: `app.map.naver.com/launchApp` 이 경고창 없이 모바일 웹으로 넘기는지 (네이버 쪽 페이지 동작이라 실기기 확인 필요)
- [ ] Android Chrome · 카카오톡 인앱 · 인스타그램 인앱에서 각각 버튼
- [ ] 4개 사례 매장의 상세 화면에서 `meta.matchedBy` 와 실제 연결된 매장
