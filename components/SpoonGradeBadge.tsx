import { Utensils } from "lucide-react";
import { gradeOf } from "@/lib/spoonGrade";

/** Lv.1~9 스푼 등급 알약 색 */
const LEVEL_STYLE: Record<number, string> = {
  1: "bg-lime-50 text-lime-700 ring-1 ring-inset ring-lime-200",
  2: "bg-orange-50 text-orange-600 ring-1 ring-inset ring-orange-200",
  3: "bg-slate-100 text-slate-600 ring-1 ring-inset ring-slate-300",
  4: "bg-gradient-to-r from-amber-100 to-yellow-200 text-amber-800 ring-1 ring-inset ring-amber-300",
  5: "bg-gradient-to-r from-slate-100 to-indigo-100 text-indigo-700 ring-1 ring-inset ring-indigo-200",
  6: "bg-gradient-to-r from-emerald-400 to-emerald-600 text-white ring-1 ring-inset ring-emerald-600/40",
  7: "bg-gradient-to-r from-cyan-300 via-sky-400 to-sky-500 text-white ring-1 ring-inset ring-sky-500/40",
  8: "bg-gray-900 text-white",
  9: "bg-gradient-to-r from-gray-900 via-violet-900 to-orange-700 text-amber-200",
};

/**
 * 스푼 등급 배지 (users.reviewer_level).
 * level 이 없으면(spoon_grade.sql 실행 전) 아무것도 그리지 않는다.
 * size="sm": 리뷰 작성자 이름 옆 (작게, 'Lv.4 골드')
 */
export default function SpoonGradeBadge({ level, size = "md" }: { level: number | null | undefined; size?: "sm" | "md" }) {
  if (level == null) return null;
  const grade = gradeOf(level);
  const sm = size === "sm";
  return (
    <span
      title={`${grade.name} (Lv.${grade.level})`}
      className={`inline-flex shrink-0 items-center gap-1 rounded-full font-bold ${LEVEL_STYLE[grade.level]} ${
        sm ? "px-1.5 py-0.5 text-[10px] leading-none" : "px-2.5 py-1 text-xs"
      }`}
    >
      <Utensils size={sm ? 9 : 12} strokeWidth={2.5} />
      {sm ? `Lv.${grade.level} ${grade.name.replace(" 스푼", "")}` : `Lv.${grade.level} ${grade.name}`}
    </span>
  );
}
