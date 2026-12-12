"use client";

import { useMemo, useRef, useState } from "react";
import Link from "next/link";
import { Camera, Check, ChevronRight, ImagePlus, Plus, UtensilsCrossed, X } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { compressImage } from "@/lib/imageCompress";
import { FIVE_STAR_LIMIT } from "@/lib/ratingGuide";
import { isMissingSchema } from "@/lib/placeMenus";
import type { MyReview } from "@/components/mypage/MyReviewList";
import { categoryLabel } from "@/lib/categories";
import { reviewPhotosOf } from "@/lib/reviewMedia";

/** 명예의 전당 전용 한 줄 평 최대 글자 수 (DB 제약과 같음) */
const NOTE_MAX = 40;
const PHOTO_BUCKET = "review-photos";
/** 갤러리에서 올린 명예의 전당 사진 폴더 ({user_id}/hall-of-fame/...) */
const HOF_FOLDER = "hall-of-fame";

type Entry = {
  placeId: string;
  name: string;
  category: string;
  region: string;
  /** 화면에 보일 사진: 직접 고른 것 → 매장 사진 → 내 리뷰 사진 */
  photo: string | null;
  /** 직접 고른 사진 (없으면 null = 자동) */
  chosenPhoto: string | null;
  /** 고를 수 있는 사진: 이 매장에 올린 내 리뷰 사진들 + 매장 대표 사진 */
  candidates: string[];
  /** 이 매장에 남긴 내 최신 리뷰 = 5.0점 리뷰 (한 줄 평 · 사진은 여기에 저장) */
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

/** 공개 URL → 버킷 안 경로. 내가 갤러리에서 올린 명예의 전당 사진일 때만 돌려준다 (교체 시 정리용) */
function hofPathOf(url: string | null, userId: string) {
  if (!url) return null;
  const marker = `/${PHOTO_BUCKET}/`;
  const at = url.indexOf(marker);
  if (at < 0) return null;
  const path = decodeURIComponent(url.slice(at + marker.length).split("?")[0]);
  return path.startsWith(`${userId}/${HOF_FOLDER}/`) ? path : null;
}

/**
 * 내 리뷰(최신 방문순)에서 명예의 전당 목록을 만든다.
 * 매장마다 가장 최근 리뷰 1개만 보고 5.0점이면 등록 (lib/ratingGuide 의 5점 슬롯과 같은 기준).
 * 한 줄 평 · 고른 사진은 최신 리뷰 것 → 없으면 같은 매장 예전 리뷰에 남긴 것을 이어서 보여준다.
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
    const reviewPhotos = list.flatMap((r) => reviewPhotosOf(r));
    const placePhoto = latest.place?.image_url ?? null;
    const chosenPhoto =
      latest.hall_of_fame_photo_url ?? list.find((r) => r.hall_of_fame_photo_url)?.hall_of_fame_photo_url ?? null;
    entries.push({
      placeId,
      name: latest.place?.name ?? "삭제된 식당",
      category: categoryLabel(latest.place?.category),
      region: regionOf(latest.place?.road_address ?? latest.place?.address),
      photo: chosenPhoto ?? placePhoto ?? reviewPhotos[0] ?? null,
      chosenPhoto,
      // 지금 고른 사진(갤러리에서 올린 것 포함)을 맨 앞에
      candidates: [...new Set([...(chosenPhoto ? [chosenPhoto] : []), ...reviewPhotos, ...(placePhoto ? [placePhoto] : [])])],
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
  readOnly = false,
}: {
  userId: string;
  reviews: MyReview[];
  /** readOnly(다른 사람 프로필)이면 쓰이지 않는다 */
  onUpdated?: (review: MyReview) => void;
  /** 다른 사람 프로필: 한 줄 평 · 사진 바꾸기 없이 보기만 */
  readOnly?: boolean;
}) {
  const entries = useMemo(() => buildEntries(reviews), [reviews]);
  const [open, setOpen] = useState(false);
  const slots = Array.from({ length: FIVE_STAR_LIMIT }, (_, i) => entries[i] ?? null);

  const filled = Math.min(entries.length, FIVE_STAR_LIMIT);

  return (
    // 테두리 없이 (대리석 배경은 마이페이지 홈 탭 컨테이너가 깐다) — 제목(작게) · 채운 수(크게) · 5칸
    <section className="px-6 pb-7 pt-8">
      <div className="flex items-end justify-between gap-3">
        <div>
          <h2 className="text-[13px] font-medium tracking-wide text-stone-500">명예의 전당</h2>
          <p className="mt-1.5 flex items-baseline gap-1.5">
            <span className="text-[34px] font-semibold leading-none tracking-tight tabular-nums text-stone-900">{filled}</span>
            <span className="text-base font-medium tabular-nums text-stone-400">/ {FIVE_STAR_LIMIT}</span>
            <span className="ml-1 text-sm text-stone-500">인생 맛집</span>
          </p>
        </div>
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="-mr-2 flex h-10 items-center gap-0.5 rounded-full px-2.5 text-[13px] font-medium text-stone-600 active:bg-white/70"
        >
          전체 보기 <ChevronRight size={15} />
        </button>
      </div>

      {/* 5칸 한눈에 보기 — 순위 숫자 · 사진 · 이름, 빈 칸은 옅은 숫자만 */}
      <ol className="mt-6 grid grid-cols-5 gap-2.5">
        {slots.map((e, i) => (
          <li key={e?.placeId ?? `empty-${i}`} className="min-w-0">
            {e ? (
              <Link href={`/places/${e.placeId}`} className="block active:opacity-70">
                <Thumb photo={e.photo} className="aspect-[3/4] w-full rounded-lg shadow-[0_1px_3px_rgba(41,37,36,0.12)]" />
                <p className="mt-2 text-[10px] font-semibold tabular-nums text-orange-600">{String(i + 1).padStart(2, "0")}</p>
                <p className="mt-0.5 truncate text-[12px] font-semibold leading-tight text-stone-900">{e.name}</p>
                {e.category && <p className="mt-0.5 truncate text-[10px] text-stone-500">{e.category}</p>}
              </Link>
            ) : (
              <div aria-label={`빈 슬롯 ${i + 1}`}>
                <div className="flex aspect-[3/4] w-full items-center justify-center rounded-lg bg-white/60 text-lg font-light tabular-nums text-stone-400 ring-1 ring-inset ring-stone-300/60">
                  {i + 1}
                </div>
                <p className="mt-2 text-[10px] tabular-nums text-stone-400">{String(i + 1).padStart(2, "0")}</p>
                <p className="mt-0.5 text-[12px] leading-tight text-stone-400">비어 있음</p>
              </div>
            )}
          </li>
        ))}
      </ol>
      {entries.length === 0 && (
        <p className="mt-5 text-center text-xs text-stone-400">
          {readOnly ? "아직 5.0점을 준 인생 맛집이 없어요" : "5.0점을 준 인생 맛집이 이곳에 모여요"}
        </p>
      )}

      {open && (
        <HallOfFameSheet
          userId={userId}
          entries={entries}
          onUpdated={readOnly ? undefined : onUpdated}
          onClose={() => setOpen(false)}
        />
      )}
    </section>
  );
}

