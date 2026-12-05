"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, Bookmark, Copy, ExternalLink, MapPin, PenLine, Sparkles, Star, UtensilsCrossed } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { PLACE_COLUMNS, kakaoMapUrl, naverMapUrl, pickPlace, type Place } from "@/lib/places";
import { loadKakaoMaps } from "@/lib/kakao";
import { createPinElement } from "@/lib/mapPin";
import PlaceReviews from "@/components/PlaceReviews";
import LoginRequiredDialog from "@/components/LoginRequiredDialog";

type Stats = { reviewer_count: number; avg_rating: number | null };
type Extra = { heroPhoto: string | null; fiveStarCount: number };

/**
 * 가게 상세 페이지 (/places/[id]).
 * 헤더(뒤로 · 매장명 · 북마크) → 대표 사진 → 기본 정보·평점 → 기록 남기기 → 메뉴 → 위치·길찾기 → 리뷰 목록
 */
export default function PlaceDetail({ id }: { id: string }) {
  const router = useRouter();
  const [place, setPlace] = useState<Place | null | undefined>(undefined); // undefined = 불러오는 중, null = 없음
  const [stats, setStats] = useState<Stats | null>(null);
  const [extra, setExtra] = useState<Extra>({ heroPhoto: null, fiveStarCount: 0 });
  const [myId, setMyId] = useState<string | null | undefined>(undefined);
  const [bookmarked, setBookmarked] = useState(false);
  const [bookmarkBusy, setBookmarkBusy] = useState(false);
  const [loginPrompt, setLoginPrompt] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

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
    (async () => {
      const [placeRes, statsRes, reviewRes, sessionRes] = await Promise.all([
        supabase.from("places").select(PLACE_COLUMNS).eq("id", id).maybeSingle().overrideTypes<Place, { merge: false }>(),
        supabase.from("place_stats").select("reviewer_count, avg_rating").eq("place_id", id).maybeSingle(),
        // 5.0점 배지 · 최신 리뷰 사진용 (필요한 컬럼만)
        supabase
          .from("reviews")
          .select("user_id, rating, photo_url, created_at")
          .eq("place_id", id)
          .order("created_at", { ascending: false })
          .limit(1000),
        supabase.auth.getSession(),
      ]);
      if (cancelled) return;
      if (placeRes.error) console.error("[PlaceDetail] places 조회 실패", placeRes.error);
      if (statsRes.error) console.error("[PlaceDetail] place_stats 조회 실패", statsRes.error);
      if (reviewRes.error) console.error("[PlaceDetail] reviews 조회 실패", reviewRes.error);

      setPlace(placeRes.data ? pickPlace(placeRes.data) : null);
      setStats(statsRes.data ?? { reviewer_count: 0, avg_rating: null });
      const rows = reviewRes.data ?? [];
      setExtra({
        heroPhoto: rows.find((r) => r.photo_url)?.photo_url ?? null,
        fiveStarCount: new Set(rows.filter((r) => Number(r.rating) === 5).map((r) => r.user_id)).size,
      });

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
  }, [id]);

  function goBack() {
    // 다른 화면에서 들어왔으면 뒤로, 주소로 바로 열었으면 지도로
    if (window.history.length > 1) router.back();
    else router.push("/map");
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

  const photo = place?.image_url ?? extra.heroPhoto;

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
          {/* 대표 사진 (매장 사진 → 없으면 최신 리뷰 사진) */}
          {photo && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={photo} alt={`${place.name} 대표 사진`} className="aspect-[4/3] w-full object-cover" />
          )}

          <div className="px-5 pb-8">
            {/* 기본 정보 & 평점 */}
            <section className="pt-5">
              <p className="text-sm font-medium text-orange-500">{place.category}</p>
              <h2 className="mt-0.5 text-2xl font-bold leading-snug">{place.name}</h2>
              <div className="mt-3 flex items-center gap-3 rounded-2xl bg-orange-50 px-4 py-3">
                {stats === null ? (
                  <p className="text-sm text-gray-400">불러오는 중…</p>
                ) : stats.avg_rating !== null ? (
                  <>
                    <Star size={24} className="fill-orange-500 text-orange-500" />
                    <span className="text-3xl font-bold">{Number(stats.avg_rating).toFixed(1)}</span>
                    <span className="text-sm text-gray-500">{stats.reviewer_count}명 평가</span>
                  </>
                ) : (
                  <>
                    <span className="shrink-0 rounded-full bg-white px-3 py-1 text-sm font-semibold text-orange-600">평가 중</span>
                    <span className="text-xs leading-snug text-gray-500">
                      {stats.reviewer_count}명 기록 · 3명 이상 기록하면 별점이 공개돼요
                    </span>
                  </>
                )}
              </div>
              {extra.fiveStarCount > 0 && (
                <p className="mt-2 inline-flex items-center gap-1.5 rounded-full bg-gray-900 px-3 py-1.5 text-xs font-semibold text-white">
                  <Sparkles size={14} className="text-orange-400" />
                  {extra.fiveStarCount}명이 아껴둔 5.0점을 쓴 곳
                </p>
              )}
            </section>

            {/* 액션 */}
            <Link
              href={`/write?placeId=${place.id}`}
              className="mt-5 flex h-12 items-center justify-center gap-2 rounded-xl bg-orange-500 text-base font-semibold text-white active:bg-orange-600"
            >
              <PenLine size={18} />이 곳에 기록 남기기
            </Link>

            {/* 메뉴 (아직 DB 에 메뉴 데이터가 없음) */}
            <section className="mt-8">
              <h3 className="text-base font-bold">메뉴</h3>
              <div className="mt-2 rounded-2xl bg-gray-50 px-4 py-5 text-center">
                <UtensilsCrossed size={22} className="mx-auto text-gray-300" />
                <p className="mt-2 text-sm text-gray-500">등록된 메뉴 정보가 아직 없어요</p>
                <div className="mt-3 flex justify-center gap-2">
                  <ExternalMenuLink href={naverMapUrl(place)} label="네이버에서 메뉴 보기" />
                  <ExternalMenuLink href={kakaoMapUrl(place)} label="카카오에서 보기" />
                </div>
              </div>
            </section>

            {/* 위치 & 길찾기 */}
            <LocationSection place={place} onCopy={copyAddress} />

            {/* 리뷰 목록 (지도 요약 시트와 공용) */}
            <section className="mt-8">
              <PlaceReviews placeId={place.id} limit={50} onRequireLogin={setLoginPrompt} />
            </section>
          </div>
        </>
      )}

      {toast && (
        <p
          role="status"
          className="pointer-events-none fixed inset-x-0 bottom-[calc(var(--nav-space)+0.75rem)] z-[55] mx-auto w-fit max-w-[360px] rounded-full bg-gray-900/85 px-4 py-2 text-center text-xs text-white"
        >
          {toast}
        </p>
      )}
      {loginPrompt && (
        <div className="fixed inset-0 z-[60] mx-auto max-w-[430px]">
          <LoginRequiredDialog message={loginPrompt} onClose={() => setLoginPrompt(null)} />
        </div>
      )}
    </div>
  );
}

