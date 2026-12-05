"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { Camera, ChevronLeft, ChevronRight, Pencil, Star, X } from "lucide-react";
import { formatVisitDate } from "@/lib/visitDate";
import { FIVE_STAR_DEMOTE_TO } from "@/lib/ratingGuide";
import { EditSheet, type MyReview } from "@/components/mypage/MyReviewList";

/**
 * [나의 기록] > [사진]: 사진이 있는 내 리뷰를 인스타그램 프로필처럼 3열 정사각형 격자로.
 * 누르면 크게 보기 + 그날의 리뷰 정보, 좌우(버튼·스와이프·키보드)로 넘기기, [식당 상세 보기]/[리뷰 수정].
 */
export default function MyPhotoGrid({
  userId,
  reviews,
  onUpdated,
}: {
  userId: string;
  reviews: MyReview[];
  onUpdated: (review: MyReview) => void;
}) {
  // 최신 방문순 (내 리뷰 목록과 같은 순서)
  const photos = useMemo(() => reviews.filter((r) => r.photo_url), [reviews]);
  const [openId, setOpenId] = useState<string | null>(null);
  const [editing, setEditing] = useState<MyReview | null>(null);

  const index = openId ? photos.findIndex((r) => r.id === openId) : -1;

  if (photos.length === 0) {
    return (
      <div className="flex flex-col items-center rounded-xl bg-gray-50 py-10 text-center">
        <Camera size={26} className="text-gray-300" />
        <p className="mt-2 text-sm text-gray-500">아직 사진을 남긴 기록이 없어요</p>
        <p className="mt-0.5 text-xs text-gray-400">기록할 때 사진을 올리면 여기에 모여요</p>
      </div>
    );
  }

  return (
    <div>
      <ul className="-mx-5 grid grid-cols-3 gap-0.5">
        {photos.map((r) => (
          <li key={r.id}>
            <button
              type="button"
              onClick={() => setOpenId(r.id)}
              aria-label={`${r.place?.name ?? "기록"} 사진 크게 보기`}
              className="relative block aspect-square w-full overflow-hidden bg-gray-100 active:opacity-80"
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={r.photo_url!} alt="" loading="lazy" className="h-full w-full object-cover" />
            </button>
          </li>
        ))}
      </ul>

      {index >= 0 && (
        <PhotoViewer
          photos={photos}
          index={index}
          onMove={(i) => setOpenId(photos[i].id)}
          onEdit={(r) => setEditing(r)}
          onClose={() => setOpenId(null)}
        />
      )}
      {editing && (
        <EditSheet
          review={editing}
          userId={userId}
          onClose={() => setEditing(null)}
          onSaved={(r) => {
            onUpdated(r);
            setEditing(null);
          }}
          onDemoted={(id) => {
            const demoted = reviews.find((x) => x.id === id);
            if (demoted) onUpdated({ ...demoted, rating: FIVE_STAR_DEMOTE_TO });
          }}
        />
      )}
    </div>
  );
}

function PhotoViewer({
  photos,
  index,
  onMove,
  onEdit,
  onClose,
}: {
  photos: MyReview[];
  index: number;
  onMove: (index: number) => void;
  onEdit: (review: MyReview) => void;
  onClose: () => void;
}) {
  const r = photos[index];
  const hasPrev = index > 0;
  const hasNext = index < photos.length - 1;
  const touchX = useRef<number | null>(null);

  // 키보드: ← → 넘기기, Esc 닫기
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "ArrowLeft" && hasPrev) onMove(index - 1);
      else if (e.key === "ArrowRight" && hasNext) onMove(index + 1);
      else if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [index, hasPrev, hasNext, onMove, onClose]);

  return (
    <div className="fixed inset-0 z-[60] mx-auto flex max-w-[430px] flex-col bg-black" role="dialog" aria-modal aria-label="사진 크게 보기">
      <header className="flex h-14 shrink-0 items-center px-2 text-white">
        <button type="button" onClick={onClose} aria-label="닫기" className="flex h-11 w-11 items-center justify-center rounded-full active:bg-white/10">
          <X size={24} />
        </button>
        <span className="ml-auto mr-3 text-sm tabular-nums text-white/70">
          {index + 1} / {photos.length}
        </span>
      </header>

      {/* 사진 (좌우 스와이프) */}
      <div
        className="relative flex min-h-0 flex-1 items-center justify-center"
        onTouchStart={(e) => (touchX.current = e.touches[0].clientX)}
        onTouchEnd={(e) => {
          if (touchX.current === null) return;
          const dx = e.changedTouches[0].clientX - touchX.current;
          touchX.current = null;
          if (dx > 50 && hasPrev) onMove(index - 1);
          else if (dx < -50 && hasNext) onMove(index + 1);
        }}
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img key={r.id} src={r.photo_url!} alt={r.place?.name ?? ""} className="max-h-full w-full animate-[fade-in_0.2s_ease-out] object-contain" />
        {hasPrev && (
          <button
            type="button"
            onClick={() => onMove(index - 1)}
            aria-label="이전 사진"
            className="absolute left-2 top-1/2 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full bg-black/40 text-white active:bg-black/60"
          >
            <ChevronLeft size={22} />
          </button>
        )}
        {hasNext && (
          <button
            type="button"
            onClick={() => onMove(index + 1)}
            aria-label="다음 사진"
            className="absolute right-2 top-1/2 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full bg-black/40 text-white active:bg-black/60"
          >
            <ChevronRight size={22} />
          </button>
        )}
      </div>

      {/* 그날의 리뷰 정보 */}
      <div className="max-h-[42dvh] shrink-0 overflow-y-auto rounded-t-3xl bg-white px-5 pb-[calc(1rem+env(safe-area-inset-bottom))] pt-4">
        <div className="flex items-center gap-2">
          <p className="min-w-0 truncate text-base font-bold">{r.place?.name ?? "삭제된 식당"}</p>
          <span className="flex shrink-0 items-center gap-0.5 rounded-full bg-orange-50 px-2 py-0.5 text-xs font-bold text-orange-600">
            <Star size={11} className="fill-orange-500 text-orange-500" />
            {Number(r.rating).toFixed(1)}
          </span>
        </div>
        <p className="mt-0.5 text-xs text-gray-400">
          {formatVisitDate(r.visited_at, r.visited_precision)} 방문 · {r.visit_count}번째 방문
        </p>
        {r.comment && <p className="mt-2 whitespace-pre-line text-sm leading-relaxed text-gray-700">{r.comment}</p>}
        <div className="mt-4 flex gap-2">
          {r.place ? (
            <Link
              href={`/places/${r.place_id}`}
              className="flex h-12 flex-1 items-center justify-center rounded-xl border border-gray-300 text-sm font-medium active:bg-gray-50"
            >
              식당 상세 보기
            </Link>
          ) : null}
          <button
            type="button"
            onClick={() => onEdit(r)}
            className="flex h-12 flex-1 items-center justify-center gap-1 rounded-xl bg-orange-500 text-sm font-semibold text-white active:bg-orange-600"
          >
            <Pencil size={15} /> 리뷰 수정
          </button>
        </div>
      </div>
    </div>
  );
}
