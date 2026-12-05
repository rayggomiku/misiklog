"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { ChevronRight, Crown, Plus, Trophy, UtensilsCrossed, X } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { FIVE_STAR_LIMIT } from "@/lib/ratingGuide";
import { isMissingSchema } from "@/lib/placeMenus";
import type { MyReview } from "@/components/mypage/MyReviewList";

/** 명예의 전당 전용 한 줄 평 최대 글자 수 (DB 제약과 같음) */
const NOTE_MAX = 40;

type Entry = {
  placeId: string;
  name: string;
  category: string;
  region: string;
  photo: string | null;
  /** 이 매장에 남긴 내 최신 리뷰 = 5.0점 리뷰 (한 줄 평은 여기에 저장) */
  latest: MyReview;
  note: string | null;
};

/** "서울특별시 성북구 고려대로…" → "서울 성북구" */
function regionOf(address: string | null | undefined) {
  if (!address) return "";
  const [sido = "", sigungu = ""] = address.split(/\s+/);
  const shortSido = sido.replace(/(특별자치시|특별자치도|특별시|광역시|도)$/, "");
  return [shortSido, sigungu].filter(Boolean).join(" ");
}

/**
 * 내 리뷰(최신 방문순)에서 명예의 전당 목록을 만든다.
 * 매장마다 가장 최근 리뷰 1개만 보고 5.0점이면 등록 (lib/ratingGuide 의 5점 슬롯과 같은 기준).
 * 한 줄 평은 최신 리뷰 것 → 없으면 같은 매장 예전 리뷰에 남긴 것을 이어서 보여준다.
 */
function buildEntries(reviews: MyReview[]): Entry[] {
  const byPlace = new Map<string, MyReview[]>();
  for (const r of reviews) {
    const list = byPlace.get(r.place_id);
    if (list) list.push(r);
    else byPlace.set(r.place_id, [r]);
  }
  const entries: Entry[] = [];
  for (const [placeId, list] of byPlace) {
    const latest = list[0];
    if (Number(latest.rating) !== 5) continue;
    entries.push({
      placeId,
      name: latest.place?.name ?? "삭제된 식당",
      category: latest.place?.category ?? "",
      region: regionOf(latest.place?.road_address ?? latest.place?.address),
      photo: latest.place?.image_url ?? list.find((r) => r.photo_url)?.photo_url ?? null,
      latest,
      note: latest.hall_of_fame_note ?? list.find((r) => r.hall_of_fame_note)?.hall_of_fame_note ?? null,
    });
  }
  return entries;
}

export default function HallOfFame({
  userId,
  reviews,
  onUpdated,
}: {
  userId: string;
  reviews: MyReview[];
  onUpdated: (review: MyReview) => void;
}) {
  const entries = useMemo(() => buildEntries(reviews), [reviews]);
  const [open, setOpen] = useState(false);
  const slots = Array.from({ length: FIVE_STAR_LIMIT }, (_, i) => entries[i] ?? null);

  return (
    <section className="rounded-2xl border border-gray-200 p-4">
      <div className="flex items-center justify-between">
        <h2 className="flex items-center gap-1.5 text-base font-bold">
          <Crown size={18} className="text-orange-500" />
          명예의 전당
          <span className="text-sm font-medium text-gray-400">
            {Math.min(entries.length, FIVE_STAR_LIMIT)}/{FIVE_STAR_LIMIT}
          </span>
        </h2>
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="-mr-2 flex h-9 items-center gap-0.5 rounded-full px-2 text-sm text-gray-500 active:bg-gray-100"
        >
          더보기 <ChevronRight size={16} />
        </button>
      </div>

      {/* 5칸 한눈에 보기 */}
      <ul className="mt-3 grid grid-cols-5 gap-2">
        {slots.map((e, i) => (
          <li key={e?.placeId ?? `empty-${i}`} className="min-w-0">
            {e ? (
              <Link href={`/places/${e.placeId}`} className="block active:opacity-70">
                <Thumb photo={e.photo} className="aspect-square w-full rounded-xl ring-2 ring-orange-400 ring-offset-1" />
                <p className="mt-1.5 truncate text-center text-[11px] font-medium text-gray-800">{e.name}</p>
              </Link>
            ) : (
              <div aria-label={`빈 슬롯 ${i + 1}`}>
                <div className="flex aspect-square w-full items-center justify-center rounded-xl border-2 border-dashed border-gray-200 text-sm font-semibold text-gray-300">
                  {i + 1}
                </div>
                <p className="mt-1.5 text-center text-[11px] text-gray-300">빈 슬롯</p>
              </div>
            )}
          </li>
        ))}
      </ul>
      {entries.length === 0 && (
        <p className="mt-2 text-center text-xs text-gray-400">5.0점을 준 인생 맛집이 이곳에 모여요</p>
      )}

      {open && <HallOfFameSheet userId={userId} entries={entries} onUpdated={onUpdated} onClose={() => setOpen(false)} />}
    </section>
  );
}

