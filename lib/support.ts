/**
 * 공개 문의 창구 — 운영자 로그인 계정·테스트 계정과 분리된 주소만 환경변수로 넣는다 (.env.example · docs/account-separation.md).
 * 이메일을 코드에 직접 적지 않는다 (tests/accountSeparation.test.ts 가 검사).
 */
export type SupportContact = { email: string | null; channelUrl: string | null };

/** 빈 값·형식이 틀린 값은 없는 것으로 본다. 채널 주소는 https 만 */
export function parseSupport(email: string | undefined, channelUrl: string | undefined): SupportContact {
  const mail = email?.trim() ?? "";
  let url: URL | null = null;
  try {
    url = new URL(channelUrl?.trim() ?? "");
  } catch {
    // 비어 있거나 주소가 아님
  }
  return {
    email: /^[a-z0-9._%+-]+@[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}$/i.test(mail) ? mail : null,
    channelUrl: url?.protocol === "https:" ? url.href : null,
  };
}

/** 약관 · 방침 본문에 넣는 문의처 */
export function supportText({ email, channelUrl }: SupportContact): string {
  return [email, channelUrl].filter(Boolean).join(" · ") || "문의 창구를 준비하고 있어요. 열리는 대로 이 문서와 [마이페이지 > 설정]에서 안내해 드려요.";
}

/** [피드백 · 문의하기] 를 누르면 열리는 주소 (문의 채널 우선, 없으면 메일). 둘 다 없으면 null */
export function supportHref({ email, channelUrl }: SupportContact): string | null {
  if (channelUrl) return channelUrl;
  return email ? `mailto:${email}?subject=${encodeURIComponent("[스푼마크] 피드백·문의")}` : null;
}

// SUPPORT_CHANNEL_URL 은 next.config.ts 의 env 로 화면에도 전달된다 (공개 값)
export const SUPPORT = parseSupport(process.env.NEXT_PUBLIC_SUPPORT_EMAIL, process.env.SUPPORT_CHANNEL_URL);