function Thumb({ photo, className }: { photo: string | null; className: string }) {
  return photo ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={photo} alt="" className={`${className} object-cover`} />
  ) : (
    <span className={`${className} flex items-center justify-center bg-stone-100 text-stone-300`}>
      <UtensilsCrossed size={18} strokeWidth={1.6} />
    </span>
  );
}

/** [더보기] 전체 화면 시트: 바 리스트 + 전용 한 줄 평 · 사진 바꾸기 */
function HallOfFameSheet({
  userId,
  entries,
  onUpdated,
  onClose,
}: {
  userId: string;
  entries: Entry[];
  /** 없으면 보기 전용 (다른 사람 프로필) */
  onUpdated?: (review: MyReview) => void;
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
        <h2 className="flex-1 text-base font-bold text-stone-900">명예의 전당</h2>
        <span className="pr-4 text-sm tabular-nums text-stone-400">
          {Math.min(entries.length, FIVE_STAR_LIMIT)} / {FIVE_STAR_LIMIT}
        </span>
      </header>

      <div className="bg-marble min-h-0 flex-1 overflow-y-auto px-6 pb-[calc(1.5rem+env(safe-area-inset-bottom))] pt-6">
        <p className="text-xs leading-relaxed text-stone-500">
          {onUpdated
            ? "5.0점은 인생 맛집 최대 5곳에만 줄 수 있어요. 사진을 눌러 대표 사진을 바꾸고, 나만의 한 줄 평(40자)을 남겨 보세요."
            : "5.0점은 인생 맛집 최대 5곳에만 줄 수 있어요. 식당을 누르면 상세 페이지로 이동해요."}
        </p>
        {entries.length === 0 ? (
          <div className="px-4 py-16 text-center">
            <p className="text-sm font-medium text-stone-600">아직 명예의 전당이 비어 있어요</p>
            {onUpdated && <p className="mt-1 text-xs text-stone-400">기록을 남길 때 5.0점을 주면 이곳에 올라와요</p>}
          </div>
        ) : (
          <ol className="mt-4 divide-y divide-stone-300/50">
            {entries.map((e, i) =>
              onUpdated ? (
                <EntryBar key={e.placeId} rank={i + 1} entry={e} userId={userId} onUpdated={onUpdated} />
              ) : (
                <ReadOnlyEntryBar key={e.placeId} rank={i + 1} entry={e} />
              ),
            )}
          </ol>
        )}
      </div>
    </div>
  );
}

