"use client";

import { useRef } from "react";
import { Star } from "lucide-react";

type Props = { value: number; onChange: (value: number) => void };

const STAR_SIZE = 44;

/**
 * 0.5점 단위 별점 입력 (0.5 ~ 5.0).
 * 별의 왼쪽 절반을 누르면 .5, 오른쪽 절반을 누르면 정수. 손가락으로 좌우로 끌어도 바뀐다.
 * 키보드: ← → 로 0.5씩 조절.
 */
export default function StarRatingInput({ value, onChange }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const dragging = useRef(false);

  function valueAt(clientX: number) {
    const rect = ref.current!.getBoundingClientRect();
    const ratio = (clientX - rect.left) / rect.width;
    return Math.min(5, Math.max(0.5, Math.ceil(ratio * 10) / 2));
  }

  return (
    <div className="flex flex-col items-center">
      <div
        ref={ref}
        role="slider"
        tabIndex={0}
        aria-label="별점"
        aria-valuemin={0.5}
        aria-valuemax={5}
        aria-valuenow={value || undefined}
        aria-valuetext={value ? `${value}점` : "선택 안 함"}
        className="flex touch-none select-none outline-none focus-visible:ring-2 focus-visible:ring-orange-300"
        onPointerDown={(e) => {
          dragging.current = true;
          e.currentTarget.setPointerCapture(e.pointerId);
          onChange(valueAt(e.clientX));
        }}
        onPointerMove={(e) => dragging.current && onChange(valueAt(e.clientX))}
        onPointerUp={() => (dragging.current = false)}
        onPointerCancel={() => (dragging.current = false)}
        onKeyDown={(e) => {
          if (e.key === "ArrowRight" || e.key === "ArrowUp") onChange(Math.min(5, (value || 0) + 0.5));
          if (e.key === "ArrowLeft" || e.key === "ArrowDown") onChange(Math.max(0.5, (value || 1) - 0.5));
        }}
      >
        {[1, 2, 3, 4, 5].map((n) => {
          const fill = Math.max(0, Math.min(1, value - (n - 1))); // 0, 0.5, 1
          return (
            <span key={n} className="relative block px-0.5" style={{ width: STAR_SIZE + 4, height: STAR_SIZE }}>
              <Star size={STAR_SIZE} strokeWidth={1.5} className="absolute left-0.5 top-0 fill-gray-100 text-gray-300" />
              <span className="absolute left-0.5 top-0 overflow-hidden" style={{ width: STAR_SIZE * fill }}>
                <Star size={STAR_SIZE} strokeWidth={1.5} className="fill-orange-500 text-orange-500" />
              </span>
            </span>
          );
        })}
      </div>
      <p className="mt-2 text-sm text-gray-500">
        {value ? <span className="text-lg font-bold text-gray-900">{value.toFixed(1)}</span> : "별을 눌러 평가해 주세요"}
      </p>
    </div>
  );
}
