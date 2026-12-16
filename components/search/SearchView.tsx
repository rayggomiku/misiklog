"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, Clock, MapPin, Plus, Search, X } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import {
  BURGER_CATEGORY,
  CAFE_CATEGORY,
  CHICKEN_CATEGORY,
  GLOBAL_CATEGORY,
  MEAT_CATEGORY,
  PIZZA_CATEGORY,
  SEAFOOD_CATEGORY,
  type Category,
} from "@/lib/categories";
import { resultsCenter, searchPlaces, type PlaceBarItem } from "@/lib/placeSearch";
import { distanceMeters } from "@/lib/places";
import { compareRating } from "@/lib/ratingTier";
import { fetchBookmarkCounts } from "@/lib/placeRankings";
import { matchRegionFromQuery, regionMapHref, type RegionMatch } from "@/lib/koreaRegions";
import PlaceBarList from "@/components/PlaceBarList";
import LocationPermissionGuide from "@/components/LocationPermissionGuide";

/** 음식 종류 칩 · 결과 필터 — 다른 화면(/explore · /hot)과 같은 전체 업종 (lib/categories.ts CATEGORIES) */
const QUICK_CATEGORIES: Category[] = [
  "한식",
  MEAT_CATEGORY,
  "일식",
  "중식",
  SEAFOOD_CATEGORY,
  "양식",
  CHICKEN_CATEGORY,
  BURGER_CATEGORY,
  PIZZA_CATEGORY,
  CAFE_CATEGORY,
  "분식",
  "술집",
  GLOBAL_CATEGORY,
];
const QUICK_REGIONS = ["성수", "을지로", "연남", "강남", "해운대", "제주"];
const FILTERS: (Category | null)[] = [null, ...QUICK_CATEGORIES];

type Sort = "relevance" | "rating" | "reviews" | "bookmarks" | "distance";
const SORTS: { key: Sort; label: string }[] = [
  { key: "relevance", label: "관련도 순" },
  { key: "rating", label: "별점 순" },
  { key: "reviews", label: "리뷰 개수 순" },
  { key: "bookmarks", label: "찜 많은 순" },
  { key: "distance", label: "거리 순" },
];
/** prompt: 아직 안 물어봄 · denied: 거부 · locating: 찾는 중 · ok · error · unsupported */
type GeoState = "prompt" | "denied" | "locating" | "ok" | "error" | "unsupported";
type Point = { lat: number; lng: number };
const NO_ITEMS: PlaceBarItem[] = [];
const NO_COUNTS = new Map<string, number>();

/**
 * 결과 정렬 (sort 는 안정 정렬이라 동점이면 관련도 순서가 유지된다)
 *  - 별점 순: 공식(3명+) → 참고(1~2명) → 평가 중, 같은 단계는 가중 평균 높은 순 → 리뷰어 많은 순 (/explore 와 동일)
 *  - 리뷰 개수 순: 리뷰 많은 순 → 별점 순
 *  - 찜 많은 순: 전체 찜 수 많은 순 → 별점 순 (place_bookmark_counts RPC, supabase/hot_bookmarks.sql)
 *  - 거리 순: 가까운 순
 */
function sortItems(items: PlaceBarItem[], sort: Sort, bookmarks: Map<string, number>) {
  if (sort === "relevance") return items;
  const bm = (p: PlaceBarItem) => bookmarks.get(p.id) ?? 0;
  return [...items].sort((a, b) =>
    sort === "distance"
      ? (a.distance ?? Infinity) - (b.distance ?? Infinity)
      : sort === "reviews"
        ? (b.review_count ?? 0) - (a.review_count ?? 0) || compareRating(a, b)
        : sort === "bookmarks"
          ? bm(b) - bm(a) || compareRating(a, b)
          : compareRating(a, b),
  );
}

/* ---------- 최근 검색어 (localStorage) ---------- */
const RECENT_KEY = "spoonmark:recent-searches";
const RECENT_EVENT = "spoonmark-recent-searches";
const RECENT_MAX = 10;

