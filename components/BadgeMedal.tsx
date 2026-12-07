"use client";

import { Plus } from "lucide-react";
import BadgeEmblem from "@/components/BadgeEmblem";
import { badgeById, parseEquipped } from "@/lib/badges";

/**
 * 대표 뱃지 (뱃지 고유 실루엣 · 아이콘) · 아래에 작은 이름.
 * 장착한 히든 뱃지가 없으면 점선 빈 슬롯 ("대표 뱃지").
 * onClick: 누르면 [뱃지] 탭으로 (마이페이지)
 */
export default function BadgeMedal({ value, onClick }: { value: string | null | undefined; onClick?: () => void }) {
  const parsed = parseEquipped(value);
  const badge = parsed?.kind === "badge" ? badgeById(parsed.id) : null;

  const body = badge ? (
    <>
      {/* 뱃지 (고유 실루엣) — 리본 없이 크게 */}
      <BadgeEmblem id={badge.id} tier={badge.tier} size={46} />
      <span className="mt-0.5 block max-w-[72px] truncate text-[10px] font-semibold leading-tight text-gray-700">
        {badge.name}
      </span>
    </>
  ) : (
    <>
      <span className="flex h-[46px] w-[46px] items-center justify-center">
        <span className="flex h-[40px] w-[40px] items-center justify-center rounded-full border-2 border-dashed border-gray-300 text-gray-400">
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
