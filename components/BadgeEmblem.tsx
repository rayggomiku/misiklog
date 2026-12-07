import type { CSSProperties } from "react";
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
import type { BadgeId, BadgeTier } from "@/lib/badges";

/** 히든 뱃지 상징 아이콘 (뱃지 그래픽 · 메달 공용) */
export const BADGE_STYLE: Record<BadgeId, { icon: LucideIcon }> = {
  thousand_plates: { icon: Layers },
  paldo: { icon: MapPinned },
  local_legend: { icon: House },
  the_usual: { icon: Repeat },
  perfect_five: { icon: Crown },
  ice_pick: { icon: Snowflake },
  pioneer: { icon: Flag },
  menu_guardian: { icon: BookOpen },
  evangelist: { icon: Heart },
  grand_slam: { icon: Trophy },
};

/** 등급별 원판 · 테두리 · 아이콘 색 */
const TIER_LOOK: Record<BadgeTier | "locked", { face: string; rim: string; icon: string }> = {
  gold: {
    face: "radial-gradient(circle at 32% 26%, #FFF7D6 0%, #FCD34D 34%, #F59E0B 68%, #B45309 100%)",
    rim: "linear-gradient(145deg, #FDE68A, #B45309 55%, #FBBF24)",
    icon: "#5B2A06",
  },
  holo: {
    face:
      "linear-gradient(135deg, rgba(255,255,255,0.75) 0%, rgba(255,255,255,0) 38%, rgba(255,255,255,0) 62%, rgba(255,255,255,0.55) 100%)," +
      "conic-gradient(from 210deg, #F9A8D4, #C4B5FD, #93C5FD, #67E8F9, #86EFAC, #FDE68A, #FDBA74, #F9A8D4)",
    rim: "conic-gradient(from 30deg, #E879F9, #818CF8, #22D3EE, #4ADE80, #FACC15, #FB923C, #E879F9)",
    icon: "#1E1B4B",
  },
  locked: {
    face: "radial-gradient(circle at 32% 26%, #F3F4F6 0%, #E5E7EB 55%, #D1D5DB 100%)",
    rim: "linear-gradient(145deg, #E5E7EB, #9CA3AF)",
    icon: "#9CA3AF",
  },
};

/**
 * 히든 뱃지 그래픽 (번호 없이 큰 상징 아이콘만).
 *  - 골드: 금빛 원판 / 홀로: 무지개 프리즘 원판 / locked: 미획득 흑백
 *  - size: 지름(px). 아이콘은 지름의 약 58%로 크게
 */
export default function BadgeEmblem({
  id,
  tier,
  size = 56,
  locked = false,
  className = "",
}: {
  id: BadgeId;
  tier: BadgeTier;
  size?: number;
  locked?: boolean;
  className?: string;
}) {
  const look = TIER_LOOK[locked ? "locked" : tier];
  const Icon = BADGE_STYLE[id].icon;
  // 테두리 두께: 작은 크기에서도 보이도록 최소 1.5px
  const rim = Math.max(1.5, size * 0.07);
  const style: CSSProperties = { width: size, height: size, padding: rim, background: look.rim };

  return (
    <span className={`relative inline-flex shrink-0 rounded-full shadow-[0_1px_3px_rgba(0,0,0,0.2)] ${className}`} style={style} aria-hidden>
      <span className="flex h-full w-full items-center justify-center rounded-full" style={{ background: look.face }}>
        <Icon size={Math.round(size * 0.58)} color={look.icon} strokeWidth={size < 28 ? 2.6 : 2.3} />
      </span>
      {/* 홀로: 비스듬한 광택 한 줄 */}
      {!locked && tier === "holo" && size >= 28 && (
        <span
          className="pointer-events-none absolute inset-0 rounded-full"
          style={{ background: "linear-gradient(115deg, transparent 40%, rgba(255,255,255,0.65) 50%, transparent 60%)" }}
        />
      )}
    </span>
  );
}
