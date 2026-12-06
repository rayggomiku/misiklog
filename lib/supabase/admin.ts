import { createClient as createSupabaseClient } from "@supabase/supabase-js";

/**
 * 관리자(시크릿 키) Supabase 클라이언트. RLS를 무시하므로 **서버 코드(Route Handler)에서만** 사용한다.
 * 절대 클라이언트 컴포넌트에서 import 하지 말 것.
 * 키 이름: SUPABASE_SECRET_KEY (Vercel 등록 이름), 예전 이름 SUPABASE_SERVICE_ROLE_KEY 도 허용.
 */
export function createAdminClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) {
    throw new Error("서버 환경변수 SUPABASE_SECRET_KEY(또는 NEXT_PUBLIC_SUPABASE_URL)가 설정되지 않았어요.");
  }
  return createSupabaseClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}
