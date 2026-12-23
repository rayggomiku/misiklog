"use client";

import { useEffect, useMemo, useState } from "react";
import { Check, Search } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { searchPlaces } from "@/lib/placeSearch";
import { PLACE_COLUMNS, pickPlace, type Place } from "@/lib/places";
import { dongOf, MATPLY_MAX } from "@/lib/matply";
import type { DraftPlace } from "@/lib/matplyDraft";
import type { MyRecord } from "@/components/matply/MatplyEditor";
import { RatingValue } from "@/components/matply/ui";
import { SortButton } from "@/components/rankings/RankingControls";
import { categoryLabel } from "@/lib/categories";

type Source = "record" | "bookmark" | "search";
const LABEL: Record<Source, string> = { record: "내 기록", bookmark: "가고 싶은 곳", search: "검색" };

type Sort = "recent" | "rating" | "name";
const SORTS: { key: Sort; label: string }[] = [
  { key: "recent", label: "최근순" },
  { key: "rating", label: "별점 높은 순" },
  { key: "name", label: "가나다순" },
];
const squash = (text: string) => text.toLowerCase().replace(/\s+/g, "");

/** 가게 담기: 내 기록 · 가고 싶은 곳 · 검색. 누른 순서대로 번호가 붙는다. 기록이 없으면 검색부터 */
export default function PlacePicker({ userId, records, picked, onToggle }: {
  userId: string | null;
  /** null = 불러오는 중 */
  records: Map<string, MyRecord> | null;
  picked: DraftPlace[];
  onToggle: (place: Place) => void;
}) {
  const [chosen, setChosen] = useState<Source | null>(null);
  const source: Source = chosen ?? (records && records.size > 0 ? "record" : "search");
  const [bookmarks, setBookmarks] = useState<Place[] | null>(null);
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<Sort>("recent");
  const [found, setFound] = useState<{ query: string; items: Place[]; failed: boolean } | null>(null);
  const numbers = useMemo(() => new Map(picked.map((p, i) => [p.place.id, i + 1])), [picked]);

  useEffect(() => {
    if (!userId || source !== "bookmark" || bookmarks) return;
    let cancelled = false;
    createClient()
      .from("bookmarks")
      .select(`place:places(${PLACE_COLUMNS})`)
      .eq("user_id", userId)
      .order("created_at", { ascending: false })
      .limit(500)
      .overrideTypes<{ place: Place | null }[], { merge: false }>()
      .then(({ data, error }) => {
        if (error) console.error("[matply] 북마크 조회 실패", error);
        if (!cancelled) setBookmarks((data ?? []).flatMap((r) => (r.place ? [pickPlace(r.place)] : [])));
      });
    return () => {
      cancelled = true;
    };
  }, [userId, source, bookmarks]);

  const q = query.trim();
  useEffect(() => {
    if (source !== "search" || !q) return;
    const abort = new AbortController();
    const timer = setTimeout(() => {
      searchPlaces(createClient(), q, { signal: abort.signal, areaInName: true, limit: 30 })
        .then((items) => !abort.signal.aborted && setFound({ query: q, items: items.map(pickPlace), failed: false }))
        .catch((e) => {
          if (abort.signal.aborted) return;
          console.error("[matply] 가게 검색 실패", e);
          setFound({ query: q, items: [], failed: true });
        });
    }, 300);
    return () => {
      clearTimeout(timer);
      abort.abort();
    };
  }, [source, q]);

  /** 내 기록 · 가고 싶은 곳 (받아 온 순서 = 최근순) */
  const saved = useMemo(
    () => (source === "record" ? (records ? [...records.values()].map((r) => r.place) : null) : source === "bookmark" ? bookmarks : null),
    [source, records, bookmarks],
  );
  const savedList = useMemo(() => {
    if (!saved) return null;
    const words = q.split(/\s+/).filter(Boolean).map(squash);
    const list = saved.filter((p) => {
      const text = squash([p.name, p.address, p.road_address, categoryLabel(p.category), records?.get(p.id)?.menu].filter(Boolean).join(" "));
      return words.every((w) => text.includes(w));
    });
    if (sort === "name") list.sort((a, b) => a.name.localeCompare(b.name, "ko"));
    if (sort === "rating") list.sort((a, b) => (records?.get(b.id)?.rating ?? 0) - (records?.get(a.id)?.rating ?? 0));
    return list;
  }, [saved, q, sort, records]);
  const list: Place[] | null = source !== "search" ? savedList : !q ? [] : found?.query === q ? found.items : null;
  const noMatch = source !== "search" && !!saved?.length && list?.length === 0;
  const empty =
    noMatch ? `${LABEL[source]}에는 ‘${q}’ 가게가 없어요.`
    : source === "record" ? "아직 남긴 기록이 없어요. 검색으로 담아 보세요."
    : source === "bookmark" ? "가고 싶은 곳에 저장한 가게가 없어요."
    : !q ? "가게 이름이나 동네로 찾아보세요. 아직 안 가 본 곳도 담을 수 있어요."
    : found?.failed ? "검색하지 못했어요. 다시 입력해 주세요." : "찾는 가게가 없어요.";

  return (
    <div>
      {userId && (
        <div className="flex gap-2 px-5 pt-3" role="group" aria-label="가게 찾는 곳">
          {(Object.keys(LABEL) as Source[]).map((s) => (
            <button key={s} type="button" aria-pressed={source === s} onClick={() => setChosen(s)}
              className={`h-10 rounded-full border px-4 text-sm ${source === s ? "border-gray-900 bg-gray-900 font-bold text-white" : "border-gray-200 text-gray-700"}`}>{LABEL[s]}</button>
          ))}
        </div>
      )}
      <label className="mx-5 mt-3 flex h-12 items-center gap-2 rounded-xl border border-gray-300 px-3.5 focus-within:border-orange-500">
        <Search size={18} className="shrink-0 text-gray-400" />
        <input value={query} onChange={(e) => setQuery(e.target.value)} type="search" placeholder={source === "search" ? "가게 이름, 동네" : `${LABEL[source]}에서 찾기`} aria-label="가게 검색" className="h-full min-w-0 flex-1 bg-transparent text-base outline-none" />
      </label>
      {source !== "search" && !!saved && saved.length > 1 && (
        <div className="mt-1 flex h-11 items-center border-b border-gray-100 px-5">
          <p className="min-w-0 flex-1 text-[13px] text-gray-500" aria-live="polite">{list?.length ?? 0}곳</p>
          <SortButton tone="light" sorts={SORTS} sort={sort} onSort={setSort} />
        </div>
      )}
      {list === null ? (
        <div className="space-y-2 px-5 pt-4" role="status" aria-label="불러오는 중">{[0, 1, 2, 3].map((i) => <div key={i} className="h-14 animate-pulse rounded-xl bg-gray-100" />)}</div>
      ) : list.length === 0 ? (
        <div className="px-8 py-14 text-center text-sm leading-relaxed text-gray-500">
          <p>{empty}</p>
          {noMatch && (
            <button type="button" onClick={() => setChosen("search")} className="mt-3 h-11 rounded-xl border border-gray-300 px-4 font-semibold text-gray-800 active:bg-gray-50">전체 가게에서 찾기</button>
          )}
        </div>
      ) : (
        <ul className="px-5 pt-1">
          {list.map((p) => {
            const n = numbers.get(p.id);
            const r = records?.get(p.id);
            return (
              <li key={p.id}>
                <button type="button" role="checkbox" aria-checked={!!n} disabled={!n && picked.length >= MATPLY_MAX} onClick={() => onToggle(p)}
                  className="flex min-h-16 w-full items-center gap-3 border-b border-gray-100 py-2.5 text-left disabled:opacity-40">
                  <span className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-sm font-extrabold ${n ? "bg-orange-500 text-white" : "border border-gray-300 text-transparent"}`}>{n ?? <Check size={14} />}</span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[15px] font-bold">{p.name}</span>
                    <span className="block truncate text-xs text-gray-500">
                      {[dongOf(p), categoryLabel(p.category), r && r.photos.length === 0 ? "내 사진 없음" : null].filter(Boolean).join(" · ")}
                    </span>
                  </span>
                  <span className="shrink-0 text-sm font-bold text-orange-600">{r && <RatingValue rating={r.rating} />}</span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
