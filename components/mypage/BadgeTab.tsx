"use client";

import { useEffect, useState } from "react";
import { Check, Lock, ShieldCheck } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { BADGES, BADGE_TIERS, badgeTierOf, evaluateBadges, type BadgeId, type BadgeTier } from "@/lib/badges";
import BadgeEmblem from "@/components/BadgeEmblem";
import type { MyReview } from "@/components/mypage/MyReviewList";

/**
 * [뱃지] 탭: 고난도 히든 뱃지 10종 (등급: 홀로 · 골드).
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
  /** 등급 필터 (null = 전체) */
  const [tierFilter, setTierFilter] = useState<BadgeTier | null>(null);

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
  const visible = tierFilter ? BADGES.filter((b) => b.tier === tierFilter) : BADGES;
  const countOf = (tier: BadgeTier) => {
    const list = BADGES.filter((b) => b.tier === tier);
    return { got: list.filter((b) => earned?.has(b.id)).length, total: list.length };
  };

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
      <FairPlayNotice className="mt-2.5" />

      {/* 등급 필터 · 등급별 획득 요약 */}
      <div className="mt-3 flex gap-1.5">
        <button
          type="button"
          onClick={() => setTierFilter(null)}
          className={`h-9 rounded-full px-3.5 text-sm font-semibold ${tierFilter === null ? "bg-gray-900 text-white" : "bg-gray-100 text-gray-600"}`}
        >
          전체
        </button>
        {BADGE_TIERS.map((t) => {
          const c = countOf(t.id);
          const on = tierFilter === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setTierFilter(on ? null : t.id)}
              className={`flex h-9 items-center gap-1.5 rounded-full px-3.5 text-sm font-semibold ${on ? "bg-gray-900 text-white" : "bg-gray-100 text-gray-600"}`}
            >
              <TierDot tier={t.id} />
              {t.label}
              <span className={`text-xs font-medium tabular-nums ${on ? "text-gray-300" : "text-gray-400"}`}>
                {earned === null ? "–" : c.got}/{c.total}
              </span>
            </button>
          );
        })}
      </div>

      <ul className="mt-4 grid grid-cols-2 gap-2.5">
        {visible.map((b) => {
          const got = earned?.has(b.id) ?? false;
          const on = equipped === `badge:${b.id}`;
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
                <span className={`relative flex ${earned === null ? "animate-pulse" : ""}`}>
                  <BadgeEmblem id={b.id} tier={b.tier} size={68} locked={!got} />
                  {!got && earned !== null && (
                    <span className="absolute -bottom-0.5 -right-0.5 flex h-5 w-5 items-center justify-center rounded-full bg-gray-500 text-white">
                      <Lock size={10} />
                    </span>
                  )}
                </span>
                <TierLabel tier={b.tier} muted={!got} className="mt-2.5" />
                <p className={`mt-1 text-sm font-bold ${got ? "text-gray-900" : "text-gray-400"}`}>{b.name}</p>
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
        <BadgeEmblem id={badge.id} tier={badge.tier} size={96} className="mx-auto" />
        <TierLabel tier={badge.tier} className="mt-3" />
        <h2 className="mt-1 text-xl font-extrabold">{badge.name}</h2>
        <p className="mt-1.5 text-sm text-gray-500">{badge.condition}</p>
        {!equipped && <p className="mt-3 text-xs text-gray-400">장착하면 이름 옆에 표시되고, 달고 있던 뱃지는 교체돼요.</p>}
        <FairPlayNotice className="mt-3 text-left" />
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

/** 등급 색 점 (필터 칩용) */
function TierDot({ tier }: { tier: BadgeTier }) {
  return (
    <span
      className="h-2.5 w-2.5 rounded-full"
      style={{
        background:
          tier === "holo"
            ? "conic-gradient(#F9A8D4, #C4B5FD, #93C5FD, #67E8F9, #86EFAC, #FDE68A, #F9A8D4)"
            : "linear-gradient(135deg, #FDE68A, #D97706)",
      }}
    />
  );
}

/** 등급 글자 (골드 / 홀로, 한글만) */
function TierLabel({ tier, muted = false, className = "" }: { tier: BadgeTier; muted?: boolean; className?: string }) {
  const t = badgeTierOf(tier);
  if (muted) return <p className={`text-[10px] font-extrabold tracking-[0.08em] text-gray-300 ${className}`}>{t.label}</p>;
  return tier === "holo" ? (
    <p
      className={`bg-gradient-to-r from-fuchsia-500 via-sky-500 to-emerald-500 bg-clip-text text-[10px] font-extrabold tracking-[0.08em] text-transparent ${className}`}
    >
      {t.label}
    </p>
  ) : (
    <p className={`text-[10px] font-extrabold tracking-[0.08em] text-amber-600 ${className}`}>{t.label}</p>
  );
}

/** 조작 불가 안내 (뱃지 컬렉션 · 뱃지 상세 공용) */
function FairPlayNotice({ className = "" }: { className?: string }) {
  return (
    <p className={`flex gap-1.5 rounded-xl bg-gray-50 px-3 py-2.5 text-[11px] leading-relaxed text-gray-500 ${className}`}>
      <ShieldCheck size={14} className="mt-px shrink-0 text-gray-400" />
      점수나 평점을 의도적으로 조작해도 뱃지는 획득되지 않으며, 비정상적인 기록은 반영되지 않습니다.
    </p>
  );
}
