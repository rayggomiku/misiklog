"use client";

import { Star } from "lucide-react";
import { RATING_GUIDE, ratingGuideText } from "@/lib/ratingGuide";

/** 별점 기준표 팝업 (/write 첫 진입 1회 + [?] 버튼으로 언제든) */
export default function RatingGuideDialog({ onClose }: { onClose: () => void }) {
  return (
    <div
      className="fixed inset-0 z-[70] mx-auto flex max-w-[430px] items-center justify-center bg-black/40 px-6"
      role="dialog"
      aria-modal
      aria-label="별점 기준"
    >
      <div className="w-full max-w-[360px] animate-[fade-in_0.15s_ease-out] rounded-2xl bg-white p-5">
        <h2 className="text-lg font-bold">스푼마크 별점 기준</h2>
        <p className="mt-1 text-sm leading-relaxed text-gray-500">
          3.0점이 &lsquo;무난함&rsquo;의 기준점이에요. 5.0점은 인생 맛집 <b className="text-orange-600">최대 5곳</b>에만 줄 수 있어요.
        </p>
        <ul className="mt-4 divide-y divide-gray-100 rounded-xl border border-gray-100">
          {RATING_GUIDE.map((g) => (
            <li key={g.score} className={`flex items-center gap-3 px-3 py-2.5 ${g.min === 5 ? "bg-orange-50" : ""}`}>
              <span className="flex w-20 shrink-0 items-center gap-1 whitespace-nowrap text-sm font-bold text-orange-500">
                <Star size={13} className="fill-orange-500" />
                {g.score}
              </span>
              <span className="text-sm text-gray-700">{g.label}</span>
            </li>
          ))}
        </ul>
        <button
          type="button"
          onClick={onClose}
          className="mt-5 h-12 w-full rounded-xl bg-orange-500 text-base font-semibold text-white active:bg-orange-600"
        >
          확인했어요
        </button>
      </div>
    </div>
  );
}

/** 별점 입력 아래 실시간 한 줄 가이드 (5.0 이면 슬롯 안내도 함께) */
export function RatingGuideLine({ rating, slotText }: { rating: number; slotText: string | null }) {
  const text = ratingGuideText(rating);
  if (!text) return <p className="mt-2 text-center text-xs text-gray-400">3.0점이 무난함의 기준이에요</p>;
  const isFive = rating === 5;
  return (
    <p
      aria-live="polite"
      className={`mx-auto mt-2 w-fit rounded-full px-3 py-1 text-center text-sm font-medium ${
        isFive ? "bg-orange-500 text-white" : "bg-orange-50 text-orange-700"
      }`}
    >
      {isFive ? `내 인생 맛집 · ${slotText ?? ""}` : text}
    </p>
  );
}
