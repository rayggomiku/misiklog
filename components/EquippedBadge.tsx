import BadgeEmblem from "@/components/BadgeEmblem";
import { BADGES_ENABLED, badgeById, badgeTierOf, parseEquipped } from "@/lib/badges";

/**
 * 이름 옆 장착 뱃지 ('badge:…').
 *  - size="sm": 리뷰 작성자 이름 옆 — 글자 없이 작은 뱃지 모양만 (이름은 길게 누르기/스크린리더용 title)
 *  - size="md": 뱃지 모양 + 이름 알약
 */
export default function EquippedBadge({ value, size = "md" }: { value: string | null | undefined; size?: "sm" | "md" }) {
  if (!BADGES_ENABLED) return null; // 뱃지 화면 숨김 중 (lib/badges.ts)
  const parsed = parseEquipped(value);
  if (!parsed) return null;

  // 활동 칭호는 기록 수에 따라 자동으로 정해지므로 이름 옆 장착 대상이 아니다 (예전에 장착한 'title:' 값은 표시하지 않음)
  if (parsed.kind === "title") return null;

  const badge = badgeById(parsed.id);
  if (!badge) return null;
  const label = `${badge.name} (${badgeTierOf(badge.tier).label} 뱃지)`;

  if (size === "sm") {
    return (
      <span title={label} aria-label={label} role="img" className="inline-flex shrink-0">
        <BadgeEmblem id={badge.id} tier={badge.tier} size={18} />
      </span>
    );
  }
  return (
    <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-gray-900 py-0.5 pl-0.5 pr-2.5 text-xs font-bold text-white">
      <BadgeEmblem id={badge.id} tier={badge.tier} size={22} />
      {badge.name}
    </span>
  );
}
