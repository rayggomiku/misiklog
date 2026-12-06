"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ChevronRight, LocateFixed, MapPin } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { PLACE_COLUMNS, distanceMeters, pickPlace, type Place } from "@/lib/places";
import type { PlaceBarItem } from "@/lib/placeSearch";
import { compareRating } from "@/lib/ratingTier";
import { matchesMenu, menuOrFilter, type MenuCategory } from "@/lib/menuCategories";
import PlaceBarList from "@/components/PlaceBarList";
import LocationPermissionGuide from "@/components/LocationPermissionGuide";

/** 위치를 모를 때 기준 좌표 */
export const FALLBACK = { lat: 37.5666, lng: 126.9784, label: "서울시청" };
/** 가까운 매장을 모을 때 넓혀 가는 반경 (위도 ±도 ≈ 170m → 0.45km → 1.1km → 2.8km → 6.7km) */
const STEPS_DEG = [0.0015, 0.004, 0.01, 0.025, 0.06];
/** 별점·리뷰 순 정렬용으로 함께 모으는 '리뷰가 있는 매장' 반경 (≈ 5.5km) */
const REVIEWED_DEG = 0.05;
/** 가까운 순으로 모으는 매장 수 */
const POOL = 40;
/** 한 번에 보여 주는 개수 (더 보기로 늘림) */
const PAGE = 10;

/** 업종(places.category) 또는 메뉴(상호명 키워드) */
export type FeedFilter = { kind: "type"; category: string } | { kind: "menu"; menu: MenuCategory };
type Point = { lat: number; lng: number };
type Sort = "rating" | "distance" | "reviews";
/** checking: 권한 확인 중 · prompt: 아직 안 물어봄 · denied: 거부 · locating: 찾는 중 · ok · error · unsupported */
type GeoState = "checking" | "prompt" | "denied" | "locating" | "ok" | "error" | "unsupported";
type FeedItem = PlaceBarItem & { review_count: number };

const filterKey = (f: FeedFilter) => (f.kind === "type" ? `t:${f.category}` : `m:${f.menu.key}`);
const pointKey = (p: Point) => `${p.lat.toFixed(4)},${p.lng.toFixed(4)}`;
const filterLabel = (f: FeedFilter) => (f.kind === "type" ? (f.category === "전체" ? "식당" : f.category) : f.menu.label);

function matches(p: Place, f: FeedFilter) {
  if (f.kind === "menu") return matchesMenu(p, f.menu);
  return f.category === "전체" || p.category === f.category;
}

