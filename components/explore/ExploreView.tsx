"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, LocateFixed, MapPin, Search } from "lucide-react";
import { HOME_REGIONS, HOME_TABS, NEARBY_TAB } from "@/lib/homeRegions";
import { MENU_CATEGORIES } from "@/lib/menuCategories";
import { CATEGORIES, categoryLabel } from "@/lib/categories";
import { compareRating, ratingTier } from "@/lib/ratingTier";
import { distanceMeters, formatDistance } from "@/lib/places";
import { shortAddress } from "@/lib/placeSearch";
import { FALLBACK, fetchFeed, filterKey, type FeedFilter, type FeedItem, type Point } from "@/lib/exploreFeed";
import RatingBadge from "@/components/RatingBadge";
import LocationPermissionGuide from "@/components/LocationPermissionGuide";

type Mode = "category" | "menu";
type Sort = "rating" | "distance" | "reviews";
/** checking: 권한 확인 중 · prompt: 아직 안 물어봄 · denied: 거부 · locating: 찾는 중 · ok · error · unsupported */
type GeoState = "checking" | "prompt" | "denied" | "locating" | "ok" | "error" | "unsupported";

const TYPE_TABS = ["전체", ...CATEGORIES];
const PAGE = 15;
const SORTS: { key: Sort; label: string }[] = [
  { key: "rating", label: "별점 순" },
  { key: "distance", label: "거리 순" },
  { key: "reviews", label: "리뷰 개수 순" },
];

/**
 * 배민 스타일 카테고리 식당 리스트.
 *  - 상단(고정): ← 지역명 · 🔍 / 카테고리 가로 탭 / 정렬 칩 (별점 · 거리 · 리뷰 개수)
 *  - 카드: 사진(대표 사진 → 최신 리뷰 사진, 최대 2장) · 상호명 · 별점(공식/참고) + 리뷰어 수 · 거리 · 카테고리 · 동네
 */
