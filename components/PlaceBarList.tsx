"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { ChevronRight } from "lucide-react";
import RatingBadge from "@/components/RatingBadge";
import { shortAddress, type PlaceBarItem } from "@/lib/placeSearch";
import { formatDistance } from "@/lib/places";
import { GLOBAL_CATEGORY, categoryLabel } from "@/lib/categories";

/** 카테고리 배지 색 (홈 카테고리 아이콘과 같은 톤) */
const BADGE_COLORS: Record<string, string> = {
  한식: "bg-[#FFF1E6] text-[#E8590C]",
  고깃집: "bg-[#FBEAE5] text-[#B23A1E]",
  "해산물·회": "bg-[#E6F6F8] text-[#0C8599]",
  일식: "bg-[#EAF4FF] text-[#3B82F6]",
  중식: "bg-[#FFECEC] text-[#E03131]",
  양식: "bg-[#FFF8DB] text-[#B98C00]",
  치킨: "bg-[#FFF4E0] text-[#C2570C]",
  햄버거: "bg-[#FDF0E1] text-[#9A5B13]",
  피자: "bg-[#FFEEE8] text-[#D9480F]",
  "카페/디저트": "bg-[#F4EDE6] text-[#8B5E3C]",
  분식: "bg-[#FFEDF3] text-[#D6336C]",
  술집: "bg-[#F3EEFF] text-[#7048E8]",
  [GLOBAL_CATEGORY]: "bg-[#EEF7EE] text-[#2F9E44]",
};

type Props = {
  items: PlaceBarItem[];
  /** 바를 눌렀을 때 이동할 주소 (기본: 가게 상세). null 을 돌려주면 링크 없이 표시만 */
  hrefOf?: (item: PlaceBarItem) => string | null;
  /** 이동 직전에 호출 (최근 검색어 저장 등) */
  onItemClick?: (item: PlaceBarItem) => void;
  /** 바 오른쪽 끝에 붙일 버튼. 없으면 별점 + 화살표 */
  renderAction?: (item: PlaceBarItem) => ReactNode;
  /** 바 아래 줄에 붙일 내용 (예: 빠른 별점 화면의 별점 입력기) */
  renderFooter?: (item: PlaceBarItem) => ReactNode;
  /** 공식 별점 표시 여부 (기본 true) */
  showRating?: boolean;
  /** 강조할 바 (예: 이미 평가한 매장) */
  isHighlighted?: (item: PlaceBarItem) => boolean;
  /** 주소 줄 앞에 거리("320m") 표시 — item.distance 가 있을 때 */
  showDistance?: boolean;
};

/**
 * 바(Bar) 형식 매장 리스트: 상호명 · 카테고리 배지 · 주소 요약 · 별점(공식 / 참고 / 평가 중).
 * 검색 화면(/search)과 빠른 별점 화면(QuickRateOnboarding)에서 함께 쓴다.
 */
export default function PlaceBarList({
  items,
  hrefOf = (p) => `/places/${p.id}`,
  onItemClick,
  renderAction,
  renderFooter,
  showRating = true,
  isHighlighted,
  showDistance = false,
}: Props) {
  return (
    <ul className="space-y-2">
      {items.map((p) => {
        const area = shortAddress(p);
        const href = hrefOf(p);
        const highlighted = isHighlighted?.(p) ?? false;
        const body = (
          <>
            <span className="min-w-0 flex-1">
              <span className="flex items-center gap-1.5">
                <span className="truncate text-[15px] font-semibold text-gray-900">{p.name}</span>
                <span
                  className={`shrink-0 rounded-md px-1.5 py-0.5 text-[11px] font-semibold ${
                    BADGE_COLORS[categoryLabel(p.category)] ?? BADGE_COLORS[GLOBAL_CATEGORY]
                  }`}
                >
                  {categoryLabel(p.category)}
                </span>
              </span>
              {showDistance && p.distance !== undefined ? (
                <span className="mt-0.5 block truncate text-xs text-gray-400">
                  <span className="font-semibold text-gray-600">{formatDistance(p.distance)}</span>
                  {area && ` · ${area}`}
                </span>
              ) : (
                area && <span className="mt-0.5 block truncate text-xs text-gray-400">{area}</span>
              )}
            </span>
            {!renderAction && showRating && <Rating item={p} />}
            {!renderAction && href && <ChevronRight size={16} className="shrink-0 text-gray-300" />}
          </>
        );
        const bodyClass = "flex min-h-[64px] min-w-0 flex-1 items-center gap-3 rounded-2xl py-3 pl-4 pr-2";

        return (
          <li
            key={p.id}
            className={`rounded-2xl border bg-white shadow-[0_1px_3px_rgba(0,0,0,0.04)] transition-colors ${
              highlighted ? "border-orange-300 bg-orange-50/40" : "border-gray-100"
            }`}
          >
            <div className="flex items-center gap-2 pr-2">
              {href ? (
                <Link href={href} onClick={() => onItemClick?.(p)} className={`${bodyClass} active:bg-gray-50`}>
                  {body}
                </Link>
              ) : (
                <div className={bodyClass}>{body}</div>
              )}
              {renderAction && (
                <span className="flex shrink-0 items-center gap-2">
                  {showRating && <Rating item={p} />}
                  {renderAction(p)}
                </span>
              )}
            </div>
            {renderFooter && <div className="-mt-1 px-4 pb-3">{renderFooter(p)}</div>}
          </li>
        );
      })}
    </ul>
  );
}

/** 공식 별점(진한 오렌지) · 참고 별점(연한 회색) · 평가 중 */
function Rating({ item }: { item: PlaceBarItem }) {
  return <RatingBadge stats={item} />;
}
