"use client";

import { useEffect, useState, type SyntheticEvent } from "react";
import { createPortal } from "react-dom";
import { CircleHelp, X } from "lucide-react";
import { OFFICIAL_MIN_REVIEWERS } from "@/lib/spoonGrade";
import { RATING_ANCHORS } from "@/lib/ratingGuide";

const DETAILS = [
  "리뷰어 신뢰도와 기록 방식(정식 리뷰·빠른 별점)이 함께 반영돼요.",
  "여러 사람의 기록이 쌓일수록 실제 평가 점수에 가까워져요.",
  `서로 다른 ${OFFICIAL_MIN_REVIEWERS}명 이상이 기록하면 공식 별점으로 공개돼요.`,
];

/** 별점 옆 [?] — 내가 준 별점과 표시 점수가 다른 이유 안내 */
export default function RatingHelp() {
  const [open, setOpen] = useState(false);
  return (
    <>
      {/* 누르는 영역은 36px, 음수 여백으로 별점 줄의 높이·간격은 그대로 */}
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label="별점 계산 방식 안내"
        aria-haspopup="dialog"
        className="-mx-2.5 -my-2 flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-gray-400 active:bg-gray-100"
      >
        <CircleHelp size={16} />
      </button>
      {open && <RatingHelpSheet onClose={() => setOpen(false)} />}
    </>
  );
}

const stop = (e: SyntheticEvent) => e.stopPropagation();

function RatingHelpSheet({ onClose }: { onClose: () => void }) {
  // Esc · 브라우저 뒤로가기로도 닫기
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    window.addEventListener("popstate", onClose);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("popstate", onClose);
    };
  }, [onClose]);

  // body 에 띄운다: 지도 바텀시트(z-40) 안에 두면 하단 탭(z-50)에 가려진다.
  // 그래도 React 이벤트는 부모로 올라가므로, 안내를 만질 때 지도 시트가 끌리지 않게 터치를 막는다.
  return createPortal(
    <div
      className="fixed inset-0 z-[70] mx-auto flex max-w-[430px] touch-none items-end bg-black/40"
      onClick={onClose}
      onTouchStart={stop}
      onTouchMove={stop}
      onTouchEnd={stop}
      onPointerDown={stop}
    >
      <div
        role="dialog"
        aria-modal
        aria-labelledby="rating-help-title"
        onClick={stop}
        className="max-h-[80dvh] w-full animate-[sheet-up_0.22s_ease-out] touch-auto overflow-y-auto overscroll-contain break-keep rounded-t-3xl bg-white px-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] pt-3"
      >
        <header className="flex items-center justify-between gap-2">
          <h2 id="rating-help-title" className="text-[17px] font-bold text-gray-950">
            내가 준 별점과 왜 다른가요?
          </h2>
          <button
            type="button"
            autoFocus
            onClick={onClose}
            aria-label="닫기"
            className="-mr-2 flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-gray-500 outline-none focus-visible:ring-2 focus-visible:ring-orange-500 active:bg-gray-100"
          >
            <X size={22} />
          </button>
        </header>
        <p className="mt-1 rounded-xl bg-orange-50 px-4 py-3 text-sm font-semibold leading-relaxed text-orange-900">
          {RATING_ANCHORS.base.score}점은 &lsquo;{RATING_ANCHORS.base.label}&rsquo;이에요. 점수는 {RATING_ANCHORS.base.score}에서 시작해, 기록이
          쌓일수록 실제 평가에 가까워져요.
        </p>
        <ul className="mt-3 list-disc space-y-2 pl-5 text-[13px] leading-relaxed text-gray-600 marker:text-gray-300">
          {DETAILS.map((text) => (
            <li key={text}>{text}</li>
          ))}
        </ul>
      </div>
    </div>,
    document.body,
  );
}