function Thumb({ photo, className }: { photo: string | null; className: string }) {
  return photo ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={photo} alt="" className={`${className} object-cover`} />
  ) : (
    <span className={`${className} flex items-center justify-center bg-orange-50 text-orange-300`}>
      <UtensilsCrossed size={20} />
    </span>
  );
}

/** [더보기] 전체 화면 시트: 바 리스트 + 전용 한 줄 평 작성·수정 */
function HallOfFameSheet({
  userId,
  entries,
  onUpdated,
  onClose,
}: {
  userId: string;
  entries: Entry[];
  onUpdated: (review: MyReview) => void;
  onClose: () => void;
}) {
  return (
    <div
      className="fixed inset-0 z-[60] mx-auto flex max-w-[430px] animate-[sheet-up_0.22s_ease-out] flex-col bg-white"
      role="dialog"
      aria-modal
      aria-label="명예의 전당"
    >
      <header className="flex h-14 shrink-0 items-center gap-2 border-b border-gray-100 px-2 pt-[env(safe-area-inset-top)]">
        <button
          type="button"
          onClick={onClose}
          aria-label="닫기"
          className="flex h-11 w-11 items-center justify-center rounded-full text-gray-700 active:bg-gray-100"
        >
          <X size={22} />
        </button>
        <h2 className="flex flex-1 items-center gap-1.5 text-base font-bold">
          <Crown size={18} className="text-orange-500" /> 명예의 전당
        </h2>
        <span className="pr-4 text-sm font-medium text-gray-400">
          {Math.min(entries.length, FIVE_STAR_LIMIT)}/{FIVE_STAR_LIMIT}
        </span>
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-[calc(1.5rem+env(safe-area-inset-bottom))] pt-4">
        <p className="mb-4 text-xs leading-relaxed text-gray-500">
          5.0점은 인생 맛집 최대 5곳에만 줄 수 있어요. 각 맛집에 나만의 한 줄 평(40자)을 남겨 보세요.
        </p>
        {entries.length === 0 ? (
          <div className="flex flex-col items-center rounded-2xl bg-gray-50 px-4 py-12 text-center">
            <Trophy size={32} className="text-gray-300" />
            <p className="mt-3 text-sm font-medium text-gray-600">아직 명예의 전당이 비어 있어요</p>
            <p className="mt-1 text-xs text-gray-400">기록을 남길 때 5.0점을 주면 이곳에 올라와요</p>
          </div>
        ) : (
          <ol className="flex flex-col gap-3">
            {entries.map((e, i) => (
              <EntryBar key={e.placeId} rank={i + 1} entry={e} userId={userId} onUpdated={onUpdated} />
            ))}
          </ol>
        )}
      </div>
    </div>
  );
}

