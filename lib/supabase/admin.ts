import { createClient as createSupabaseClient } from "@supabase/supabase-js";

/**
 * 관리자(시크릿 키) Supabase 클라이언트. RLS를 무시하므로 **서버 코드(Route Handler)에서만** 사용한다.
 * 절대 클라이언트 컴포넌트에서 import 하지 말 것.
 */
export function createAdminClient() {
  return createSupabaseClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SECRET_KEY!,
    { auth: { persistSession: false, autoRefreshToken: false } }
  );
}
