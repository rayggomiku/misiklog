"use client";

import { useState } from "react";
import { Star } from "lucide-react";
import { FIVE_STAR_DEMOTE_TO, FIVE_STAR_LIMIT, type FiveStarPlace } from "@/lib/ratingGuide";

/**
 * 5.0점 슬롯이 다 찼을 때의 교체(밀어내기) 모달.
 * 기존 인생 맛집 1곳을 고르면 onConfirm(그 매장의 최신 리뷰 id) → 부모가 4.5로 내리고 새 5.0을 저장한다.
 */
export default function FiveStarSwapDialog({
  places,
  newPlaceName,
  busy,
  onConfirm,
  onClose,
}: {
  places: FiveStarPlace[];
  newPlaceName: string;
  busy: boolean;
  onConfirm: (reviewId: string) => void;
  onClose: () => void;
}) {
  const [picked, setPicked] = useState<string | null>(null);

  return (
    <div
      className="fixed inset-0 z-[70] mx-auto flex max-w-[430px] items-end justify-center bg-black/40"
      role="dialog"
      aria-modal
      aria-label="인생 맛집 교체"
    >
      <div className="w-full animate-[sheet-up_0.22s_ease-out] rounded-t-3xl bg-white px-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] pt-5">
        <h2 className="text-lg font-bold">인생 맛집 교체</h2>
        <p className="mt-2 text-sm leading-relaxed text-gray-600">
          인생 맛집(5.0)은 최대 {FIVE_STAR_LIMIT}곳까지 지정할 수 있어요. 기존 맛집 중 한 곳을{" "}
          {FIVE_STAR_DEMOTE_TO.toFixed(1)}점으로 내리고 <b className="text-gray-900">{newPlaceName}</b>을(를) 5.0점으로
          올릴까요?
        </p>

        <ul className="mt-4 flex flex-col gap-2" role="radiogroup" aria-label="내릴 매장 선택">
          {places.map((p) => {
            const on = picked === p.reviewId;
            return (
              <li key={p.reviewId}>
                <button
                  type="button"
                  role="radio"
                  aria-checked={on}
                  onClick={() => setPicked(p.reviewId)}
                  className={`flex h-12 w-full items-center gap-3 rounded-xl border px-4 text-left transition-colors ${
                    on ? "border-orange-500 bg-orange-50" : "border-gray-200 active:bg-gray-50"
                  }`}
                >
                  <span
                    className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-2 ${
                      on ? "border-orange-500" : "border-gray-300"
                    }`}
                  >
                    {on && <span className="h-2.5 w-2.5 rounded-full bg-orange-500" />}
                  </span>
                  <span className="min-w-0 flex-1 truncate text-sm font-medium">{p.placeName}</span>
                  <span className="flex shrink-0 items-center gap-0.5 text-xs font-semibold text-orange-500">
                    <Star size={12} className="fill-orange-500" />
                    {on ? `5.0 → ${FIVE_STAR_DEMOTE_TO.toFixed(1)}` : "5.0"}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>

        <div className="mt-5 flex gap-2">
          <button
            type="button"
            onClick={onClose}
            disabled={busy}
            className="h-12 flex-1 rounded-xl border border-gray-300 text-sm font-medium active:bg-gray-50"
          >
            취소
          </button>
          <button
            type="button"
            onClick={() => picked && onConfirm(picked)}
            disabled={!picked || busy}
            className="h-12 flex-1 rounded-xl bg-orange-500 text-sm font-semibold text-white active:bg-orange-600 disabled:bg-gray-200 disabled:text-gray-400"
          >
            {busy ? "저장 중…" : "교체하고 저장"}
          </button>
        </div>
      </div>
    </div>
  );
}
