"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Bookmark, Check, ChevronRight, Lock, UtensilsCrossed } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import {
  ACTIVITY_TITLES,
  currentActivityTitle,
  earnedActivityTitles,
  nextActivityTitle,
} from "@/lib/activityTitles";
import { badgeById, parseEquipped } from "@/lib/badges";
import { regionTextOf } from "@/lib/regions";
import MyReviewList, { type MyReview } from "@/components/mypage/MyReviewList";

type Props = {
  userId: string;
  reviews: MyReview[];
  bookmarkCount: number;
  equipped: string | null;
  onEquip: (value: string | null) => Promise<string | null>;
  onUpdated: (review: MyReview) => void;
  onDeleted: (id: string) => void;
};

/** [나의 기록] 탭: 요약 카드(별점 수 · 글 수 · 활동 칭호) + [리뷰]/[북마크] 전환 */
export default function RecordsTab({ userId, reviews, bookmarkCount, equipped, onEquip, onUpdated, onDeleted }: Props) {
  const [sub, setSub] = useState<"reviews" | "bookmarks">("reviews");
  const [titleSheet, setTitleSheet] = useState(false);

  const total = reviews.length;
  const written = reviews.filter((r) => r.comment?.trim()).length;
  const title = currentActivityTitle(total);
  const next = nextActivityTitle(total);

  return (
    <div className="flex flex-col gap-4">
      {/* 요약 카드 */}
      <section className="rounded-2xl bg-gray-900 p-4 text-white">
        <div className="flex items-center">
          <div className="flex-1 text-center">
            <p className="text-2xl font-bold tabular-nums">{total}</p>
            <p className="mt-0.5 text-xs text-white/60">통산 매긴 별점</p>
          </div>
          <span className="h-8 w-px bg-white/20" aria-hidden />
          <div className="flex-1 text-center">
            <p className="text-2xl font-bold tabular-nums">{written}</p>
            <p className="mt-0.5 text-xs text-white/60">작성한 글</p>
          </div>
        </div>
        <div className="mt-4 flex items-center gap-3 rounded-xl bg-white/10 px-3.5 py-3">
          <div className="min-w-0 flex-1">
            <p className="text-[11px] text-white/60">현재 활동 칭호</p>
            <p className="mt-0.5 truncate text-[15px] font-bold text-orange-300">{title.label}</p>
            {next && (
              <p className="mt-0.5 text-[11px] text-white/50">
                다음 &lsquo;{next.title.label}&rsquo;까지 {next.remaining}개
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={() => setTitleSheet(true)}
            className="h-9 shrink-0 rounded-full bg-white px-3.5 text-xs font-semibold text-gray-900 active:bg-gray-100"
          >
            칭호 변경
          </button>
        </div>
      </section>

      {/* [리뷰] / [북마크] 전환 */}
      <div className="flex rounded-full bg-gray-100 p-1" role="tablist" aria-label="기록 종류">
        {(
          [
            ["reviews", `리뷰 ${total}`],
            ["bookmarks", `북마크 ${bookmarkCount}`],
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={sub === key}
            onClick={() => setSub(key)}
            className={`h-9 flex-1 rounded-full text-sm transition-colors ${
              sub === key ? "bg-white font-semibold text-gray-900 shadow-sm" : "text-gray-500"
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {sub === "reviews" ? (
        <MyReviewList userId={userId} reviews={reviews} onUpdated={onUpdated} onDeleted={onDeleted} />
      ) : (
        <BookmarkList userId={userId} />
      )}

      {titleSheet && (
        <TitleSheet count={total} equipped={equipped} onEquip={onEquip} onClose={() => setTitleSheet(false)} />
      )}
    </div>
  );
}

/** 활동 칭호 고르기 시트: 달성한 칭호 중 하나를 이름 옆에 장착 / 해제 */
function TitleSheet({
  count,
  equipped,
  onEquip,
  onClose,
}: {
  count: number;
  equipped: string | null;
  onEquip: (value: string | null) => Promise<string | null>;
  onClose: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const earned = new Set(earnedActivityTitles(count).map((t) => t.id));
  const parsed = parseEquipped(equipped);
  const equippedBadge = parsed?.kind === "badge" ? badgeById(parsed.id) : null;

  async function apply(value: string | null) {
    if (busy) return;
    setBusy(true);
    setError(null);
    const message = await onEquip(value);
    setBusy(false);
    if (message) setError(message);
    else onClose();
  }

  return (
    <div className="fixed inset-0 z-[60] mx-auto flex max-w-[430px] flex-col justify-end bg-black/40" role="dialog" aria-modal aria-label="칭호 변경">
      <button type="button" aria-label="닫기" onClick={onClose} className="flex-1 cursor-default" />
      <div className="max-h-[85dvh] animate-[sheet-up_0.22s_ease-out] overflow-y-auto rounded-t-3xl bg-white px-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] pt-5">
        <h2 className="text-lg font-bold">활동 칭호</h2>
        <p className="mt-1 text-sm text-gray-500">달성한 칭호를 골라 이름 옆에 달 수 있어요.</p>
        {equippedBadge && (
          <p className="mt-2 rounded-xl bg-gray-50 px-3 py-2 text-xs text-gray-600">
            지금은 히든 뱃지 &lsquo;{equippedBadge.name}&rsquo;을 달고 있어요. 칭호를 고르면 교체돼요.
          </p>
        )}

        <ul className="mt-4 flex flex-col gap-2">
          {ACTIVITY_TITLES.filter((t) => t.min > 0).map((t) => {
            const unlocked = earned.has(t.id);
            const on = equipped === `title:${t.id}`;
            return (
              <li key={t.id}>
                <button
                  type="button"
                  disabled={!unlocked || busy}
                  onClick={() => apply(on ? null : `title:${t.id}`)}
                  aria-pressed={on}
                  className={`flex h-14 w-full items-center gap-3 rounded-xl border px-4 text-left transition-colors ${
                    on
                      ? "border-orange-500 bg-orange-50"
                      : unlocked
                        ? "border-gray-200 active:bg-gray-50"
                        : "border-gray-100 bg-gray-50 text-gray-400"
                  }`}
                >
                  <div className="min-w-0 flex-1">
                    <p className={`truncate text-sm ${unlocked ? "font-semibold text-gray-900" : ""}`}>{t.label}</p>
                    <p className="text-[11px] text-gray-400">기록 {t.min}개 이상</p>
                  </div>
                  {on ? (
                    <span className="flex shrink-0 items-center gap-0.5 text-xs font-semibold text-orange-600">
                      <Check size={14} /> 장착 중
                    </span>
                  ) : !unlocked ? (
                    <Lock size={15} className="shrink-0" />
                  ) : null}
                </button>
              </li>
            );
          })}
        </ul>

        {error && <p className="mt-3 text-sm text-red-500">{error}</p>}
        <div className="mt-4 flex gap-2">
          {parseEquipped(equipped)?.kind === "title" && (
            <button
              type="button"
              onClick={() => apply(null)}
              disabled={busy}
              className="h-12 flex-1 rounded-xl border border-gray-300 text-sm font-medium active:bg-gray-50"
            >
              장착 해제
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            disabled={busy}
            className="h-12 flex-1 rounded-xl bg-gray-900 text-sm font-semibold text-white active:bg-gray-800"
          >
            닫기
          </button>
        </div>
      </div>
    </div>
  );
}

type BookmarkRow = {
  id: string;
  place: {
    id: string;
    name: string;
    category: string;
    address: string | null;
    road_address: string | null;
    image_url: string | null;
  } | null;
};

/** 내 북마크(가고 싶은 곳) 목록 — 누르면 가게 상세 */
function BookmarkList({ userId }: { userId: string }) {
  const [rows, setRows] = useState<BookmarkRow[] | null>(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    let cancelled = false;
    createClient()
      .from("bookmarks")
      .select("id, place:places(id, name, category, address, road_address, image_url)")
      .eq("user_id", userId)
      .order("created_at", { ascending: false })
      .limit(300)
      .overrideTypes<BookmarkRow[], { merge: false }>()
      .then(({ data, error }) => {
        if (cancelled) return;
        if (error) {
          console.error("[RecordsTab] 북마크 조회 실패", error);
          setError(true);
        }
        setRows(data ?? []);
      });
    return () => {
      cancelled = true;
    };
  }, [userId]);

  return (
    <div className="rounded-2xl border border-gray-200 p-4">
      <h2 className="text-base font-bold">
        가고 싶은 곳 <span className="text-sm font-medium text-gray-400">{rows?.length || ""}</span>
      </h2>
      {error && <p className="mt-2 text-sm text-red-500">북마크를 불러오지 못했어요.</p>}
      {rows === null ? (
        <p className="mt-3 text-sm text-gray-400">불러오는 중…</p>
      ) : rows.length === 0 ? (
        <div className="mt-3 flex flex-col items-center rounded-xl bg-gray-50 py-8 text-center">
          <Bookmark size={24} className="text-gray-300" />
          <p className="mt-2 text-sm text-gray-500">아직 저장한 곳이 없어요</p>
          <p className="mt-0.5 text-xs text-gray-400">가게 상세에서 북마크를 눌러 저장해 보세요</p>
        </div>
      ) : (
        <ul className="mt-1 divide-y divide-gray-100">
          {rows.map((b) =>
            b.place ? (
              <li key={b.id}>
                <Link href={`/places/${b.place.id}`} className="flex items-center gap-3 py-3 active:opacity-70">
                  {b.place.image_url ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={b.place.image_url} alt="" className="h-12 w-12 shrink-0 rounded-xl object-cover" />
                  ) : (
                    <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-orange-50 text-orange-300">
                      <UtensilsCrossed size={18} />
                    </span>
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold">{b.place.name}</p>
                    <p className="truncate text-xs text-gray-400">
                      {[b.place.category, regionTextOf(b.place)?.label].filter(Boolean).join(" · ")}
                    </p>
                  </div>
                  <ChevronRight size={18} className="shrink-0 text-gray-300" />
                </Link>
              </li>
            ) : null,
          )}
        </ul>
      )}
    </div>
  );
}
