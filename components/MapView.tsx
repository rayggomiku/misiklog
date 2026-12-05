"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { LocateFixed, Search, Store, X } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { CATEGORIES, type Category } from "@/lib/categories";
import { createPinElement, type PinKind } from "@/lib/mapPin";
import { loadKakaoMaps, type KakaoCustomOverlay, type KakaoMap, type KakaoMaps } from "@/lib/kakao";

type Place = {
  id: string;
  name: string;
  category: string;
  road_address: string | null;
  address: string | null;
  lat: number;
  lng: number;
};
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
const PLACE_COLUMNS = "id, name, category, road_address, address, lat, lng";

/** ilike 검색어의 특수문자(%, _) 이스케이프 */
const escapeLike = (s: string) => s.replace(/[\\%_]/g, (c) => `\\${c}`);

const pickPlace = (row: Place): Place => ({
  id: row.id,
  name: row.name,
  category: row.category,
  road_address: row.road_address,
  address: row.address,
  lat: row.lat,
  lng: row.lng,
});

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
  const [searchOpen, setSearchOpen] = useState(false);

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
      return;
    }
    const { data } = await supabase
      .from("bookmarks")
      .select(`place:places(${PLACE_COLUMNS})`)
      .eq("user_id", session.user.id)
      .overrideTypes<{ place: Place | null }[], { merge: false }>();
    bookmarksRef.current = (data ?? []).flatMap((row) => (row.place ? [pickPlace(row.place)] : []));
  }, []);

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

  const visibleResults = query.trim() ? results : [];
  const resultsOpen = searchOpen && visibleResults.length > 0;
  const showEmptyRecords = mode === "records" && loaded && places.length === 0 && !toast;
  const showZoomHint = mode === "all" && tooFar && !toast;

  return (
    <div className="relative h-[calc(100dvh-4rem-env(safe-area-inset-bottom))] w-full overflow-hidden">
      <div ref={containerRef} className="h-full w-full bg-gray-100" />

      {mapError && (
        <div className="absolute inset-0 flex items-center justify-center bg-gray-50 px-8 text-center text-sm text-gray-500">
          {mapError}
        </div>
      )}

      {/* 상단: 검색창 + 전체 매장 토글 + 카테고리 칩 */}
      <div className="absolute inset-x-0 top-0 z-20 px-4 pt-3">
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
        (toast || showZoomHint) && (
          <div className="pointer-events-none absolute inset-x-0 bottom-5 z-10 flex justify-center px-20">
            <p className="rounded-full bg-gray-900/80 px-4 py-2 text-center text-xs text-white">
              {toast ?? "지도를 확대하면 매장이 보여요"}
            </p>
          </div>
        )
      )}

      {/* 내 위치 버튼 */}
      <button
        type="button"
        aria-label="내 위치"
        onClick={() => locate()}
        className="absolute bottom-4 right-4 z-10 flex h-12 w-12 items-center justify-center rounded-full bg-white text-gray-700 shadow-md active:bg-gray-50"
      >
        <LocateFixed size={22} />
      </button>
    </div>
  );
}
