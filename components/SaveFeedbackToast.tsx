"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { Check, Undo2 } from "lucide-react";
import {
  clearSaveFeedback,
  getSaveFeedback,
  getServerSaveFeedback,
  notifyReviewsChanged,
  subscribeSaveFeedback,
} from "@/lib/saveFeedback";

/** 저장 피드백이 떠 있는 시간 (되돌리기를 누를 여유) */
const SHOW_MS = 6000;

/**
 * 기록 저장 직후 하단 토스트: "기록 저장됨 · 3번째 기록 · 성북구 +1 · 입맛 분석까지 7개" + [되돌리기].
 * 루트 레이아웃에 한 번만 둔다 (기록하기 → 지도로 이동해도 이어서 보이도록, lib/saveFeedback.ts).
 */
export default function SaveFeedbackToast() {
  const feedback = useSyncExternalStore(subscribeSaveFeedback, getSaveFeedback, getServerSaveFeedback);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ id: number; message: string } | null>(null);

  // 새 피드백마다 SHOW_MS 뒤 자동으로 닫는다 (되돌리는 중이면 기다림)
  useEffect(() => {
    if (!feedback || busy) return;
    const id = feedback.id;
    const timer = setTimeout(() => clearSaveFeedback(id), SHOW_MS);
    return () => clearTimeout(timer);
  }, [feedback, busy]);

  // 되돌리기 결과 안내는 짧게
  useEffect(() => {
    if (!result) return;
    const timer = setTimeout(() => setResult(null), 2500);
    return () => clearTimeout(timer);
  }, [result]);

  async function undo() {
    if (!feedback?.undo || busy) return;
    const { id, undo: run } = feedback;
    setBusy(true);
    const failed = await run();
    setBusy(false);
    clearSaveFeedback(id);
    if (!failed) notifyReviewsChanged();
    setResult({ id, message: failed ?? "기록을 되돌렸어요" });
  }

  const shown = feedback ?? null;
  if (!shown && !result) return null;

  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-[calc(var(--nav-space)+0.75rem)] z-[90] mx-auto flex max-w-[430px] justify-center px-4">
      {shown ? (
        <div
          role="status"
          aria-live="polite"
          className="pointer-events-auto flex w-full items-center gap-3 rounded-2xl bg-gray-900 py-2.5 pl-4 pr-2 text-white shadow-xl"
        >
          <Check size={18} className="shrink-0 text-orange-400" strokeWidth={3} aria-hidden />
          <div className="min-w-0 flex-1">
            <p className="text-[14px] font-semibold">{shown.title}</p>
            {shown.detail && <p className="mt-0.5 truncate text-[12px] text-gray-300">{shown.detail}</p>}
          </div>
          {shown.undo && (
            <button
              type="button"
              onClick={undo}
              disabled={busy}
              className="flex h-10 shrink-0 items-center gap-1 rounded-xl px-3 text-[13px] font-semibold text-orange-300 active:bg-white/10 disabled:opacity-60"
            >
              <Undo2 size={15} aria-hidden />
              {busy ? "되돌리는 중…" : "되돌리기"}
            </button>
          )}
        </div>
      ) : (
        result && (
          <p role="status" className="rounded-2xl bg-gray-900/90 px-4 py-2 text-center text-[13px] text-white">
            {result.message}
          </p>
        )
      )}
    </div>
  );
}
