"use client";

import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, Clock, MapPin, Plus, Search, X } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import type { Category } from "@/lib/categories";
import { resultsCenter, searchPlaces, type PlaceBarItem } from "@/lib/placeSearch";
import PlaceBarList from "@/components/PlaceBarList";

const QUICK_CATEGORIES: Category[] = ["한식", "일식", "중식", "양식", "카페", "분식"];
const QUICK_REGIONS = ["성수", "을지로", "연남", "강남", "해운대", "제주"];
const FILTERS: (Category | null)[] = [null, ...QUICK_CATEGORIES];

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

  const recentRaw = useSyncExternalStore(subscribeRecent, readRecentRaw, () => "[]");
  const recent = useMemo(() => parseRecent(recentRaw), [recentRaw]);

  const trimmed = query.trim();
  const searchKey = `${trimmed}|${category ?? ""}`;

  // 입력이 멈춘 뒤 0.3초 후 검색, 새 입력이 오면 이전 요청은 끊는다
  useEffect(() => {
    if (!trimmed) return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const items = await searchPlaces(createClient(), trimmed, { category, signal: controller.signal });
        if (!controller.signal.aborted) setResult({ key: searchKey, items, error: false });
      } catch {
        if (!controller.signal.aborted) setResult({ key: searchKey, items: [], error: true });
      }
    }, 300);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [trimmed, category, searchKey]);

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
  const items = ready ? result.items : [];
  const center = resultsCenter(items);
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

        {/* 결과 좁히기: 카테고리 필터 칩 */}
        {trimmed && (
          <div className="flex gap-2 overflow-x-auto px-4 pb-3 [scrollbar-width:none]" role="radiogroup" aria-label="카테고리 필터">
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
          {!ready ? (
            <ul className="space-y-2" aria-hidden>
              {Array.from({ length: 5 }, (_, i) => (
                <li key={i} className="h-16 animate-pulse rounded-2xl bg-white" />
              ))}
            </ul>
          ) : result.error ? (
            <p className="rounded-2xl bg-white px-4 py-8 text-center text-sm text-gray-500">검색하지 못했어요. 잠시 후 다시 시도해 주세요.</p>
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
              <PlaceBarList items={items} onItemClick={() => saveRecent(trimmed)} />
              <div className="mt-4 text-center">
                <AddPlaceLink name={trimmed} />
              </div>
            </>
          )}
        </div>
      )}
    </div>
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
