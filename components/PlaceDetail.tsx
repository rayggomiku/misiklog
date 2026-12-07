"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, Bookmark, Pencil, PenLine, Sparkles } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { PLACE_COLUMNS, pickPlace, type Place } from "@/lib/places";
import {
  countRecommendations,
  fetchPlaceMenus,
  mostCommonPriceRange,
  sortMenus,
  type PlaceMenu,
} from "@/lib/placeMenus";
import PlaceReviews from "@/components/PlaceReviews";
import PlaceHomeTab from "@/components/place/PlaceHomeTab";
import PlaceMenuTab from "@/components/place/PlaceMenuTab";
import PlacePhotoTab, { type PlacePhoto } from "@/components/place/PlacePhotoTab";
import LoginRequiredDialog from "@/components/LoginRequiredDialog";
import PlaceRatingSummary from "@/components/PlaceRatingSummary";
import PlaceEditSheet from "@/components/place/PlaceEditSheet";
import { categoryLabel } from "@/lib/categories";
import { withOptionalColumns } from "@/lib/optionalColumns";
import { REVIEW_MEDIA_COLUMNS, reviewPhotosOf } from "@/lib/reviewMedia";

type Stats = { reviewer_count: number; avg_rating: number | null };
/** 요약·탭 숫자 계산용 리뷰 (필요한 컬럼만) */
type ReviewRow = {
  user_id: string;
  rating: number;
  visited_at: string;
  created_at: string;
  photo_url: string | null;
  recommended_menu?: string | null;
  recommended_menu_2?: string | null;
  photo_urls?: string[] | null;
  price_range?: string | null;
};
type Tab = "home" | "menu" | "review" | "photo";

const HEADER_HEIGHT = 56; // h-14

/**
 * 가게 상세 페이지 (/places/[id]).
 * 헤더(뒤로 · 매장명 · 북마크) → 요약(사진 · 별점 · 5.0 배지 · 기록 남기기) → 상단 고정 탭 [홈][메뉴][리뷰][사진]
 */
