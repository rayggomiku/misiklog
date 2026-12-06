"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Bookmark, ChevronRight, PenLine, Star } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import type { Place } from "@/lib/places";
import { ratingTier } from "@/lib/ratingTier";
import { fetchBookmarkPlaces, fetchHomeStats, fetchRecentPlaces, type HomeStatsMap } from "@/lib/homeQueries";

type ListState =
  | { kind: "loading" }
  | { kind: "bookmarks"; places: Place[]; stats: HomeStatsMap }
  | { kind: "recent"; places: Place[]; stats: HomeStatsMap };

/**
 * 홈 ⑤ 하단 리스트.
 * 로그인 + 북마크 있음 → "찜해둔 매장, 다녀오셨나요?" (+ 기록하기)
 * 그 외 → "최근 기록이 올라온 매장"
 *
 * initialRecent: 서버가 1분 캐시로 미리 넣어 준 '최근 기록' 목록 (app/page.tsx).
 * 있으면 바로 그려 두고, 로그인 + 북마크가 있을 때만 브라우저에서 북마크 목록으로 바꾼다.
 */
export default function HomePlaceList({
  initialRecent,
}: {
  initialRecent?: { places: Place[]; stats: HomeStatsMap } | null;
}) {
  const [state, setState] = useState<ListState>(
    initialRecent ? { kind: "recent", ...initialRecent } : { kind: "loading" },
  );

  useEffect(() => {
    let cancelled = false;
    const supabase = createClient();
    (async () => {
      // 기기에 저장된 로그인 정보만 읽는다 (서버 왕복 없음)
      const { data: { session } } = await supabase.auth.getSession();

      // 북마크 조회와 (서버 캐시가 없을 때) 최근 기록 조회를 동시에
      const [bookmarks, recent] = await Promise.all([
        session
          ? fetchBookmarkPlaces(supabase, session.user.id).catch((e) => {
              console.error("[HomePlaceList] bookmarks 조회 실패", e);
              return [] as Place[];
            })
          : Promise.resolve([] as Place[]),
        initialRecent
          ? Promise.resolve(null)
          : fetchRecentPlaces(supabase).catch((e) => {
              console.error("[HomePlaceList] 최근 리뷰 조회 실패", e);
              return [] as Place[];
            }),
      ]);

      // 북마크가 없고 서버가 준 목록이 있으면 그대로 둔다
      if (bookmarks.length === 0 && !recent) return;
      const kind = bookmarks.length > 0 ? "bookmarks" : "recent";
      const places = kind === "bookmarks" ? bookmarks : (recent ?? []);
      const stats = await fetchHomeStats(supabase, places.map((p) => p.id)).catch(() => ({}) as HomeStatsMap);
      if (!cancelled) setState({ kind, places, stats });
    })();
    return () => {
      cancelled = true;
    };
  }, [initialRecent]);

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
            const s = state.stats[p.id];
            return (
              <li key={p.id} className="flex items-center gap-3 py-3">
                <Link href={`/places/${p.id}`} className="flex min-w-0 flex-1 items-center gap-3 active:opacity-70">
                  <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-orange-50 text-orange-500">
                    {bookmarks ? <Bookmark size={18} className="fill-orange-500" /> : <Star size={18} className="fill-orange-400 text-orange-400" />}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[15px] font-semibold text-gray-900">{p.name}</span>
                    <span className="mt-0.5 block truncate text-xs text-gray-400">
                      {p.category}
                      {" · "}
                      {ratingTier(s) === "official" ? (
                        <span className="font-semibold text-orange-500">★ {Number(s!.avg_rating).toFixed(1)}</span>
                      ) : ratingTier(s) === "reference" ? (
                        // 참고 별점 (1~2명): 연한 회색
                        <span className="font-medium text-gray-400" title="참고 별점">
                          ☆ {Number(s!.avg_rating).toFixed(1)}
                        </span>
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