/** 기준 좌표 주변의 (가까운 매장 POOL 개 + 반경 안 리뷰 있는 매장) + 별점 + 리뷰 수 */
async function fetchFeed(center: Point, f: FeedFilter): Promise<FeedItem[]> {
  const supabase = createClient();
  const lngOf = (deg: number) => deg / Math.cos((center.lat * Math.PI) / 180);

  // ① 가까운 매장: 작은 반경부터 넓혀 가며 POOL 개 이상 모이면 멈춤
  const nearest = async () => {
    let rows: Place[] = [];
    let lastError: unknown = null;
    for (const deg of STEPS_DEG) {
      let q = supabase
        .from("places")
        .select(PLACE_COLUMNS)
        .gte("lat", center.lat - deg)
        .lte("lat", center.lat + deg)
        .gte("lng", center.lng - lngOf(deg))
        .lte("lng", center.lng + lngOf(deg));
      if (f.kind === "type" && f.category !== "전체") q = q.eq("category", f.category);
      if (f.kind === "menu") q = q.or(menuOrFilter(f.menu));
      const { data, error } = await q.limit(300).overrideTypes<Place[], { merge: false }>();
      if (error) {
        // 넓은 반경 + 상호명 검색이 가끔 DB 시간 제한에 걸린다 → 그때까지 모은 결과로 (하나도 없으면 다음 반경 시도)
        console.warn("[HomePlaceFeed] 반경 조회 실패", deg, error.message);
        lastError = error;
        if (rows.length > 0) break;
        continue;
      }
      rows = data ?? [];
      if (rows.length >= POOL) break;
    }
    if (rows.length === 0 && lastError) throw lastError;
    return rows;
  };
  // ② 반경 안 리뷰가 있는 매장 (별점·리뷰 순 정렬이 가까운 40곳에만 갇히지 않게) — 작은 reviews 쪽에서 시작
  const reviewed = async () => {
    const { data, error } = await supabase
      .from("reviews")
      .select(`place:places!inner(${PLACE_COLUMNS})`)
      .gte("place.lat", center.lat - REVIEWED_DEG)
      .lte("place.lat", center.lat + REVIEWED_DEG)
      .gte("place.lng", center.lng - lngOf(REVIEWED_DEG))
      .lte("place.lng", center.lng + lngOf(REVIEWED_DEG))
      .limit(1000)
      .overrideTypes<{ place: Place }[], { merge: false }>();
    if (error) {
      console.error("[HomePlaceFeed] 리뷰 매장 조회 실패", error);
      return [];
    }
    return (data ?? []).map((r) => r.place);
  };

  const [near, rated] = await Promise.all([nearest(), reviewed()]);
  const byId = new Map<string, Place>();
  near
    .map((p) => pickPlace(p))
    .sort((a, b) => distanceMeters(center, a) - distanceMeters(center, b))
    .slice(0, POOL)
    .forEach((p) => byId.set(p.id, p));
  rated.forEach((p) => !byId.has(p.id) && byId.set(p.id, pickPlace(p)));
  const places = [...byId.values()].filter((p) => matches(p, f));
  if (places.length === 0) return [];

  // 별점(place_stats) · 리뷰 수 — 매장 id 로 나눠 조회
  const ids = places.map((p) => p.id);
  const stats = new Map<string, { avg_rating: number | null; reviewer_count: number }>();
  const reviewCounts = new Map<string, number>();
  await Promise.all(
    Array.from({ length: Math.ceil(ids.length / 150) }, (_, i) => ids.slice(i * 150, i * 150 + 150)).map(
      async (chunk) => {
        const [s, r] = await Promise.all([
          supabase.from("place_stats").select("place_id, reviewer_count, avg_rating").in("place_id", chunk),
          supabase.from("reviews").select("place_id").in("place_id", chunk).limit(5000),
        ]);
        (s.data ?? []).forEach((row) => stats.set(row.place_id, row));
        (r.data ?? []).forEach((row) => reviewCounts.set(row.place_id, (reviewCounts.get(row.place_id) ?? 0) + 1));
      },
    ),
  );
  return places.map((p) => ({
    ...p,
    avg_rating: stats.get(p.id)?.avg_rating ?? null,
    reviewer_count: stats.get(p.id)?.reviewer_count ?? 0,
    review_count: reviewCounts.get(p.id) ?? 0,
  }));
}

/**
 * 홈 카테고리 세로 리스트 (내 주변 · 지역 공통).
 *  - nearby: 내 위치(GPS) 기준, 권한이 없으면 서울시청 기준 + [내 위치 찾기] 안내
 *  - region: 그 지역 대표 좌표 기준 (center 로 받음)
 *  - 정렬: 별점 순(공식 → 참고 → 평가 중) / 거리 순(내 주변이거나 내 위치를 알 때) / 리뷰 개수 순
 */
