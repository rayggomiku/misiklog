import { useId } from "react";
import {
  BookOpen,
  Camera,
  Flag,
  Heart,
  House,
  Layers,
  MapPinned,
  NotebookPen,
  Repeat,
  Trophy,
  type LucideIcon,
} from "lucide-react";
import type { BadgeId, BadgeTier } from "@/lib/badges";

/* ── 실루엣 (100×100 박스, 중심 50,50) ─────────────────────────── */

const C = 50;
const pt = (r: number, deg: number) => {
  const a = (deg * Math.PI) / 180;
  return `${(C + r * Math.cos(a)).toFixed(2)} ${(C + r * Math.sin(a)).toFixed(2)}`;
};
/** 정다각형 (rot: 첫 꼭짓점 각도) */
const polygon = (n: number, r: number, rot = -90) =>
  `M${Array.from({ length: n }, (_, i) => pt(r, rot + (360 / n) * i)).join(" L")} Z`;
/** 뾰족한 별 · 스파이크 (outer/inner 번갈아) */
const star = (n: number, outer: number, inner: number, rot = -90) =>
  `M${Array.from({ length: n * 2 }, (_, i) => pt(i % 2 ? inner : outer, rot + (180 / n) * i)).join(" L")} Z`;
/** 둥근 꽃잎 테두리 (로제트) */
const scallop = (n: number, outer: number, inner: number) => {
  const step = 360 / n;
  let d = `M${pt(inner, -90)}`;
  for (let i = 0; i < n; i++) d += ` Q${pt(outer * 1.08, -90 + step * (i + 0.5))} ${pt(inner, -90 + step * (i + 1))}`;
  return `${d} Z`;
};
const CIRCLE = "M50 2 A48 48 0 1 1 49.99 2 Z";
const SHIELD = "M50 3 L90 15 V47 C90 73 73 89 50 97 C27 89 10 73 10 47 V15 Z";

/**
 * 히든 뱃지마다 고유 실루엣 · 상징 아이콘.
 * iconScale: 지름 대비 아이콘 크기 (안쪽 여유 공간이 작은 모양은 조금 작게)
 */
export const BADGE_STYLE: Record<BadgeId, { icon: LucideIcon; shape: string; iconScale: number; iconY?: number }> = {
  thousand_plates: { icon: Layers, shape: scallop(16, 48, 43), iconScale: 0.5 },
  paldo: { icon: MapPinned, shape: polygon(6, 49), iconScale: 0.5 },
  local_legend: { icon: House, shape: SHIELD, iconScale: 0.48, iconY: -3 },
  the_usual: { icon: Repeat, shape: polygon(8, 49, -67.5), iconScale: 0.52 },
  storyteller: { icon: NotebookPen, shape: CIRCLE, iconScale: 0.52 },
  menu_photographer: { icon: Camera, shape: star(14, 49, 41), iconScale: 0.48 },
  pioneer: { icon: Flag, shape: polygon(4, 50), iconScale: 0.42 },
  menu_guardian: { icon: BookOpen, shape: polygon(5, 50), iconScale: 0.44, iconY: 3 },
  evangelist: { icon: Heart, shape: star(12, 50, 38), iconScale: 0.44 },
  grand_slam: { icon: Trophy, shape: star(8, 50, 34, -90), iconScale: 0.4 },
};

/* ── 등급 색 (금속 광택 · 홀로그램 프리즘 · 잠김 다크) ─────────── */

