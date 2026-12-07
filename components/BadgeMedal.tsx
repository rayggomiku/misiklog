"use client";

import { useId } from "react";
import { Plus } from "lucide-react";
import { BADGE_STYLE } from "@/components/BadgeEmblem";
import { badgeById, parseEquipped, type BadgeTier } from "@/lib/badges";

/** 메달 등급색: 골드 = 금빛 / 홀로 = 무지개 프리즘 (BadgeEmblem 과 같은 계열) */
const MEDAL_STOPS: Record<BadgeTier, string[]> = {
  gold: ["#FDE68A", "#F59E0B", "#B45309"],
  holo: ["#F9A8D4", "#C4B5FD", "#93C5FD", "#67E8F9", "#86EFAC", "#FDE68A"],
};
const MEDAL_ICON: Record<BadgeTier, string> = { gold: "#5B2A06", holo: "#1E1B4B" };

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
              {MEDAL_STOPS[badge.tier].map((c, i, all) => (
                <stop key={c} offset={i / (all.length - 1)} stopColor={c} />
              ))}
            </linearGradient>
          </defs>
          {/* 리본 두 갈래 */}
          <path d="M11 28 L6 45 L12 41.5 L15 46 L19 31 Z" fill="#1F2937" />
          <path d="M29 28 L34 45 L28 41.5 L25 46 L21 31 Z" fill="#374151" />
          {/* 메달 */}
          <circle cx="20" cy="18" r="17" fill={`url(#${gid}-g)`} />
          <circle cx="20" cy="18" r="13.2" fill="none" stroke="#fff" strokeOpacity="0.6" strokeWidth="1.2" />
          {/* 윗부분 광택 */}
          <path d="M7 13 A14 14 0 0 1 33 13" fill="none" stroke="#fff" strokeOpacity="0.35" strokeWidth="2.2" strokeLinecap="round" />
        </svg>
        {(() => {
          const Icon = BADGE_STYLE[badge.id].icon;
          return (
            <Icon
              size={21}
              strokeWidth={2.4}
              color={MEDAL_ICON[badge.tier]}
              className="absolute left-1/2 top-[18px] -translate-x-1/2 -translate-y-1/2"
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
