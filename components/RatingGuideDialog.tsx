"use client";

import { Star } from "lucide-react";
import { RATING_BASE_HINT, RATING_GUIDE, RATING_GUIDE_INTRO, SOLO_FIVE_HINT, ratingGuideText } from "@/lib/ratingGuide";

/** 별점 기준표 팝업 (/write 첫 진입 1회 + [?] 버튼으로 언제든) */
export default function RatingGuideDialog({ onClose }: { onClose: () => void }) {
  return (
    <div
      className="fixed inset-0 z-[70] mx-auto flex max-w-[430px] items-center justify-center bg-black/40 px-6"
      role="dialog"
      aria-modal
      aria-label="별점 기준"
    >
      <div className="flex max-h-[88dvh] w-full max-w-[360px] animate-[fade-in_0.15s_ease-out] flex-col rounded-2xl bg-white p-5">
        <h2 className="text-lg font-bold">스푼마크 별점 기준</h2>
        <p className="mt-2 rounded-xl bg-orange-50 px-3 py-2.5 text-[13px] leading-relaxed text-orange-900">
          {RATING_GUIDE_INTRO}
        </p>
        {/* 10단계라 작은 화면에서는 표만 스크롤 */}
        <ul className="mt-3 min-h-0 flex-1 divide-y divide-gray-100 overflow-y-auto rounded-xl border border-gray-100">
          {RATING_GUIDE.map((g) => (
            <li key={g.score} className={`flex items-center gap-3 px-3 py-2 ${g.min === 5 ? "bg-orange-50" : ""}`}>
              <span className="flex w-12 shrink-0 items-center gap-1 whitespace-nowrap text-sm font-bold text-orange-500">
                <Star size={13} className="fill-orange-500" />
                {g.score}
              </span>
              <span className={`text-sm ${g.min === 5 ? "font-semibold text-orange-700" : "text-gray-700"}`}>{g.label}</span>
            </li>
          ))}
        </ul>
        {/* 첫 기록 전에 '내가 준 점수와 보이는 점수가 다른 이유'를 미리 알려 준다 */}
        <p className="mt-3 shrink-0 text-[12px] leading-relaxed text-sub">{SOLO_FIVE_HINT}</p>
        <button
          type="button"
          onClick={onClose}
          className="mt-4 h-12 w-full shrink-0 rounded-xl bg-brand text-base font-semibold text-white active:bg-brand-strong"
        >
          확인했어요
        </button>
      </div>
    </div>
  );
}

/** 별점 입력 아래 실시간 한 줄 가이드 (5.0 이면 남은 슬롯도 함께) */
export function RatingGuideLine({ rating, slotText }: { rating: number; slotText: string | null }) {
  const text = ratingGuideText(rating);
  if (!text) return <p className="mt-2 text-center text-xs text-sub">{RATING_BASE_HINT}</p>;
  const isFive = rating === 5;
  return (
    <p
      aria-live="polite"
      className={`mx-auto mt-2 w-fit max-w-full rounded-full px-3 py-1 text-center text-sm font-medium ${
        isFive ? "bg-brand text-white" : "bg-orange-50 text-orange-700"
      }`}
    >
      {isFive && slotText ? `${text} · ${slotText}` : text}
    </p>
  );
}
