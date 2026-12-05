import {
  BookOpen,
  Crown,
  Flag,
  Heart,
  House,
  Layers,
  MapPinned,
  Repeat,
  Snowflake,
  Trophy,
  type LucideIcon,
} from "lucide-react";
import { badgeById, parseEquipped, type BadgeId } from "@/lib/badges";

/** 히든 뱃지 아이콘 · 강조 색 (뱃지 탭 · 이름 옆 알약 공용) */
export const BADGE_STYLE: Record<BadgeId, { icon: LucideIcon; color: string; bg: string }> = {
  thousand_plates: { icon: Layers, color: "text-amber-600", bg: "bg-amber-50" },
  paldo: { icon: MapPinned, color: "text-emerald-600", bg: "bg-emerald-50" },
  local_legend: { icon: House, color: "text-orange-600", bg: "bg-orange-50" },
  the_usual: { icon: Repeat, color: "text-rose-600", bg: "bg-rose-50" },
  perfect_five: { icon: Crown, color: "text-yellow-600", bg: "bg-yellow-50" },
  ice_pick: { icon: Snowflake, color: "text-sky-600", bg: "bg-sky-50" },
  pioneer: { icon: Flag, color: "text-violet-600", bg: "bg-violet-50" },
  menu_guardian: { icon: BookOpen, color: "text-teal-600", bg: "bg-teal-50" },
  evangelist: { icon: Heart, color: "text-pink-600", bg: "bg-pink-50" },
  grand_slam: { icon: Trophy, color: "text-orange-600", bg: "bg-orange-50" },
};

/**
 * 이름 옆 장착 항목 알약: 히든 뱃지('badge:…') = 아이콘 + 다크 차콜 알약 (희소성 강조)
 * size="sm": 리뷰 작성자 이름 옆 (작게)
 */
export default function EquippedBadge({ value, size = "md" }: { value: string | null | undefined; size?: "sm" | "md" }) {
  const parsed = parseEquipped(value);
  if (!parsed) return null;
  const sm = size === "sm";

  // 활동 칭호는 기록 수에 따라 자동으로 정해지므로 이름 옆 장착 대상이 아니다 (예전에 장착한 'title:' 값은 표시하지 않음)
  if (parsed.kind === "title") return null;

  const badge = badgeById(parsed.id);
  if (!badge) return null;
  const Icon = BADGE_STYLE[badge.id].icon;
  return (
    <span
      className={`inline-flex shrink-0 items-center gap-1 rounded-full bg-gray-900 font-bold text-white ${
        sm ? "px-1.5 py-0.5 text-[10px] leading-none" : "px-2.5 py-1 text-xs"
      }`}
    >
      <Icon size={sm ? 10 : 13} className="text-orange-400" strokeWidth={2.5} />
      {badge.name}
    </span>
  );
}
