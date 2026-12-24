# 운영자 · 테스트 · 문의 계정 분리와 2단계 인증

운영자 로그인 계정, 테스트 계정, 공개 문의처를 서로 다른 것으로 쓰고, 운영자는 2단계 인증을 마쳐야만 운영 기능을 쓸 수 있게 한다.

## 1. 세 가지 계정의 기준

| | 운영자 계정 | 테스트 계정 | 공개 문의처 |
| --- | --- | --- | --- |
| 용도 | 신고 처리 · 제재 · 알림 발송 | 기능 확인 (QA) | 이용자 문의 받기 |
| DB 표시 | `users.role = 'supervisor'` | `users.is_test_account = true` | 없음 (앱 계정이 아님) |
| 2단계 인증 | **필수** | 선택 | 메일·폼 서비스 쪽에서 설정 |
| 금지 | 개인 기록용으로 쓰기, 문의처로 공개 | 운영자 지정(DB 제약으로 불가) | 운영자·테스트 로그인에 쓰기 |
| 공개 여부 | 권한 여부는 비공개 칸 | 다른 사람에게 프로필이 안 보임 | 약관 · 방침 · 설정 화면에 표시 |

운영자 지정·해제와 테스트 표시는 **Supabase SQL Editor 에서만** 할 수 있다 (앱·서버 키로는 불가).

## 2. 전수 조사 결과

### 문의처 · 이메일
| 위치 | 조사 당시 | 지금 |
| --- | --- | --- |
| `lib/terms.ts` (이용약관 제11조 · 개인정보처리방침 10번, 온보딩 전문 보기) | 개인 메일 하드코딩 | `lib/support.ts` ← 환경변수 |
| `app/settings/page.tsx` ([피드백 · 문의하기], 하단 안내) | 같은 메일을 따로 또 하드코딩 | `lib/support.ts` ← 환경변수 |
| 메타데이터 · manifest · 로그인 · 하단 탭 | 노출 없음 | 그대로 |
| `app/api/auth/withdraw` 오류 응답 | SQL 파일명 · 서버 키 이름 · DB 오류 원문 노출 | 일반 안내만 (자세한 내용은 서버 로그) |
| git 과거 기록 | 예전 메일이 남아 있음 | **지울 수 없음** — 그 메일은 이미 공개된 것으로 보고 운영자 로그인에 쓰지 않는다 |

### 운영자 판별
| 위치 | 근거 | 판정 |
| --- | --- | --- |
| DB `is_supervisor()` — 운영자 RLS · RPC 전부 | `users.role` | 단일 기준 (MFA SQL 실행 후 `aal2` 도 확인) |
| `/admin/*` 화면 | 브라우저에서 확인 → **서버에서 확인** (`lib/adminGuard.ts`) | 보강 |
| 설정 · 알림함 · 맛플리 상세의 운영자 버튼 | `get_my_account` 의 role | 버튼 표시용일 뿐, 실행은 DB 가 다시 확인 |
| 이메일 문자열 비교 · 클라이언트 값으로 권한 부여 | — | **없음** (테스트로 재발 방지) |

### 테스트 경로
| 항목 | 결과 |
| --- | --- |
| 테스트 전용 로그인 · 세션 우회 · 알림 경로 | 코드에 없음 |
| 이메일 가입 | 앱 화면에는 없지만 **Supabase 에서 켜져 있음** (2026-12-24 공개 설정 조회) → 아래 체크리스트 A-1 |
| `send_notification` 에 빈 받는 사람 목록 | 전체 발송이 되던 것 → 거부 |
| `/api/places/external-link?debug=1` | 운영에서도 빠진 환경변수의 **이름**을 보여 줌 (값은 아님). 배포 점검용이라 유지 → QA 2번에서 결정 |

## 3. 위협과 대응

| 위협 | 대응 | 남는 위험 |
| --- | --- | --- |
| 공개된 문의 메일이 운영자 로그인이라 피싱·탈취 표적이 됨 | 문의처 분리, 2단계 인증 | 계정 분리는 사람이 해야 한다 |
| 소셜 계정·로그인 쿠키 탈취 → 운영 기능 사용 | 화면과 DB 모두 `aal2` 요구 | 인증을 마친 세션 자체가 탈취되면 막지 못함 |
| 인증 앱을 등록하지 않은 운영자 계정을 공격자가 먼저 등록 | MFA SQL 이 미등록 운영자를 거부 | 지정 직후 바로 등록할 것 |
| 일반 유저가 자기 role 변경 | 트리거가 되돌림, 칸 조회도 불가 | — |
| 서버 키 유출 → 운영자 승격 | service_role 의 role 변경 거부 | 서버 키는 회원·글 삭제 등은 여전히 가능 → 유출 시 즉시 교체 |
| 운영자의 잘못된 조치 · 부인 | `admin_audit_logs` 자동 기록, 수정·삭제 불가 | DB 소유자는 트리거를 끌 수 있음 |
| 운영자 세션 탈취 후 계정 탈퇴 | 탈퇴가 감사 로그에 남음 | 탈퇴 자체에는 2단계 인증을 요구하지 않음 |

