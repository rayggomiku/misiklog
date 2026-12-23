"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";
import { fetchPlaceMatplies, type PlaceMatply } from "@/lib/matply";
import { MatplyCover, SponsorBadge } from "@/components/matply/ui";

/** 가게 상세: 이 가게가 담긴 맛플리 (전체 공개만, 옆으로 넘기기). 하나도 없으면 칸을 숨긴다 */
export default function PlaceMatplies({ placeId }: { placeId: string }) {
  const [data, setData] = useState<{ total: number; items: PlaceMatply[] } | null>(null);
  useEffect(() => {
    let cancelled = false;
    fetchPlaceMatplies(createClient(), placeId).then((d) => !cancelled && setData(d));
    return () => {
      cancelled = true;
    };
  }, [placeId]);
  if (!data || data.items.length === 0) return null;
  return (
    <section aria-label="이 가게가 담긴 맛플리" className="border-t-8 border-gray-50 py-5">
      <h2 className="px-5 text-[15px] font-semibold">이 가게가 담긴 맛플리 <span className="text-orange-600">{data.total}</span></h2>
      <ul className="mt-3 flex snap-x scroll-px-5 gap-2.5 overflow-x-auto px-5 [scrollbar-width:none]">
        {data.items.map((m) => (
          <li key={m.id} className="w-[132px] shrink-0 snap-start">
            <Link href={`/matply/${m.id}`} className="block active:opacity-80">
              <MatplyCover covers={m.covers} words={m.words} count={m.place_count} />
              <span className="mt-2 line-clamp-2 break-keep text-[13px] leading-snug">{m.title}</span>
              <span className="mt-0.5 flex items-center gap-1.5 text-xs text-gray-500">{m.is_sponsored && <SponsorBadge />}좋아요 {m.like_count.toLocaleString("ko-KR")}</span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