export default function PlaceDetail({ id }: { id: string }) {
  const router = useRouter();
  const [place, setPlace] = useState<Place | null | undefined>(undefined); // undefined = 불러오는 중, null = 없음
  const [isUserCreated, setIsUserCreated] = useState(false);
  const [stats, setStats] = useState<Stats | null>(null);
  const [rows, setRows] = useState<ReviewRow[]>([]);
  const [menus, setMenus] = useState<PlaceMenu[]>([]);
  const [myId, setMyId] = useState<string | null | undefined>(undefined);
  const [bookmarked, setBookmarked] = useState(false);
  const [bookmarkBusy, setBookmarkBusy] = useState(false);
  const [tab, setTab] = useState<Tab>("home");
  const [loginPrompt, setLoginPrompt] = useState<string | null>(null);
  const [editOpen, setEditOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const tabsRef = useRef<HTMLDivElement>(null);
  /** 내 리뷰를 삭제하면 올려서 별점 통계·리뷰 수·사진을 다시 불러온다 */
  const [reloadKey, setReloadKey] = useState(0);
  const onReviewDeleted = useCallback(() => setReloadKey((k) => k + 1), []);

  const showToast = useCallback((message: string) => {
    setToast(message);
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(null), 2200);
  }, []);
  useEffect(
    () => () => {
      if (toastTimer.current) clearTimeout(toastTimer.current);
    },
    [],
  );

  useEffect(() => {
    let cancelled = false;
    const supabase = createClient();
    const reviewQuery = (columns: string) =>
      supabase
        .from("reviews")
        .select(columns)
        .eq("place_id", id)
        .order("created_at", { ascending: false })
        .limit(1000)
        .overrideTypes<ReviewRow[], { merge: false }>();
    (async () => {
      const [placeRes, statsRes, reviewRes, menuList, sessionRes] = await Promise.all([
        supabase
          .from("places")
          .select(`${PLACE_COLUMNS}, is_user_created`)
          .eq("id", id)
          .maybeSingle()
          .overrideTypes<Place & { is_user_created: boolean | null }, { merge: false }>(),
        supabase.from("place_stats").select("reviewer_count, avg_rating").eq("place_id", id).maybeSingle(),
        // 새 SQL(menus.sql · review_multi.sql) 실행 전이면 없는 칸만 빼고 다시 조회
        withOptionalColumns(["recommended_menu", "price_range", ...REVIEW_MEDIA_COLUMNS], (enabled) =>
          reviewQuery(["user_id, rating, visited_at, created_at, photo_url", ...enabled].join(", ")),
        ),
        fetchPlaceMenus(supabase, id),
        supabase.auth.getSession(),
      ]);
      if (cancelled) return;
      if (placeRes.error) console.error("[PlaceDetail] places 조회 실패", placeRes.error);
      if (statsRes.error) console.error("[PlaceDetail] place_stats 조회 실패", statsRes.error);
      if (reviewRes.error) console.error("[PlaceDetail] reviews 조회 실패", reviewRes.error);

      setPlace(placeRes.data ? pickPlace(placeRes.data) : null);
      setIsUserCreated(!!placeRes.data?.is_user_created);
      setStats(statsRes.data ?? { reviewer_count: 0, avg_rating: null });
      setRows(reviewRes.data ?? []);
      setMenus(menuList);

      const me = sessionRes.data.session?.user.id ?? null;
      setMyId(me);
      if (me) {
        const { count } = await supabase
          .from("bookmarks")
          .select("id", { count: "exact", head: true })
          .eq("user_id", me)
          .eq("place_id", id);
        if (!cancelled) setBookmarked((count ?? 0) > 0);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [id, reloadKey]);

  // 리뷰에서 계산하는 값들
  const recommendCounts = useMemo(() => countRecommendations(rows), [rows]);
  const sortedMenus = useMemo(() => sortMenus(menus, recommendCounts), [menus, recommendCounts]);
  const priceRange = useMemo(() => mostCommonPriceRange(rows), [rows]);
  // 5.0점을 준 사람 수 — 작성자마다 이 매장 최신 리뷰 1개 기준 (예전에 5.0 이었다가 바꾼 사람은 빼기)
  const fiveStarCount = useMemo(() => {
    const latest = new Map<string, (typeof rows)[number]>();
    for (const r of rows) {
      const prev = latest.get(r.user_id);
      if (!prev || r.visited_at > prev.visited_at || (r.visited_at === prev.visited_at && r.created_at > prev.created_at))
        latest.set(r.user_id, r);
    }
    return [...latest.values()].filter((r) => Number(r.rating) === 5).length;
  }, [rows]);
  const placeImage = place?.image_url ?? null;
  const photos = useMemo<PlacePhoto[]>(() => {
    const list: PlacePhoto[] = [];
    if (placeImage) list.push({ url: placeImage, label: "매장 사진" });
    rows.forEach((r) => reviewPhotosOf(r).forEach((url) => list.push({ url, label: "리뷰 사진" })));
    return list;
  }, [placeImage, rows]);
  const heroPhoto = photos[0]?.url ?? null;

  function goBack() {
    // 다른 화면에서 들어왔으면 뒤로, 주소로 바로 열었으면 지도로
    if (window.history.length > 1) router.back();
    else router.push("/map");
  }

  /** 탭 전환: 내용이 바뀌므로 탭 바로 아래부터 보이게 스크롤 */
  function selectTab(next: Tab) {
    setTab(next);
    const el = tabsRef.current;
    if (!el) return;
    const top = el.getBoundingClientRect().top + window.scrollY - HEADER_HEIGHT;
    if (window.scrollY > top) window.scrollTo({ top });
  }

  async function toggleBookmark() {
    if (myId === undefined || bookmarkBusy) return;
    if (myId === null) return setLoginPrompt("가고 싶은 곳을 저장하려면 로그인해 주세요.");
    const next = !bookmarked;
    setBookmarked(next);
    setBookmarkBusy(true);
    const supabase = createClient();
    const { error } = next
      ? await supabase.from("bookmarks").insert({ user_id: myId, place_id: id })
      : await supabase.from("bookmarks").delete().eq("user_id", myId).eq("place_id", id);
    setBookmarkBusy(false);
    // 23505: 이미 저장돼 있음 → 저장 성공으로 취급
    if (error && error.code !== "23505") {
      console.error("[PlaceDetail] 북마크 변경 실패", error);
      setBookmarked(!next);
      return showToast("저장하지 못했어요. 다시 시도해 주세요.");
    }
    showToast(next ? "가고 싶은 곳에 저장했어요" : "가고 싶은 곳에서 뺐어요");
  }

  async function copyAddress(text: string) {
    try {
      await navigator.clipboard.writeText(text);
      showToast("주소를 복사했어요");
    } catch {
      showToast("복사하지 못했어요. 주소를 길게 눌러 복사해 주세요.");
    }
  }

  const tabs: { key: Tab; label: string; count?: number }[] = [
    { key: "home", label: "홈" },
    { key: "menu", label: "메뉴", count: menus.length },
    { key: "review", label: "리뷰", count: rows.length },
    { key: "photo", label: "사진", count: photos.length },
  ];

  return (
    <div className="min-h-full bg-white">
      {/* 상단 고정 헤더 */}
      <header className="sticky top-0 z-30 flex h-14 items-center gap-1 border-b border-gray-100 bg-white/90 px-2 backdrop-blur-md">
        <button
          type="button"
          onClick={goBack}
          aria-label="뒤로가기"
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-gray-700 active:bg-gray-100"
        >
          <ArrowLeft size={22} />
        </button>
        <h1 className="min-w-0 flex-1 truncate text-center text-base font-bold">{place?.name ?? ""}</h1>
        <button
          type="button"
          onClick={toggleBookmark}
          disabled={!place || bookmarkBusy}
          aria-pressed={bookmarked}
          aria-label={bookmarked ? "가고 싶은 곳에서 빼기" : "가고 싶은 곳에 저장"}
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full active:bg-gray-100 disabled:opacity-50"
        >
          <Bookmark size={22} className={bookmarked ? "fill-orange-500 text-orange-500" : "text-gray-500"} />
        </button>
      </header>

      {place === undefined ? (
        <div className="space-y-3 p-5" aria-hidden>
          <div className="h-48 animate-pulse rounded-2xl bg-gray-100" />
          <div className="h-6 w-2/3 animate-pulse rounded bg-gray-100" />
          <div className="h-16 animate-pulse rounded-2xl bg-gray-100" />
        </div>
      ) : place === null ? (
        <div className="flex flex-col items-center px-6 pt-24 text-center">
          <p className="text-base font-semibold">매장을 찾을 수 없어요</p>
          <p className="mt-1 text-sm text-gray-500">삭제되었거나 잘못된 주소예요.</p>
          <Link href="/map" className="mt-6 flex h-12 w-full max-w-[280px] items-center justify-center rounded-xl bg-orange-500 font-semibold text-white">
            지도로 가기
          </Link>
        </div>
      ) : (
        <>
          {/* 요약: 대표 사진 (매장 사진 → 없으면 최신 리뷰 사진) */}
          {heroPhoto && (
            <button type="button" onClick={() => selectTab("photo")} className="block w-full" aria-label="사진 모아보기">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={heroPhoto} alt={`${place.name} 대표 사진`} className="aspect-[16/10] w-full object-cover" />
            </button>
          )}

          <section className="px-5 pb-5 pt-5">
            <div className="flex items-center justify-between gap-2">
              <p className="text-sm font-medium text-orange-500">{categoryLabel(place.category)}</p>
              {/* 오분류·오타 바로잡기 (로그인 유저 누구나) */}
              <button
                type="button"
                disabled={myId === undefined}
                onClick={() =>
                  myId === null ? setLoginPrompt("가게 정보를 고치려면 로그인해 주세요.") : setEditOpen(true)
                }
                className="-mr-2 flex h-9 shrink-0 items-center gap-1 rounded-full px-2.5 text-xs font-medium text-gray-500 active:bg-gray-100 disabled:opacity-50"
              >
                <Pencil size={13} /> 정보 수정
              </button>
            </div>
            <h2 className="mt-0.5 text-2xl font-bold leading-snug">{place.name}</h2>
            <div className="mt-3">
              <PlaceRatingSummary stats={stats} large />
            </div>
            {fiveStarCount > 0 && (
              <p className="mt-2 inline-flex items-center gap-1.5 rounded-full bg-gray-900 px-3 py-1.5 text-xs font-semibold text-white">
                <Sparkles size={14} className="text-orange-400" />
                {fiveStarCount}명이 아껴둔 5.0점을 쓴 곳
              </p>
            )}
            <Link
              href={`/write?placeId=${place.id}`}
              className="mt-4 flex h-12 items-center justify-center gap-2 rounded-xl bg-orange-500 text-base font-semibold text-white active:bg-orange-600"
            >
              <PenLine size={18} />이 곳에 기록 남기기
            </Link>
          </section>

          {/* 상단 고정 밑줄 탭 */}
          <div
            ref={tabsRef}
            role="tablist"
            aria-label="가게 정보"
            className="sticky top-14 z-20 flex border-b border-gray-200 bg-white"
          >
            {tabs.map((t) => {
              const active = tab === t.key;
              return (
                <button
                  key={t.key}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => selectTab(t.key)}
                  className={`relative h-12 flex-1 text-[15px] transition-colors ${
                    active ? "font-bold text-gray-900" : "font-medium text-gray-400"
                  }`}
                >
                  {t.label}
                  {t.count !== undefined && t.count > 0 && <span className="ml-0.5 text-xs">{t.count}</span>}
                  {active && <span className="absolute inset-x-3 bottom-0 h-0.5 rounded-full bg-gray-900" aria-hidden />}
                </button>
              );
            })}
          </div>

          <div role="tabpanel">
            {tab === "home" && (
              <PlaceHomeTab
                place={place}
                isUserCreated={isUserCreated}
                priceRange={priceRange}
                menus={sortedMenus}
                recommendCounts={recommendCounts}
                reviewCount={rows.length}
                onCopy={copyAddress}
                onTab={selectTab}
                onRequireLogin={setLoginPrompt}
                onReviewDeleted={onReviewDeleted}
              />
            )}
            {tab === "menu" && (
              <PlaceMenuTab
                place={place}
                menus={sortedMenus}
                recommendCounts={recommendCounts}
                myId={myId}
                onChange={setMenus}
                onRequireLogin={setLoginPrompt}
                onToast={showToast}
              />
            )}
            {tab === "review" && (
              <div className="px-5 pb-8 pt-5">
                <PlaceReviews
                  placeId={place.id}
                  limit={50}
                  sortable
                  onRequireLogin={setLoginPrompt}
                  onReviewDeleted={onReviewDeleted}
                />
              </div>
            )}
            {tab === "photo" && <PlacePhotoTab photos={photos} />}
          </div>
        </>
      )}

      {toast && (
        <p
          role="status"
          className="pointer-events-none fixed inset-x-0 bottom-[calc(var(--nav-space)+0.75rem)] z-[75] mx-auto w-fit max-w-[360px] rounded-full bg-gray-900/85 px-4 py-2 text-center text-xs text-white"
        >
          {toast}
        </p>
      )}
      {editOpen && place && (
        <PlaceEditSheet
          place={place}
          onClose={() => setEditOpen(false)}
          onSaved={(info) => {
            // 새로고침 없이 카테고리 · 상호명 · 주소 즉시 반영
            setPlace((p) => (p ? { ...p, ...info } : p));
            setEditOpen(false);
            showToast("가게 정보가 수정되었어요");
          }}
        />
      )}
      {loginPrompt && (
        <div className="fixed inset-0 z-[60] mx-auto max-w-[430px]">
          <LoginRequiredDialog message={loginPrompt} onClose={() => setLoginPrompt(null)} />
        </div>
      )}
    </div>
  );
}