function EntryBar({
  rank,
  entry,
  userId,
  onUpdated,
}: {
  rank: number;
  entry: Entry;
  userId: string;
  onUpdated: (review: MyReview) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(entry.note ?? "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function startEdit() {
    setDraft(entry.note ?? "");
    setError(null);
    setEditing(true);
  }

  async function save() {
    if (saving) return;
    const note = draft.trim() || null;
    setSaving(true);
    setError(null);
    // 한 줄 평은 이 매장의 내 최신 리뷰(5.0점)에 저장 — 일반 리뷰(comment)와 별개 칸
    const { error } = await createClient()
      .from("reviews")
      .update({ hall_of_fame_note: note })
      .eq("id", entry.latest.id)
      .eq("user_id", userId);
    setSaving(false);
    if (error) {
      console.error("[HallOfFame] 한 줄 평 저장 실패", error);
      setError(
        isMissingSchema(error) ? "한 줄 평 기능이 아직 준비 중이에요. (DB 업데이트 필요)" : "저장하지 못했어요. 다시 시도해 주세요.",
      );
      return;
    }
    onUpdated({ ...entry.latest, hall_of_fame_note: note });
    setEditing(false);
  }

  const meta = [entry.category, entry.region].filter(Boolean).join(" · ");

  return (
    <li className="overflow-hidden rounded-2xl border border-orange-100 bg-gradient-to-br from-orange-50/80 to-white p-3">
      <div className="flex items-center gap-3">
        <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-orange-500 text-sm font-bold text-white">
          {rank}
        </span>
        <Link href={`/places/${entry.placeId}`} className="flex min-w-0 flex-1 items-center gap-3 active:opacity-70">
          <Thumb photo={entry.photo} className="h-14 w-14 shrink-0 rounded-xl" />
          <div className="min-w-0 flex-1">
            <p className="truncate text-[15px] font-bold text-gray-900">{entry.name}</p>
            {meta && <p className="mt-0.5 truncate text-xs text-gray-500">{meta}</p>}
          </div>
          <ChevronRight size={18} className="shrink-0 text-gray-300" />
        </Link>
      </div>

      {/* 전용 한 줄 평 */}
      <div className="mt-3">
        {editing ? (
          <div>
            <input
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              maxLength={NOTE_MAX}
              autoFocus
              placeholder="이 곳이 내 인생 맛집인 이유는?"
              onKeyDown={(e) => e.key === "Enter" && !e.nativeEvent.isComposing && save()}
              className="h-12 w-full rounded-xl border border-orange-300 bg-white px-3 text-base outline-none focus:border-orange-500"
            />
            <div className="mt-1.5 flex items-center gap-2">
              <span className={`text-xs ${draft.length >= NOTE_MAX ? "text-orange-600" : "text-gray-400"}`}>
                {draft.length}/{NOTE_MAX}
              </span>
              {error && <span className="min-w-0 flex-1 truncate text-xs text-red-500">{error}</span>}
              <div className="ml-auto flex gap-1.5">
                <button
                  type="button"
                  onClick={() => setEditing(false)}
                  disabled={saving}
                  className="h-9 rounded-full border border-gray-300 bg-white px-3 text-xs font-medium active:bg-gray-50"
                >
                  취소
                </button>
                <button
                  type="button"
                  onClick={save}
                  disabled={saving}
                  className="h-9 rounded-full bg-orange-500 px-4 text-xs font-semibold text-white active:bg-orange-600 disabled:opacity-60"
                >
                  {saving ? "저장 중…" : "저장"}
                </button>
              </div>
            </div>
          </div>
        ) : entry.note ? (
          <button
            type="button"
            onClick={startEdit}
            aria-label="한 줄 평 수정"
            className="block w-full border-l-4 border-orange-500 bg-white/70 py-2 pl-3 pr-2 text-left active:bg-white"
          >
            <p className="text-[15px] font-extrabold leading-snug text-gray-900">&ldquo;{entry.note}&rdquo;</p>
            <p className="mt-1 text-[11px] text-gray-400">눌러서 수정</p>
          </button>
        ) : (
          <button
            type="button"
            onClick={startEdit}
            className="flex h-11 w-full items-center justify-center gap-1 rounded-xl border border-dashed border-orange-300 bg-white/60 text-sm font-medium text-orange-600 active:bg-white"
          >
            <Plus size={16} /> 나만의 한 줄 평 남기기
          </button>
        )}
      </div>
    </li>
  );
}
