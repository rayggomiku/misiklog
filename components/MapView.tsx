"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ChevronRight, LocateFixed, Plus, Search, X } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import {
  CATEGORIES,
  categoryDbValue,
  categoryLabel,
  categoryOrFilter,
  inCategory,
  toCategory,
  type Category,
} from "@/lib/categories";
import {
  comparePinPriority,
  createPinElement,
  pinLayoutOf,
  pinZIndex,
  placeWithoutOverlap,
  type PinKind,
  type PinScore,
  type PinVariant,
} from "@/lib/mapPin";
import { fetchBoxScores, fetchPinScores, SCORE_LOOKUP_LIMIT } from "@/lib/placeScores";
import {
  addressToCoord,
  coordToAddress,
  loadKakaoMaps,
  type KakaoCustomOverlay,
  type KakaoMap,
  type KakaoMaps,
} from "@/lib/kakao";
import { PLACE_COLUMNS, distanceMeters, formatDistance, pickPlace, type Place } from "@/lib/places";
import PlaceSheet from "@/components/PlaceSheet";
import AddPlacePanel, { type AddPanelMode, type NewPlaceInput, type PinAddressFill } from "@/components/AddPlacePanel";
import LoginRequiredDialog from "@/components/LoginRequiredDialog";
import RatingBadge from "@/components/RatingBadge";
import { compareRating, type RatingStats } from "@/lib/ratingTier";
import { flexibleNameFilter, nameMatchScore, searchTokens } from "@/lib/placeSearch";

type MapPlace = Place & { kind: PinKind };
type Filter = "전체" | Category;
type Mode = "records" | "all";
type Box = { minLat: number; maxLat: number; minLng: number; maxLng: number };
/** 검색으로 골라 지도에 고정해 둔 매장 (X 를 누르거나 다른 매장을 고를 때만 해제) */
type Pinned = { place: Place; stats: RatingStats };

const SEOUL_CITY_HALL = { lat: 37.5666, lng: 126.9784 };
const DEFAULT_LEVEL = 4;
/** '주변 전체 매장'은 이 줌 레벨 이하(가까이 볼 때)에서만 핀을 보여준다 */
const ALL_MODE_MAX_LEVEL = 5;
/** 이 거리(m) 안에 있는 매장들은 핀 하나로 묶고 "+N" 배지 */
const GROUP_RADIUS_M = 5;
/** 골목 확대(레벨 1~2)에서 화면 안 일반 매장을 가져오는 최대 개수 (넓은 줌은 별점 있는 매장만이라 조회하지 않는다) */
const FETCH_CAP_CLOSE = 400;

/** 상호명 검색에서 "내 주변"으로 먼저 찾는 범위 (위도 ±0.05° ≈ 5.5km) */
const SEARCH_NEAR_DEG = 0.05;
/** 검색 결과 거리 구간(m). 같은 구간 안에서는 공식 별점이 높은 매장을 먼저 보여준다 */
const DISTANCE_BANDS = [500, 1000, 3000, 10_000, Infinity];
/** 상호명 검색: 주변 / 전체 검색 각각 가져오는 최대 행 수 */
const SEARCH_FETCH_LIMIT = 50;
/** 띄어쓰기 · 중간 글자 무시 전체 검색에서 가져오는 최대 행 수 */
const SEARCH_FLEX_LIMIT = 30;
/** 이 시간(ms) 안에 다시 누른 식당 선택은 무시 (연타로 상세 페이지가 두 번 쌓이지 않게) */
const DETAIL_TAP_GUARD_MS = 1000;

type SearchResult = Place & { distance: number; avg_rating: number | null; reviewer_count: number };

const bandOf = (m: number) => DISTANCE_BANDS.findIndex((limit) => m <= limit);

/** 정렬: ① 거리 구간(가까운 구간 먼저) ② 공식 별점(3명 이상) → 참고 별점(1~2명) → 평가 중, 각각 높은 순 ③ 거리 */
function compareSearchResults(a: SearchResult, b: SearchResult) {
  const band = bandOf(a.distance) - bandOf(b.distance);
  if (band !== 0) return band;
  return compareRating(a, b) || a.distance - b.distance;
}

/** 지도 핀 점수 → 별점 배지용 값 (공식·참고만. '내 별점'은 따로 표시) */
const statsOfScore = (s: PinScore | undefined): RatingStats =>
  s?.kind === "official"
    ? { avg_rating: s.rating, reviewer_count: s.reviewers ?? 3 }
    : s?.kind === "reference"
      ? { avg_rating: s.rating, reviewer_count: s.reviewers }
      : null;

/** ilike 검색어의 특수문자(%, _) 이스케이프 */
const escapeLike = (s: string) => s.replace(/[\\%_]/g, (c) => `\\${c}`);

const inBox = (p: Place, b: Box) => p.lat >= b.minLat && p.lat <= b.maxLat && p.lng >= b.minLng && p.lng <= b.maxLng;