function ExternalMenuLink({ href, label }: { href: string; label: string }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className="flex h-9 items-center gap-1 rounded-full border border-gray-200 bg-white px-3 text-xs font-medium text-gray-700 active:bg-gray-100"
    >
      {label} <ExternalLink size={12} />
    </a>
  );
}

/** 주소 + 복사 + 핀이 찍힌 미니 지도 + 외부 길찾기 */
function LocationSection({ place, onCopy }: { place: Place; onCopy: (text: string) => void }) {
  const mapRef = useRef<HTMLDivElement>(null);
  const [mapError, setMapError] = useState(false);
  const address = place.road_address ?? place.address;

  useEffect(() => {
    let cancelled = false;
    loadKakaoMaps()
      .then((kakao) => {
        if (cancelled || !mapRef.current) return;
        const position = new kakao.LatLng(place.lat, place.lng);
        // 페이지 스크롤을 방해하지 않도록 끌기·휠 확대는 끈다 (누르면 전체 지도로)
        const map = new kakao.Map(mapRef.current, {
          center: position,
          level: 3,
          draggable: false,
          scrollwheel: false,
          disableDoubleClickZoom: true,
        });
        new kakao.CustomOverlay({
          position,
          content: createPinElement("reviewed", true, place.name, () => {}),
          yAnchor: 1,
          zIndex: 10,
        }).setMap(map);
      })
      .catch(() => !cancelled && setMapError(true));
    return () => {
      cancelled = true;
    };
  }, [place.lat, place.lng, place.name]);

  return (
    <section className="mt-8">
      <h3 className="text-base font-bold">위치</h3>
      {address ? (
        <div className="mt-2 flex items-start gap-2">
          <MapPin size={16} className="mt-0.5 shrink-0 text-gray-400" />
          <div className="min-w-0 flex-1 text-sm">
            <p className="text-gray-800">{place.road_address ?? place.address}</p>
            {place.road_address && place.address && (
              <p className="mt-0.5 text-xs text-gray-400">지번 {place.address}</p>
            )}
          </div>
          <button
            type="button"
            onClick={() => onCopy(address)}
            className="flex h-9 shrink-0 items-center gap-1 rounded-full border border-gray-200 px-3 text-xs font-medium text-gray-700 active:bg-gray-100"
          >
            <Copy size={13} /> 주소 복사
          </button>
        </div>
      ) : (
        <p className="mt-2 text-sm text-gray-400">등록된 주소가 없어요.</p>
      )}

      {/* 미니 지도: 누르면 지도 화면에서 이 매장 열기 */}
      <Link href={`/map?placeId=${place.id}`} className="relative mt-3 block h-44 overflow-hidden rounded-2xl bg-gray-100" aria-label="지도에서 크게 보기">
        <div ref={mapRef} className="pointer-events-none h-full w-full" />
        {mapError && (
          <p className="absolute inset-0 flex items-center justify-center text-sm text-gray-400">지도를 불러오지 못했어요.</p>
        )}
      </Link>

      <div className="mt-2 grid grid-cols-2 gap-2">
        <a
          href={kakaoMapUrl(place)}
          target="_blank"
          rel="noopener noreferrer"
          className="flex h-11 items-center justify-center rounded-xl bg-[#FEE500] text-sm font-semibold text-black/85 active:brightness-95"
        >
          카카오맵 길찾기
        </a>
        <a
          href={naverMapUrl(place)}
          target="_blank"
          rel="noopener noreferrer"
          className="flex h-11 items-center justify-center rounded-xl bg-[#03C75A] text-sm font-semibold text-white active:brightness-95"
        >
          네이버 지도
        </a>
      </div>
    </section>
  );
}
