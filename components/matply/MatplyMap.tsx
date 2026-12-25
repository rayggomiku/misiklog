"use client";

import { useEffect, useRef, useState } from "react";
import { loadKakaoMaps } from "@/lib/kakao";
import type { MatplyPlace } from "@/lib/matply";

/** 담긴 가게를 번호 핀으로 모두 보여 주는 지도. 핀을 누르면 목록의 그 가게로 */
export default function MatplyMap({ places, onSelect }: { places: MatplyPlace[]; onSelect: (placeId: string) => void }) {
  const box = useRef<HTMLDivElement>(null);
  const select = useRef(onSelect);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    select.current = onSelect;
  }, [onSelect]);

  useEffect(() => {
    let cancelled = false;
    const overlays: { setMap(m: null): void }[] = [];
    loadKakaoMaps()
      .then((maps) => {
        if (cancelled || !box.current || places.length === 0) return;
        const map = new maps.Map(box.current, { center: new maps.LatLng(places[0].lat, places[0].lng), level: 5 });
        const bounds = new maps.LatLngBounds();
        places.forEach((p, i) => {
          const position = new maps.LatLng(p.lat, p.lng);
          bounds.extend(position);
          const pin = document.createElement("button");
          pin.type = "button";
          pin.textContent = String(i + 1);
          pin.setAttribute("aria-label", `${i + 1}번 ${p.name}`);
          pin.className = "flex h-8 w-8 items-center justify-center rounded-full border-2 border-white bg-orange-500 text-sm font-extrabold text-white shadow-md";
          pin.onclick = () => select.current(p.id);
          const overlay = new maps.CustomOverlay({ position, content: pin, yAnchor: 0.5, zIndex: places.length - i, clickable: true });
          overlay.setMap(map);
          overlays.push(overlay);
        });
        if (places.length > 1) map.setBounds(bounds);
      })
      .catch((e) => {
        console.warn("[matply] 지도를 불러오지 못했어요", e);
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
      overlays.forEach((o) => o.setMap(null));
    };
  }, [places]);

  if (failed) return <p className="rounded-2xl bg-gray-50 py-8 break-keep text-center text-sm text-gray-500">지도를 불러오지 못했어요. 아래 길찾기는 그대로 쓸 수 있어요.</p>;
  return <div ref={box} className="kakao-map relative isolate h-64 w-full overflow-hidden rounded-2xl bg-gray-100" />;
}