export default function MapView() {
  const router = useRouter();
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<KakaoMap | null>(null);
  const kakaoRef = useRef<KakaoMaps | null>(null);
  const overlaysRef = useRef<KakaoCustomOverlay[]>([]);
  const myLocationRef = useRef<KakaoCustomOverlay | null>(null);
  const filterRef = useRef<Filter>("전체");
  // 처음엔 '내 기록·북마크' 스위치 OFF (주변 전체 매장)
  const modeRef = useRef<Mode>("all");
  const bookmarksRef = useRef<Place[]>([]);
  /** 내가 리뷰한 매장 (스위치 ON 일 때 표시) */
  const myReviewedRef = useRef<Place[]>([]);
  const requestIdRef = useRef(0);
  /** 내 위치 요청 번호. URL 좌표로 이동하면 올려서, 늦게 도착한 GPS 응답이 그 위치를 덮어쓰지 않게 한다 */
  const locateSeqRef = useRef(0);
  const idleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  /** 로그인 유저 id ('내 별점' 핀 계산용, loadBookmarks 에서 갱신) */
  const myIdRef = useRef<string | null>(null);

  const [mapError, setMapError] = useState<string | null>(null);
  const [mode, setMode] = useState<Mode>("all");
  const [filter, setFilter] = useState<Filter>("전체");
  const [places, setPlaces] = useState<MapPlace[]>([]);
  /** 같은 위치 묶음 계산용: 이번에 불러온 화면 안 매장 전체 (상위 N 밖이라 핀을 안 그린 매장 포함) */
  const [pool, setPool] = useState<MapPlace[]>([]);
  /** 핀 점수 (공식 별점 / 내 별점) — 줌 1~5 는 화면 전체, 그보다 멀면 목록 앞쪽 50곳 */
  const [scores, setScores] = useState<Map<string, PinScore>>(new Map());
  /** 화면 전체 별점 상위 핀 (픽셀 간격을 지켜 고른 곳 — 크게 강조) */
  const [featuredIds, setFeaturedIds] = useState<Set<string> | null>(null);
  /** 검색으로 고른 매장 — 시트를 닫거나 지도를 움직여도 핀·미니 바 유지 */
  const [pinned, setPinned] = useState<Pinned | null>(null);
  /** 같은 위치 묶음 핀을 눌렀을 때 고르는 매장 목록 */
  const [group, setGroup] = useState<MapPlace[] | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [tooFar, setTooFar] = useState(false);
  const [selected, setSelected] = useState<Place | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const [query, setQuery] = useState("");
  const [results, setResults] = useState<SearchResult[]>([]);
  /** results 가 어떤 검색어의 결과인지 (0건 안내를 정확히 띄우기 위해) */
  const [searchedQuery, setSearchedQuery] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);

  /** 내 북마크 매장 id (바텀시트 버튼 상태용, bookmarksRef 와 항상 같이 갱신) */
  const [bookmarkIds, setBookmarkIds] = useState<Set<string>>(new Set());
  const [bookmarkBusy, setBookmarkBusy] = useState(false);
  const [loggedIn, setLoggedIn] = useState(false);
  /** 로그인 안내 + 로그인 후 이어서 열 지도 주소 (보던 매장 · 등록하던 이름) */
  const [loginPrompt, setLoginPrompt] = useState<{ message: string; next: string } | null>(null);
  /** 장소 직접 등록 모드 (null 이면 꺼짐, 문자열은 미리 채울 상호명) */
  const [addingName, setAddingName] = useState<string | null>(null);
  /** 등록 모드에서 핀 위치로 찾은 주소 → 주소 칸 채우기 (처음 열 땐 null = 빈칸) */
  const [pinFill, setPinFill] = useState<PinAddressFill | null>(null);
  /** 늦게 도착한 이전 핀 위치의 주소 응답은 버리기 위한 순번 */
  const pinAddressSeqRef = useRef(0);
  /** 등록 모드에서 사용자가 지도를 직접 끌었는지 (주소 검색으로 옮긴 건 제외) → idle 때 주소 채우기 */
  const pinMovedRef = useRef(false);
  const addingRef = useRef(false);
  /** 등록 패널 높이 단계 (최소 = 지도를 거의 전부 보며 핀 맞추기) */
  const [addPanelMode, setAddPanelMode] = useState<AddPanelMode>("expanded");

  /** 가운데 핀 좌표 → 주소(도로명, 없으면 지번)를 찾아 등록 패널 주소 칸에. 등록 모드일 때만 */
  const fillAddressFromPin = useCallback(() => {
    const map = mapRef.current;
    if (!addingRef.current || !map) return;
    const c = map.getCenter();
    const seq = ++pinAddressSeqRef.current;
    setPinFill({ seq, loading: true, text: null });
    coordToAddress(kakaoRef.current, c.getLat(), c.getLng()).then((r) => {
      if (!addingRef.current || seq !== pinAddressSeqRef.current) return;
      setPinFill({ seq, loading: false, text: r.roadAddress ?? r.address });
    });
  }, []);

  /** 입력·붙여넣은 주소 → 지도 중심(= 등록 핀) 이동. 이때는 주소 칸을 다시 채우지 않는다 */
  const locateAddress = useCallback(async (query: string) => {
    const kakao = kakaoRef.current;
    const found = await addressToCoord(kakao, query);
    const map = mapRef.current;
    if (!found || !kakao || !map || !addingRef.current) return false;
    pinAddressSeqRef.current++; // 진행 중이던 핀 위치 주소 조회는 버림
    pinMovedRef.current = false;
    setPinFill(null);
    if (map.getLevel() > 3) map.setLevel(3);
    map.setCenter(new kakao.LatLng(found.lat, found.lng));
    return true;
  }, []);

  useEffect(() => {
    addingRef.current = addingName !== null;
    pinMovedRef.current = false;
  }, [addingName]);

  const showToast = useCallback((message: string) => {
    setToast(message);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setToast(null), 2500);
  }, []);

  /**
   * 핀 · 검색 결과 · 묶음 목록 · 미니 바에서 식당 선택 → 가게 상세 페이지(/places/[id]).
   * 지도 화면은 숨겨진 채 유지되므로(cacheComponents) 뒤로가기 하면 보던 위치·확대 그대로 돌아온다.
   */
  const lastDetailTapRef = useRef(0);
  const openDetail = useCallback(
    (place: Place) => {
      const now = Date.now();
      if (now - lastDetailTapRef.current < DETAIL_TAP_GUARD_MS) return;
      lastDetailTapRef.current = now;
      setSelected(null);
      setPinned((prev) => (prev && prev.place.id === place.id ? prev : null));
      router.push(`/places/${place.id}`);
    },
    [router],
  );

  /** 요약 시트 열기 (지도 위치를 함께 보여줄 때만: /map?placeId=… · 장소 등록 직후). 고정 매장이 아닌 다른 매장이면 고정 해제 */
  const openPlace = useCallback((place: Place) => {
    setGroup(null);
    setSelected(place);
    setPinned((prev) => (prev && prev.place.id === place.id ? prev : null));
  }, []);

  /** 영역(box) 안의 매장 조회 (최대 limit 개) */
  const queryBox = useCallback((box: Box, limit: number) => {
    let q = createClient()
      .from("places")
      .select(PLACE_COLUMNS)
      .gte("lat", box.minLat)
      .lte("lat", box.maxLat)
      .gte("lng", box.minLng)
      .lte("lng", box.maxLng)
      .limit(limit);
    if (filterRef.current !== "전체") q = q.or(categoryOrFilter(filterRef.current));
    return q.overrideTypes<Place[], { merge: false }>();
  }, []);

  /** 기본 모드(스위치 ON): 내가 리뷰한 매장 + 내 북마크 매장 (미리 불러둔 목록에서 화면 영역만 고른다) */
  const fetchRecords = useCallback(async (box: Box): Promise<MapPlace[]> => {
    const visible = (p: Place) => inBox(p, box) && (filterRef.current === "전체" || inCategory(p, filterRef.current));
    const byId = new Map<string, MapPlace>();
    myReviewedRef.current.filter(visible).forEach((p) => byId.set(p.id, { ...p, kind: "reviewed" }));
    bookmarksRef.current.filter(visible).forEach((p) => byId.set(p.id, { ...p, kind: "bookmarked" }));
    return [...byId.values()];
  }, []);

  /** 골목 확대(레벨 1~2) 일반 매장: 화면 안 매장을 실제 위치 그대로 한 번에 (영역이 좁아 대부분 다 들어온다) */
  const fetchAllInView = useCallback(
    async (view: Box): Promise<MapPlace[]> => {
      const { data, error } = await queryBox(view, FETCH_CAP_CLOSE);
      if (error) throw error;
      return (data ?? []).map((p) => ({ ...pickPlace(p), kind: "general" as const }));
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

    const level = map.getLevel();
    const isAll = modeRef.current === "all";
    if (isAll && level > ALL_MODE_MAX_LEVEL) {
      setPlaces([]);
      setPool([]);
      setFeaturedIds(null);
      setTooFar(true);
      setLoaded(true);
      return;
    }
    const supabase = createClient();
    const category = filterRef.current === "전체" ? null : filterRef.current;
    const layout = pinLayoutOf(level);

    try {
      // ① 별점 우선: 화면(Bounds) 전체의 리뷰 → 핀 점수 + 별점 있는 매장 정보 (줌 1~5 처럼 영역이 좁을 때만 — 넓으면 리뷰가 너무 많다)
      // ② 일반 매장: 골목 확대(레벨 1~2)에서만 화면 안 매장을 그대로 — 둘 다 동시에
      const [base, box] = await Promise.all([
        isAll ? (layout.showAll ? fetchAllInView(view) : Promise.resolve([] as MapPlace[])) : fetchRecords(view),
        level <= ALL_MODE_MAX_LEVEL ? fetchBoxScores(supabase, view, category, myIdRef.current) : Promise.resolve(null),
      ]);
      if (requestId !== requestIdRef.current) return;
      // 넓은 줌 '주변 전체'는 별점 매장 조회가 전부라, 실패하면 안내
      if (isAll && !layout.showAll && !box) throw new Error("영역 별점 조회 실패");

      // 넓게 볼 때(또는 영역 조회 실패 시): 지금 목록 앞쪽 최대 50곳의 리뷰만 받아 계산
      const nextScores =
        box?.scores ?? (await fetchPinScores(supabase, base.slice(0, SCORE_LOOKUP_LIMIT).map((p) => p.id), myIdRef.current));
      if (requestId !== requestIdRef.current) return;

      // 후보: '주변 전체'는 별점 있는 화면 안 매장 (+ 골목 확대면 일반 매장) / '내 기록·북마크'는 그 매장만
      const byId = new Map<string, MapPlace>();
      if (isAll) box?.places.forEach((p) => byId.set(p.id, { ...p, kind: "general" }));
      base.forEach((p) => byId.set(p.id, byId.get(p.id) ?? p));
      // 우선순위 정렬 (공식 별점 → 참고 별점 → 리뷰 수 → 점수 없음)
      const candidates = [...byId.values()].sort((a, b) => comparePinPriority(nextScores.get(a.id), nextScores.get(b.id)));

      // 화면 픽셀 좌표로 충돌 방지 — 이미 놓인 상위 핀과 글자가 겹칠 만큼(48×24px 안) 가까울 때만 건너뛴다
      // (픽셀 변환이 안 되면 위경도를 대략 픽셀처럼 환산해 쓴다 — 배치는 계속, 에러로 멈추지 않게)
      const kakao = kakaoRef.current;
      const projection = map.getProjection?.();
      const pxPerDeg = (containerRef.current?.clientWidth || 430) / Math.max(view.maxLng - view.minLng, 1e-9);
      const pixels = new Map<string, { x: number; y: number }>();
      const pointOf = (p: Place) => {
        let pt = pixels.get(p.id);
        if (!pt) {
          let x: number | undefined;
          let y: number | undefined;
          try {
            const q = kakao && projection ? projection.pointFromCoords(new kakao.LatLng(p.lat, p.lng)) : null;
            x = q?.x ?? q?.getX?.();
            y = q?.y ?? q?.getY?.();
          } catch {}
          pt =
            Number.isFinite(x) && Number.isFinite(y)
              ? { x: x!, y: y! }
              : { x: (p.lng - view.minLng) * pxPerDeg, y: (view.maxLat - p.lat) * pxPerDeg * 1.25 };
          pixels.set(p.id, pt);
        }
        return pt;
      };
      const scored = candidates.filter((p) => nextScores.has(p.id));

      let shown: MapPlace[];
      let featured: Set<string>;
      if (!isAll || layout.showAll) {
        // 내 기록·북마크는 숨기지 않는다 / 골목 확대(레벨 1~2)는 별점 없거나 낮은 매장도 충돌 제한 없이 모두
        // → 점수 핀 상위 max 곳만 글자가 안 겹치게 골라 크게 강조
        shown = candidates;
        featured = new Set(placeWithoutOverlap(scored, pointOf, layout).map((p) => p.id));
      } else {
        // 넓은 줌(레벨 3~5): 별점 있는 매장만 실제 위치 그대로, 글자가 겹치는 핀만 건너뛴다 (빈 곳을 억지로 채우지 않음)
        shown = placeWithoutOverlap(scored, pointOf, layout);
        featured = new Set(shown.map((p) => p.id));
      }

      // 넓은 줌인데 화면 안에 별점 매장이 없으면 "확대하면 매장이 보여요" 안내
      setTooFar(isAll && !layout.showAll && shown.length === 0);
      setPlaces(shown);
      setPool(candidates);
      setScores(nextScores);
      setFeaturedIds(featured);
      setLoaded(true);
    } catch (e) {
      console.error("[MapView] 매장 조회 실패", e);
      if (requestId === requestIdRef.current) showToast("매장을 불러오지 못했어요.");
    }
  }, [fetchAllInView, fetchRecords, showToast]);

  /** 로그인한 경우 내 북마크 매장 + 내가 리뷰한 매장을 한 번 불러둔다 (화면이 다시 보일 때마다 최신으로) */
  const loadBookmarks = useCallback(async () => {
    const supabase = createClient();
    const { data: { session } } = await supabase.auth.getSession();
    myIdRef.current = session?.user.id ?? null;
    setLoggedIn(!!session);
    if (!session) {
      bookmarksRef.current = [];
      myReviewedRef.current = [];
      setBookmarkIds(new Set());
      return;
    }
    const [bookmarkRes, reviewRes] = await Promise.all([
      supabase
        .from("bookmarks")
        .select(`place:places(${PLACE_COLUMNS})`)
        .eq("user_id", session.user.id)
        .overrideTypes<{ place: Place | null }[], { merge: false }>(),
      supabase
        .from("reviews")
        .select(`place:places(${PLACE_COLUMNS})`)
        .eq("user_id", session.user.id)
        .limit(5000)
        .overrideTypes<{ place: Place | null }[], { merge: false }>(),
    ]);
    bookmarksRef.current = (bookmarkRes.data ?? []).flatMap((row) => (row.place ? [pickPlace(row.place)] : []));
    const reviewed = new Map<string, Place>();
    (reviewRes.data ?? []).forEach((row) => row.place && reviewed.set(row.place.id, pickPlace(row.place)));
    myReviewedRef.current = [...reviewed.values()];
    setBookmarkIds(new Set(bookmarksRef.current.map((p) => p.id)));
  }, []);

  /** 북마크 저장/해제 → DB 반영 후 지도 핀(별 핀)도 바로 갱신 */
  const toggleBookmark = useCallback(
    async (place: Place) => {
      const supabase = createClient();
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) {
        setLoginPrompt({ message: "가고 싶은 곳을 저장하려면 로그인해 주세요.", next: `/map?placeId=${place.id}` });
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
      setLoginPrompt({ message: "장소를 직접 등록하려면 로그인해 주세요.", next: `/map?add=${encodeURIComponent(initialName)}` });
      return;
    }
    setSelected(null);
    setAddPanelMode("expanded"); // 등록 패널은 펼친 상태로 시작 (지도를 끌면 최소로 내려감)
    pinAddressSeqRef.current++;
    setPinFill(null); // 주소 칸은 빈칸으로 시작 (핀을 옮기면 채움)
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
        setLoginPrompt({ message: "장소를 직접 등록하려면 로그인해 주세요.", next: `/map?add=${encodeURIComponent(input.name)}` });
        return null;
      }
      const center = map.getCenter();
      const lat = center.getLat();
      const lng = center.getLng();

      // 주소 한 칸 → 지번(address) · 도로명(road_address): 지금 핀 좌표로 두 주소를 다시 찾고,
      // 입력한 글이 그 둘과 다르면 형태(…로/길 + 번호 = 도로명)에 맞는 칸을 입력한 글로 (실패해도 좌표만으로 등록)
      const found = await coordToAddress(kakaoRef.current, lat, lng);
      let address = found.address ?? "";
      let roadAddress = found.roadAddress ?? "";
      const typed = input.address.trim();
      if (typed && typed !== address && typed !== roadAddress) {
        if (/[가-힣A-Za-z0-9](로|길)\s*\d/.test(typed)) roadAddress = typed;
        else address = typed;
      }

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
        // 대표 사진(선택): 본인 폴더 {user_id}/places/... 에 업로드 (storage RLS 규칙)
        let imageUrl: string | null = null;
        let imagePath: string | null = null;
        if (input.photo) {
          imagePath = `${session.user.id}/places/${crypto.randomUUID()}.jpg`;
          const { error: uploadError } = await supabase.storage
            .from("review-photos")
            .upload(imagePath, input.photo, { contentType: "image/jpeg", upsert: false });
          if (uploadError) return "사진을 올리지 못했어요. 다시 시도해 주세요.";
          imageUrl = supabase.storage.from("review-photos").getPublicUrl(imagePath).data.publicUrl;
        }

        const { data, error } = await supabase
          .from("places")
          .insert({
            name: input.name,
            category: categoryDbValue(input.category),
            address: address || null,
            road_address: roadAddress || null,
            lat,
            lng,
            is_user_created: true,
            created_by: session.user.id,
            image_url: imageUrl,
            // 영업시간(선택): 입력했을 때만 보낸다 — 비우면 기존과 똑같은 등록
            ...(input.businessHours ? { business_hours: input.businessHours } : {}),
          })
          .select(PLACE_COLUMNS)
          .single()
          .overrideTypes<Place, { merge: false }>();
        if (error || !data) {
          if (imagePath) await supabase.storage.from("review-photos").remove([imagePath]); // 올린 사진 정리
          return "등록하지 못했어요. 다시 시도해 주세요.";
        }
        place = pickPlace(data);
        showToast("새 장소를 등록했어요");
      }

      setAddingName(null);
      openPlace(place);
      const kakao = kakaoRef.current;
      if (kakao) map.setCenter(new kakao.LatLng(place.lat, place.lng));
      return null;
    },
    [showToast, openPlace]
  );

  /** 내 위치로 이동 (실패하면 서울시청) */
  const locate = useCallback(
    (silent = false) => {
      const map = mapRef.current;
      const kakao = kakaoRef.current;
      if (!map || !kakao) return;
      const seq = ++locateSeqRef.current;

      const fallback = (message: string) => {
        if (seq !== locateSeqRef.current) return; // 그 사이 다른 위치(URL 좌표 등)로 이동했으면 무시
        map.setCenter(new kakao.LatLng(SEOUL_CITY_HALL.lat, SEOUL_CITY_HALL.lng));
        if (!silent) showToast(message);
      };
      if (!navigator.geolocation) return fallback("이 기기에서는 위치를 확인할 수 없어 서울시청을 보여드려요.");

      navigator.geolocation.getCurrentPosition(
        ({ coords }) => {
          if (seq !== locateSeqRef.current) return;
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

  /**
   * 홈 화면 등에서 넘어온 URL 쿼리 처리. 지도 위치를 정했으면 true (그러면 내 위치로 이동하지 않는다).
   *  ?placeId=…          그 매장으로 이동해 상세 시트 열기 (리뷰 저장 직후 등)
   *  ?category=일식       카테고리 필터 선택 ('전체' 포함)
   *  ?lat=…&lng=…&level=… 그 좌표로 이동 (인기 상권)
   *  ?locate=1           내 위치(GPS)로 이동해 표시 (홈 '내 주변')
   *  ?focus=search       검색창에 바로 포커스
   *  ?add=상호명          장소 직접 등록 시작 (검색 화면에서)
   */
  const applyUrlParams = useCallback(async () => {
    const params = new URLSearchParams(window.location.search);
    if (params.size === 0) return false;
    // 다시 보여질 때 같은 동작이 반복되지 않도록 주소에서 지운다
    window.history.replaceState(null, "", "/map");
    const map = mapRef.current;
    const kakao = kakaoRef.current;
    if (!map || !kakao) return false;
    let positioned = false;

    const category = params.get("category");
    const picked = category === "전체" ? "전체" : toCategory(category);
    if (picked) {
      setFilter(picked);
      filterRef.current = picked;
    }

    const lat = Number(params.get("lat"));
    const lng = Number(params.get("lng"));
    if (params.has("lat") && params.has("lng") && Number.isFinite(lat) && Number.isFinite(lng)) {
      const level = Number(params.get("level"));
      locateSeqRef.current++; // 진행 중인 GPS 이동 취소 (URL 좌표가 우선)
      setSelected(null);
      map.setLevel(Number.isInteger(level) && level >= 1 && level <= 14 ? level : DEFAULT_LEVEL);
      map.setCenter(new kakao.LatLng(lat, lng));
      positioned = true;
    }

    if (params.get("locate") === "1") {
      setSelected(null);
      locate();
      positioned = true;
    }

    // 홈에서 카테고리 · 인기 상권 · 내 주변으로 들어오면 '기록 매장'만이 아니라 주변 매장 전체를 보여준다.
    // (기본 '기록 매장' 모드는 리뷰가 있는 곳만 보여서, 기록이 적으면 눌러도 지도가 그대로처럼 보인다)
    if (category || positioned) {
      setMode("all");
      modeRef.current = "all";
      // 전체 매장 핀은 가까이 볼 때만 보이므로 너무 멀리 보고 있으면 기본 확대로
      if (map.getLevel() > ALL_MODE_MAX_LEVEL) map.setLevel(DEFAULT_LEVEL);
    }

    const placeId = params.get("placeId");
    if (placeId) {
      const { data } = await createClient()
        .from("places")
        .select(PLACE_COLUMNS)
        .eq("id", placeId)
        .maybeSingle()
        .overrideTypes<Place, { merge: false }>();
      if (data) {
        locateSeqRef.current++;
        setAddingName(null);
        openPlace(pickPlace(data));
        map.setLevel(3);
        map.setCenter(new kakao.LatLng(data.lat, data.lng));
        positioned = true;
      }
    }

    if (params.get("focus") === "search") {
      setAddingName(null);
      setSearchOpen(true);
      searchInputRef.current?.focus();
    }

    // ?add=상호명 : 검색 화면(/search)의 [직접 등록하기] → 바로 장소 등록 시작
    const addName = params.get("add");
    if (addName !== null) startAddPlace(addName);
    return positioned;
  }, [locate, startAddPlace, openPlace]);

  // 1) 지도 생성
  // cacheComponents 가 켜져 있어 다른 탭에 갔다 오면 이 화면은 숨겨졌다가 다시 보이고,
  // 그때마다 이 effect 가 다시 실행된다 → 지도는 한 번만 만들고, 다시 보일 때는 데이터만 새로 고친다.
  useEffect(() => {
    let cancelled = false;
    // 내 북마크·기록 매장은 카카오 지도 SDK 를 받는 동안 동시에 불러 둔다
    const bookmarksReady = Promise.resolve().then(loadBookmarks).catch((e) => console.error("[MapView] 북마크 조회 실패", e));
    (async () => {
      const kakao = await loadKakaoMaps();
      if (cancelled || !containerRef.current) return;
      kakaoRef.current = kakao;
      const firstTime = !mapRef.current;

      if (firstTime) {
        const map = new kakao.Map(containerRef.current, {
          center: new kakao.LatLng(SEOUL_CITY_HALL.lat, SEOUL_CITY_HALL.lng),
          level: DEFAULT_LEVEL,
        });
        mapRef.current = map;

        // 이동·줌이 멈춘 뒤 0.3초 후에 한 번만 조회 (연속 드래그 중 과도한 요청 방지)
        kakao.event.addListener(map, "idle", () => {
          if (idleTimerRef.current) clearTimeout(idleTimerRef.current);
          idleTimerRef.current = setTimeout(refresh, 300);
          // 장소 직접 등록 중 사용자가 지도를 끌어 핀을 옮겼으면 그 위치 주소로 주소 칸 채우기
          if (addingRef.current && pinMovedRef.current) {
            pinMovedRef.current = false;
            fillAddressFromPin();
          }
        });
        // 지도를 누르면 시트만 닫는다 (검색으로 고정한 매장은 미니 바로 남는다)
        // 장소 직접 등록 중 지도를 끌기 시작하면 패널을 끝까지 내려 지도·핀이 보이게
        kakao.event.addListener(map, "dragstart", () => {
          if (addingRef.current) {
            pinMovedRef.current = true;
            setAddPanelMode("min");
          }
        });
        kakao.event.addListener(map, "click", () => {
          setSelected(null);
          setGroup(null);
        });
      } else {
        mapRef.current!.relayout(); // 숨겨져 있던 동안 크기가 0 이었을 수 있음
      }

      const positionedFromUrl = await applyUrlParams();
      if (firstTime && !positionedFromUrl) locate(true);
      await bookmarksReady;
      // 비로그인은 '내 기록·북마크'가 없으니 처음엔 스위치 OFF(주변 전체 매장)로 시작
      if (firstTime && !myIdRef.current && modeRef.current === "records") {
        modeRef.current = "all";
        setMode("all");
      }
      if (!cancelled) refresh(); // 방금 쓴 리뷰가 있으면 기록 매장 핀으로 바로 반영
    })().catch((e: Error) => !cancelled && setMapError(e.message));

    return () => {
      cancelled = true;
      if (idleTimerRef.current) clearTimeout(idleTimerRef.current);
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
      setToast(null);
    };
  }, [refresh, locate, loadBookmarks, applyUrlParams, fillAddressFromPin]);

  // 2) 핀 그리기 (선택한 매장은 목록에 없어도 항상 표시)
  useEffect(() => {
    const map = mapRef.current;
    const kakao = kakaoRef.current;
    if (!map || !kakao) return;

    overlaysRef.current.forEach((o) => o.setMap(null));
    // 선택한 매장 · 검색으로 고정한 매장은 목록(상위 N 등)에 없어도 항상 표시
    const highlighted = new Set([selected?.id, pinned?.place.id].filter((id): id is string => !!id));
    const list: MapPlace[] = [...places];
    for (const extra of [selected, pinned?.place]) {
      if (extra && !list.some((p) => p.id === extra.id)) list.push({ ...extra, kind: "general" });
    }

    // 같은 위치(5m 이내) 매장은 핀 하나로 묶는다. 대표 핀: 선택·고정 > 상위 N > 공식 별점 > 내 별점 (같으면 점수 높은 순)
    const rank = (p: MapPlace) => {
      const s = scores.get(p.id);
      return highlighted.has(p.id) ? 4 : featuredIds?.has(p.id) ? 3 : s?.kind === "official" ? 2 : s ? 1 : 0;
    };
    const sorted = [...list].sort(
      (a, b) => rank(b) - rank(a) || (scores.get(b.id)?.rating ?? 0) - (scores.get(a.id)?.rating ?? 0),
    );
    const isNear = (a: Place, b: Place) => distanceMeters(a, b) <= GROUP_RADIUS_M;
    const groups: { rep: MapPlace; members: MapPlace[] }[] = [];
    for (const p of sorted) {
      const g = groups.find((g) => isNear(g.rep, p));
      if (g) g.members.push(p);
      else groups.push({ rep: p, members: [p] });
    }
    // 상위 N 밖이라 핀을 안 그린 매장도 같은 위치면 묶음 목록에 넣는다
    const drawn = new Set(list.map((p) => p.id));
    for (const p of pool) {
      if (!drawn.has(p.id)) groups.find((g) => isNear(g.rep, p))?.members.push(p);
    }

    overlaysRef.current = groups.map(({ rep, members }) => {
      const isSelected = highlighted.has(rep.id);
      const score = scores.get(rep.id);
      const variant: PinVariant = featuredIds?.has(rep.id) ? "featured" : "normal";
      const onClick =
        members.length > 1
          ? () => {
              setSelected(null);
              setGroup(members);
            }
          : () => openDetail(rep);
      const overlay = new kakao.CustomOverlay({
        position: new kakao.LatLng(rep.lat, rep.lng),
        content: createPinElement(rep.kind, isSelected, rep.name, onClick, score, variant, members.length - 1),
        yAnchor: 1,
        // 선택 핀 > 강조 핀(상위 N) > 점수 알약 핀(공식 4.0↑ > 공식 > 내 별점) > 물방울 핀
        zIndex: pinZIndex(rep.kind, score, isSelected, variant),
        clickable: true,
      });
      overlay.setMap(map);
      return overlay;
    });
  }, [places, pool, selected, pinned, scores, featuredIds, openDetail]);

  // 3) 상호명 검색: 모드·카테고리와 무관하게 항상 전체 매장에서 (입력 멈춘 뒤 0.3초)
  //    프랜차이즈처럼 같은 이름이 많아도 내 주변 매장이 빠지지 않도록
  //    "지도 중심 주변(약 5km)" 검색과 "전체" 검색을 함께 하고, 거리·별점으로 정렬한다.
  useEffect(() => {
    const q = query.trim();
    if (!q) return;
    let active = true;
    // 새 검색어가 들어오면 이전 요청은 네트워크에서 바로 끊는다 (늦게 온 이전 결과가 덮어쓰지 않게)
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      const supabase = createClient();
      const c = mapRef.current?.getCenter();
      const center = c ? { lat: c.getLat(), lng: c.getLng() } : SEOUL_CITY_HALL;
      // 단어마다 상호명에 포함 (AND). flex = 띄어쓰기 · 중간 글자 무시 ("등촌칼국수" → 등촌샤브칼국수)
      const tokens = searchTokens(q);
      if (tokens.length === 0) return;
      const byName = (flex: boolean) =>
        tokens.reduce((nq, t) => {
          const loose = flex ? flexibleNameFilter(t) : null;
          return loose ? nq.or(loose) : nq.ilike("name", `%${escapeLike(t)}%`);
        }, supabase.from("places").select(PLACE_COLUMNS));
      const needsFlex = tokens.some((t) => flexibleNameFilter(t) !== null);

      const [near, all, flexAll] = await Promise.all([
        // 주변은 그대로 포함만 (위치 범위 + 나눠 찾기 조합은 DB 가 느린 계획을 골라 시간 초과가 날 수 있음)
        byName(false)
          .gte("lat", center.lat - SEARCH_NEAR_DEG)
          .lte("lat", center.lat + SEARCH_NEAR_DEG)
          .gte("lng", center.lng - SEARCH_NEAR_DEG * 1.27)
          .lte("lng", center.lng + SEARCH_NEAR_DEG * 1.27)
          .limit(SEARCH_FETCH_LIMIT)
          .abortSignal(controller.signal)
          .overrideTypes<Place[], { merge: false }>(),
        byName(false).limit(SEARCH_FETCH_LIMIT).abortSignal(controller.signal).overrideTypes<Place[], { merge: false }>(),
        needsFlex
          ? byName(true).limit(SEARCH_FLEX_LIMIT).abortSignal(controller.signal).overrideTypes<Place[], { merge: false }>()
          : Promise.resolve({ data: [] as Place[] }),
      ]);
      if (!active) return;

      // 합치고(중복 제거) 가까운 순으로 상위 40개만 별점 조회
      const merged = new Map<string, Place>();
      [...(near.data ?? []), ...(all.data ?? []), ...(flexAll.data ?? [])].forEach((p) => merged.set(p.id, pickPlace(p)));
      // 상호명 일치도(시작 > 포함 > 흩어져 포함) → 가까운 순으로 상위 40개만 별점 조회
      const matchOf = new Map([...merged.values()].map((p) => [p.id, nameMatchScore(p.name, tokens)]));
      const candidates = [...merged.values()]
        .map((p) => ({ ...p, distance: distanceMeters(center, p) }))
        .sort((a, b) => matchOf.get(b.id)! - matchOf.get(a.id)! || a.distance - b.distance)
        .slice(0, 40);

      const stats = new Map<string, { avg_rating: number | null; reviewer_count: number }>();
      if (candidates.length > 0) {
        const { data } = await supabase
          .from("place_stats")
          .select("place_id, reviewer_count, avg_rating")
          .in("place_id", candidates.map((p) => p.id))
          .abortSignal(controller.signal);
        (data ?? []).forEach((s) => stats.set(s.place_id, { avg_rating: s.avg_rating, reviewer_count: s.reviewer_count }));
      }
      if (!active) return;

      const ranked: SearchResult[] = candidates
        .map((p) => {
          const s = stats.get(p.id);
          return { ...p, avg_rating: s?.avg_rating ?? null, reviewer_count: s?.reviewer_count ?? 0 };
        })
        .sort((a, b) => matchOf.get(b.id)! - matchOf.get(a.id)! || compareSearchResults(a, b))
        .slice(0, 20);
      setResults(ranked);
      setSearchedQuery(q);
    }, 300);
    return () => {
      active = false;
      clearTimeout(timer);
      controller.abort();
    };
  }, [query]);

  function changeFilter(next: Filter) {
    setFilter(next);
    filterRef.current = next;
    setSelected(null);
    setGroup(null);
    refresh();
  }

  function changeMode(next: Mode) {
    setMode(next);
    modeRef.current = next;
    refresh();
  }

  /** 검색 결과 선택: 그 매장을 지도에 고정(pinned)해 두고 상세 페이지로 → 뒤로 오면 그 매장 위치 + 미니 바 */
  function selectResult(result: SearchResult) {
    const map = mapRef.current;
    const kakao = kakaoRef.current;
    const place = pickPlace(result);
    setSearchOpen(false);
    setQuery(place.name);
    setGroup(null);
    setPinned({ place, stats: { avg_rating: result.avg_rating, reviewer_count: result.reviewer_count } });
    if (map && kakao) {
      locateSeqRef.current++; // 늦게 도착한 GPS 응답이 이 위치를 덮어쓰지 않게
      map.setLevel(3);
      map.setCenter(new kakao.LatLng(place.lat, place.lng));
    }
    openDetail(place);
  }

  /**
   * 상세 시트의 [지도 보기]: 검색 결과 선택과 같은 방식 — 매장을 지도에 고정(미니 바)하고
   * 매장 좌표(lat·lng)로 이동·확대한 뒤 시트를 닫는다. 주소가 없어도 좌표만으로 동작.
   */
  function showPlaceOnMap(place: Place) {
    const map = mapRef.current;
    const kakao = kakaoRef.current;
    setPinned((prev) =>
      prev && prev.place.id === place.id ? prev : { place, stats: statsOfScore(scores.get(place.id)) ?? null },
    );
    setGroup(null);
    setSelected(null);
    if (!map || !kakao || !Number.isFinite(place.lat) || !Number.isFinite(place.lng)) return;
    map.setLevel(3);
    map.setCenter(new kakao.LatLng(place.lat, place.lng));
  }

  const trimmedQuery = query.trim();
  const visibleResults = trimmedQuery ? results : [];
  // 검색어가 있고 그 검색어의 결과가 도착했으면 (0건이어도) 결과 패널을 연다
  const resultsOpen = searchOpen && trimmedQuery !== "" && searchedQuery === trimmedQuery;
  const adding = addingName !== null;
  const sheetOpen = selected !== null && !adding;
  const groupOpen = group !== null && !adding;
  /** 검색으로 고정한 매장 미니 요약 바 (상세 시트를 접었을 때) */
  const miniBar = pinned !== null && !sheetOpen && !adding && !groupOpen;
  const pinnedScore = pinned ? scores.get(pinned.place.id) : undefined;
  // 지도 핀 점수(최신)가 있으면 그것을, 없으면 검색 결과의 별점을
  const pinnedStats = statsOfScore(pinnedScore) ?? pinned?.stats ?? null;
  const bottomBusy = sheetOpen || adding || groupOpen || miniBar;
  const showEmptyRecords = mode === "records" && loaded && places.length === 0 && !toast && !bottomBusy;
  const showZoomHint = mode === "all" && tooFar && !toast && !bottomBusy;
  /** 묶음 목록: 공식 별점 높은 순 → 내 별점 → 이름 */
  const groupSorted = group
    ? [...group].sort((a, b) => {
        const sa = scores.get(a.id);
        const sb = scores.get(b.id);
        // 공식 별점 > 참고 별점 > 내 별점 > 없음
        const rank = (s: PinScore | undefined) =>
          s?.kind === "official" ? 30 + s.rating : s?.kind === "reference" ? 20 + s.rating : s ? 10 + s.rating : 0;
        const ra = rank(sa);
        const rb = rank(sb);
        return rb - ra || a.name.localeCompare(b.name, "ko");
      })
    : [];

  return (
    <div className="relative h-[calc(100dvh-var(--nav-space))] w-full overflow-hidden">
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

      {/* 상단: 검색창 + 표시 범위 토글 + 카테고리 칩 */}
      <div className={`absolute inset-x-0 top-0 z-20 px-4 pt-3 ${adding ? "hidden" : ""}`}>
        <div className="relative">
          <Search size={18} className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-gray-400" />
          <input
            ref={searchInputRef}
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
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium">{p.name}</span>
                    <span className="block truncate text-xs text-gray-400">
                      {categoryLabel(p.category)} · {p.road_address ?? p.address ?? ""}
                    </span>
                  </span>
                  {/* 오른쪽: 거리 + 별점(3명 이상) / 평가 중 */}
                  <span className="flex shrink-0 flex-col items-end gap-0.5 pt-0.5">
                    <span className="text-xs font-medium text-gray-600">{formatDistance(p.distance)}</span>
                    <RatingBadge stats={p} size="sm" />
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

        {/* 지도 표시 범위: 작은 ON/OFF 스위치 (ON = 기록·북마크 매장만 / OFF = 주변 전체 매장) */}
        {!resultsOpen && (
          <div className="pointer-events-none mt-1 flex justify-end">
            <button
              type="button"
              role="switch"
              aria-checked={mode === "records"}
              aria-label="내가 리뷰한 곳·북마크만 보기"
              onClick={() => changeMode(mode === "records" ? "all" : "records")}
              className="pointer-events-auto flex h-8 items-center gap-2 rounded-full bg-white/95 pl-3 pr-1.5 text-xs font-semibold text-gray-700 shadow-md active:bg-gray-50"
            >
              내 기록·북마크
              {/* 막대(36px) 안쪽 여백 2px → 동그라미(16px)는 0 ~ 16px 만 움직여 밖으로 나가지 않는다 */}
              <span
                aria-hidden
                className={`flex h-5 w-9 shrink-0 items-center rounded-full p-0.5 transition-colors ${
                  mode === "records" ? "bg-orange-500" : "bg-gray-300"
                }`}
              >
                <span
                  className={`block h-4 w-4 rounded-full bg-white shadow transition-transform ${
                    mode === "records" ? "translate-x-4" : "translate-x-0"
                  }`}
                />
              </span>
            </button>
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
          <p className="text-sm text-gray-700">
            {loggedIn ? "이 지역에 내 기록·북마크가 없어요" : "로그인하면 내 기록·북마크가 보여요"}
          </p>
          <button
            type="button"
            onClick={() => changeMode("all")}
            className="h-10 shrink-0 rounded-xl bg-orange-500 px-3 text-sm font-semibold text-white active:bg-orange-600"
          >
            주변 전체 보기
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
            bottomBusy ? "top-20" : "bottom-5"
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

      {/* 검색으로 고정한 매장: 시트를 접어도 하단 미니 바로 남아 바로 다시 열 수 있다 */}
      {miniBar && (
        <div className="absolute bottom-4 left-4 right-20 z-20 flex items-center gap-1.5 rounded-2xl bg-white py-2 pl-4 pr-1.5 shadow-lg">
          <button type="button" onClick={() => openDetail(pinned.place)} className="min-w-0 flex-1 py-1 text-left">
            <span className="block truncate text-sm font-bold text-gray-900">{pinned.place.name}</span>
            <span className="mt-0.5 flex items-center gap-1 text-xs text-gray-500">
              <RatingBadge stats={pinnedStats} size="sm" />
              <span className="truncate">· {categoryLabel(pinned.place.category)}</span>
            </span>
          </button>
          <button
            type="button"
            onClick={() => openDetail(pinned.place)}
            className="h-10 shrink-0 rounded-xl bg-orange-500 px-3 text-sm font-semibold text-white active:bg-orange-600"
          >
            상세 보기
          </button>
          <button
            type="button"
            aria-label="고정 해제"
            onClick={() => setPinned(null)}
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-gray-400 active:bg-gray-100"
          >
            <X size={20} />
          </button>
        </div>
      )}

      {/* 같은 위치에 겹친 매장 고르기 */}
      {groupOpen && (
        <>
          <button type="button" aria-label="닫기" onClick={() => setGroup(null)} className="absolute inset-0 z-30 cursor-default bg-black/20" />
          <section
            role="dialog"
            aria-label="같은 위치의 매장"
            className="absolute inset-x-0 bottom-0 z-40 flex max-h-[60%] animate-[sheet-up_0.22s_ease-out] flex-col rounded-t-3xl bg-white shadow-[0_-4px_20px_rgba(0,0,0,0.12)]"
          >
            <div className="mx-auto mt-2 h-1 w-10 shrink-0 rounded-full bg-gray-300" aria-hidden />
            <div className="flex items-center justify-between pb-1 pl-5 pr-2 pt-2">
              <h2 className="text-base font-bold">이 위치에 {group.length}개의 매장이 있어요</h2>
              <button
                type="button"
                aria-label="닫기"
                onClick={() => setGroup(null)}
                className="flex h-11 w-11 items-center justify-center rounded-full text-gray-400 active:bg-gray-100"
              >
                <X size={22} />
              </button>
            </div>
            <ul className="min-h-0 flex-1 overflow-y-auto px-2 pb-[calc(0.75rem+env(safe-area-inset-bottom))]">
              {groupSorted.map((p) => {
                const s = scores.get(p.id);
                return (
                  <li key={p.id}>
                    <button
                      type="button"
                      onClick={() => openDetail(p)}
                      className="flex min-h-14 w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left active:bg-gray-50"
                    >
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-semibold text-gray-900">{p.name}</span>
                        <span className="block truncate text-xs text-gray-400">{categoryLabel(p.category)}</span>
                      </span>
                      {s?.kind === "mine" ? (
                        <span className="shrink-0 text-xs font-medium text-orange-600">내 ★{s.rating.toFixed(1)}</span>
                      ) : (
                        <RatingBadge stats={statsOfScore(s)} />
                      )}
                      <ChevronRight size={16} className="shrink-0 text-gray-300" />
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>
        </>
      )}

      {sheetOpen && (
        <PlaceSheet
          key={selected.id}
          place={selected}
          bookmarked={bookmarkIds.has(selected.id)}
          bookmarkBusy={bookmarkBusy}
          onToggleBookmark={() => toggleBookmark(selected)}
          onClose={() => setSelected(null)}
          onShowMap={() => showPlaceOnMap(selected)}
          onToast={showToast}
          // 내 리뷰 삭제 → 내 기록 매장 목록·핀 점수 다시 계산
          onReviewDeleted={() => loadBookmarks().then(refresh)}
        />
      )}

      {adding && (
        <AddPlacePanel
          initialName={addingName}
          pinFill={pinFill}
          onUsePin={fillAddressFromPin}
          onLocateAddress={locateAddress}
          mode={addPanelMode}
          onModeChange={setAddPanelMode}
          onCancel={() => setAddingName(null)} onSubmit={submitNewPlace} />
      )}

      {loginPrompt && <LoginRequiredDialog {...loginPrompt} onClose={() => setLoginPrompt(null)} />}
    </div>
  );
}
