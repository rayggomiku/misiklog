"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { ChevronRight, LocateFixed, MapPin } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { PLACE_COLUMNS, distanceMeters, pickPlace, type Place } from "@/lib/places";
import type { PlaceBarItem } from "@/lib/placeSearch";
import { compareRating } from "@/lib/ratingTier";
import PlaceBarList from "@/components/PlaceBarList";

/** 위치를 모를 때 기준 좌표 */
const FALLBACK = { lat: 37.5666, lng: 126.9784, label: "서울시청" };
/** 가까운 매장을 찾을 때 넓혀 가는 반경 (위도 ±도, ≈ 170m → 0.45km → 1.1km → 2.8km). 도심은 작은 반경에서 충분히 모여 진짜 가까운 순이 된다 */
const STEPS_DEG = [0.0015, 0.004, 0.01, 0.025];
/** 정렬 대상으로 모으는 가까운 매장 수 */
const POOL = 40;
/** 한 번에 보여 주는 개수 (더 보기로 늘림) */
const PAGE = 10;

type Origin = { lat: number; lng: number; fromGps: boolean };
/** checking: 권한 확인 중 · prompt: 아직 안 물어봄 · denied: 거부 · locating: 찾는 중 · ok: 내 위치 · error: 실패 · unsupported */
type GeoState = "checking" | "prompt" | "denied" | "locating" | "ok" | "error" | "unsupported";
type Sort = "distance" | "rating";

const keyOf = (o: Origin) => `${o.lat.toFixed(5)},${o.lng.toFixed(5)}`;

/** 기준 좌표 주변 매장 (가까운 순 POOL 개) + 별점 */
async function fetchNearby(origin: Origin): Promise<PlaceBarItem[]> {
  const supabase = createClient();
  let rows: Place[] = [];
  for (const deg of STEPS_DEG) {
    const lngDeg = deg / Math.cos((origin.lat * Math.PI) / 180);
    const { data, error } = await supabase
      .from("places")
      .select(PLACE_COLUMNS)
      .gte("lat", origin.lat - deg)
      .lte("lat", origin.lat + deg)
      .gte("lng", origin.lng - lngDeg)
      .lte("lng", origin.lng + lngDeg)
      .limit(300)
      .overrideTypes<Place[], { merge: false }>();
    if (error) throw error;
    rows = data ?? [];
    if (rows.length >= POOL) break;
  }
  const near = rows
    .map((p) => ({ ...pickPlace(p), distance: distanceMeters(origin, p) }))
    .sort((a, b) => a.distance - b.distance)
    .slice(0, POOL);
  if (near.length === 0) return [];

  const { data: stats } = await supabase
    .from("place_stats")
    .select("place_id, reviewer_count, avg_rating")
    .in("place_id", near.map((p) => p.id));
  const byId = new Map((stats ?? []).map((s) => [s.place_id, s]));
  return near.map((p) => ({
    ...p,
    avg_rating: byId.get(p.id)?.avg_rating ?? null,
    reviewer_count: byId.get(p.id)?.reviewer_count ?? 0,
  }));
}

/**
 * 홈 '내 주변' 탭: 내 위치(GPS) 기준 주변 식당을 세로 바 카드로.
 *  - 정렬: 거리순(카드에 "320m") / 별점순(공식 별점 → 참고 별점 → 평가 중)
 *  - 위치 권한이 이미 허용돼 있으면 바로 찾고, 아니면 안내 + [내 위치 찾기] 버튼을 보여 주며 서울시청 기준으로 먼저 보여 준다
 *    (홈에 들어오자마자 권한 팝업이 뜨지 않도록)
 */
