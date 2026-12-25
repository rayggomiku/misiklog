"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { fetchFollowCounts } from "@/lib/social";
import { withOptionalColumns } from "@/lib/optionalColumns";
import HallOfFame from "@/components/mypage/HallOfFame";
import type { PlaceLocation } from "@/lib/regions";
import ConquestMap from "@/components/mypage/ConquestMap";
import type { MyReview } from "@/components/mypage/MyReviewList";
import FollowSheet, { type FollowTab } from "@/components/mypage/FollowSheet";
import RecordsTab, { type RecordsSub } from "@/components/mypage/RecordsTab";
import TasteTab from "@/components/mypage/TasteTab";
import TasteLock from "@/components/mypage/TasteLock";
import BadgeTab from "@/components/mypage/BadgeTab";
import { REVIEW_MEDIA_COLUMNS } from "@/lib/reviewMedia";
import { BADGES_ENABLED } from "@/lib/badges";

const TABS = [
  { key: "home", label: "홈" },
  { key: "records", label: "나의 기록" },
  { key: "taste", label: "입맛 분석" },
  { key: "badges", label: "뱃지" },
] as const;
export type TabKey = (typeof TABS)[number]["key"];
/** 화면에 보이는 탭 — 뱃지 숨김 중이면 [뱃지] 탭 제외 (lib/badges.ts BADGES_ENABLED) */
const VISIBLE_TABS = TABS.filter((t) => BADGES_ENABLED || t.key !== "badges");

/** 새 SQL(hall_of_fame.sql · menus.sql) 실행 전 DB 에는 없을 수 있는 칸 */
const OPTIONAL_REVIEW_COLUMNS = [
  "hall_of_fame_note",
  "hall_of_fame_photo_url",
  "recommended_menu",
  "price_range",
  ...REVIEW_MEDIA_COLUMNS,
];
const BASE_REVIEW_COLUMNS =
  "id, place_id, rating, comment, photo_url, visited_at, visited_precision, visit_count, created_at, place:places(id, name, category, address, road_address, lat, lng, image_url)";

/**
 * 마이페이지 활동 영역: 팔로워·팔로잉 / 핵심 지표 / [홈]·[나의 기록]·[입맛 분석]·[뱃지] 탭.
 * 내 리뷰 목록 하나를 기준으로 모든 수치를 계산하므로, 수정·삭제하면 통계·지도·뱃지가 바로 바뀐다.
 */
