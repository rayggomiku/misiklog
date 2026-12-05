"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { LocateFixed, Plus, Search, Store, X } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { CATEGORIES, type Category } from "@/lib/categories";
import { createPinElement, type PinKind } from "@/lib/mapPin";
import { loadKakaoMaps, type KakaoCustomOverlay, type KakaoMap, type KakaoMaps } from "@/lib/kakao";
import { PLACE_COLUMNS, pickPlace, type Place } from "@/lib/places";
import PlaceSheet from "@/components/PlaceSheet";
import AddPlacePanel, { type NewPlaceInput } from "@/components/AddPlacePanel";
import LoginRequiredDialog from "@/components/LoginRequiredDialog";

type MapPlace = Place & { kind: PinKind };
type Filter = "전체" | Category;
type Mode = "records" | "all";
type Box = { minLat: number; maxLat: number; minLng: number; maxLng: number };

const SEOUL_CITY_HALL = { lat: 37.5666, lng: 126.9784 };
const DEFAULT_LEVEL = 4;
/** '전체 매장 보기'는 이 줌 레벨 이하(가까이 볼 때)에서만 핀을 보여준다 */
const ALL_MODE_MAX_LEVEL = 4;
/** '전체 매장 보기'에서 지도 중심에 가까운 순으로 보여줄 핀 개수 */
const NEAREST_COUNT = 50;
/** 한 번 조회할 때 가져오는 최대 행 수 */
const FETCH_CAP = 300;

/** ilike 검색어의 특수문자(%, _) 이스케이프 */
const escapeLike = (s: string) => s.replace(/[\\%_]/g, (c) => `\\${c}`);

const inBox = (p: Place, b: Box) => p.lat >= b.minLat && p.lat <= b.maxLat && p.lng >= b.minLng && p.lng <= b.maxLng;

/** 지도 중심에서 가까운 순으로 n개 (경도는 위도에 따라 거리 보정) */
function nearest(places: Place[], center: { lat: number; lng: number }, n: number) {
  const k = Math.cos((center.lat * Math.PI) / 180);
  const dist = (p: Place) => (p.lat - center.lat) ** 2 + ((p.lng - center.lng) * k) ** 2;
  return [...places].sort((a, b) => dist(a) - dist(b)).slice(0, n);
}

