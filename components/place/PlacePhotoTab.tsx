"use client";

import { useEffect, useState } from "react";
import { ChevronLeft, ChevronRight, ImageOff, X } from "lucide-react";

export type PlacePhoto = { url: string; label: string };

/** [사진] 탭: 매장 대표 사진 + 리뷰 사진 3열 정사각형 격자, 누르면 크게 보기 */
export default function PlacePhotoTab({ photos }: { photos: PlacePhoto[] }) {
  const [open, setOpen] = useState<number | null>(null);

  if (photos.length === 0) {
    return (
      <div className="px-5 pb-8 pt-5">
        <div className="rounded-2xl bg-gray-50 px-4 py-10 text-center">
          <ImageOff size={26} className="mx-auto text-gray-300" />
          <p className="mt-3 text-sm text-gray-500">아직 등록된 사진이 없어요</p>
          <p className="mt-1 text-xs text-gray-400">기록을 남길 때 사진을 함께 올려 주세요!</p>
        </div>
      </div>
    );
  }

  return (
    <div className="px-5 pb-8 pt-4">
      <ul className="grid grid-cols-3 gap-1.5">
        {photos.map((p, i) => (
          <li key={p.url + i}>
            <button
              type="button"
              onClick={() => setOpen(i)}
              aria-label={`${p.label} 크게 보기`}
              className="relative block aspect-square w-full overflow-hidden rounded-xl bg-gray-100 active:opacity-80"
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={p.url} alt="" loading="lazy" className="h-full w-full object-cover" />
              {i === 0 && p.label === "매장 사진" && (
                <span className="absolute left-1.5 top-1.5 rounded-full bg-black/60 px-2 py-0.5 text-[10px] font-semibold text-white">
                  대표
                </span>
              )}
            </button>
          </li>
        ))}
      </ul>
      {open !== null && <Lightbox photos={photos} index={open} onIndex={setOpen} onClose={() => setOpen(null)} />}
    </div>
  );
}

function Lightbox({
  photos,
  index,
  onIndex,
  onClose,
}: {
  photos: PlacePhoto[];
  index: number;
  onIndex: (i: number) => void;
  onClose: () => void;
}) {
  const photo = photos[index];
  const hasPrev = index > 0;
  const hasNext = index < photos.length - 1;

  // 키보드: ← → 이동, Esc 닫기
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      if (e.key === "ArrowLeft" && index > 0) onIndex(index - 1);
      if (e.key === "ArrowRight" && index < photos.length - 1) onIndex(index + 1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [index, photos.length, onIndex, onClose]);

  return (
    <div
      className="fixed inset-0 z-[70] mx-auto flex max-w-[430px] animate-[fade-in_0.15s_ease-out] flex-col bg-black"
      role="dialog"
      aria-modal
      aria-label="사진 크게 보기"
    >
      <div className="flex h-14 shrink-0 items-center justify-between px-2 pt-[env(safe-area-inset-top)] text-white">
        <span className="px-3 text-sm text-white/80">
          {index + 1} / {photos.length} · {photo.label}
        </span>
        <button
          type="button"
          onClick={onClose}
          aria-label="닫기"
          className="flex h-11 w-11 items-center justify-center rounded-full active:bg-white/10"
        >
          <X size={24} />
        </button>
      </div>
      <div className="relative min-h-0 flex-1">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={photo.url} alt={photo.label} className="h-full w-full object-contain" />
        {hasPrev && (
          <button
            type="button"
            onClick={() => onIndex(index - 1)}
            aria-label="이전 사진"
            className="absolute left-2 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full bg-black/40 text-white active:bg-black/60"
          >
            <ChevronLeft size={24} />
          </button>
        )}
        {hasNext && (
          <button
            type="button"
            onClick={() => onIndex(index + 1)}
            aria-label="다음 사진"
            className="absolute right-2 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full bg-black/40 text-white active:bg-black/60"
          >
            <ChevronRight size={24} />
          </button>
        )}
      </div>
      <div className="h-[calc(1rem+env(safe-area-inset-bottom))] shrink-0" />
    </div>
  );
}
