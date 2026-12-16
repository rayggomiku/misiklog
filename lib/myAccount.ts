import type { SupabaseClient } from "@supabase/supabase-js";
import type { SanctionRow } from "@/lib/sanctions";

/**
 * 로그인한 본인만 읽는 users 칸 (운영자 여부 · 우리 동네 · 이용 제한) — supabase/users_privacy.sql.
 * 이 칸들은 users 에서 직접 select 할 수 없고 RPC get_my_account 로만 읽는다.
 */
export type MyAccount = SanctionRow & {
  role: string | null;
  town_sido: string | null;
  town_sigungu: string | null;
  town_dong: string | null;
  town_lat: number | null;
  town_lng: number | null;
  town_step: number | null;
};

const ACCOUNT_COLUMNS =
  "role, town_sido, town_sigungu, town_dong, town_lat, town_lng, town_step, review_suspended_until, review_suspended_permanently, nickname_lock_until, nickname_lock_permanently";

/** RPC 가 아직 없는 DB(users_privacy.sql 실행 전)인지 */
export const isMissingRpc = (error: { code?: string } | null) => error?.code === "PGRST202";

/** 내 비공개 정보. SQL 실행 전이면 예전처럼 users 에서 직접 읽는다 */
export async function fetchMyAccount(supabase: SupabaseClient, userId: string) {
  const res = await supabase.rpc("get_my_account").maybeSingle<MyAccount>();
  if (!isMissingRpc(res.error)) return res;
  return supabase.from("users").select(ACCOUNT_COLUMNS).eq("id", userId).maybeSingle<MyAccount>();
}