export default function MyActivity({
  userId,
  equipped,
  onEquip,
  tabRequest,
}: {
  /** 바깥에서 탭 열기 요청 (예: 프로필 옆 대표 뱃지 → [뱃지] 탭). n 이 바뀔 때마다 한 번 */
  tabRequest?: { tab: TabKey; n: number };
  userId: string;
  equipped: string | null;
  onEquip: (value: string | null) => Promise<string | null>;
}) {
  const [reviews, setReviews] = useState<MyReview[] | null>(null);
  const [bookmarkCount, setBookmarkCount] = useState<number | null>(null);
  const [follow, setFollow] = useState<{ followers: number; following: number } | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [sheet, setSheet] = useState<FollowTab | null>(null);
  const [tab, setTab] = useState<TabKey>("home");
  /** [나의 기록] 의 서브 탭 (리뷰/북마크/사진) — 지표를 누르면 여기서 맞춘다 */
  const [recordsSub, setRecordsSub] = useState<RecordsSub>("reviews");
  /** '내 기록 전체보기' 창 (내 평가 · 방문식당 지표 또는 [기록 모두 보기]) */
  const [allOpen, setAllOpen] = useState(false);
  const tabsRef = useRef<HTMLDivElement>(null);

  /** 지표 클릭: [나의 기록] 탭 + 서브 탭 전환, 탭 영역이 보이도록 스크롤 */
  function openRecords(sub: RecordsSub) {
    setTab("records");
    setRecordsSub(sub);
    requestAnimationFrame(() => tabsRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }));
  }
  const [reloadKey, setReloadKey] = useState(0);

  // 탭 열기 요청: 요청 번호가 바뀌면 렌더 중에 탭을 맞춘다 (React 권장 '이전 값과 비교' 방식)
  const [seenRequest, setSeenRequest] = useState(tabRequest?.n ?? 0);
  if (tabRequest && tabRequest.n !== seenRequest) {
    setSeenRequest(tabRequest.n);
    setTab(tabRequest.tab);
  }
  // 요청으로 탭이 바뀌면 탭 영역이 보이도록 스크롤
  useEffect(() => {
    if (seenRequest === 0) return;
    requestAnimationFrame(() => tabsRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }));
  }, [seenRequest]);

  // ?tab=records · ?tab=taste 처럼 들어오면 그 탭을 바로 연다 (홈 퀵 메뉴, 빠른 별점 완료 → 입맛 분석).
  // 파라미터가 없으면 그대로(기본 [홈]). 화면이 캐시돼 있다가 다시 보일 때도 effect 가 다시 돌아 주소를 읽는다.
  useEffect(() => {
    const wanted = new URLSearchParams(window.location.search).get("tab");
    const match = VISIBLE_TABS.find((t) => t.key === wanted);
    if (!match) return;
    window.history.replaceState(null, "", "/mypage");
    // 주소(외부 상태)를 읽어 한 번 맞추는 것이라 effect 에서 연다
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setTab(match.key);
  }, []);

  useEffect(() => {
    let cancelled = false;
    const supabase = createClient();
    Promise.all([
      // 새 SQL 실행 전이면 없는 칸만 빼고 다시 조회 (마이페이지가 깨지지 않도록)
      withOptionalColumns(OPTIONAL_REVIEW_COLUMNS, (enabled) =>
        supabase
          .from("reviews")
          .select([BASE_REVIEW_COLUMNS, ...enabled].join(", "))
          .eq("user_id", userId)
          .order("visited_at", { ascending: false })
          .order("created_at", { ascending: false })
          .limit(1000)
          .overrideTypes<MyReview[], { merge: false }>(),
      ),
      supabase.from("bookmarks").select("id", { count: "exact", head: true }).eq("user_id", userId),
      fetchFollowCounts(supabase, userId).catch((e) => {
        console.error("[MyActivity] 팔로우 수 조회 실패", e);
        return null;
      }),
    ]).then(([reviewsRes, bookmarksRes, followCounts]) => {
      if (cancelled) return;
      if (reviewsRes.error) console.error("[MyActivity] reviews 조회 실패", reviewsRes.error);
      if (bookmarksRes.error) console.error("[MyActivity] bookmarks 조회 실패", bookmarksRes.error);
      setLoadError(Boolean(reviewsRes.error || bookmarksRes.error || !followCounts));
      setReviews(reviewsRes.data ?? []);
      setBookmarkCount(bookmarksRes.count ?? 0);
      setFollow(followCounts ?? { followers: 0, following: 0 });
    });
    return () => {
      cancelled = true;
    };
  }, [userId, reloadKey]);

  const placeCount = useMemo(() => new Set(reviews?.map((r) => r.place_id)).size, [reviews]);
  const visits = useMemo<PlaceLocation[]>(
    // 정복 지도는 서로 다른 식당 수 기준 — 같은 식당 재방문은 1곳으로
    () => [...new Map((reviews ?? []).flatMap((r) => (r.place ? [[r.place_id, r.place] as const] : []))).values()],
    [reviews],
  );

  const onUpdated = useCallback((updated: MyReview) => {
    setReviews((list) => list?.map((r) => (r.id === updated.id ? updated : r)) ?? null);
  }, []);
  const onDeleted = useCallback((id: string) => {
    setReviews((list) => list?.filter((r) => r.id !== id) ?? null);
  }, []);

  if (reviews === null) return <p className="mt-6 text-sm text-gray-400">내 기록을 불러오는 중…</p>;

  return (
    <div className="mt-3 flex flex-col">
      {/* 팔로워 · 팔로잉 (누르면 목록 · 친구 찾기) */}
      <div className="-ml-2 flex items-center text-sm text-gray-600">
        <button type="button" onClick={() => setSheet("followers")} className="h-10 rounded-lg px-2 active:bg-gray-100">
          팔로워 <b className="text-gray-900">{follow?.followers ?? 0}</b>
        </button>
        <span className="text-gray-300">·</span>
        <button type="button" onClick={() => setSheet("following")} className="h-10 rounded-lg px-2 active:bg-gray-100">
          팔로잉 <b className="text-gray-900">{follow?.following ?? 0}</b>
        </button>
        <button
          type="button"
          onClick={() => setSheet("search")}
          className="ml-auto h-9 rounded-full border border-orange-200 px-3 text-xs font-semibold text-orange-600 active:bg-orange-50"
        >
          친구 찾기
        </button>
      </div>

      {/* 핵심 지표: 내 평가 · 방문식당 → 내 모든 평가 창, 북마크 → [나의 기록] > [북마크] */}
      <ul className="mt-3 flex items-center rounded-2xl bg-stone-100/80 py-1.5 text-center">
        {(
          [
            { label: "내 평가", value: reviews.length, sub: "reviews" },
            { label: "방문식당", value: placeCount, sub: "reviews" },
            { label: "북마크", value: bookmarkCount ?? 0, sub: "bookmarks" },
          ] as const
        ).map((m, i) => (
          <li key={m.label} className={`flex-1 px-1.5 ${i > 0 ? "border-l border-stone-300/70" : ""}`}>
            <button
              type="button"
              onClick={() => {
                openRecords(m.sub);
                if (m.sub === "reviews") setAllOpen(true);
              }}
              className="w-full rounded-xl py-2 active:bg-stone-200/70"
            >
              <p className="text-lg font-bold tabular-nums text-gray-900">{m.value}</p>
              <p className="mt-0.5 text-xs text-gray-500">{m.label}</p>
            </button>
          </li>
        ))}
      </ul>

      {loadError && (
        <div className="mt-3 flex items-center justify-between gap-2 rounded-xl bg-red-50 px-4 py-3">
          <p className="text-sm text-red-600">일부 정보를 불러오지 못했어요.</p>
          <button
            type="button"
            onClick={() => setReloadKey((k) => k + 1)}
            className="h-9 shrink-0 rounded-lg bg-white px-3 text-sm font-medium text-red-600 active:bg-red-100"
          >
            다시 시도
          </button>
        </div>
      )}

      {/* 밑줄 탭 */}
      <div
        ref={tabsRef}
        role="tablist"
        aria-label="마이페이지 메뉴"
        className="sticky top-0 z-10 -mx-5 mt-5 flex border-b border-gray-200 bg-white px-5"
      >
        {VISIBLE_TABS.map((t) => (
          <button
            key={t.key}
            type="button"
            role="tab"
            aria-selected={tab === t.key}
            onClick={() => setTab(t.key)}
            className={`relative h-12 flex-1 text-sm transition-colors ${
              tab === t.key ? "font-bold text-gray-900" : "text-gray-400"
            }`}
          >
            {t.label}
            {tab === t.key && <span className="absolute inset-x-2 -bottom-px h-0.5 rounded-full bg-gray-900" />}
          </button>
        ))}
      </div>

      <div className="mt-4" role="tabpanel">
        {tab === "home" && (
          // 홈 탭 전체를 하나의 대리석 배경으로: 탭 바로 아래(-mt-4)부터 화면 좌우 끝(-mx-5),
          // 아래로는 section p-5 · 하단 탭바 자리(--nav-space)까지 덮어 흰 바탕이 드러나지 않게 한다
          <div className="bg-marble -mx-5 -mt-4 mb-[calc(-1.25rem-var(--nav-space))] flex min-h-[calc(100dvh-3rem)] flex-col pb-[calc(1.25rem+var(--nav-space))]">
            {/* 명예의 전당: 5.0점 인생 맛집 5칸 */}
            <HallOfFame userId={userId} reviews={reviews} onUpdated={onUpdated} />
            <hr className="mx-6 border-stone-300/50" />
            <ConquestMap visits={visits} />
          </div>
        )}
        {tab === "records" && (
          <RecordsTab
            userId={userId}
            reviews={reviews}
            bookmarkCount={bookmarkCount ?? 0}
            sub={recordsSub}
            onSubChange={setRecordsSub}
            onDeleted={onDeleted}
            allOpen={allOpen}
            onAllOpenChange={setAllOpen}
          />
        )}
        {tab === "taste" && (
          // 리뷰 10개 미만이면 흐린 미리보기 + 잠금 안내
          <TasteLock reviewCount={reviews.length}>
            <TasteTab userId={userId} reviews={reviews} />
          </TasteLock>
        )}
        {BADGES_ENABLED && tab === "badges" && <BadgeTab userId={userId} reviews={reviews} equipped={equipped} onEquip={onEquip} />}
      </div>

      {sheet && (
        <FollowSheet
          myId={userId}
          initialTab={sheet}
          onClose={() => setSheet(null)}
          onFollowingChange={(delta) =>
            setFollow((f) => (f ? { ...f, following: Math.max(0, f.following + delta) } : f))
          }
        />
      )}
    </div>
  );
}
