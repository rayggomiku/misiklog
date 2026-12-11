import type { SupabaseClient } from "@supabase/supabase-js";

/** 알림함 한 줄 (supabase/notifications.sql) */
export type AppNotification = {
  id: string;
  /** announcement 운영자 공지 / report_result 신고 처리 결과 / sanction 이용 제한 적용·해제 (sanction_notifications.sql) */
  kind: "announcement" | "report_result" | "sanction";
  title: string;
  body: string;
  /** 누르면 이동할 앱 안 경로 ('/...'), 없으면 null */
  link: string | null;
  is_read: boolean;
  created_at: string;
};

export const NOTIFICATION_COLUMNS = "id, kind, title, body, link, is_read, created_at";
export const NOTIFICATION_TITLE_MAX = 50;
export const NOTIFICATION_BODY_MAX = 500;
export const NOTIFICATION_LINK_MAX = 200;

/** notifications 테이블이 아직 없는 DB (notifications.sql 미실행) */
export const isNotificationsMissing = (error: { code?: string } | null) =>
  !!error && (error.code === "42P01" || error.code === "PGRST205");

/** 앱 안 경로만 허용 ('/' 로 시작, '//' 외부 주소 금지) — DB 검사와 같은 규칙 */
export function isValidNotificationLink(link: string) {
  return link.startsWith("/") && !link.startsWith("//") && link.length <= NOTIFICATION_LINK_MAX;
}

/** 읽지 않은 알림 수 (테이블이 없거나 실패하면 0) */
export async function fetchUnreadCount(supabase: SupabaseClient, userId: string): Promise<number> {
  const { count, error } = await supabase
    .from("notifications")
    .select("id", { count: "exact", head: true })
    .eq("user_id", userId)
    .eq("is_read", false);
  if (error) {
    if (!isNotificationsMissing(error)) console.error("[notifications] 안 읽은 알림 수 조회 실패", error);
    return 0;
  }
  return count ?? 0;
}

/** "방금 전" · "N분 전" · "N시간 전" · "N일 전" · 그 이상은 YYYY.MM.DD HH:mm */
export function formatReceivedAt(iso: string, now = Date.now()) {
  const d = new Date(iso);
  const diff = Math.max(0, now - d.getTime());
  const min = Math.floor(diff / 60000);
  if (min < 1) return "방금 전";
  if (min < 60) return `${min}분 전`;
  const hour = Math.floor(min / 60);
  if (hour < 24) return `${hour}시간 전`;
  const day = Math.floor(hour / 24);
  if (day < 7) return `${day}일 전`;
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}.${p(d.getMonth() + 1)}.${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}
