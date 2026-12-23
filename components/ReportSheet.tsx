"use client";

import { useState } from "react";
import { Check } from "lucide-react";
import { createClient } from "@/lib/supabase/client";

/** 신고 사유 (reports.reason 에 그대로 저장) */
export const REPORT_REASONS = ["욕설·비방", "광고·홍보성 리뷰", "허위 정보", "부적절한 사진", "기타"] as const;
/** 맛플리 · 맛플리 댓글 신고 사유 (supabase/matply.sql) */
const MATPLY_REASONS = ["욕설·비방", "협찬 미표시·홍보", "허위 정보", "부적절한 사진", "기타"] as const;
const TARGET_LABEL = { review: "리뷰", matply: "맛플리", matply_comment: "댓글" } as const;
type Reason = (typeof REPORT_REASONS)[number] | (typeof MATPLY_REASONS)[number];
const DETAIL_MAX = 500;

/**
 * 리뷰 · 맛플리 · 맛플리 댓글 신고 바텀시트 (supabase/reports.sql).
 * 사유 1개 선택 + 추가 내용(선택) → reports 에 저장. 같은 대상은 한 번만 신고할 수 있다.
 */
export default function ReportSheet({
  reviewId,
  targetType = "review",
  myId,
  onClose,
  onReported,
}: {
  /** 신고 대상 id (맛플리 · 댓글이면 그 id) */
  reviewId: string;
  targetType?: keyof typeof TARGET_LABEL;
  myId: string;
  onClose: () => void;
  /** 접수 완료(또는 이미 신고한 리뷰) — 부모가 안내 문구를 띄우고 버튼을 '신고함'으로 */
  onReported: (message: string) => void;
}) {
  const label = TARGET_LABEL[targetType];
  const reasons = targetType === "review" ? REPORT_REASONS : MATPLY_REASONS;
  const [reason, setReason] = useState<Reason | null>(null);
  const [detail, setDetail] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit() {
    if (!reason || busy) return;
    setBusy(true);
    setError(null);
    const { error } = await createClient()
      .from("reports")
      .insert({ reporter_id: myId, target_type: targetType, target_id: reviewId, reason, detail: detail.trim() || null });
    setBusy(false);
    if (!error) return onReported("신고가 접수됐어요. 검토 후 조치할게요.");
    if (error.code === "23505") return onReported(`이미 신고한 ${label}예요.`);
    console.error("[ReportSheet] 신고 저장 실패", error);
    // reports.sql 실행 전이면 테이블이 없다
    setError(
      error.code === "PGRST205" || error.code === "42P01"
        ? "신고 기능이 아직 준비 중이에요."
        : "신고하지 못했어요. 다시 시도해 주세요.",
    );
  }

  return (
    <div className="fixed inset-0 z-[80] mx-auto flex max-w-[430px] flex-col justify-end bg-black/40" role="dialog" aria-modal aria-label={`${label} 신고`}>
      <button type="button" aria-label="닫기" onClick={onClose} className="flex-1 cursor-default" />
      <div className="max-h-[85dvh] animate-[sheet-up_0.22s_ease-out] overflow-y-auto rounded-t-3xl bg-white px-5 pb-[calc(1rem+env(safe-area-inset-bottom))] pt-5">
        <h2 className="text-lg font-bold">{label} 신고</h2>
        <p className="mt-0.5 text-sm text-gray-500">신고 사유를 골라 주세요. 신고한 사람은 공개되지 않아요.</p>

        <ul className="mt-4 space-y-1.5" role="radiogroup" aria-label="신고 사유">
          {reasons.map((r) => {
            const on = reason === r;
            return (
              <li key={r}>
                <button
                  type="button"
                  role="radio"
                  aria-checked={on}
                  onClick={() => setReason(r)}
                  className={`flex h-12 w-full items-center gap-3 rounded-xl border px-4 text-left text-[15px] transition-colors ${
                    on ? "border-orange-500 bg-orange-50 font-semibold text-gray-900" : "border-gray-200 text-gray-700 active:bg-gray-50"
                  }`}
                >
                  <span
                    className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border ${
                      on ? "border-orange-500 bg-orange-500 text-white" : "border-gray-300 text-transparent"
                    }`}
                  >
                    <Check size={12} strokeWidth={3} />
                  </span>
                  {r}
                </button>
              </li>
            );
          })}
        </ul>

        <textarea
          value={detail}
          onChange={(e) => setDetail(e.target.value)}
          maxLength={DETAIL_MAX}
          rows={3}
          placeholder={reason === "기타" ? "어떤 점이 문제인지 알려 주세요" : "추가로 알려 주실 내용이 있다면 적어 주세요 (선택)"}
          className="mt-4 w-full resize-none rounded-xl border border-gray-300 p-3 text-base outline-none focus:border-orange-500"
        />
        <p className="mt-1 text-right text-xs text-gray-400">
          {detail.length}/{DETAIL_MAX}
        </p>
        {error && <p className="mt-1 text-sm text-red-500">{error}</p>}

        <div className="mt-3 flex gap-2">
          <button type="button" onClick={onClose} disabled={busy} className="h-12 flex-1 rounded-xl border border-gray-300 text-sm font-medium active:bg-gray-50">
            취소
          </button>
          <button
            type="button"
            onClick={submit}
            disabled={!reason || busy}
            className="h-12 flex-1 rounded-xl bg-red-500 text-sm font-semibold text-white active:bg-red-600 disabled:bg-gray-200 disabled:text-gray-400"
          >
            {busy ? "접수 중…" : "신고하기"}
          </button>
        </div>
      </div>
    </div>
  );
}