type Look = { rim: string[]; face: string[]; faceAngle: [number, number, number, number]; icon: string; sheen: number };
const LOOKS: Record<BadgeTier | "locked", Look> = {
  gold: {
    rim: ["#6B3F0A", "#F9E08B", "#A16207", "#FDE68A", "#7A4A0E"],
    face: ["#FFF6CF", "#F7C948", "#C98A1B", "#F6D365", "#9A6414"],
    faceAngle: [0, 0, 1, 1],
    icon: "#4A2506",
    sheen: 0.55,
  },
  holo: {
    rim: ["#C026D3", "#6366F1", "#06B6D4", "#22C55E", "#EAB308", "#F97316", "#DB2777"],
    face: ["#FBCFE8", "#DDD6FE", "#BAE6FD", "#A7F3D0", "#FEF08A", "#FED7AA", "#F5D0FE"],
    faceAngle: [0, 1, 1, 0],
    icon: "#2E1065",
    sheen: 0.8,
  },
  locked: {
    rim: ["#6B7280", "#E5E7EB", "#4B5563", "#D1D5DB", "#374151"],
    face: ["#4B5563", "#1F2937", "#111827", "#1F2937", "#0B0F17"],
    faceAngle: [0, 0, 1, 1],
    icon: "#6B7280",
    sheen: 0.18,
  },
};

const stops = (colors: string[]) =>
  colors.map((c, i) => <stop key={i} offset={i / (colors.length - 1)} stopColor={c} />);

/**
 * 히든 뱃지 그래픽: 뱃지마다 다른 실루엣(원 · 다각형 · 방패 · 별 · 스파이크 · 꽃잎) + 큰 상징 아이콘. 번호 없음.
 *  - 골드: 금속 광택 / 홀로: 무지개 프리즘 + 강한 광택 / locked: 같은 실루엣의 다크 메탈
 *  - size: 가로·세로(px)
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
  const uid = useId().replace(/[^a-zA-Z0-9]/g, "");
  const style = BADGE_STYLE[id];
  const look = LOOKS[locked ? "locked" : tier];
  const Icon = style.icon;
  const [x1, y1, x2, y2] = look.faceAngle;
  // 아주 작을 때(리뷰 카드)는 테두리를 조금 두껍게
  const inner = size < 28 ? 0.8 : 0.86;

  return (
    <span className={`relative inline-flex shrink-0 ${className}`} style={{ width: size, height: size }} aria-hidden>
      <svg width={size} height={size} viewBox="0 0 100 100" className="drop-shadow-[0_1.5px_2px_rgba(0,0,0,0.28)]">
        <defs>
          <linearGradient id={`${uid}r`} x1="0" y1="0" x2="1" y2="1">
            {stops(look.rim)}
          </linearGradient>
          <linearGradient id={`${uid}f`} x1={x1} y1={y1} x2={x2} y2={y2}>
            {stops(look.face)}
          </linearGradient>
          {/* 비스듬한 광택 띠 */}
          <linearGradient id={`${uid}s`} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0.3" stopColor="#fff" stopOpacity="0" />
            <stop offset="0.45" stopColor="#fff" stopOpacity={look.sheen} />
            <stop offset="0.52" stopColor="#fff" stopOpacity="0" />
            <stop offset="0.62" stopColor="#fff" stopOpacity={look.sheen * 0.4} />
            <stop offset="0.68" stopColor="#fff" stopOpacity="0" />
          </linearGradient>
        </defs>
        {/* 바깥 테두리 */}
        <path d={style.shape} fill={`url(#${uid}r)`} />
        {/* 안쪽 면 (같은 실루엣을 줄여서) */}
        <g transform={`translate(50 50) scale(${inner}) translate(-50 -50)`}>
          <path d={style.shape} fill={`url(#${uid}f)`} />
          <path d={style.shape} fill={`url(#${uid}s)`} />
          {size >= 40 && <path d={style.shape} fill="none" stroke="#fff" strokeOpacity={locked ? 0.12 : 0.45} strokeWidth="1.5" />}
        </g>
      </svg>
      <span className="absolute inset-0 flex items-center justify-center" style={{ transform: `translateY(${((style.iconY ?? 0) * size) / 100}px)` }}>
        <Icon
          size={Math.round(size * style.iconScale)}
          color={look.icon}
          strokeWidth={size < 28 ? 2.8 : 2.4}
          className={locked ? "" : "drop-shadow-[0_1px_0_rgba(255,255,255,0.45)]"}
        />
      </span>
    </span>
  );
}
