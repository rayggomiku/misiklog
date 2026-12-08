"use client";

import { useEffect, useRef, useState } from "react";
import { X } from "lucide-react";

/**
 * 리뷰 사진 (1장 이상).
 *  - 1장: 기존처럼 카드 폭 가득
 *  - 여러 장: 가로로 넘기는 정사각 썸네일 줄
 *  - 누르면 전체 화면 뷰어 (좌우로 넘기기 · 1/N 표시)
 */
export default function ReviewPhotos({ photos, className = "" }: { photos: string[]; className?: string }) {
  const [openAt, setOpenAt] = useState<number | null>(null);
  if (photos.length === 0) return null;

  return (
    <>
      {photos.length === 1 ? (
        <button type="button" onClick={() => setOpenAt(0)} className={`block w-40 ${className}`} aria-label="사진 크게 보기">
          {/* 정사각형 프레임 안에 가운데 기준으로 잘라 찌그러지지 않게 */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={photos[0]} alt="" loading="lazy" className="aspect-square w-full rounded-xl bg-gray-100 object-cover" />
        </button>
      ) : (
        <div className={`-mx-1 flex gap-1.5 overflow-x-auto px-1 [scrollbar-width:none] ${className}`}>
          {photos.map((url, i) => (
            <button
              key={url}
              type="button"
              onClick={() => setOpenAt(i)}
              className="relative shrink-0"
              aria-label={`사진 ${i + 1}/${photos.length} 크게 보기`}
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={url} alt="" loading="lazy" className="aspect-square w-28 rounded-xl bg-gray-100 object-cover" />
              {i === 0 && (
                <span className="absolute bottom-1.5 right-1.5 rounded-full bg-black/60 px-1.5 text-[11px] font-semibold leading-5 text-white">
                  {photos.length}장
                </span>
              )}
            </button>
          ))}
        </div>
      )}
      {openAt !== null && <PhotoViewer photos={photos} start={openAt} onClose={() => setOpenAt(null)} />}
    </>
  );
}

/** 전체 화면 사진 뷰어 (430px 프레임 안, 좌우 스와이프) */
function PhotoViewer({ photos, start, onClose }: { photos: string[]; start: number; onClose: () => void }) {
  const trackRef = useRef<HTMLDivElement>(null);
  const [index, setIndex] = useState(start);

  // 처음 연 사진 위치로 바로 이동
  useEffect(() => {
    const track = trackRef.current;
    if (track) track.scrollLeft = start * track.clientWidth;
  }, [start]);

  return (
    <div className="fixed inset-0 z-[70] mx-auto flex max-w-[430px] flex-col bg-black" role="dialog" aria-modal aria-label="리뷰 사진">
      <div className="flex h-14 shrink-0 items-center justify-between px-3 text-white">
        <span className="pl-2 text-sm tabular-nums">
          {index + 1} / {photos.length}
        </span>
        <button type="button" onClick={onClose} aria-label="닫기" className="flex h-11 w-11 items-center justify-center">
          <X size={24} />
        </button>
      </div>
      <div
        ref={trackRef}
        onScroll={(e) => {
          const el = e.currentTarget;
          setIndex(Math.round(el.scrollLeft / Math.max(1, el.clientWidth)));
        }}
        className="flex min-h-0 flex-1 snap-x snap-mandatory overflow-x-auto [scrollbar-width:none]"
      >
        {photos.map((url) => (
          <div key={url} className="flex w-full shrink-0 snap-center items-center justify-center">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={url} alt="" className="max-h-full w-full object-contain" />
          </div>
        ))}
      </div>
    </div>
  );
}

/** 목록용 작은 썸네일: 대표 사진 1장 + 여러 장이면 '+N' (사진이 없으면 아무것도 안 그림) */
export function ReviewThumb({ photos, className = "h-16 w-16" }: { photos: string[]; className?: string }) {
  if (photos.length === 0) return null;
  return (
    <span className={`relative shrink-0 ${className}`}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={photos[0]} alt="" loading="lazy" className="h-full w-full rounded-xl object-cover" />
      {photos.length > 1 && (
        <span className="absolute bottom-1 right-1 rounded-full bg-black/60 px-1.5 text-[10px] font-semibold leading-[18px] text-white">
          +{photos.length - 1}
        </span>
      )}
    </span>
  );
}