export default function ExploreView({
  region: regionParam,
  mode: modeParam,
  value: valueParam,
}: {
  region: string | null;
  mode: string | null;
  value: string | null;
}) {
  const router = useRouter();
  const regionKey = regionParam && HOME_TABS.includes(regionParam) ? regionParam : NEARBY_TAB;
  const mode: Mode = modeParam === "menu" ? "menu" : "category";
  const region = HOME_REGIONS.find((r) => r.key === regionKey) ?? null;
  // 지역 대표 좌표 ('내 주변'·'전국'은 내 위치 기준이라 null)
  const regionCenter: Point | null = region && region.key !== "전국" ? (region.center ?? region.areas[0]) : null;
  const gpsMode = regionCenter === null;
  const nearbyTab = regionKey === NEARBY_TAB;

  const tabs =
    mode === "category"
      ? TYPE_TABS.map((c) => ({ key: c, label: c }))
      : MENU_CATEGORIES.map((m) => ({ key: m.key, label: m.label }));
  const validValue = (v: string | null) => {
    // 옛 주소(value=기타)도 '글로벌·아시안' 탭으로
    const key = mode === "category" ? categoryLabel(v) : v;
    return key && tabs.some((t) => t.key === key) ? key : tabs[0].key;
  };
  const [value, setValue] = useState(() => validValue(valueParam));
  // Cache Components 는 화면을 떠나도 상태를 그대로 보관한다(Activity). 그래서 홈에서 다른 카테고리를 눌러
  // 주소(value·mode)가 바뀌면 이전 탭이 남아 있지 않도록, 주소 값이 바뀔 때 탭을 다시 맞춘다 (렌더 중 이전 값 비교)
  const paramKey = `${mode}|${valueParam ?? ""}`;
  const [seenParamKey, setSeenParamKey] = useState(paramKey);
  if (seenParamKey !== paramKey) {
    setSeenParamKey(paramKey);
    setValue(validValue(valueParam));
  }
  const menu = MENU_CATEGORIES.find((m) => m.key === value) ?? MENU_CATEGORIES[0];
  const filter: FeedFilter = mode === "category" ? { kind: "type", category: value } : { kind: "menu", menu };

  const [geo, setGeo] = useState<GeoState>("checking");
  const [userPos, setUserPos] = useState<Point | null>(null);
  const [guideOpen, setGuideOpen] = useState(false);
  /** null = 기본 (내 위치를 알면 거리 순, 아니면 별점 순) */
  const [sortChoice, setSortChoice] = useState<Sort | null>(null);
  const [visible, setVisible] = useState(PAGE);
  const [result, setResult] = useState<{ key: string; items: FeedItem[] | null } | null>(null);
  const cache = useRef(new Map<string, FeedItem[]>());
  const activeTabRef = useRef<HTMLButtonElement>(null);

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
  }, [setGuideOpen]);

  // 처음: 위치 권한이 이미 허용돼 있으면 바로 찾고, 아니면 묻지 않는다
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

  // 선택한 탭이 보이도록 가로 스크롤 + 주소 맞추기 (뒤로가기 시 같은 탭으로)
  useEffect(() => {
    activeTabRef.current?.scrollIntoView({ inline: "center", block: "nearest" });
    const params = new URLSearchParams({ region: regionKey, mode, value });
    window.history.replaceState(window.history.state, "", `/explore?${params}`);
  }, [regionKey, mode, value]);

  // 목록 기준 좌표: 내 주변·전국 = 내 위치(없으면 서울시청) / 지역 = 지역 대표 좌표
  const waitingGps = gpsMode && (geo === "checking" || geo === "locating") && !userPos;
  const center: Point | null = waitingGps ? null : gpsMode ? (userPos ?? FALLBACK) : regionCenter;
  const fetchKey = center ? `${center.lat.toFixed(4)},${center.lng.toFixed(4)}|${filterKey(filter)}` : null;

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
        console.error("[ExploreView] 매장 조회 실패", e);
        if (!cancelled) setResult({ key: fetchKey, items: null });
      });
    return () => {
      cancelled = true;
    };
    // 좌표·필터 값(fetchKey)이 바뀔 때만 다시 조회
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fetchKey]);

  // 목록이 바뀌면 처음부터 (이전 값과 비교해 렌더 중에 맞춘다)
  const [seenKey, setSeenKey] = useState(fetchKey);
  if (seenKey !== fetchKey) {
    setSeenKey(fetchKey);
    setVisible(PAGE);
  }

  // 거리: 내 위치를 알면 내 위치에서, '내 주변'인데 모르면 서울시청에서
  const distanceFrom: Point | null = userPos ?? (nearbyTab ? FALLBACK : null);
  const sort: Sort =
    sortChoice === "distance" && !distanceFrom ? "rating" : (sortChoice ?? (userPos ? "distance" : "rating"));

  function chooseSort(s: Sort) {
    if (s === "distance" && !userPos) {
      // 이미 거부한 권한은 브라우저가 다시 묻지 않으므로 켜는 방법 안내, 아니면 위치 요청
      if (geo === "denied") setGuideOpen(true);
      else if (geo !== "unsupported" && geo !== "locating") locate();
    }
    setSortChoice(s);
    window.scrollTo({ top: 0 });
  }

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
  const valueLabel = tabs.find((t) => t.key === value)?.label ?? value;

  function goBack() {
    if (window.history.length > 1) router.back();
    else router.push("/");
  }

  return (
    <div className="min-h-full bg-white pb-8">
      {/* 고정 상단: 헤더 · 카테고리 탭 · 정렬 칩 */}
      <div className="sticky top-0 z-30 bg-white">
        <header className="flex h-14 items-center gap-1 px-2">
          <button
            type="button"
            onClick={goBack}
            aria-label="뒤로가기"
            className="flex h-11 w-11 items-center justify-center rounded-full text-gray-800 active:bg-gray-100"
          >
            <ArrowLeft size={22} />
          </button>
          <h1 className="min-w-0 flex-1 truncate text-[17px] font-bold">{regionKey}</h1>
          <Link
            href="/search"
            aria-label="검색"
            className="flex h-11 w-11 items-center justify-center rounded-full text-gray-800 active:bg-gray-100"
          >
            <Search size={21} />
          </Link>
        </header>

        <nav className="border-b border-gray-200" aria-label={mode === "category" ? "업종" : "메뉴"}>
          <div className="flex overflow-x-auto px-2 [scrollbar-width:none]" role="tablist">
            {tabs.map((t) => {
              const active = t.key === value;
              return (
                <button
                  key={t.key}
                  ref={active ? activeTabRef : undefined}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => {
                    setValue(t.key);
                    window.scrollTo({ top: 0 });
                  }}
                  className={`-mb-px h-11 shrink-0 whitespace-nowrap border-b-2 px-3 text-[15px] transition-colors ${
                    active ? "border-neutral-900 font-bold text-neutral-900" : "border-transparent text-gray-400"
                  }`}
                >
                  {t.label}
                </button>
              );
            })}
          </div>
        </nav>

        <div className="flex gap-1.5 px-4 py-2.5" role="radiogroup" aria-label="정렬">
          {SORTS.map((s) => {
            const active = sort === s.key;
            return (
              <button
                key={s.key}
                type="button"
                role="radio"
                aria-checked={active}
                onClick={() => chooseSort(s.key)}
                className={`h-8 rounded-full border px-3.5 text-[13px] transition-colors ${
                  active
                    ? "border-neutral-900 bg-neutral-900 font-semibold text-white"
                    : "border-gray-200 bg-white text-gray-600 active:bg-gray-50"
                }`}
              >
                {s.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* 위치 안내 ('내 주변'인데 위치를 모를 때) */}
      {nearbyTab && !userPos && geo !== "checking" && (
        <div className="mx-4 mt-1 flex items-center gap-3 rounded-2xl bg-orange-50 px-4 py-3">
          <MapPin size={18} className="shrink-0 text-orange-500" />
          <p className="min-w-0 flex-1 text-xs leading-relaxed text-gray-600">
            {geo === "locating"
              ? "내 위치를 찾고 있어요…"
              : geo === "unsupported"
                ? `이 기기에서는 위치를 쓸 수 없어 ${FALLBACK.label} 기준으로 보여 드려요.`
                : `내 위치를 몰라 ${FALLBACK.label} 기준으로 보여 드려요.`}
          </p>
          {geo !== "unsupported" && geo !== "locating" && (
            <button
              type="button"
              onClick={geo === "denied" ? () => setGuideOpen(true) : locate}
              className="flex h-9 shrink-0 items-center gap-1 rounded-full bg-orange-500 px-3 text-xs font-semibold text-white active:bg-orange-600"
            >
              <LocateFixed size={14} /> 내 위치 찾기
            </button>
          )}
        </div>
      )}

      {/* 식당 카드 리스트 */}
      {!sorted ? (
        loading ? (
          <ul className="divide-y divide-gray-100 px-4" aria-hidden>
            {Array.from({ length: 4 }, (_, i) => (
              <li key={i} className="py-4">
                <div className="h-36 animate-pulse rounded-xl bg-gray-100" />
                <div className="mt-3 h-4 w-40 animate-pulse rounded bg-gray-100" />
                <div className="mt-2 h-3 w-56 animate-pulse rounded bg-gray-100" />
              </li>
            ))}
          </ul>
        ) : (
          <p className="px-6 py-16 text-center text-sm text-gray-400">식당을 불러오지 못했어요.</p>
        )
      ) : sorted.length === 0 ? (
        <p className="px-6 py-16 text-center text-sm text-gray-400">근처에 등록된 {valueLabel} 매장이 없어요.</p>
      ) : (
        <>
          <ul className="divide-y divide-gray-100 px-4">
            {sorted.slice(0, visible).map((p) => (
              <li key={p.id}>
                <ExploreCard item={p} />
              </li>
            ))}
          </ul>
          {visible < sorted.length && (
            <div className="px-4 pt-2">
              <button
                type="button"
                onClick={() => setVisible((v) => v + PAGE)}
                className="h-11 w-full rounded-xl border border-gray-200 text-sm font-medium text-gray-600 active:bg-gray-50"
              >
                더 보기 ({sorted.length - visible}곳)
              </button>
            </div>
          )}
        </>
      )}

      {guideOpen && <LocationPermissionGuide onClose={() => setGuideOpen(false)} />}
    </div>
  );
}

/** 카드: (사진 1~2장) · 상호명 · 별점 + 리뷰어 수 · 거리 · 카테고리 · 동네 */
function ExploreCard({ item: p }: { item: FeedItem }) {
  const tier = ratingTier(p);
  const area = shortAddress(p);
  return (
    <Link href={`/places/${p.id}`} className="block py-4 active:opacity-80">
      {p.photos.length > 0 && (
        <div className={`mb-3 grid gap-1 overflow-hidden rounded-xl ${p.photos.length > 1 ? "grid-cols-2" : "grid-cols-1"}`}>
          {p.photos.map((url) => (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              key={url}
              src={url}
              alt=""
              loading="lazy"
              className={`w-full bg-gray-100 object-cover ${p.photos.length > 1 ? "h-32" : "h-40"}`}
            />
          ))}
        </div>
      )}
      <p className="truncate text-[16px] font-bold text-gray-900">{p.name}</p>
      <div className="mt-1 flex items-center gap-1.5 text-[13px]">
        <RatingBadge stats={p} size="sm" />
        {tier !== "none" && (
          <span className="text-gray-500">
            {tier === "reference" ? "참고 · " : ""}
            {p.reviewer_count}명 평가
          </span>
        )}
        {p.review_count > 0 && <span className="text-gray-400">· 리뷰 {p.review_count}</span>}
      </div>
      <p className="mt-1 truncate text-[13px] text-gray-500">
        {p.distance !== undefined && <span className="font-semibold text-gray-700">{formatDistance(p.distance)} · </span>}
        {categoryLabel(p.category)}
        {area && ` · ${area}`}
      </p>
    </Link>
  );
}
