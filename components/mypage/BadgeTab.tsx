"use client";

import { useEffect, useState } from "react";
import { Check, Lock } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { BADGES, evaluateBadges, type BadgeId } from "@/lib/badges";
import { BADGE_STYLE } from "@/components/EquippedBadge";
import type { MyReview } from "@/components/mypage/MyReviewList";

/**
 * [뱃지] 탭: 고난도 히든 뱃지 10종.
 * 미획득 = 흑백 실루엣 + 이름 + "???" / 획득 = 컬러 + 조건 공개 + 누르면 대표 뱃지 장착·해제
 */
export default function BadgeTab({
  userId,
  reviews,
  equipped,
  onEquip,
}: {
  userId: string;
  reviews: MyReview[];
  equipped: string | null;
  onEquip: (value: string | null) => Promise<string | null>;
}) {
  const [earned, setEarned] = useState<Set<BadgeId> | null>(null);
  const [selected, setSelected] = useState<BadgeId | null>(null);

  useEffect(() => {
    let cancelled = false;
    evaluateBadges(createClient(), userId, reviews)
      .then((set) => !cancelled && setEarned(set))
      .catch((e) => {
        console.error("[BadgeTab] 뱃지 판정 실패", e);
        if (!cancelled) setEarned(new Set());
      });
    return () => {
      cancelled = true;
    };
  }, [userId, reviews]);

  const selectedBadge = selected ? BADGES.find((b) => b.id === selected) ?? null : null;

  return (
    <div>
      <div className="flex items-baseline justify-between">
        <h2 className="text-base font-bold">히든 뱃지</h2>
        <span className="text-sm text-gray-500">
          {earned === null ? "확인 중…" : (
            <>
              획득 <b className="text-orange-600">{earned.size}</b> / {BADGES.length}
            </>
          )}
        </span>
      </div>
      <p className="mt-1 text-xs text-gray-400">조건은 획득하는 순간 공개돼요. 획득한 뱃지는 눌러서 이름 옆에 달 수 있어요.</p>

      <ul className="mt-4 grid grid-cols-2 gap-2.5">
        {BADGES.map((b) => {
          const got = earned?.has(b.id) ?? false;
          const on = equipped === `badge:${b.id}`;
          const style = BADGE_STYLE[b.id];
          const Icon = style.icon;
          return (
            <li key={b.id}>
              <button
                type="button"
                disabled={!got}
                onClick={() => setSelected(b.id)}
                className={`relative flex h-full w-full flex-col items-center rounded-2xl border px-3 pb-3.5 pt-4 text-center transition-colors ${
                  got ? "border-gray-200 bg-white active:bg-gray-50" : "border-gray-100 bg-gray-50"
                } ${on ? "border-orange-500 ring-1 ring-orange-500" : ""}`}
              >
                {on && (
                  <span className="absolute right-2 top-2 rounded-full bg-orange-500 px-1.5 py-0.5 text-[10px] font-bold text-white">
                    장착 중
                  </span>
                )}
                <span
                  className={`relative flex h-14 w-14 items-center justify-center rounded-full ${got ? style.bg : "bg-gray-200"} ${
                    earned === null ? "animate-pulse" : ""
                  }`}
                >
                  <Icon size={26} className={got ? style.color : "text-gray-400 opacity-60"} strokeWidth={2.2} />
                  {!got && earned !== null && (
                    <span className="absolute -bottom-0.5 -right-0.5 flex h-5 w-5 items-center justify-center rounded-full bg-gray-500 text-white">
                      <Lock size={10} />
                    </span>
                  )}
                </span>
                <p className={`mt-2.5 text-sm font-bold ${got ? "text-gray-900" : "text-gray-400"}`}>{b.name}</p>
                <p className={`mt-1 text-[11px] leading-snug ${got ? "text-gray-500" : "font-semibold tracking-widest text-gray-300"}`}>
                  {got ? b.condition : "???"}
                </p>
              </button>
            </li>
          );
        })}
      </ul>

      {selectedBadge && (
        <BadgeSheet
          badge={selectedBadge}
          equipped={equipped === `badge:${selectedBadge.id}`}
          onEquip={onEquip}
          onClose={() => setSelected(null)}
        />
      )}
    </div>
  );
}

function BadgeSheet({
  badge,
  equipped,
  onEquip,
  onClose,
}: {
  badge: (typeof BADGES)[number];
  equipped: boolean;
  onEquip: (value: string | null) => Promise<string | null>;
  onClose: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const style = BADGE_STYLE[badge.id];
  const Icon = style.icon;

  async function toggle() {
    if (busy) return;
    setBusy(true);
    setError(null);
    const message = await onEquip(equipped ? null : `badge:${badge.id}`);
    setBusy(false);
    if (message) setError(message);
    else onClose();
  }

  return (
    <div className="fixed inset-0 z-[60] mx-auto flex max-w-[430px] flex-col justify-end bg-black/40" role="dialog" aria-modal aria-label={badge.name}>
      <button type="button" aria-label="닫기" onClick={onClose} className="flex-1 cursor-default" />
      <div className="animate-[sheet-up_0.22s_ease-out] rounded-t-3xl bg-white px-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] pt-6 text-center">
        <span className={`mx-auto flex h-20 w-20 items-center justify-center rounded-full ${style.bg}`}>
          <Icon size={38} className={style.color} strokeWidth={2.2} />
        </span>
        <h2 className="mt-3 text-xl font-extrabold">{badge.name}</h2>
        <p className="mt-1.5 text-sm text-gray-500">{badge.condition}</p>
        {!equipped && <p className="mt-3 text-xs text-gray-400">장착하면 이름 옆에 표시되고, 달고 있던 칭호·뱃지는 교체돼요.</p>}
        {error && <p className="mt-3 text-sm text-red-500">{error}</p>}
        <div className="mt-5 flex gap-2">
          <button
            type="button"
            onClick={onClose}
            disabled={busy}
            className="h-12 flex-1 rounded-xl border border-gray-300 text-sm font-medium active:bg-gray-50"
          >
            닫기
          </button>
          <button
            type="button"
            onClick={toggle}
            disabled={busy}
            className={`flex h-12 flex-1 items-center justify-center gap-1 rounded-xl text-sm font-semibold disabled:opacity-60 ${
              equipped ? "border border-gray-900 text-gray-900 active:bg-gray-50" : "bg-gray-900 text-white active:bg-gray-800"
            }`}
          >
            {busy ? "저장 중…" : equipped ? "장착 해제" : (
              <>
                <Check size={16} /> 대표 뱃지로 장착
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
