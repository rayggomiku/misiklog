import type { SupabaseClient } from "@supabase/supabase-js";
import { checkNicknameContent } from "@/lib/nicknameFilter";

export const NICKNAME_RULE = "2~12자, 한글·영문·숫자·밑줄(_)만 사용할 수 있어요.";
const NICKNAME_PATTERN = /^[가-힣a-zA-Z0-9_]{2,12}$/;

/** 형식이 맞지 않거나 금지어·도배가 있으면 에러 문구, 괜찮으면 null */
export function validateNickname(nickname: string): string | null {
  if (!NICKNAME_PATTERN.test(nickname)) return NICKNAME_RULE;
  return checkNicknameContent(nickname);
}

/** 미식가_xxxx 형태의 랜덤 닉네임 */
export function generateRandomNickname(length = 4) {
  const chars = "abcdefghijkmnpqrstuvwxyz23456789";
  let suffix = "";
  for (let i = 0; i < length; i++) suffix += chars[Math.floor(Math.random() * chars.length)];
  return `미식가_${suffix}`;
}

/** 다른 유저가 이미 쓰고 있는 닉네임인지 확인 */
export async function isNicknameTaken(supabase: SupabaseClient, nickname: string, myId: string) {
  const { count, error } = await supabase
    .from("users")
    .select("id", { count: "exact", head: true })
    .eq("nickname", nickname)
    .neq("id", myId);
  if (error) throw error;
  return (count ?? 0) > 0;
}

/**
 * 동명이인 구분용 식별 태그: "#" + 유저 id(uuid) 앞 4자리 (예: #12D2).
 * 닉네임은 중복을 허용하므로 리뷰 작성자 옆에 함께 보여준다.
 */
export const userTag = (userId: string) => `#${userId.replace(/-/g, "").slice(0, 4).toUpperCase()}`;

/** unique 제약 위반(닉네임 중복) 에러인지 */
export const isUniqueViolation = (error: { code?: string } | null) => error?.code === "23505";

/** 운영자가 초기화한 닉네임(되돌리기 전)이라 다시 쓸 수 없을 때 안내 */
export const BLOCKED_NICKNAME_MESSAGE = "운영 정책으로 사용할 수 없는 닉네임이에요. 다른 닉네임을 입력해 주세요.";

/** DB 트리거가 닉네임 저장을 거부한 에러인지 — SM001 차단 닉네임(nickname_reset_logs.sql) · SM005 형식·금지어(input_guards.sql) */
export const isBlockedNicknameError = (error: { code?: string } | null) => error?.code === "SM001" || error?.code === "SM005";

/**
 * 운영자가 초기화한 닉네임(되돌리기 전)인지 미리 확인 — 저장 시 DB 트리거가 한 번 더 막는다.
 * RPC 가 없는 DB(nickname_reset_logs.sql 미실행)면 false.
 */
export async function isNicknameBlocked(supabase: SupabaseClient, nickname: string) {
  const { data, error } = await supabase.rpc("is_nickname_blocked", { p_nickname: nickname });
  if (error) {
    if (error.code === "PGRST202") return false;
    throw error;
  }
  return data === true;
}
