import type { SupabaseClient } from "@supabase/supabase-js";

/** 신고 대상 이름 (reports.target_type) */
export const REPORT_TARGET_LABEL = { review: "리뷰", place: "가게", matply: "맛플리", matply_comment: "댓글" } as const;

export type MatplyReportTarget = {
  id: string;
  kind: "matply" | "matply_comment";
  matply_id: string;
  title: string;
  body: string | null;
  nickname: string | null;
};

/** 신고 목록에 든 맛플리 · 댓글의 내용 (볼 수 있는 것만). matply.sql 실행 전이면 빈 Map */
export async function fetchMatplyReportTargets(supabase: SupabaseClient, reports: { target_type: string; target_id: string }[]) {
  const ids = [...new Set(reports.filter((r) => r.target_type.startsWith("matply")).map((r) => r.target_id))];
  if (ids.length === 0) return new Map<string, MatplyReportTarget>();
  const { data, error } = await supabase.rpc("get_matply_report_targets", { p_ids: ids });
  if (error) console.error("[reports] 맛플리 신고 대상 조회 실패", error);
  return new Map(((data ?? []) as MatplyReportTarget[]).map((t) => [t.id, t]));
}

/** 운영자: 신고된 맛플리 · 댓글 삭제. 실패하면 true */
export async function deleteMatplyReportTarget(supabase: SupabaseClient, t: MatplyReportTarget): Promise<boolean> {
  if (t.kind === "matply") {
    const { error } = await supabase.rpc("delete_matply", { p_id: t.id });
    if (error) console.error("[admin/reports] 맛플리 삭제 실패", error);
    return !!error;
  }
  // 권한이 없으면 에러 없이 0줄 삭제로 끝난다
  const { data, error } = await supabase.from("matply_comments").delete().eq("id", t.id).select("id");
  if (error) console.error("[admin/reports] 댓글 삭제 실패", error);
  return !!error || !data?.length;
}
