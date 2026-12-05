"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Bookmark, ChevronRight, PenLine, Star } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { PLACE_COLUMNS, pickPlace, type Place } from "@/lib/places";

const LIMIT = 4;

type Stats = { avg_rating: number | null; reviewer_count: number };
type ListState =
  | { kind: "loading" }
  | { kind: "bookmarks"; places: Place[]; stats: Map<string, Stats> }
  | { kind: "recent"; places: Place[]; stats: Map<string, Stats> };

/**
 * 홈 ⑤ 하단 리스트.
 * 로그인 + 북마크 있음 → "찜해둔 매장, 다녀오셨나요?" (+ 기록하기)
 * 그 외 → "최근 기록이 올라온 매장"
 */
export default function HomePlaceList() {
  const [state, setState] = useState<ListState>({ kind: "loading" });

  useEffect(() => {
    let cancelled = false;
    const supabase = createClient();
    (async () => {
      const { data: { session } } = await supabase.auth.getSession();
      let kind: "bookmarks" | "recent" = "recent";
      let places: Place[] = [];

      if (session) {
        const { data, error } = await supabase
          .from("bookmarks")
          .select(`place:places(${PLACE_COLUMNS})`)
          .eq("user_id", session.user.id)
          .order("created_at", { ascending: false })
          .limit(LIMIT)
          .overrideTypes<{ place: Place | null }[], { merge: false }>();
        if (error) console.error("[HomePlaceList] bookmarks 조회 실패", error);
        places = (data ?? []).flatMap((r) => (r.place ? [pickPlace(r.place)] : []));
        if (places.length > 0) kind = "bookmarks";
      }

      if (kind === "recent") {
        // 최근 리뷰를 넉넉히 받아 매장 기준으로 중복을 빼고 앞에서 LIMIT 개
        const { data, error } = await supabase
          .from("reviews")
          .select(`place_id, place:places(${PLACE_COLUMNS})`)
          .order("created_at", { ascending: false })
          .limit(30)
          .overrideTypes<{ place_id: string; place: Place | null }[], { merge: false }>();
        if (error) console.error("[HomePlaceList] 최근 리뷰 조회 실패", error);
        const seen = new Map<string, Place>();
        (data ?? []).forEach((r) => r.place && !seen.has(r.place.id) && seen.set(r.place.id, pickPlace(r.place)));
        places = [...seen.values()].slice(0, LIMIT);
      }

      const stats = new Map<string, Stats>();
      if (places.length > 0) {
        const { data } = await supabase
          .from("place_stats")
          .select("place_id, reviewer_count, avg_rating")
          .in("place_id", places.map((p) => p.id));
        (data ?? []).forEach((s) => stats.set(s.place_id, { avg_rating: s.avg_rating, reviewer_count: s.reviewer_count }));
      }
      if (!cancelled) setState({ kind, places, stats });
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const bookmarks = state.kind === "bookmarks";
  return (
    <section className="px-5 pt-8" aria-label={bookmarks ? "찜해둔 매장" : "최근 기록이 올라온 매장"}>
      <div className="flex items-center justify-between">
        <h2 className="text-[17px] font-bold text-gray-900">
          {state.kind === "loading" ? " " : bookmarks ? "찜해둔 매장, 다녀오셨나요?" : "최근 기록이 올라온 매장"}
        </h2>
        <Link href="/map" className="flex h-9 items-center gap-0.5 pl-2 text-[13px] text-gray-400 active:text-gray-600">
          지도에서 보기 <ChevronRight size={14} />
        </Link>
      </div>

      {state.kind === "loading" ? (
        <ul className="mt-2 space-y-2" aria-hidden>
          {Array.from({ length: 3 }, (_, i) => (
            <li key={i} className="h-[68px] animate-pulse rounded-2xl bg-gray-50" />
          ))}
        </ul>
      ) : state.places.length === 0 ? (
        <p className="mt-3 rounded-2xl bg-gray-50 px-4 py-6 text-center text-sm text-gray-400">아직 올라온 기록이 없어요.</p>
      ) : (
        <ul className="mt-1 divide-y divide-gray-100">
          {state.places.map((p) => {
            const s = state.stats.get(p.id);
            return (
              <li key={p.id} className="flex items-center gap-3 py-3">
                <Link href={`/map?placeId=${p.id}`} className="flex min-w-0 flex-1 items-center gap-3 active:opacity-70">
                  <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-orange-50 text-orange-500">
                    {bookmarks ? <Bookmark size={18} className="fill-orange-500" /> : <Star size={18} className="fill-orange-400 text-orange-400" />}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[15px] font-semibold text-gray-900">{p.name}</span>
                    <span className="mt-0.5 block truncate text-xs text-gray-400">
                      {p.category}
                      {" · "}
                      {s?.avg_rating != null ? (
                        <span className="font-semibold text-orange-500">★ {Number(s.avg_rating).toFixed(1)}</span>
                      ) : (
                        "평가 중"
                      )}
                      {(p.road_address ?? p.address) && ` · ${shortAddress(p.road_address ?? p.address)}`}
                    </span>
                  </span>
                </Link>
                {bookmarks && (
                  <Link
                    href={`/write?placeId=${p.id}`}
                    className="flex h-9 shrink-0 items-center gap-1 rounded-full bg-gray-800 px-3 text-xs font-semibold text-white active:bg-gray-900"
                  >
                    <PenLine size={13} /> 기록하기
                  </Link>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

/** "서울특별시 성동구 연무장7길 11" → "성동구 연무장7길" */
function shortAddress(address: string | null) {
  if (!address) return "";
  return address.split(/\s+/).slice(1, 3).join(" ");
}
