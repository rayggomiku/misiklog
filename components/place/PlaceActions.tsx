"use client";

import { useRef, type ReactNode } from "react";
import { Share2 } from "lucide-react";
import { kakaoMapUrl, naverMapUrl, type Place } from "@/lib/places";
import { sharePlace } from "@/lib/share";

const BUTTON = "flex h-11 items-center justify-center whitespace-nowrap rounded-xl text-[13px] font-semibold";

type Props = { place: Place; onToast: (message: string) => void };

/** 공유 버튼 — 모양과 내용은 쓰는 곳에서 정한다 (가게 상세 헤더 · 지도 바텀시트) */
export function ShareButton({ place, onToast, className, children }: Props & { className: string; children: ReactNode }) {
  /** 공유 창이 열려 있는 동안 연타 방지 */
  const sharing = useRef(false);

  async function share() {
    if (sharing.current) return;
    sharing.current = true;
    const result = await sharePlace(place);
    sharing.current = false;
    if (result === "copied") onToast("가게 링크를 복사했어요");
    else if (result === "failed") onToast("공유하지 못했어요. 잠시 후 다시 시도해 주세요.");
  }

  return (
    <button type="button" onClick={share} aria-label={`${place.name} 공유하기`} className={className}>
      {children}
    </button>
  );
}

/** [카카오맵] [네이버 지도] [공유] 한 줄 — 지도 바텀시트 (별점 바로 아래) */
export default function PlaceActions({ place, onToast }: Props) {
  return (
    <div className="mt-4 grid grid-cols-[1fr_1fr_auto] gap-2">
      <a
        href={kakaoMapUrl(place)}
        target="_blank"
        rel="noopener noreferrer"
        className={`${BUTTON} bg-[#FEE500] text-black/85 active:brightness-95`}
      >
        카카오맵
      </a>
      <a
        href={naverMapUrl(place)}
        target="_blank"
        rel="noopener noreferrer"
        className={`${BUTTON} bg-[#03C75A] text-white active:brightness-95`}
      >
        네이버 지도
      </a>
      <ShareButton
        place={place}
        onToast={onToast}
        className={`${BUTTON} gap-1 border border-gray-200 bg-white px-3 text-gray-800 active:bg-gray-50`}
      >
        <Share2 size={15} className="text-gray-500" /> 공유
      </ShareButton>
    </div>
  );
}
