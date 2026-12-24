import { cache } from "react";
import { createClient } from "@/lib/supabase/server";
import { fetchMyAccount } from "@/lib/myAccount";
import { decideAdminAccess, type AdminAccess } from "@/lib/adminAccess";

/**
 * 서버에서 운영자 권한 확인 (서버 컴포넌트 · Route Handler 용).
 * 로그인 토큰은 서명을 확인한 getClaims 로 읽고(쿠키 값을 그대로 믿지 않음), 역할은 매번 DB 에서 읽는다.
 */
export const getAdminAccess = cache(async (): Promise<AdminAccess> => {
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  const claims = data?.claims;
  if (!claims?.sub) return decideAdminAccess({ userId: null, role: null, aal: null });
  const { data: me, error } = await fetchMyAccount(supabase, claims.sub);
  if (error) console.error("[admin] 권한 확인 실패", error);
  return decideAdminAccess({
    userId: claims.sub,
    role: me?.role,
    aal: claims.aal,
    errorCode: error ? error.code || "unknown" : null,
  });
});
