/** 2단계 인증(인증 앱 6자리) 화면에서 쓰는 도우미 */
export const CODE_LENGTH = 6;

/** 입력칸 값에서 숫자만, 6자리까지 ("123 456" 붙여넣기 허용) */
export const cleanCode = (value: string) => value.replace(/\D/g, "").slice(0, CODE_LENGTH);

/** Supabase Auth 에러 → 안내 문구 */
export function mfaErrorMessage(error: { code?: string } | null): string {
  switch (error?.code) {
    case "mfa_verification_failed":
    case "mfa_verification_rejected":
      return "인증번호가 맞지 않아요. 인증 앱에 지금 보이는 숫자를 입력해 주세요.";
    case "mfa_challenge_expired":
      return "시간이 지났어요. 새 인증번호로 다시 입력해 주세요.";
    case "mfa_totp_enroll_not_enabled":
    case "mfa_totp_verify_not_enabled":
      return "2단계 인증이 꺼져 있어요. Supabase 대시보드의 Authentication > Multi-Factor 에서 인증 앱(TOTP)을 켜 주세요.";
    case "over_request_rate_limit":
      return "시도가 너무 많아요. 잠시 후 다시 시도해 주세요.";
    case "too_many_enrolled_mfa_factors":
      return "등록할 수 있는 인증 앱 수를 넘었어요. 쓰지 않는 것을 먼저 지워 주세요.";
    case "insufficient_aal":
      return "2단계 인증을 다시 한 뒤 시도해 주세요. 새로고침하면 인증 화면이 나와요.";
    default:
      return "처리하지 못했어요. 잠시 후 다시 시도해 주세요.";
  }
}