/** 보기 전용 한 줄 (다른 사람 프로필): 순위 · 사진 · 이름 → 식당 상세, 한 줄 평은 있을 때만 */
function ReadOnlyEntryBar({ rank, entry }: { rank: number; entry: Entry }) {
  const meta = [entry.category, entry.region].filter(Boolean).join(" · ");
  return (
    <li className="py-5">
      <Link href={`/places/${entry.placeId}`} className="flex items-center gap-4 active:opacity-70">
        <span className="w-6 shrink-0 text-sm font-semibold tabular-nums text-orange-600">{String(rank).padStart(2, "0")}</span>
        <Thumb photo={entry.photo} className="h-16 w-16 shrink-0 rounded-lg shadow-[0_1px_3px_rgba(41,37,36,0.12)]" />
        <div className="min-w-0 flex-1">
          <p className="truncate text-base font-semibold text-stone-900">{entry.name}</p>
          {meta && <p className="mt-1 truncate text-xs text-stone-500">{meta}</p>}
        </div>
        <ChevronRight size={18} className="shrink-0 text-stone-300" />
      </Link>
      {entry.note && (
        <p className="mt-3 pl-10 text-[15px] font-medium leading-relaxed text-stone-800">&ldquo;{entry.note}&rdquo;</p>
      )}
    </li>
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
  const [pickingPhoto, setPickingPhoto] = useState(false);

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
    <li className="py-5">
      <div className="flex items-center gap-4">
        <span className="w-6 shrink-0 text-sm font-semibold tabular-nums text-orange-600">{String(rank).padStart(2, "0")}</span>
        {/* 사진: 누르면 사진 바꾸기 */}
        <button
          type="button"
          onClick={() => setPickingPhoto(true)}
          aria-label={`${entry.name} 사진 바꾸기`}
          className="relative shrink-0 active:opacity-80"
        >
          <Thumb photo={entry.photo} className="h-16 w-16 rounded-lg shadow-[0_1px_3px_rgba(41,37,36,0.12)]" />
          <span className="absolute bottom-1 right-1 flex h-5 w-5 items-center justify-center rounded-full bg-black/45 text-white">
            <Camera size={11} />
          </span>
        </button>
        <Link href={`/places/${entry.placeId}`} className="flex min-w-0 flex-1 items-center gap-2 active:opacity-70">
          <div className="min-w-0 flex-1">
            <p className="truncate text-base font-semibold text-stone-900">{entry.name}</p>
            {meta && <p className="mt-1 truncate text-xs text-stone-500">{meta}</p>}
          </div>
          <ChevronRight size={18} className="shrink-0 text-stone-300" />
        </Link>
      </div>

      {/* 전용 한 줄 평 */}
      <div className="mt-3 pl-10">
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
            className="block w-full rounded-lg py-1 text-left active:bg-white/60"
          >
            <p className="text-[15px] font-medium leading-relaxed text-stone-800">&ldquo;{entry.note}&rdquo;</p>
            <p className="mt-1 text-[11px] text-stone-400">눌러서 수정</p>
          </button>
        ) : (
          <button
            type="button"
            onClick={startEdit}
            className="-ml-1 flex h-10 items-center gap-1 rounded-full px-1 text-[13px] font-medium text-stone-500 active:bg-white/60 active:text-stone-700"
          >
            <Plus size={15} /> 나만의 한 줄 평 남기기
          </button>
        )}
      </div>

      {pickingPhoto && (
        <PhotoPicker entry={entry} userId={userId} onUpdated={onUpdated} onClose={() => setPickingPhoto(false)} />
      )}
    </li>
  );
}