export default function HomeNearby() {
  const [geo, setGeo] = useState<GeoState>("checking");
  const [origin, setOrigin] = useState<Origin | null>(null);
  const [sort, setSort] = useState<Sort>("distance");
  const [visible, setVisible] = useState(PAGE);
  /** 불러온 목록 (어느 기준 좌표의 결과인지 함께) */
  const [result, setResult] = useState<{ key: string; items: PlaceBarItem[] | null } | null>(null);

  const locate = useCallback(() => {
    if (!("geolocation" in navigator)) {
      setGeo("unsupported");
      setOrigin((o) => o ?? { ...FALLBACK, fromGps: false });
      return;
    }
    setGeo("locating");
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setGeo("ok");
        setOrigin({ lat: pos.coords.latitude, lng: pos.coords.longitude, fromGps: true });
        setVisible(PAGE);
      },
      (err) => {
        setGeo(err.code === err.PERMISSION_DENIED ? "denied" : "error");
        setOrigin((o) => o ?? { ...FALLBACK, fromGps: false });
      },
      { enableHighAccuracy: false, timeout: 10_000, maximumAge: 60_000 },
    );
  }, []);

  // 처음: 권한이 이미 허용돼 있으면 바로 위치를 찾고, 아니면 기준 좌표로 먼저 보여 준다
  useEffect(() => {
    let cancelled = false;
    const fallback = (state: GeoState) => {
      if (cancelled) return;
      setGeo(state);
      setOrigin((o) => o ?? { ...FALLBACK, fromGps: false });
    };
    Promise.resolve().then(async () => {
      if (!("geolocation" in navigator)) return fallback("unsupported");
      try {
        const status = await navigator.permissions?.query({ name: "geolocation" });
        if (cancelled) return;
        if (status?.state === "granted") return locate();
        fallback(status?.state === "denied" ? "denied" : "prompt");
      } catch {
        fallback("prompt"); // 권한 조회를 지원하지 않는 브라우저
      }
    });
    return () => {
      cancelled = true;
    };
  }, [locate]);

  // 기준 좌표가 정해지거나 바뀌면 주변 매장 조회
  const originKey = origin ? keyOf(origin) : null;
  useEffect(() => {
    if (!origin) return;
    let cancelled = false;
    const key = keyOf(origin);
    fetchNearby(origin)
      .then((items) => !cancelled && setResult({ key, items }))
      .catch((e) => {
        console.error("[HomeNearby] 주변 매장 조회 실패", e);
        if (!cancelled) setResult({ key, items: null });
      });
    return () => {
      cancelled = true;
    };
    // origin 객체가 아니라 좌표 값이 바뀔 때만 다시 조회
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [originKey]);

  const loading = !origin || result?.key !== originKey;
  const items = loading ? null : (result?.items ?? null);
  const sorted = items
    ? [...items].sort((a, b) =>
        sort === "distance" ? a.distance! - b.distance! : compareRating(a, b) || a.distance! - b.distance!,
      )
    : null;
  const usingFallback = origin !== null && !origin.fromGps;
  const mapHref = origin?.fromGps ? "/map?locate=1" : `/map?lat=${FALLBACK.lat}&lng=${FALLBACK.lng}&level=4`;

  return (
    <section className="px-5 pt-6" aria-label="내 주변 식당">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-[17px] font-bold text-gray-900">{usingFallback ? `${FALLBACK.label} 주변 식당` : "내 주변 식당"}</h2>
        {/* 정렬: 거리순 / 별점순 */}
        <div className="flex shrink-0 rounded-full bg-gray-100 p-0.5" role="radiogroup" aria-label="정렬">
          {(
            [
              ["distance", "거리순"],
              ["rating", "별점순"],
            ] as const
          ).map(([value, label]) => (
            <button
              key={value}
              type="button"
              role="radio"
              aria-checked={sort === value}
              onClick={() => setSort(value)}
              className={`h-8 rounded-full px-3 text-xs font-semibold transition-colors ${
                sort === value ? "bg-white text-gray-900 shadow-sm" : "text-gray-500"
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* 위치 안내: 아직 허용 전 · 거부 · 실패 · 찾는 중 */}
      {geo !== "ok" && geo !== "checking" && (
        <div className="mt-3 flex items-center gap-3 rounded-2xl bg-orange-50 px-4 py-3">
          <MapPin size={18} className="shrink-0 text-orange-500" />
          <p className="min-w-0 flex-1 text-xs leading-relaxed text-gray-600">
            {geo === "locating"
              ? "내 위치를 찾고 있어요…"
              : geo === "denied"
                ? `위치 권한이 꺼져 있어 ${FALLBACK.label} 기준으로 보여 드려요. 브라우저 설정에서 위치를 허용해 주세요.`
                : geo === "unsupported"
                  ? `이 기기에서는 위치를 쓸 수 없어 ${FALLBACK.label} 기준으로 보여 드려요.`
                  : geo === "error"
                    ? `위치를 찾지 못해 ${FALLBACK.label} 기준으로 보여 드려요.`
                    : `내 위치를 허용하면 가까운 식당을 보여 드려요. 지금은 ${FALLBACK.label} 기준이에요.`}
          </p>
          {geo !== "unsupported" && geo !== "locating" && (
            <button
              type="button"
              onClick={locate}
              className="flex h-9 shrink-0 items-center gap-1 rounded-full bg-orange-500 px-3 text-xs font-semibold text-white active:bg-orange-600"
            >
              <LocateFixed size={14} /> 내 위치 찾기
            </button>
          )}
        </div>
      )}

      <div className="mt-3">
        {!sorted ? (
          loading ? (
            <ul className="space-y-2" aria-hidden>
              {Array.from({ length: 4 }, (_, i) => (
                <li key={i} className="h-[64px] animate-pulse rounded-2xl bg-gray-50" />
              ))}
            </ul>
          ) : (
            <p className="rounded-2xl bg-gray-50 px-4 py-6 text-center text-sm text-gray-400">
              주변 식당을 불러오지 못했어요.
            </p>
          )
        ) : sorted.length === 0 ? (
          <p className="rounded-2xl bg-gray-50 px-4 py-6 text-center text-sm text-gray-400">근처에 등록된 식당이 없어요.</p>
        ) : (
          <>
            <PlaceBarList items={sorted.slice(0, visible)} showDistance />
            {visible < sorted.length && (
              <button
                type="button"
                onClick={() => setVisible((v) => v + PAGE)}
                className="mt-2 h-11 w-full rounded-2xl border border-gray-200 text-sm font-medium text-gray-600 active:bg-gray-50"
              >
                더 보기 ({sorted.length - visible}곳)
              </button>
            )}
          </>
        )}
      </div>

      <Link
        href={mapHref}
        className="mt-2 flex h-10 items-center justify-center gap-0.5 text-[13px] text-gray-400 active:text-gray-600"
      >
        지도에서 크게 보기 <ChevronRight size={14} />
      </Link>
    </section>
  );
}
