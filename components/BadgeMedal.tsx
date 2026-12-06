"use client";

import { useId } from "react";
import { Plus } from "lucide-react";
import { BADGE_STYLE } from "@/components/EquippedBadge";
import { badgeById, parseEquipped, type BadgeId } from "@/lib/badges";

/** 메달 그라데이션 (밝은 → 진한). EquippedBadge 의 BADGE_STYLE 색과 같은 계열 */
const MEDAL_COLORS: Record<BadgeId, [string, string]> = {
  thousand_plates: ["#FCD34D", "#D97706"],
  paldo: ["#6EE7B7", "#059669"],
  local_legend: ["#FDBA74", "#EA580C"],
  the_usual: ["#FDA4AF", "#E11D48"],
  perfect_five: ["#FDE68A", "#CA8A04"],
  ice_pick: ["#7DD3FC", "#0284C7"],
  pioneer: ["#C4B5FD", "#7C3AED"],
  menu_guardian: ["#5EEAD4", "#0D9488"],
  evangelist: ["#F9A8D4", "#DB2777"],
  grand_slam: ["#FDBA74", "#C2410C"],
};

/**
 * 대표 뱃지 메달 (리본 달린 원형 메달 + 뱃지 아이콘) · 아래에 작은 이름.
 * 장착한 히든 뱃지가 없으면 점선 빈 슬롯 ("대표 뱃지").
 * onClick: 누르면 [뱃지] 탭으로 (마이페이지)
 */
export default function BadgeMedal({ value, onClick }: { value: string | null | undefined; onClick?: () => void }) {
  const parsed = parseEquipped(value);
  const badge = parsed?.kind === "badge" ? badgeById(parsed.id) : null;
  const gid = `medal-${useId().replace(/[^a-zA-Z0-9]/g, "")}`;

  const body = badge ? (
    <>
      <span className="relative block h-[46px] w-[40px]">
        <svg width="40" height="46" viewBox="0 0 40 46" aria-hidden className="drop-shadow-[0_2px_3px_rgba(0,0,0,0.18)]">
          <defs>
            <linearGradient id={`${gid}-g`} x1="0" y1="0" x2="1" y2="1">
              <stop offset="0" stopColor={MEDAL_COLORS[badge.id][0]} />
              <stop offset="1" stopColor={MEDAL_COLORS[badge.id][1]} />
            </linearGradient>
          </defs>
          {/* 리본 두 갈래 */}
          <path d="M11 28 L6 45 L12 41.5 L15 46 L19 31 Z" fill="#1F2937" />
          <path d="M29 28 L34 45 L28 41.5 L25 46 L21 31 Z" fill="#374151" />
          {/* 메달 */}
          <circle cx="20" cy="18" r="17" fill={`url(#${gid}-g)`} />
          <circle cx="20" cy="18" r="13.2" fill="none" stroke="#fff" strokeOpacity="0.75" strokeWidth="1.6" />
          {/* 윗부분 광택 */}
          <path d="M7 13 A14 14 0 0 1 33 13" fill="none" stroke="#fff" strokeOpacity="0.35" strokeWidth="2.2" strokeLinecap="round" />
        </svg>
        {(() => {
          const Icon = BADGE_STYLE[badge.id].icon;
          return (
            <Icon
              size={16}
              strokeWidth={2.6}
              className="absolute left-1/2 top-[18px] -translate-x-1/2 -translate-y-1/2 text-white"
              aria-hidden
            />
          );
        })()}
      </span>
      <span className="mt-0.5 block max-w-[72px] truncate text-[10px] font-semibold leading-tight text-gray-700">
        {badge.name}
      </span>
    </>
  ) : (
    <>
      <span className="flex h-[46px] w-[40px] items-start justify-center">
        <span className="flex h-[34px] w-[34px] items-center justify-center rounded-full border-2 border-dashed border-gray-300 text-gray-400">
          <Plus size={16} strokeWidth={2.4} />
        </span>
      </span>
      <span className="mt-0.5 block text-[10px] font-medium leading-tight text-gray-400">대표 뱃지</span>
    </>
  );

  const label = badge ? `대표 뱃지: ${badge.name}` : "대표 뱃지 고르기";
  return onClick ? (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      className="flex w-[72px] shrink-0 flex-col items-center rounded-xl py-1 active:bg-gray-100"
    >
      {body}
    </button>
  ) : (
    <span className="flex w-[72px] shrink-0 flex-col items-center py-1" aria-label={label}>
      {body}
    </span>
  );
}
