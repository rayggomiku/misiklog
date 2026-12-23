"use client";

import { useLayoutEffect, useRef, useState, type MouseEvent, type ReactNode } from "react";
import { ChevronDown, ChevronUp } from "lucide-react";

/**
 * 유저가 쓴 한 줄 평 · 리뷰 본문용 접기/펼치기 글.
 *  - maxLines 줄까지만 보여 주고, 실제로 넘쳐서 잘렸을 때만(scrollHeight > clientHeight) 오른쪽 아래에 작은 화살표를 띄운다.
 *  - 화살표를 누르면 전체 글 ↔ 접기. 카드가 <Link> 이거나 onClick 으로 이동해도 화살표는 이동시키지 않는다 (preventDefault + stopPropagation).
 *  - 글자 크기 · 색 · 줄 간격은 className 으로 (예: "text-sm leading-relaxed text-gray-700").
 *  - 가게명 · 카테고리 같은 메타 정보에는 쓰지 않는다 — 그런 건 기존처럼 truncate.
 */
export default function ExpandableText({
  children,
  maxLines = 3,
  className = "",
  /** 바깥 상자 (여백 등) */
  wrapperClassName = "",
  /** 화살표 색 */
  iconClassName = "text-gray-400",
}: {
  children: ReactNode;
  maxLines?: number;
  className?: string;
  wrapperClassName?: string;
  iconClassName?: string;
}) {
  const ref = useRef<HTMLParagraphElement>(null);
  const [expanded, setExpanded] = useState(false);
  const [clamped, setClamped] = useState(false);

  // 접힌 상태일 때만 잰다 (펼친 동안에는 마지막 결과 유지 → 접기 화살표가 사라지지 않게)
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || expanded) return;
    const measure = () => setClamped(el.scrollHeight > el.clientHeight + 1);
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [expanded, children, maxLines]);

  function toggle(e: MouseEvent<HTMLButtonElement>) {
    e.preventDefault();
    e.stopPropagation();
    setExpanded((v) => !v);
  }

  const showButton = clamped || expanded;
  return (
    <div className={`flex items-end gap-1 ${wrapperClassName}`}>
      <p
        ref={ref}
        className={`min-w-0 flex-1 break-words ${className}`}
        style={
          expanded
            ? undefined
            : { display: "-webkit-box", WebkitBoxOrient: "vertical", WebkitLineClamp: maxLines, overflow: "hidden" }
        }
      >
        {children}
      </p>
      {showButton && (
        <button
          type="button"
          onClick={toggle}
          aria-expanded={expanded}
          aria-label={expanded ? "접기" : "전체 보기"}
          className={`-m-1.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full active:bg-black/5 ${iconClassName}`}
        >
          {expanded ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
        </button>
      )}
    </div>
  );
}