function subscribeRecent(callback: () => void) {
  window.addEventListener(RECENT_EVENT, callback);
  window.addEventListener("storage", callback);
  return () => {
    window.removeEventListener(RECENT_EVENT, callback);
    window.removeEventListener("storage", callback);
  };
}
const readRecentRaw = () => localStorage.getItem(RECENT_KEY) ?? "[]";

function writeRecent(list: string[]) {
  localStorage.setItem(RECENT_KEY, JSON.stringify(list.slice(0, RECENT_MAX)));
  window.dispatchEvent(new Event(RECENT_EVENT));
}

function parseRecent(raw: string): string[] {
  try {
    const v = JSON.parse(raw);
    return Array.isArray(v) ? v.filter((s): s is string => typeof s === "string") : [];
  } catch {
    return [];
  }
}

type ResultState = { key: string; items: PlaceBarItem[]; error: boolean };

/** 전용 검색 화면 (/search): 지역 · 음식 종류 · 가게 이름 통합 검색 */
export default function SearchView() {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<Category | null>(null);
  const [result, setResult] = useState<ResultState | null>(null);
  // 정렬은 검색어·카테고리와 별개 상태라 그것들을 바꿔도 그대로 유지된다
  const [sort, setSort] = useState<Sort>("relevance");
  const [geo, setGeo] = useState<GeoState>("prompt");
  const [userPos, setUserPos] = useState<Point | null>(null);
  const [guideOpen, setGuideOpen] = useState(false);

  const locate = useCallback(() => {
    if (!("geolocation" in navigator)) return setGeo("unsupported");
    setGeo("locating");
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setGeo("ok");
        setUserPos({ lat: pos.coords.latitude, lng: pos.coords.longitude });
      },
      (err) => {
        // 위치를 못 받으면 '거리 순'은 풀고 관련도 순으로
        setSort((s) => (s === "distance" ? "relevance" : s));
        if (err.code === err.PERMISSION_DENIED) {
          setGeo("denied");
          setGuideOpen(true);
        } else setGeo("error");
      },
      { enableHighAccuracy: false, timeout: 10_000, maximumAge: 60_000 },
    );
  }, []);

  // 처음: 위치 권한이 이미 허용돼 있으면 조용히 위치를 받아 거리를 보여주고, 아니면 묻지 않는다
  useEffect(() => {
    let cancelled = false;
    Promise.resolve().then(async () => {
      if (!("geolocation" in navigator)) return !cancelled && setGeo("unsupported");
      try {
        const status = await navigator.permissions?.query({ name: "geolocation" });
        if (cancelled) return;
        if (status?.state === "granted") return locate();
        if (status?.state === "denied") setGeo("denied");
      } catch {
        /* 권한 조회를 못 하는 브라우저 → 거리 순을 누를 때 묻는다 */
      }
    });
    return () => {
      cancelled = true;
    };
  }, [locate]);

  function chooseSort(s: Sort) {
    if (s === "distance" && !userPos) {
      // 이미 거부한 권한은 브라우저가 다시 묻지 않으므로 켜는 방법 안내, 아니면 위치 요청
      if (geo === "denied" || geo === "unsupported") return setGuideOpen(true);
      if (geo !== "locating") locate();
    }
    setSort(s);
  }

  const recentRaw = useSyncExternalStore(subscribeRecent, readRecentRaw, () => "[]");
  const recent = useMemo(() => parseRecent(recentRaw), [recentRaw]);

  const trimmed = query.trim();
  // 검색어 속 지명 ("전주", "전주 비빔밥") — 있으면 지역 카드 · '지역만' 칩을 보여준다
  const detected = useMemo(() => matchRegionFromQuery(trimmed), [trimmed]);
  // '지역만 보기'를 켠 지역 이름. 검색어의 지명이 바뀌면 자연히 꺼진다
  const [regionOnly, setRegionOnly] = useState<string | null>(null);
  const regionActive = detected !== null && regionOnly === detected.region.label;
  const searchKey = `${trimmed}|${category ?? ""}|${regionActive ? "region" : ""}`;

  // 입력이 멈춘 뒤 0.3초 후 검색, 새 입력이 오면 이전 요청은 끊는다
  useEffect(() => {
    if (!trimmed) return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        // 지역만 보기: 주소 = 그 지역, 나머지 단어는 상호명·카테고리 / 아니면 기존 통합 검색
        const items =
          regionActive && detected
            ? await searchPlaces(createClient(), detected.restQuery, {
                category,
                region: detected.region,
                near: userPos,
                signal: controller.signal,
              })
            : await searchPlaces(createClient(), trimmed, { category, near: userPos, signal: controller.signal });
        if (!controller.signal.aborted) setResult({ key: searchKey, items, error: false });
      } catch {
        if (!controller.signal.aborted) setResult({ key: searchKey, items: [], error: true });
      }
    }, 300);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
    // 위치를 받으면(거리 순 · 내 위치) 주변 지점까지 포함해 한 번 다시 찾는다
  }, [trimmed, category, searchKey, regionActive, detected, userPos]);

  function saveRecent(word: string) {
    const w = word.trim();
    if (!w) return;
    writeRecent([w, ...recent.filter((r) => r !== w)]);
  }

  /** 칩(최근 검색어 · 카테고리 · 지역)을 누르면 바로 그 검색어로 검색 */
  function searchWord(word: string) {
    setQuery(word);
    saveRecent(word);
    inputRef.current?.blur();
  }

  function goBack() {
    if (window.history.length > 1) router.back();
    else router.push("/");
  }

  const ready = trimmed !== "" && result?.key === searchKey;
  const items = ready ? result.items : NO_ITEMS;
  // 지도에서 보기 중심은 관련도 기준(원래 순서)으로
  const center = resultsCenter(items);
  const withDistance = useMemo(
    () => (userPos ? items.map((p) => ({ ...p, distance: distanceMeters(userPos, p) })) : items),
    [items, userPos],
  );
  // 위치를 찾는 중에는 관련도 순으로 보여주다가 위치가 오면 거리 순으로
  const effectiveSort: Sort = sort === "distance" && !userPos ? "relevance" : sort;
  // 찜 많은 순을 고르면 지금 결과 매장들의 찜 수를 받아 온다
  const [bookmarks, setBookmarks] = useState<{ key: string; counts: Map<string, number> } | null>(null);
  useEffect(() => {
    if (sort !== "bookmarks" || !ready || bookmarks?.key === searchKey) return;
    let cancelled = false;
    fetchBookmarkCounts(createClient(), items.map((p) => p.id)).then(({ counts }) => {
      if (!cancelled) setBookmarks({ key: searchKey, counts });
    });
    return () => {
      cancelled = true;
    };
  }, [sort, ready, searchKey, items, bookmarks?.key]);
  const bookmarkMap = bookmarks?.key === searchKey ? bookmarks.counts : NO_COUNTS;
  const sortedItems = useMemo(
    () => sortItems(withDistance, effectiveSort, bookmarkMap),
    [withDistance, effectiveSort, bookmarkMap],
  );
  const mapHref = center
    ? `/map?lat=${center.lat}&lng=${center.lng}&level=4${category ? `&category=${encodeURIComponent(category)}` : ""}`
    : null;

  return (
    <div className="min-h-full bg-gray-50">
      {/* 상단 고정 검색 바 */}
      <div className="sticky top-0 z-20 bg-white pt-[env(safe-area-inset-top)] shadow-[0_1px_0_rgba(0,0,0,0.05)]">
        <form
          role="search"
          onSubmit={(e) => {
            e.preventDefault();
            saveRecent(query);
            inputRef.current?.blur();
          }}
          className="flex h-16 items-center gap-1 pl-1 pr-4"
        >
          <button
            type="button"
            aria-label="뒤로가기"
            onClick={goBack}
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-gray-700 active:bg-gray-100"
          >
            <ArrowLeft size={22} />
          </button>
          <div className="relative flex-1">
            <Search size={17} className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-orange-400" />
            <input
              ref={inputRef}
              autoFocus
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="지역, 음식 종류, 가게 이름 검색"
              enterKeyHint="search"
              className="h-11 w-full rounded-full bg-gray-100 pl-10 pr-10 text-base outline-none focus:bg-white focus:ring-2 focus:ring-orange-400"
            />
            {query && (
              <button
                type="button"
                aria-label="검색어 지우기"
                onClick={() => {
                  setQuery("");
                  inputRef.current?.focus();
                }}
                className="absolute right-1 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full text-gray-400 active:bg-gray-200"
              >
                <X size={17} />
              </button>
            )}
          </div>
        </form>

        {/* '지역만 보기' 켜짐 배지 */}
        {regionActive && detected && (
          <div className="-mt-1 px-4 pb-2.5">
            <p className="flex h-9 items-center gap-1.5 rounded-xl bg-orange-50 pl-3 pr-1 text-[13px] text-orange-700">
              <span className="min-w-0 flex-1 truncate">
                📍 <b className="font-semibold">{detected.region.label}</b> 지역만 보는 중
              </span>
              <button
                type="button"
                onClick={() => setRegionOnly(null)}
                className="flex h-8 shrink-0 items-center gap-0.5 rounded-lg px-2 text-[13px] font-semibold text-orange-600 active:bg-orange-100"
              >
                해제 <X size={14} />
              </button>
            </p>
          </div>
        )}

        {/* 결과 좁히기: (지명이 있으면) 지역만 토글 + 카테고리 필터 칩 */}
        {trimmed && (
          <div className="flex gap-2 overflow-x-auto px-4 pb-3 [scrollbar-width:none]">
            {detected && (
              <button
                type="button"
                aria-pressed={regionActive}
                onClick={() => setRegionOnly(regionActive ? null : detected.region.label)}
                className={`h-9 shrink-0 whitespace-nowrap rounded-full border px-3.5 text-sm ${
                  regionActive
                    ? "border-orange-500 bg-orange-50 font-semibold text-orange-600"
                    : "border-orange-200 bg-white text-orange-600"
                }`}
              >
                📍 {detected.region.label} 지역만
              </button>
            )}
            <div className="flex gap-2" role="radiogroup" aria-label="카테고리 필터">
            {FILTERS.map((c) => {
              const active = category === c;
              return (
                <button
                  key={c ?? "전체"}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  onClick={() => setCategory(c)}
                  className={`h-9 shrink-0 rounded-full border px-4 text-sm ${
                    active ? "border-orange-500 bg-orange-500 font-semibold text-white" : "border-gray-200 bg-white text-gray-700"
                  }`}
                >
                  {c ?? "전체"}
                </button>
              );
            })}
            </div>
          </div>
        )}

        {/* 정렬: 한 줄 고정 (좁은 화면이면 가로 스크롤) */}
        {trimmed && (
          <div
            className="-mt-1 flex gap-1.5 overflow-x-auto px-4 pb-2.5 [scrollbar-width:none]"
            role="radiogroup"
            aria-label="정렬"
          >
            {SORTS.map((s) => {
              const active = sort === s.key;
              return (
                <button
                  key={s.key}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  onClick={() => chooseSort(s.key)}
                  className={`h-8 shrink-0 whitespace-nowrap rounded-full border px-3 text-[13px] transition-colors ${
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
        )}
      </div>

      {!trimmed ? (
        /* 검색어 입력 전: 최근 검색어 · 빠른 카테고리 · 인기 지역 */
        <div className="space-y-7 px-5 py-6">
          {recent.length > 0 && (
            <section aria-label="최근 검색어">
              <div className="flex items-center justify-between">
                <h2 className="text-[15px] font-bold text-gray-900">최근 검색어</h2>
                <button type="button" onClick={() => writeRecent([])} className="h-9 px-1 text-[13px] text-gray-400 active:text-gray-600">
                  전체 삭제
                </button>
              </div>
              <ul className="mt-2 flex flex-wrap gap-2">
                {recent.map((word) => (
                  <li key={word} className="flex h-9 items-center rounded-full border border-gray-200 bg-white pl-3.5 pr-1 text-sm text-gray-700">
                    <button type="button" onClick={() => searchWord(word)} className="flex h-full items-center gap-1.5">
                      <Clock size={13} className="text-gray-300" />
                      {word}
                    </button>
                    <button
                      type="button"
                      aria-label={`${word} 삭제`}
                      onClick={() => writeRecent(recent.filter((r) => r !== word))}
                      className="ml-0.5 flex h-7 w-7 items-center justify-center rounded-full text-gray-300 active:bg-gray-100"
                    >
                      <X size={14} />
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}

          <ChipSection title="음식 종류" words={QUICK_CATEGORIES} onPick={searchWord} />
          <ChipSection title="인기 지역" words={QUICK_REGIONS} onPick={searchWord} icon />
        </div>
      ) : (
        /* 검색 결과 */
        <div className="px-4 py-4">
          {detected && !regionActive && (
            <RegionCard
              match={detected}
              onPick={() => {
                setRegionOnly(detected.region.label);
                saveRecent(trimmed);
                window.scrollTo({ top: 0 });
              }}
            />
          )}
          {!ready ? (
            <ul className="space-y-2" aria-hidden>
              {Array.from({ length: 5 }, (_, i) => (
                <li key={i} className="h-16 animate-pulse rounded-2xl bg-white" />
              ))}
            </ul>
          ) : result.error ? (
            <p className="rounded-2xl bg-white px-4 py-8 text-center text-sm text-gray-500">검색하지 못했어요. 잠시 후 다시 시도해 주세요.</p>
          ) : items.length === 0 && regionActive && detected ? (
            <div className="rounded-2xl bg-white px-4 py-8 text-center">
              <p className="text-sm font-medium text-gray-700">
                {detected.restQuery
                  ? `아직 ${detected.region.label}에 '${detected.restQuery}' 매장이 없어요`
                  : `아직 ${detected.region.label}에 등록된 매장이 없어요`}
              </p>
              <p className="mt-1 text-xs text-gray-400">지도에서 둘러보거나 아는 곳을 직접 등록해 주세요</p>
              <div className="mt-4 flex justify-center gap-2">
                <Link
                  href={regionMapHref(detected.region)}
                  className="flex h-10 items-center gap-1 rounded-full bg-orange-500 px-4 text-sm font-semibold text-white active:bg-orange-600"
                >
                  <MapPin size={15} /> 지도로 확인하기
                </Link>
              </div>
              <AddPlaceLink name={detected.restQuery} />
            </div>
          ) : items.length === 0 ? (
            <div className="rounded-2xl bg-white px-4 py-8 text-center">
              <p className="text-sm text-gray-500">&lsquo;{trimmed}&rsquo; 검색 결과가 없어요</p>
              <AddPlaceLink name={trimmed} />
            </div>
          ) : (
            <>
              <div className="mb-2 flex items-center justify-between pl-1">
                <p className="text-[13px] text-gray-500">
                  검색 결과 <span className="font-semibold text-gray-800">{items.length}</span>
                  {items.length >= 50 && "+"}곳
                </p>
                {mapHref && (
                  <Link
                    href={mapHref}
                    onClick={() => saveRecent(trimmed)}
                    className="flex h-9 items-center gap-1 rounded-full border border-gray-200 bg-white px-3 text-[13px] font-semibold text-gray-700 shadow-sm active:bg-gray-50"
                  >
                    <MapPin size={14} className="text-orange-500" /> 지도에서 보기
                  </Link>
                )}
              </div>
              {sort === "distance" && geo === "locating" && (
                <p className="mb-2 pl-1 text-xs text-gray-400">내 위치를 찾고 있어요…</p>
              )}
              <PlaceBarList items={sortedItems} onItemClick={() => saveRecent(trimmed)} showDistance={userPos !== null} />
              {regionActive && detected && items.length < 5 && (
                <p className="mt-3 text-center text-xs text-gray-400">
                  아직 {detected.region.label} 매장이 많지 않아요 ·{" "}
                  <Link href={regionMapHref(detected.region)} className="font-semibold text-orange-600 underline-offset-2 active:underline">
                    지도로 확인하기
                  </Link>
                </p>
              )}
              <div className="mt-4 text-center">
                <AddPlaceLink name={regionActive && detected ? detected.restQuery : trimmed} />
              </div>
            </>
          )}
        </div>
      )}
      {guideOpen && <LocationPermissionGuide onClose={() => setGuideOpen(false)} />}
    </div>
  );
}

/**
 * 지역 바로가기 카드 (검색어에 지명이 있을 때 결과 맨 위)
 *  - 단일 지명 "전주":      전주시 지역 맛집만 보기 · [지역 맛집 보기] [지도로 이동]
 *  - 복합어 "전주 비빔밥":   전주시에서 '비빔밥' 찾기 · [전주시 결과만 보기]
 */
function RegionCard({ match, onPick }: { match: RegionMatch; onPick: () => void }) {
  const { region, restQuery } = match;
  return (
    <section
      aria-label={`${region.label} 지역 바로가기`}
      className="mb-3 rounded-2xl border border-orange-200 bg-gradient-to-br from-orange-50 to-white px-4 py-3.5"
    >
      <h2 className="truncate text-[15px] font-bold text-gray-900">
        📍 {restQuery ? `${region.label}에서 '${restQuery}' 찾기` : `${region.label} 지역 맛집만 보기`}
      </h2>
      <p className="mt-0.5 truncate text-xs text-gray-500">{region.fullName} · 주소 기준 검색</p>
      <div className="mt-3 flex gap-2">
        <button
          type="button"
          onClick={onPick}
          className="h-10 flex-1 rounded-xl bg-orange-500 text-sm font-semibold text-white active:bg-orange-600"
        >
          {restQuery ? `${region.label} 결과만 보기` : "지역 맛집 보기"}
        </button>
        {!restQuery && (
          <Link
            href={regionMapHref(region)}
            className="flex h-10 flex-1 items-center justify-center gap-1 rounded-xl border border-orange-200 bg-white text-sm font-semibold text-orange-600 active:bg-orange-50"
          >
            <MapPin size={15} /> 지도로 이동
          </Link>
        )}
      </div>
    </section>
  );
}

function ChipSection({ title, words, onPick, icon }: { title: string; words: string[]; onPick: (w: string) => void; icon?: boolean }) {
  return (
    <section aria-label={title}>
      <h2 className="text-[15px] font-bold text-gray-900">{title}</h2>
      <ul className="mt-2 flex flex-wrap gap-2">
        {words.map((w) => (
          <li key={w}>
            <button
              type="button"
              onClick={() => onPick(w)}
              className="flex h-9 items-center gap-1 rounded-full border border-gray-200 bg-white px-4 text-sm text-gray-700 active:bg-gray-100"
            >
              {icon && <MapPin size={13} className="text-orange-400" />}
              {w}
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** 찾는 식당이 없을 때: 지도에서 직접 등록 (/map?add=이름) */
function AddPlaceLink({ name }: { name: string }) {
  return (
    <Link
      href={`/map?add=${encodeURIComponent(name)}`}
      className="mt-2 inline-flex h-10 items-center gap-1.5 rounded-full px-3 text-sm active:bg-gray-100"
    >
      <Plus size={16} className="text-orange-500" />
      <span className="text-gray-500">찾는 식당이 없나요?</span>
      <span className="font-semibold text-orange-600">직접 등록하기</span>
    </Link>
  );
}
