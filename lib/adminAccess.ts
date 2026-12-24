/**
 * 운영자 화면에 들어갈 수 있는지 판정 (서버 lib/adminGuard.ts 에서 사용).
 * 근거는 DB 의 users.role 과 로그인 토큰의 인증 단계(aal)뿐 — 이메일·닉네임·화면 상태로 판정하지 않는다.
 * 실제 데이터 보호는 DB 의 is_supervisor() 가 한다 (supabase/supervisor_mfa.sql).
 */
export type AdminAccess =
  /** 비로그인 */
  | "login"
  /** 운영자가 아님 */
  | "denied"
  /** 운영자지만 이번 로그인에서 2단계 인증을 아직 안 함 (미등록 포함) */
  | "mfa"
  /** users.role 칸이 없는 DB */
  | "setup"
  /** 권한 확인 자체가 실패 */
  | "error"
  | "ok";

export function decideAdminAccess(input: {
  userId: string | null | undefined;
  role: string | null | undefined;
  aal: string | null | undefined;
  errorCode?: string | null;
}): AdminAccess {
  if (!input.userId) return "login";
  if (input.errorCode === "42703") return "setup";
  if (input.errorCode !== undefined && input.errorCode !== null) return "error";
  if (input.role !== "supervisor") return "denied";
  return input.aal === "aal2" ? "ok" : "mfa";
}