export default function MapView() {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<KakaoMap | null>(null);
  const kakaoRef = useRef<KakaoMaps | null>(null);
  const overlaysRef = useRef<KakaoCustomOverlay[]>([]);
  const myLocationRef = useRef<KakaoCustomOverlay | null>(null);
  const filterRef = useRef<Filter>("전체");
  const modeRef = useRef<Mode>("records");
  const bookmarksRef = useRef<Place[]>([]);
  const requestIdRef = useRef(0);
  const idleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [mapError, setMapError] = useState<string | null>(null);
  const [mode, setMode] = useState<Mode>("records");
  const [filter, setFilter] = useState<Filter>("전체");
  const [places, setPlaces] = useState<MapPlace[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [tooFar, setTooFar] = useState(false);
  const [selected, setSelected] = useState<Place | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const [query, setQuery] = useState("");
  const [results, setResults] = useState<Place[]>([]);
  /** results 가 어떤 검색어의 결과인지 (0건 안내를 정확히 띄우기 위해) */
  const [searchedQuery, setSearchedQuery] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);

  /** 내 북마크 매장 id (바텀시트 버튼 상태용, bookmarksRef 와 항상 같이 갱신) */
  const [bookmarkIds, setBookmarkIds] = useState<Set<string>>(new Set());
  const [bookmarkBusy, setBookmarkBusy] = useState(false);
  const [loginPrompt, setLoginPrompt] = useState<string | null>(null);
  /** 장소 직접 등록 모드 (null 이면 꺼짐, 문자열은 미리 채울 상호명) */
  const [addingName, setAddingName] = useState<string | null>(null);

  const showToast = useCallback((message: string) => {
    setToast(message);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setToast(null), 2500);
  }, []);

  /** 영역(box) 안의 매장 조회. 옵션으로 리뷰가 있는 매장만. */
  const queryBox = useCallback((box: Box, onlyReviewed: boolean) => {
    let q = createClient()
      .from("places")
      .select(onlyReviewed ? `${PLACE_COLUMNS}, reviews!inner()` : PLACE_COLUMNS)
      .gte("lat", box.minLat)
      .lte("lat", box.maxLat)
      .gte("lng", box.minLng)
      .lte("lng", box.maxLng)
      .limit(FETCH_CAP);
    if (filterRef.current !== "전체") q = q.eq("category", filterRef.current);
    return q.overrideTypes<Place[], { merge: false }>();
  }, []);

  /** 기본 모드: 리뷰가 있는 매장 + 내 북마크 매장 */
  const fetchRecords = useCallback(
    async (box: Box): Promise<MapPlace[]> => {
      const { data, error } = await queryBox(box, true);
      if (error) throw error;
      const byId = new Map<string, MapPlace>();
      (data ?? []).forEach((p) => byId.set(p.id, { ...pickPlace(p), kind: "reviewed" }));
      bookmarksRef.current
        .filter((p) => inBox(p, box) && (filterRef.current === "전체" || p.category === filterRef.current))
        .forEach((p) => byId.set(p.id, { ...p, kind: "bookmarked" }));
      return [...byId.values()];
    },
    [queryBox]
  );

  /**
   * 전체 모드: 지도 중심에서 가까운 매장 NEAREST_COUNT 개.
   * 영역 전체를 LIMIT 으로 자르면 DB 정렬 순서 때문에 한쪽 구석에 몰리므로,
   * 중심 주변 작은 박스부터 조회해 충분히 모이면 거리순으로 자르고, 부족하면 박스를 넓힌다.
   */
  const fetchNearestAll = useCallback(
    async (view: Box, center: { lat: number; lng: number }): Promise<MapPlace[]> => {
      const halfLat = (view.maxLat - view.minLat) / 2;
      const halfLng = (view.maxLng - view.minLng) / 2;
      let rows: Place[] = [];
      for (const f of [0.2, 0.5, 1]) {
        const box = {
          minLat: center.lat - halfLat * f,
          maxLat: center.lat + halfLat * f,
          minLng: center.lng - halfLng * f,
          maxLng: center.lng + halfLng * f,
        };
        const { data, error } = await queryBox(box, false);
        if (error) throw error;
        rows = data ?? [];
        if (rows.length >= NEAREST_COUNT) break;
      }
      return nearest(rows, center, NEAREST_COUNT).map((p) => ({ ...pickPlace(p), kind: "general" as const }));
    },
    [queryBox]
  );

  /** 현재 지도 영역 기준으로 핀 목록을 새로 고친다 */
  const refresh = useCallback(async () => {
    const map = mapRef.current;
    if (!map) return;
    const requestId = ++requestIdRef.current;

    const bounds = map.getBounds();
    const sw = bounds.getSouthWest();
    const ne = bounds.getNorthEast();
    const view: Box = { minLat: sw.getLat(), maxLat: ne.getLat(), minLng: sw.getLng(), maxLng: ne.getLng() };

    try {
      let next: MapPlace[];
      if (modeRef.current === "all") {
        if (map.getLevel() > ALL_MODE_MAX_LEVEL) {
          setPlaces([]);
          setTooFar(true);
          setLoaded(true);
          return;
        }
        const center = { lat: (view.minLat + view.maxLat) / 2, lng: (view.minLng + view.maxLng) / 2 };
        next = await fetchNearestAll(view, center);
      } else {
        next = await fetchRecords(view);
      }
      if (requestId !== requestIdRef.current) return; // 더 최신 요청이 있으면 버림
      setTooFar(false);
      setPlaces(next);
      setLoaded(true);
    } catch {
      if (requestId === requestIdRef.current) showToast("매장을 불러오지 못했어요.");
    }
  }, [fetchNearestAll, fetchRecords, showToast]);

  /** 로그인한 경우 내 북마크 매장을 한 번 불러둔다 */
  const loadBookmarks = useCallback(async () => {
    const supabase = createClient();
    const { data: { session } } = await supabase.auth.getSession();
    if (!session) {
      bookmarksRef.current = [];
      setBookmarkIds(new Set());
      return;
    }
    const { data } = await supabase
      .from("bookmarks")
      .select(`place:places(${PLACE_COLUMNS})`)
      .eq("user_id", session.user.id)
      .overrideTypes<{ place: Place | null }[], { merge: false }>();
    bookmarksRef.current = (data ?? []).flatMap((row) => (row.place ? [pickPlace(row.place)] : []));
    setBookmarkIds(new Set(bookmarksRef.current.map((p) => p.id)));
  }, []);

  /** 북마크 저장/해제 → DB 반영 후 지도 핀(별 핀)도 바로 갱신 */
  const toggleBookmark = useCallback(
    async (place: Place) => {
      const supabase = createClient();
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) {
        setLoginPrompt("가고 싶은 곳을 저장하려면 로그인해 주세요.");
        return;
      }
      const userId = session.user.id;
      const wasBookmarked = bookmarksRef.current.some((p) => p.id === place.id);
      setBookmarkBusy(true);

      const { error } = wasBookmarked
        ? await supabase.from("bookmarks").delete().eq("user_id", userId).eq("place_id", place.id)
        : await supabase.from("bookmarks").insert({ user_id: userId, place_id: place.id });
      setBookmarkBusy(false);
      // 23505: 이미 저장돼 있음 → 저장 성공으로 취급
      if (error && error.code !== "23505") {
        showToast("저장하지 못했어요. 다시 시도해 주세요.");
        return;
      }

      bookmarksRef.current = wasBookmarked
        ? bookmarksRef.current.filter((p) => p.id !== place.id)
        : [...bookmarksRef.current, pickPlace(place)];
      setBookmarkIds(new Set(bookmarksRef.current.map((p) => p.id)));
      showToast(wasBookmarked ? "가고 싶은 곳에서 뺐어요" : "가고 싶은 곳에 저장했어요");
      refresh();
    },
    [refresh, showToast]
  );

  /** 장소 직접 등록 시작 (로그인 필요) */
  const startAddPlace = useCallback(async (initialName: string) => {
    const { data: { session } } = await createClient().auth.getSession();
    setSearchOpen(false);
    if (!session) {
      setLoginPrompt("장소를 직접 등록하려면 로그인해 주세요.");
      return;
    }
    setSelected(null);
    setAddingName(initialName);
  }, []);

  /** 지도 가운데 좌표로 places 에 저장 → 그 위치로 이동해 상세 시트 열기 */
  const submitNewPlace = useCallback(
    async (input: NewPlaceInput): Promise<string | null> => {
      const map = mapRef.current;
      if (!map) return "지도가 아직 준비되지 않았어요.";
      const supabase = createClient();
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) {
        setAddingName(null);
        setLoginPrompt("장소를 직접 등록하려면 로그인해 주세요.");
        return null;
      }
      const center = map.getCenter();
      const lat = center.getLat();
      const lng = center.getLng();

      // 같은 이름의 매장이 이미 근처(약 50m)에 있으면 새로 만들지 않고 그 매장을 연다
      const { data: dup } = await supabase
        .from("places")
        .select(PLACE_COLUMNS)
        .eq("name", input.name)
        .gte("lat", lat - 0.00045)
        .lte("lat", lat + 0.00045)
        .gte("lng", lng - 0.00057)
        .lte("lng", lng + 0.00057)
        .limit(1)
        .overrideTypes<Place[], { merge: false }>();

      let place: Place;
      if (dup && dup.length > 0) {
        place = pickPlace(dup[0]);
        showToast("이미 등록된 매장이 있어 그 매장을 보여드려요");
      } else {
        const { data, error } = await supabase
          .from("places")
          .insert({
            name: input.name,
            category: input.category,
            address: input.address || null,
            lat,
            lng,
            is_user_created: true,
            created_by: session.user.id,
          })
          .select(PLACE_COLUMNS)
          .single()
          .overrideTypes<Place, { merge: false }>();
        if (error || !data) return "등록하지 못했어요. 다시 시도해 주세요.";
        place = pickPlace(data);
        showToast("새 장소를 등록했어요");
      }

      setAddingName(null);
      setSelected(place);
      const kakao = kakaoRef.current;
      if (kakao) map.setCenter(new kakao.LatLng(place.lat, place.lng));
      return null;
    },
    [showToast]
  );

  /** 내 위치로 이동 (실패하면 서울시청) */
  const locate = useCallback(
    (silent = false) => {
      const map = mapRef.current;
      const kakao = kakaoRef.current;
      if (!map || !kakao) return;

      const fallback = (message: string) => {
        map.setCenter(new kakao.LatLng(SEOUL_CITY_HALL.lat, SEOUL_CITY_HALL.lng));
        if (!silent) showToast(message);
      };
      if (!navigator.geolocation) return fallback("이 기기에서는 위치를 확인할 수 없어 서울시청을 보여드려요.");

      navigator.geolocation.getCurrentPosition(
        ({ coords }) => {
          const position = new kakao.LatLng(coords.latitude, coords.longitude);
          myLocationRef.current?.setMap(null);
          const dot = document.createElement("div");
          dot.className = "h-4 w-4 rounded-full border-[3px] border-white bg-blue-500 shadow-[0_0_0_6px_rgba(59,130,246,0.25)]";
          myLocationRef.current = new kakao.CustomOverlay({ position, content: dot, yAnchor: 0.5, zIndex: 5 });
          myLocationRef.current.setMap(map);
          map.setLevel(DEFAULT_LEVEL);
          map.setCenter(position);
        },
        () => fallback("위치 권한이 없어 서울시청을 보여드려요."),
        { enableHighAccuracy: true, timeout: 8000, maximumAge: 60_000 }
      );
    },
    [showToast]
  );

  // 1) 지도 생성
  useEffect(() => {
    let cancelled = false;
    loadKakaoMaps()
      .then(async (kakao) => {
        if (cancelled || !containerRef.current) return;
        kakaoRef.current = kakao;
        const map = new kakao.Map(containerRef.current, {
          center: new kakao.LatLng(SEOUL_CITY_HALL.lat, SEOUL_CITY_HALL.lng),
          level: DEFAULT_LEVEL,
        });
        mapRef.current = map;

        // 이동·줌이 멈춘 뒤 0.3초 후에 한 번만 조회 (연속 드래그 중 과도한 요청 방지)
        kakao.event.addListener(map, "idle", () => {
          if (idleTimerRef.current) clearTimeout(idleTimerRef.current);
          idleTimerRef.current = setTimeout(refresh, 300);
        });
        kakao.event.addListener(map, "click", () => setSelected(null));

        locate(true);
        await loadBookmarks();
        if (!cancelled) refresh();
      })
      .catch((e: Error) => !cancelled && setMapError(e.message));

    return () => {
      cancelled = true;
      if (idleTimerRef.current) clearTimeout(idleTimerRef.current);
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    };
  }, [refresh, locate, loadBookmarks]);

  // 2) 핀 그리기 (선택한 매장은 목록에 없어도 항상 표시)
  useEffect(() => {
    const map = mapRef.current;
    const kakao = kakaoRef.current;
    if (!map || !kakao) return;

    overlaysRef.current.forEach((o) => o.setMap(null));
    const list: MapPlace[] =
      selected && !places.some((p) => p.id === selected.id) ? [...places, { ...selected, kind: "general" }] : places;

    overlaysRef.current = list.map((place) => {
      const isSelected = place.id === selected?.id;
      const overlay = new kakao.CustomOverlay({
        position: new kakao.LatLng(place.lat, place.lng),
        content: createPinElement(place.kind, isSelected, place.name, () => setSelected(place)),
        yAnchor: 1,
        zIndex: isSelected ? 10 : place.kind === "general" ? 1 : 2,
        clickable: true,
      });
      overlay.setMap(map);
      return overlay;
    });
  }, [places, selected]);

  // 3) 상호명 검색: 모드·카테고리와 무관하게 항상 전체 매장에서 (입력 멈춘 뒤 0.3초)
  useEffect(() => {
    const q = query.trim();
    if (!q) return;
    const timer = setTimeout(async () => {
      const { data } = await createClient()
        .from("places")
        .select(PLACE_COLUMNS)
        .ilike("name", `%${escapeLike(q)}%`)
        .limit(20)
        .overrideTypes<Place[], { merge: false }>();
      setResults(data ?? []);
      setSearchedQuery(q);
    }, 300);
    return () => clearTimeout(timer);
  }, [query]);

  function changeFilter(next: Filter) {
    setFilter(next);
    filterRef.current = next;
    setSelected(null);
    refresh();
  }

  function changeMode(next: Mode) {
    setMode(next);
    modeRef.current = next;
    refresh();
  }

  function selectResult(place: Place) {
    const map = mapRef.current;
    const kakao = kakaoRef.current;
    setSearchOpen(false);
    setQuery(place.name);
    setSelected(place);
    if (!map || !kakao) return;
    map.setLevel(3);
    map.setCenter(new kakao.LatLng(place.lat, place.lng));
  }

  const trimmedQuery = query.trim();
  const visibleResults = trimmedQuery ? results : [];
  // 검색어가 있고 그 검색어의 결과가 도착했으면 (0건이어도) 결과 패널을 연다
  const resultsOpen = searchOpen && trimmedQuery !== "" && searchedQuery === trimmedQuery;
  const adding = addingName !== null;
  const sheetOpen = selected !== null && !adding;
  const showEmptyRecords = mode === "records" && loaded && places.length === 0 && !toast && !sheetOpen && !adding;
  const showZoomHint = mode === "all" && tooFar && !toast && !sheetOpen && !adding;

  return (
    <div className="relative h-[calc(100dvh-4rem-env(safe-area-inset-bottom))] w-full overflow-hidden">
      <div ref={containerRef} className="h-full w-full bg-gray-100" />

      {mapError && (
        <div className="absolute inset-0 flex items-center justify-center bg-gray-50 px-8 text-center text-sm text-gray-500">
          {mapError}
        </div>
      )}

      {/* 등록 모드: 상단 안내 + 지도 가운데 고정 핀 (이 핀의 끝이 등록 위치) */}
      {adding && (
        <>
          <div className="absolute inset-x-4 top-3 z-20 rounded-2xl bg-gray-900/85 px-4 py-3 text-center text-sm text-white">
            지도를 움직여 핀을 가게 위치에 맞춰 주세요
          </div>
          <div
            className="pointer-events-none absolute left-1/2 top-1/2 z-20 -translate-x-1/2 -translate-y-full"
            style={{ filter: "drop-shadow(0 3px 3px rgba(0,0,0,0.35))" }}
            aria-hidden
          >
            <svg width="40" height="53" viewBox="0 0 24 32">
              <path
                d="M12 30.5C12 30.5 2.5 20.6 2.5 12a9.5 9.5 0 0 1 19 0c0 8.6-9.5 18.5-9.5 18.5z"
                fill="#c2410c"
                stroke="#fff"
                strokeWidth="2.4"
                strokeLinejoin="round"
              />
              <path d="M12 7.5v8M8 11.5h8" stroke="#fff" strokeWidth="2.2" strokeLinecap="round" />
            </svg>
          </div>
        </>
      )}

      {/* 상단: 검색창 + 전체 매장 토글 + 카테고리 칩 */}
      <div className={`absolute inset-x-0 top-0 z-20 px-4 pt-3 ${adding ? "hidden" : ""}`}>
        <div className="relative">
          <Search size={18} className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-gray-400" />
          <input
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setSearchOpen(true);
            }}
            onFocus={() => setSearchOpen(true)}
            placeholder="가게 이름으로 검색"
            enterKeyHint="search"
            className="h-12 w-full rounded-full border border-gray-200 bg-white pl-11 pr-11 text-base shadow-md outline-none focus:border-orange-500"
          />
          {query && (
            <button
              type="button"
              aria-label="검색어 지우기"
              onClick={() => {
                setQuery("");
                setResults([]);
              }}
              className="absolute right-2 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full text-gray-400 active:bg-gray-100"
            >
              <X size={18} />
            </button>
          )}
        </div>

        {resultsOpen && (
          <ul className="mt-2 max-h-[50dvh] overflow-y-auto rounded-2xl bg-white shadow-lg">
            {visibleResults.length === 0 && (
              <li className="px-4 pb-1 pt-4 text-sm text-gray-500">&lsquo;{trimmedQuery}&rsquo; 검색 결과가 없어요</li>
            )}
            {visibleResults.map((p) => (
              <li key={p.id}>
                <button
                  type="button"
                  onClick={() => selectResult(p)}
                  className="flex w-full items-start gap-3 px-4 py-3 text-left active:bg-gray-50"
                >
                  <span className="mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full bg-orange-500" />
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-medium">{p.name}</span>
                    <span className="block truncate text-xs text-gray-400">
                      {p.category} · {p.road_address ?? p.address ?? ""}
                    </span>
                  </span>
                </button>
              </li>
            ))}
            {/* 장소 직접 등록 진입점 */}
            <li className="border-t border-gray-100">
              <button
                type="button"
                onClick={() => startAddPlace(trimmedQuery)}
                className="flex w-full items-center gap-2 px-4 py-3.5 text-left text-sm active:bg-gray-50"
              >
                <Plus size={16} className="text-orange-500" />
                <span className="text-gray-500">찾는 식당이 없나요?</span>
                <span className="font-semibold text-orange-600">직접 등록하기</span>
              </button>
            </li>
          </ul>
        )}

        {!resultsOpen && (
          <div className="-mx-4 mt-2 flex items-center gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none]">
            <button
              type="button"
              onClick={() => changeMode(mode === "all" ? "records" : "all")}
              aria-pressed={mode === "all"}
              className={`flex h-9 shrink-0 items-center gap-1 rounded-full border px-3 text-sm font-semibold shadow-sm ${
                mode === "all" ? "border-gray-900 bg-gray-900 text-white" : "border-gray-300 bg-white text-gray-800"
              }`}
            >
              <Store size={15} />
              전체 매장 보기
            </button>
            <span className="h-5 w-px shrink-0 bg-gray-300" aria-hidden />
            {(["전체", ...CATEGORIES] as Filter[]).map((c) => (
              <button
                key={c}
                type="button"
                onClick={() => changeFilter(c)}
                aria-pressed={filter === c}
                className={`h-9 shrink-0 rounded-full border px-4 text-sm shadow-sm ${
                  filter === c ? "border-orange-500 bg-orange-500 font-semibold text-white" : "border-gray-200 bg-white text-gray-700"
                }`}
              >
                {c}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* 검색 결과가 열려 있을 때 지도 터치로 닫기 */}
      {resultsOpen && (
        <button type="button" aria-label="검색 닫기" onClick={() => setSearchOpen(false)} className="absolute inset-0 z-10 cursor-default" />
      )}

      {/* 하단 안내 */}
      {showEmptyRecords ? (
        <div className="absolute bottom-4 left-4 right-20 z-10 flex items-center justify-between gap-3 rounded-2xl bg-white px-4 py-3 shadow-lg">
          <p className="text-sm text-gray-700">이 지역에 아직 기록된 매장이 없어요</p>
          <button
            type="button"
            onClick={() => changeMode("all")}
            className="h-10 shrink-0 rounded-xl bg-orange-500 px-3 text-sm font-semibold text-white active:bg-orange-600"
          >
            전체 매장 보기
          </button>
        </div>
      ) : (
        showZoomHint && (
          <div className="pointer-events-none absolute inset-x-0 bottom-5 z-10 flex justify-center px-20">
            <p className="rounded-full bg-gray-900/80 px-4 py-2 text-center text-xs text-white">지도를 확대하면 매장이 보여요</p>
          </div>
        )
      )}

      {/* 토스트: 시트·등록 패널이 열려 있으면 위쪽에, 아니면 아래쪽에 */}
      {toast && (
        <div
          className={`pointer-events-none absolute inset-x-0 z-[55] flex justify-center px-16 ${
            sheetOpen || adding ? "top-20" : "bottom-5"
          }`}
        >
          <p className="rounded-full bg-gray-900/85 px-4 py-2 text-center text-xs text-white">{toast}</p>
        </div>
      )}

      {/* 장소 등록 + 내 위치 버튼 */}
      <div className="absolute bottom-4 right-4 z-10 flex flex-col gap-2">
        <button
          type="button"
          aria-label="장소 직접 등록"
          onClick={() => startAddPlace(trimmedQuery)}
          className="flex h-12 w-12 items-center justify-center rounded-full bg-white text-orange-500 shadow-md active:bg-gray-50"
        >
          <Plus size={24} />
        </button>
        <button
          type="button"
          aria-label="내 위치"
          onClick={() => locate()}
          className="flex h-12 w-12 items-center justify-center rounded-full bg-white text-gray-700 shadow-md active:bg-gray-50"
        >
          <LocateFixed size={22} />
        </button>
      </div>

      {sheetOpen && (
        <PlaceSheet
          key={selected.id}
          place={selected}
          bookmarked={bookmarkIds.has(selected.id)}
          bookmarkBusy={bookmarkBusy}
          onToggleBookmark={() => toggleBookmark(selected)}
          onClose={() => setSelected(null)}
        />
      )}

      {adding && (
        <AddPlacePanel initialName={addingName} onCancel={() => setAddingName(null)} onSubmit={submitNewPlace} />
      )}

      {loginPrompt && <LoginRequiredDialog message={loginPrompt} onClose={() => setLoginPrompt(null)} />}
    </div>
  );
}