/**
 * 명예의 전당 사진 고르기: 갤러리에서 새로 올리기 / 이 매장에 올린 내 리뷰 사진 · 매장 사진 중 선택 / 자동으로 되돌리기.
 * 고른 사진 URL 은 이 매장의 내 최신 리뷰(hall_of_fame_photo_url)에 저장한다.
 */
function PhotoPicker({
  entry,
  userId,
  onUpdated,
  onClose,
}: {
  entry: Entry;
  userId: string;
  onUpdated: (review: MyReview) => void;
  onClose: () => void;
}) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState<string | null>(null); // 진행 중 안내 문구
  const [error, setError] = useState<string | null>(null);

  /** 고른 사진 저장. 예전에 갤러리에서 올린 사진이었다면 저장 후 정리한다 */
  async function apply(url: string | null) {
    const supabase = createClient();
    const { error } = await supabase
      .from("reviews")
      .update({ hall_of_fame_photo_url: url })
      .eq("id", entry.latest.id)
      .eq("user_id", userId);
    if (error) {
      console.error("[HallOfFame] 사진 저장 실패", error);
      setError(isMissingSchema(error) ? "사진 바꾸기 기능이 아직 준비 중이에요. (DB 업데이트 필요)" : "저장하지 못했어요. 다시 시도해 주세요.");
      return false;
    }
    const oldPath = hofPathOf(entry.chosenPhoto, userId);
    if (oldPath && entry.chosenPhoto !== url) {
      const { error: removeError } = await supabase.storage.from(PHOTO_BUCKET).remove([oldPath]);
      if (removeError) console.error("[HallOfFame] 예전 사진 정리 실패", removeError);
    }
    onUpdated({ ...entry.latest, hall_of_fame_photo_url: url });
    return true;
  }

  async function choose(url: string | null) {
    if (busy) return;
    setBusy("저장 중…");
    setError(null);
    const ok = await apply(url);
    setBusy(null);
    if (ok) onClose();
  }

  async function onPickFile(file: File | undefined) {
    if (!file || busy) return;
    setBusy("사진 올리는 중…");
    setError(null);
    const supabase = createClient();
    try {
      const blob = await compressImage(file);
      // 업로드 경로 첫 폴더는 반드시 내 id (스토리지 보안 규칙)
      const path = `${userId}/${HOF_FOLDER}/${crypto.randomUUID()}.jpg`;
      const { error: uploadError } = await supabase.storage
        .from(PHOTO_BUCKET)
        .upload(path, blob, { contentType: "image/jpeg", upsert: false });
      if (uploadError) throw uploadError;
      const url = supabase.storage.from(PHOTO_BUCKET).getPublicUrl(path).data.publicUrl;
      const ok = await apply(url);
      if (!ok) await supabase.storage.from(PHOTO_BUCKET).remove([path]); // 저장 실패 → 올린 사진 정리
      setBusy(null);
      if (ok) onClose();
    } catch (e) {
      console.error("[HallOfFame] 사진 업로드 실패", e);
      setBusy(null);
      setError("사진을 올리지 못했어요. 다른 사진을 골라 주세요.");
    } finally {
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  return (
    <div className="fixed inset-0 z-[70] mx-auto flex max-w-[430px] flex-col justify-end bg-black/40" role="dialog" aria-modal aria-label="사진 바꾸기">
      <button type="button" aria-label="닫기" onClick={onClose} className="flex-1 cursor-default" />
      <div className="max-h-[80dvh] animate-[sheet-up_0.22s_ease-out] overflow-y-auto rounded-t-3xl bg-white px-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] pt-5">
        <h2 className="text-lg font-bold">사진 바꾸기</h2>
        <p className="mt-0.5 truncate text-sm text-gray-500">{entry.name}</p>

        <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={(e) => onPickFile(e.target.files?.[0])} />
        <ul className="mt-4 grid grid-cols-3 gap-2">
          {/* 갤러리에서 새로 고르기 */}
          <li>
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              disabled={!!busy}
              className="flex aspect-square w-full flex-col items-center justify-center gap-1 rounded-xl border-2 border-dashed border-orange-300 bg-orange-50/50 text-xs font-medium text-orange-600 active:bg-orange-50 disabled:opacity-60"
            >
              <ImagePlus size={22} />
              갤러리에서
            </button>
          </li>
          {/* 이 매장에 올린 내 리뷰 사진 · 매장 사진 */}
          {entry.candidates.map((url) => {
            const selected = entry.photo === url;
            return (
              <li key={url}>
                <button
                  type="button"
                  onClick={() => !selected && choose(url)}
                  disabled={!!busy}
                  aria-pressed={selected}
                  aria-label={selected ? "지금 보이는 사진" : "이 사진으로 바꾸기"}
                  className={`relative block aspect-square w-full overflow-hidden rounded-xl active:opacity-80 disabled:opacity-60 ${
                    selected ? "ring-[3px] ring-orange-500 ring-offset-1" : ""
                  }`}
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={url} alt="" className="h-full w-full object-cover" />
                  {selected && (
                    <span className="absolute right-1.5 top-1.5 flex h-6 w-6 items-center justify-center rounded-full bg-orange-500 text-white">
                      <Check size={14} strokeWidth={3} />
                    </span>
                  )}
                </button>
              </li>
            );
          })}
        </ul>
        {entry.candidates.length === 0 && (
          <p className="mt-3 text-xs text-gray-400">이 가게에 올린 리뷰 사진이 없어요. 갤러리에서 골라 주세요.</p>
        )}

        {busy && <p className="mt-3 text-sm text-gray-500">{busy}</p>}
        {error && <p className="mt-3 text-sm text-red-500">{error}</p>}

        <div className="mt-4 flex gap-2">
          {entry.chosenPhoto && (
            <button
              type="button"
              onClick={() => choose(null)}
              disabled={!!busy}
              className="h-12 flex-1 rounded-xl border border-gray-300 text-sm font-medium text-gray-700 active:bg-gray-50"
            >
              자동 사진으로
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            disabled={!!busy}
            className="h-12 flex-1 rounded-xl bg-gray-900 text-sm font-semibold text-white active:bg-gray-800"
          >
            닫기
          </button>
        </div>
      </div>
    </div>
  );
}
