import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * 이용 제한(제재) — 리뷰 작성 제한 · 닉네임 변경 제한 (supabase/user_sanctions.sql).
 * 기간 제한은 만료 시각을 지금과 비교해 판단하므로, 시간이 지나면 저절로 풀린다.
 */
export type SanctionType = "review" | "nickname";

export const SANCTION_LABEL: Record<SanctionType, string> = {
  review: "리뷰 작성 제한",
  nickname: "닉네임 변경 제한",
};

/** 지금 걸려 있는 제한 (until = 만료 시각, 영구면 null) */
export type ActiveSanction = { permanent: boolean; until: string | null; reason: string | null };
export type UserSanctions = Record<SanctionType, ActiveSanction | null>;
export const NO_SANCTIONS: UserSanctions = { review: null, nickname: null };

export const SANCTION_COLUMNS =
  "review_suspended_until, review_suspended_permanently, nickname_lock_until, nickname_lock_permanently";

export type SanctionRow = {
  review_suspended_until: string | null;
  review_suspended_permanently: boolean | null;
  nickname_lock_until: string | null;
  nickname_lock_permanently: boolean | null;
};

/** 제한 기간 선택지 (days: 0 = 제한 없음, null = 영구) */
export const SANCTION_DURATIONS: { label: string; days: number | null }[] = [
  { label: "제재 없음", days: 0 },
  { label: "3일", days: 3 },
  { label: "7일", days: 7 },
  { label: "14일", days: 14 },
  { label: "30일", days: 30 },
  { label: "영구", days: null },
];

export const SANCTION_REASON_MAX = 200;

function activeOf(permanent: boolean | null, until: string | null, now: number): ActiveSanction | null {
  if (permanent) return { permanent: true, until: null, reason: null };
  if (until && new Date(until).getTime() > now) return { permanent: false, until, reason: null };
  return null;
}

/** users 행의 제한 칸 → 지금 유효한 제한만 (사유 없음) */
export function activeSanctions(row: Partial<SanctionRow> | null | undefined, now = Date.now()): UserSanctions {
  if (!row) return NO_SANCTIONS;
  return {
    review: activeOf(row.review_suspended_permanently ?? null, row.review_suspended_until ?? null, now),
    nickname: activeOf(row.nickname_lock_permanently ?? null, row.nickname_lock_until ?? null, now),
  };
}

/** 칸이 없는 DB(user_sanctions.sql 미실행)면 에러 대신 '제한 없음' */
const isMissing = (error: { code?: string } | null) =>
  error?.code === "42703" || error?.code === "42P01" || error?.code === "PGRST205" || error?.code === "PGRST204";

/** 한 유저의 지금 유효한 제한 + (본인·운영자만 볼 수 있는) 사유 */
export async function fetchUserSanctions(supabase: SupabaseClient, userId: string): Promise<UserSanctions> {
  const { data, error } = await supabase.from("users").select(SANCTION_COLUMNS).eq("id", userId).maybeSingle<SanctionRow>();
  if (error) {
    if (!isMissing(error)) console.error("[sanctions] 제한 상태 조회 실패", error);
    return NO_SANCTIONS;
  }
  const active = activeSanctions(data);
  const types = (Object.keys(active) as SanctionType[]).filter((t) => active[t]);
  if (!types.length) return active;

  const { data: logs, error: logError } = await supabase
    .from("user_sanction_logs")
    .select("sanction_type, reason")
    .eq("target_user_id", userId)
    .eq("action", "apply")
    .in("sanction_type", types)
    .order("created_at", { ascending: false })
    .limit(10);
  if (logError) {
    if (!isMissing(logError)) console.error("[sanctions] 제한 사유 조회 실패", logError);
    return active;
  }
  const next = { ...active };
  for (const t of types) {
    const log = (logs ?? []).find((l) => l.sanction_type === t);
    if (log && next[t]) next[t] = { ...next[t]!, reason: log.reason ?? null };
  }
  return next;
}

function formatDateTime(iso: string) {
  const d = new Date(iso);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}.${p(d.getMonth() + 1)}.${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

/** "2026.12.18 14:00 까지" / "영구 제한" */
export function sanctionEndLabel(s: ActiveSanction) {
  return s.permanent || !s.until ? "영구 제한" : `${formatDateTime(s.until)} 까지`;
}

/** DB 가 리뷰 작성 제한으로 거부한 에러인지 (SM003) */
export const isReviewSuspendedError = (error: { code?: string } | null) => error?.code === "SM003";
/** DB 가 닉네임 변경 제한으로 거부한 에러인지 (SM004) */
export const isNicknameLockedError = (error: { code?: string } | null) => error?.code === "SM004";

export const REVIEW_SUSPENDED_MESSAGE = "운영 정책에 따라 지금은 새 리뷰를 작성할 수 없어요.";
export const NICKNAME_LOCKED_MESSAGE = "운영 정책에 따라 지금은 닉네임을 바꿀 수 없어요.";