테스트 계정이 남긴 **별점은 숨겨지지 않고 공식 별점·3명 이상 공개 기준에 포함된다** (별점 규칙을 바꾸지 않기 위해). 테스트 뒤에는 기록을 지우거나, 가능하면 별도 Supabase 프로젝트에서 테스트한다.

## 4. 2단계 인증 동작

1. 운영자가 `/admin/*` 에 들어가면 서버가 로그인 → 역할 → 인증 단계(`aal`) 순으로 확인한다.
2. 인증 앱이 없으면 등록 화면(QR · 설정 키), 있으면 6자리 입력 화면이 나온다. 마치면 원래 화면이 열린다.
3. 로그인할 때마다 한 번 필요하다. 일반 유저의 로그인 · 온보딩 · 복귀 흐름에는 아무 단계도 추가되지 않는다.
4. 예비 인증 앱은 [설정 > 운영 > 운영자 보안] 에서 추가한다. 마지막 하나는 화면에서 지울 수 없다.

인증 앱을 모두 잃어버렸다면 본인 확인 후 SQL Editor 에서 등록만 지운다: `delete from auth.mfa_factors where user_id = '<운영자 uuid>';` → 다음 접속 때 새로 등록.

## 5. 수동 작업 체크리스트 (순서대로)

### A. Supabase 대시보드
- [ ] A-1. Authentication > Sign In / Providers 에서 **Email 끄기** (이메일로 가입한 테스트 계정이 있다면 먼저 확인)
- [ ] A-2. Authentication > Multi-Factor 에서 **인증 앱(TOTP) 등록·확인 켜기**
- [ ] A-3. SQL Editor 에서 `supabase/account_separation.sql` 실행 → 마지막 표에서 지금 운영자 목록 확인

### B. 문의처
- [ ] B-1. 운영자 로그인에 쓰지 않는 문의 전용 메일(또는 폼) 만들기, 그 메일에도 2단계 인증
- [ ] B-2. 배포 환경변수 `NEXT_PUBLIC_SUPPORT_EMAIL` (선택 `SUPPORT_CHANNEL_URL`) 등록 — **배포 전에**. 없으면 약관·방침에 "준비하고 있어요" 가 표시된다
- [ ] B-3. 배포 후 `/terms` · `/privacy` · `/settings` 에서 새 문의처 확인

### C. 운영자 계정
- [ ] C-1. 운영 전용 소셜 계정을 새로 만들고, 그 소셜 계정에도 2단계 인증
- [ ] C-2. 그 계정으로 앱에 가입 → SQL Editor: `update public.users set role = 'supervisor' where id = '<uuid>';`
- [ ] C-3. 바로 [설정 > 운영 > 운영자 보안] 에서 인증 앱 등록, 다른 기기에 예비 하나 더
- [ ] C-4. 예전 개인 계정의 운영자 해제: `update public.users set role = 'user' where id = '<uuid>';`
- [ ] C-5. 운영자 **모두** 등록했으면 `supabase/supervisor_mfa.sql` 실행 (미등록 운영자가 있으면 멈춘다)
- [ ] C-6. 로그아웃 후 다시 로그인해 `/admin/reports` 에서 6자리를 묻는지 확인

### D. 테스트 계정
- [ ] D-1. `update public.users set is_test_account = true where id = '<uuid>';`
- [ ] D-2. 테스트로 남긴 별점·리뷰 정리

### E. 콘솔 계정 (앱 밖)
- [ ] E-1. Supabase · Vercel · GitHub · Google Cloud · Kakao Developers 관리자 계정 각각 2단계 인증
- [ ] E-2. 각 콘솔의 소유자를 문의 메일·테스트 계정과 분리하고, 예비 소유자 1명 추가
- [ ] E-3. Google · Kakao 로그인 동의 화면의 **지원/문의 이메일**도 새 문의처로 바꾸기 (이용자에게 보인다)

## 6. 감사 로그 보기 (SQL Editor)

```sql
select created_at at time zone 'Asia/Seoul' as 시각, actor_id, actor_kind, actor_aal, action, target_type, target_id, metadata
  from public.admin_audit_logs order by id desc limit 100;
```

| action | 언제 |
| --- | --- |
| `account.role_changed` · `account.test_flag_changed` · `account.supervisor_deleted` | 운영자 지정·해제, 테스트 표시, 운영자 탈퇴 |
| `sanction.applied` · `sanction.lifted` | 이용 제한 적용·해제 |
| `nickname.reset` · `nickname.reverted` | 닉네임 초기화·되돌리기 |
| `report.reviewed` | 신고 상태·메모 변경 |
| `notification.sent` | 운영자 알림 발송 (받은 사람 수) |
| `content.review_deleted` · `content.matply_deleted` · `content.comment_deleted` · `content.team_pick_changed` | 남의 글 삭제, 팀 추천 |

인증 앱 등록·로그인 기록은 Supabase 대시보드의 Auth 로그에 남는다.

## 7. 검증

`npm test` — `tests/accountSeparation.test.ts` (권한 판정 · 문의처 · 코드에 이메일이 다시 들어오지 않는지), `tests/accountSql.test.ts` (저장소의 SQL 을 메모리 Postgres 에 실행해 승격·위조·삭제·MFA 시나리오 확인. 실제 DB 에는 접속하지 않음).