export default function HomePlaceFeed({
  regionCenter,
  regionLabel,
  filter,
}: {
  /** null = 내 위치(GPS) 기준 — '내 주변' 탭, 그리고 대표 좌표가 없는 '전국' 탭 */
  regionCenter: (Point & { label: string }) | null;
  regionLabel: string;
  filter: FeedFilter;
}) {
  const nearbyMode = regionCenter === null;
  const [geo, setGeo] = useState<GeoState>("checking");
  const [userPos, setUserPos] = useState<Point | null>(null);
  const [guideOpen, setGuideOpen] = useState(false);
  /** null = 기본 (거리 순을 쓸 수 있으면 거리 순, 아니면 별점 순) */
  const [sortChoice, setSortChoice] = useState<Sort | null>(null);
  const [visible, setVisible] = useState(PAGE);
  const [result, setResult] = useState<{ key: string; items: FeedItem[] | null } | null>(null);
  const cache = useRef(new Map<string, FeedItem[]>());

  const locate = useCallback(() => {
    if (!("geolocation" in navigator)) return setGeo("unsupported");
    setGeo("locating");
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setGeo("ok");
        setUserPos({ lat: pos.coords.latitude, lng: pos.coords.longitude });
      },
      (err) => {
        if (err.code === err.PERMISSION_DENIED) {
          setGeo("denied");
          setGuideOpen(true);
        } else setGeo("error");
      },
      { enableHighAccuracy: false, timeout: 10_000, maximumAge: 60_000 },
    );
  }, []);

  // 처음: 위치 권한이 이미 허용돼 있으면 바로 찾고, 아니면 묻지 않고 기준 좌표로 (홈 진입 시 권한 팝업 방지)
  useEffect(() => {
    let cancelled = false;
    Promise.resolve().then(async () => {
      if (!("geolocation" in navigator)) return !cancelled && setGeo("unsupported");
      try {
        const status = await navigator.permissions?.query({ name: "geolocation" });
        if (cancelled) return;
        if (status?.state === "granted") return locate();
        setGeo(status?.state === "denied" ? "denied" : "prompt");
      } catch {
        if (!cancelled) setGeo("prompt");
      }
    });
    return () => {
      cancelled = true;
    };
  }, [locate]);

  // 목록 기준 좌표: 내 주변 = 내 위치(없으면 서울시청) / 지역 = 지역 대표 좌표
  const waitingGps = nearbyMode && (geo === "checking" || geo === "locating") && !userPos;
  const center: Point | null = waitingGps ? null : nearbyMode ? (userPos ?? FALLBACK) : regionCenter;
  const fetchKey = center ? `${pointKey(center)}|${filterKey(filter)}` : null;

  useEffect(() => {
    if (!center || !fetchKey) return;
    const cached = cache.current.get(fetchKey);
    if (cached) {
      Promise.resolve().then(() => setResult({ key: fetchKey, items: cached }));
      return;
    }
    let cancelled = false;
    fetchFeed(center, filter)
      .then((items) => {
        cache.current.set(fetchKey, items);
        if (!cancelled) setResult({ key: fetchKey, items });
      })
      .catch((e) => {
        console.error("[HomePlaceFeed] 매장 조회 실패", e);
        if (!cancelled) setResult({ key: fetchKey, items: null });
      });
    return () => {
      cancelled = true;
    };
    // center·filter 객체가 아니라 좌표·필터 값(fetchKey)이 바뀔 때만 다시 조회
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fetchKey]);

  // 목록·정렬 기준이 바뀌면 처음 10개부터 (이전 값과 비교해 렌더 중에 맞춘다)
  const [seenKey, setSeenKey] = useState(fetchKey);
  if (seenKey !== fetchKey) {
    setSeenKey(fetchKey);
    setVisible(PAGE);
  }

  // 거리: 내 위치를 알면 내 위치에서, '내 주변'인데 위치를 모르면 서울시청에서
  const distanceFrom: Point | null = userPos ?? (nearbyMode ? FALLBACK : null);
  const distanceEnabled = distanceFrom !== null;
  const sort: Sort = sortChoice === "distance" && !distanceEnabled ? "rating" : (sortChoice ?? (distanceEnabled ? "distance" : "rating"));

  const loading = !fetchKey || result?.key !== fetchKey;
  const items = loading ? null : (result?.items ?? null);
  const withDistance = items?.map((p) => ({ ...p, distance: distanceFrom ? distanceMeters(distanceFrom, p) : undefined }));
  const byDistance = (a: FeedItem, b: FeedItem) => (a.distance ?? 0) - (b.distance ?? 0);
  const sorted = withDistance
    ? [...withDistance].sort((a, b) =>
        sort === "distance"
          ? byDistance(a, b)
          : sort === "reviews"
            ? b.review_count - a.review_count || compareRating(a, b) || byDistance(a, b)
            : compareRating(a, b) || byDistance(a, b),
      )
    : null;

  const usingFallback = nearbyMode && !userPos;
  const nearbyTab = nearbyMode && regionLabel === "내 주변";
  const title = nearbyTab
    ? `${usingFallback ? `${FALLBACK.label} 주변` : "내 주변"} ${filterLabel(filter)}`
    : `${regionLabel} ${filterLabel(filter)}`;
  const mapBase = center ?? FALLBACK;
  const mapCategory = filter.kind === "type" && filter.category !== "전체" ? `&category=${encodeURIComponent(filter.category)}` : "";
  const mapHref =
    nearbyMode && userPos ? `/map?locate=1${mapCategory}` : `/map?lat=${mapBase.lat}&lng=${mapBase.lng}&level=4${mapCategory}`;

  const SORTS: { key: Sort; label: string; disabled?: boolean }[] = [
    { key: "rating", label: "별점 순" },
    { key: "distance", label: "거리 순", disabled: !distanceEnabled },
    { key: "reviews", label: "리뷰 많은 순" },
  ];

  return (
    <section className="px-5 pt-6" aria-label={title}>
      <h2 className="text-[17px] font-bold text-gray-900">{title}</h2>

      {/* 정렬 칩 */}
      <div className="mt-3 flex gap-1.5" role="radiogroup" aria-label="정렬">
        {SORTS.map((s) => {
          const active = sort === s.key;
          return (
            <button
              key={s.key}
              type="button"
              role="radio"
              aria-checked={active}
              disabled={s.disabled}
              onClick={() => setSortChoice(s.key)}
              className={`h-8 rounded-full px-3.5 text-[13px] font-medium transition-colors disabled:opacity-35 ${
                active ? "bg-gray-900 text-white" : "bg-gray-100 text-gray-600 active:bg-gray-200"
              }`}
            >
              {s.label}
            </button>
          );
        })}
      </div>

      {/* 위치 안내 (내 주변 · 위치를 아직 모를 때) */}
      {nearbyTab && geo !== "ok" && geo !== "checking" && (
        <div className="mt-3 flex items-center gap-3 rounded-2xl bg-orange-50 px-4 py-3">
          <MapPin size={18} className="shrink-0 text-orange-500" />
          <p className="min-w-0 flex-1 text-xs leading-relaxed text-gray-600">
            {geo === "locating"
              ? "내 위치를 찾고 있어요…"
              : geo === "denied"
                ? `위치 권한이 꺼져 있어 ${FALLBACK.label} 기준으로 보여 드려요.`
                : geo === "unsupported"
                  ? `이 기기에서는 위치를 쓸 수 없어 ${FALLBACK.label} 기준으로 보여 드려요.`
                  : geo === "error"
                    ? `위치를 찾지 못해 ${FALLBACK.label} 기준으로 보여 드려요.`
                    : `내 위치를 허용하면 가까운 식당을 보여 드려요. 지금은 ${FALLBACK.label} 기준이에요.`}
          </p>
          {geo !== "unsupported" && geo !== "locating" && (
            <button
              type="button"
              // 이미 거부한 권한은 브라우저가 다시 묻지 않으므로 켜는 방법을 안내
              onClick={geo === "denied" ? () => setGuideOpen(true) : locate}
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
            <p className="rounded-2xl bg-gray-50 px-4 py-6 text-center text-sm text-gray-400">식당을 불러오지 못했어요.</p>
          )
        ) : sorted.length === 0 ? (
          <p className="rounded-2xl bg-gray-50 px-4 py-6 text-center text-sm text-gray-400">
            근처에 등록된 {filterLabel(filter)} 매장이 없어요.
          </p>
        ) : (
          <>
            <PlaceBarList items={sorted.slice(0, visible)} showDistance={distanceEnabled} />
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

      {guideOpen && <LocationPermissionGuide onClose={() => setGuideOpen(false)} />}
    </section>
  );
}
