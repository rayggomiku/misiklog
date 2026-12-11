import { Ban } from "lucide-react";
import { SANCTION_LABEL, sanctionEndLabel, type ActiveSanction, type SanctionType } from "@/lib/sanctions";

/** 이용 제한 안내 박스 — 제한 종류 · 사유 · 해제 일시(또는 영구) */
export default function SanctionNotice({
  type,
  sanction,
  className = "",
}: {
  type: SanctionType;
  sanction: ActiveSanction;
  className?: string;
}) {
  return (
    <div role="status" className={`flex gap-2.5 rounded-xl bg-red-50 px-4 py-3 ${className}`}>
      <Ban size={18} className="mt-0.5 shrink-0 text-red-500" />
      <div className="min-w-0 text-sm leading-relaxed">
        <p className="font-semibold text-red-700">{SANCTION_LABEL[type]} 중이에요</p>
        <p className="mt-0.5 text-red-600/90">
          {type === "review" ? "운영 정책에 따라 새 리뷰를 작성할 수 없어요." : "운영 정책에 따라 닉네임을 바꿀 수 없어요."}
        </p>
        {sanction.reason && <p className="mt-1 break-words text-gray-700">사유: {sanction.reason}</p>}
        <p className="mt-1 text-xs font-medium text-gray-500">
          {sanction.permanent ? "영구 제한 · 해제 일정이 없어요" : `해제 일시: ${sanctionEndLabel(sanction)}`}
        </p>
      </div>
    </div>
  );
}
