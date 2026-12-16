"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, Check, ChevronDown, Expand, Home, LocateFixed, MapPin, Search } from "lucide-react";
import { NATION_TAB, NEARBY_TAB, OTHER_TAB, TOWN_TAB, exploreHref, homeTabOf } from "@/lib/homeRegions";
import { loadDongs, readLocalTown, stepInfo, townSummary, type DongEntry, type MyTown, type TownStep } from "@/lib/myTown";
import {
  otherFullName,
  readSessionRegion,
  regionMatcher,
  writeSessionRegion,
  type OtherRegion,
} from "@/lib/otherRegion";
import { MENU_CATEGORIES } from "@/lib/menuCategories";
import { CATEGORIES, categoryLabel } from "@/lib/categories";
import { compareRating, ratingTier } from "@/lib/ratingTier";
import { distanceMeters, formatDistance } from "@/lib/places";
import { shortAddress } from "@/lib/placeSearch";
import {
  FALLBACK,
  fetchFeed,
  fetchNearbyCount,
  fetchNearbyPage,
  filterKey,
  type FeedFilter,
  type FeedItem,
  type Point,
} from "@/lib/exploreFeed";
import { createNationPager, fetchNationEstimate, type NationPager } from "@/lib/nationFeed";
import { fetchBookmarkCounts } from "@/lib/placeRankings";
import { createClient } from "@/lib/supabase/client";
import RatingBadge from "@/components/RatingBadge";
import LocationPermissionGuide from "@/components/LocationPermissionGuide";
import MyTownSheet from "@/components/home/MyTownSheet";
import OtherRegionSheet from "@/components/home/OtherRegionSheet";

type Mode = "category" | "menu";
type Sort = "rating" | "distance" | "reviews" | "bookmarks";
/** checking: 권한 확인 중 · prompt: 아직 안 물어봄 · denied: 거부 · locating: 찾는 중 · ok · error · unsupported */
type GeoState = "checking" | "prompt" | "denied" | "locating" | "ok" | "error" | "unsupported";

const TYPE_TABS = ["전체", ...CATEGORIES];
const PAGE = 15;
const SORTS: { key: Sort; label: string }[] = [
  { key: "rating", label: "별점 순" },
  { key: "distance", label: "거리 순" },
  { key: "reviews", label: "리뷰 개수 순" },
  { key: "bookmarks", label: "찜 많은 순" },
];
/** '내 주변' 반경 슬라이더 (km) — 0.5km 단위, 기본 3.0km. 반경 null = 전체 (제한 없음) */
const RADIUS_MIN = 0.5;
const RADIUS_STEP = 0.5;
const DEFAULT_RADIUS = 3;
/** 슬라이더 최댓값 = 미리 불러오는 범위 — 0.5~10km 는 한 번만 불러와 드래그 중 다시 조회하지 않는다 */
const MAX_RADIUS_KM = 10;
/** 드래그를 멈춘 뒤 리스트에 반영하기까지 (손을 떼면 바로) */
const RADIUS_DEBOUNCE_MS = 250;
/** 반경 넓히기 버튼이 제안하는 다음 단계 */
const WIDEN_STEPS = [1, 3, 5, MAX_RADIUS_KM];
/** 반경 안 매장이 이보다 적으면 '반경 넓히기' 안내 */
const FEW_RESULTS = 5;
/** 매장 거리순 페이지 누적 상태 ('내 주변' 반경 안 · '전국') */
type NearbyState = {
  key: string;
  items: FeedItem[];
  /** DB 에서 받은 행 수 (다음 페이지 시작 위치) */
  offset: number;
  /** 여기까지의 거리(m)는 빠짐없이 받음 */
  frontier: number;
  done: boolean;
  /** nearby_places.sql 미실행 → 예전 방식 */
  unsupported: boolean;
  /** 반경 안 전체 매장 수 (모르면 null). 전국은 어림값 */
  total: number | null;
  loading: boolean;
  /** 전국: 이어 받기 (lib/nationFeed.ts) */
  pager?: NationPager;
};
const emptyNearby = (key: string): NearbyState => ({
  key,
  items: [],
  offset: 0,
  frontier: 0,
  done: false,
  unsupported: false,
  total: null,
  loading: false,
});
const radiusLabel = (km: number | null) => (km === null ? "전체" : `${km.toFixed(1)}km`);

/**
 * 배민 스타일 카테고리 식당 리스트.
 *  - 상단(고정): ← 지역명 · 🔍 / 카테고리 가로 탭 / 정렬 칩 (별점 · 거리 · 리뷰 개수)
 *  - 카드: 사진(대표 사진 → 최신 리뷰 사진, 최대 2장) · 상호명 · 별점(공식/참고) + 리뷰어 수 · 거리 · 카테고리 · 동네
 */
export default function ExploreView({
  region: regionParam,
  mode: modeParam,
  value: valueParam,
  town: townParam,
  other: otherParam,
}: {
  region: string | null;
  mode: string | null;
  value: string | null;
  /** 우리 동네 (주소의 town · sido · sgg · lat · lng · step). 없으면 이 기기에 저장된 동네 */
  town: MyTown | null;
  /** 다른 지역 (주소의 rk · rname · rsido · rsgg · olat · olng · okm). 없으면 이 탭 세션의 다른 지역 */
  other: OtherRegion | null;
}) {
  const router = useRouter();
  // 옛 시·도 탭 주소(region=서울 등)는 '내 주변'으로
  const regionKey = homeTabOf(regionParam) ?? NEARBY_TAB;
  const mode: Mode = modeParam === "menu" ? "menu" : "category";
  const nearbyTab = regionKey === NEARBY_TAB;
  const nationTab = regionKey === NATION_TAB;
  // 우리 동네: 동 중심 좌표 + 범위 반경으로 조회 (동 이름 문자열이 아니라 좌표라 행정동·법정동 차이로 빠지는 매장 없음)
  const townTab = regionKey === TOWN_TAB;
  /** 이 기기에 저장된 동네 (undefined = 아직 읽기 전) */
  const [storedTown, setStoredTown] = useState<MyTown | null | undefined>(undefined);
  useEffect(() => {
    Promise.resolve().then(() => setStoredTown(readLocalTown()));
  }, []);
  const town = townParam ?? storedTown ?? null;
  const [townSheetOpen, setTownSheetOpen] = useState(false);
  const townKm = townTab && town ? stepInfo(town.step).km : null;
  // 다른 지역: 여행 · 약속용 임시 지역 (세션에만 — 우리동네 저장값과 별개). 시·도 · 시·군·구는 '가장 가까운 행정동'으로 판정
  const otherTab = regionKey === OTHER_TAB;
  const [storedOther, setStoredOther] = useState<OtherRegion | null | undefined>(undefined);
  useEffect(() => {
    Promise.resolve().then(() => setStoredOther(readSessionRegion()));
  }, []);
  const other = otherTab ? (otherParam ?? storedOther ?? null) : null;
  const [otherSheetOpen, setOtherSheetOpen] = useState(false);
  const [dongs, setDongs] = useState<DongEntry[] | null>(null);
  const needDongs = !!other && other.kind !== "area";
  useEffect(() => {
    if (!needDongs) return;
    let cancelled = false;
    loadDongs()
      .then((list) => !cancelled && setDongs(list))
      .catch((e) => console.error("[ExploreView] 지역 데이터 불러오기 실패", e));
    return () => {
      cancelled = true;
    };
  }, [needDongs]);
  const otherMatch = useMemo(() => (other ? regionMatcher(other, dongs) : null), [other, dongs]);
  // '내 주변'·'전국'은 내 위치 기준
  const gpsMode = !townTab && !otherTab;

  const tabs =
    mode === "category"
      ? TYPE_TABS.map((c) => ({ key: c, label: c }))
      : MENU_CATEGORIES.map((m) => ({ key: m.key, label: m.label }));
  const validValue = (v: string | null) => {
    // 옛 주소(value=기타)도 '글로벌·아시안' 탭으로
    const key = mode === "category" ? categoryLabel(v) : v;
    return key && tabs.some((t) => t.key === key) ? key : tabs[0].key;
  };
  const [value, setValue] = useState(() => validValue(valueParam));
  // Cache Components 는 화면을 떠나도 상태를 그대로 보관한다(Activity). 그래서 홈에서 다른 카테고리를 눌러
  // 주소(value·mode)가 바뀌면 이전 탭이 남아 있지 않도록, 주소 값이 바뀔 때 탭을 다시 맞춘다 (렌더 중 이전 값 비교)
  const paramKey = `${mode}|${valueParam ?? ""}`;
  const [seenParamKey, setSeenParamKey] = useState(paramKey);
  if (seenParamKey !== paramKey) {
    setSeenParamKey(paramKey);
    setValue(validValue(valueParam));
  }
  const menu = MENU_CATEGORIES.find((m) => m.key === value) ?? MENU_CATEGORIES[0];
  const filter: FeedFilter = mode === "category" ? { kind: "type", category: value } : { kind: "menu", menu };

  const [geo, setGeo] = useState<GeoState>("checking");
  const [userPos, setUserPos] = useState<Point | null>(null);
  const [guideOpen, setGuideOpen] = useState(false);
  /** null = 기본 (내 위치를 알면 거리 순, 아니면 별점 순) */
  const [sortChoice, setSortChoice] = useState<Sort | null>(null);
  /** '내 주변' 탭 리스트에 적용된 반경(km), null = 전체 */
  const [radius, setRadius] = useState<number | null>(DEFAULT_RADIUS);
  /** 슬라이더에 보이는 값 — 드래그 중에는 이것만 바뀌고, 멈추거나 손을 떼면 radius 로 반영 */
  const [draftRadius, setDraftRadius] = useState(DEFAULT_RADIUS);
  const radiusTimer = useRef<number | undefined>(undefined);
  /** 반경 슬라이더 패널 — 기본은 접힘, [반경 ▾] 로 열고 닫는다 */
  const [radiusOpen, setRadiusOpen] = useState(false);
  /** 매장별 전체 찜 수 (찜 많은 순을 고르면 지금 목록 매장만 받아 둔다, supabase/hot_bookmarks.sql) */
  const [bookmarkCounts, setBookmarkCounts] = useState<Map<string, number>>(() => new Map());
  const bookmarkAsked = useRef(new Set<string>());
  /** 정렬 선택 메뉴 */
  const [sortMenuOpen, setSortMenuOpen] = useState(false);
  const sortMenuRef = useRef<HTMLDivElement>(null);

  // 정렬 메뉴: 바깥을 누르거나 Esc 면 닫기
  useEffect(() => {
    if (!sortMenuOpen) return;
    const onDown = (e: PointerEvent) => {
      if (!sortMenuRef.current?.contains(e.target as Node)) setSortMenuOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setSortMenuOpen(false);
    document.addEventListener("pointerdown", onDown);
    window.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [sortMenuOpen]);
  useEffect(() => () => window.clearTimeout(radiusTimer.current), []);
  const [visible, setVisible] = useState(PAGE);
  const [result, setResult] = useState<{ key: string; items: FeedItem[] | null } | null>(null);
  const cache = useRef(new Map<string, FeedItem[]>());
  /** '내 주변' 반경 안 매장을 가까운 순으로 나눠 받은 결과 (리뷰 없는 매장까지 빠짐없이) */
  const [nearby, setNearby] = useState<NearbyState | null>(null);
  const nearbyCache = useRef(new Map<string, NearbyState>());
  const activeTabRef = useRef<HTMLButtonElement>(null);

  const locate = useCallback(() => {
    if (!("geolocation" in navigator)) return setGeo("unsupported");
    setGeo("locating");
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setGeo("ok");
        setUserPos({ lat: pos.coords.latitude, lng: pos.coords.longitude });
      },
      (err) => {
        if (err.code === err.PERMISSION_DENIED) {
          setGeo("denied");
          setGuideOpen(true);
        } else setGeo("error");
      },
      { enableHighAccuracy: false, timeout: 10_000, maximumAge: 60_000 },
    );
  }, [setGuideOpen]);

  // 처음: 위치 권한이 이미 허용돼 있으면 바로 찾고, 아니면 묻지 않는다
  useEffect(() => {
    let cancelled = false;
    Promise.resolve().then(async () => {
      if (!("geolocation" in navigator)) return !cancelled && setGeo("unsupported");
      try {
        const status = await navigator.permissions?.query({ name: "geolocation" });
        if (cancelled) return;
        if (status?.state === "granted") return locate();
        setGeo(status?.state === "denied" ? "denied" : "prompt");
      } catch {
        if (!cancelled) setGeo("prompt");
      }
    });
    return () => {
      cancelled = true;
    };
  }, [locate]);

  // 선택한 탭이 보이도록 가로 스크롤 + 주소 맞추기 (뒤로가기 시 같은 탭 · 같은 동네로)
  const townForUrl = townTab ? town : null;
  useEffect(() => {
    activeTabRef.current?.scrollIntoView({ inline: "center", block: "nearest" });
    window.history.replaceState(window.history.state, "", exploreHref(regionKey, mode, value, { town: townForUrl, other }));
  }, [regionKey, mode, value, townForUrl, other]);

  // 목록 기준 좌표: 내 주변·전국 = 내 위치(없으면 서울시청) / 우리 동네 = 동 중심 좌표
  const waitingGps = gpsMode && (geo === "checking" || geo === "locating") && !userPos;
  const center: Point | null = townTab
    ? town && { lat: town.lat, lng: town.lng }
    : otherTab
      ? other && { lat: other.lat, lng: other.lng }
      : waitingGps
      ? null
      : (userPos ?? FALLBACK);
  // '내 주변': 리뷰 있는 매장을 반경 10km 까지 (전체면 제한 없이) / 우리 동네: 범위 반경까지 / 전국: 제한 없이
  const reviewedKm: number | null | undefined = nearbyTab
    ? radius === null
      ? null
      : MAX_RADIUS_KM
    : nationTab
      ? null
      : (townKm ?? (other ? other.km : undefined));
  const fetchKey = center
    ? `${center.lat.toFixed(4)},${center.lng.toFixed(4)}|${filterKey(filter)}|r:${reviewedKm === undefined ? "-" : (reviewedKm ?? "all")}${nationTab ? "|nation" : ""}`
    : null;

  useEffect(() => {
    if (!center || !fetchKey) return;
    const cached = cache.current.get(fetchKey);
    if (cached) {
      Promise.resolve().then(() => setResult({ key: fetchKey, items: cached }));
      return;
    }
    let cancelled = false;
    fetchFeed(center, filter, reviewedKm, !nationTab)
      .then((items) => {
        cache.current.set(fetchKey, items);
        if (!cancelled) setResult({ key: fetchKey, items });
      })
      .catch((e) => {
        console.error("[ExploreView] 매장 조회 실패", e);
        if (!cancelled) setResult({ key: fetchKey, items: null });
      });
    return () => {
      cancelled = true;
    };
    // 좌표·필터 값(fetchKey)이 바뀔 때만 다시 조회
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fetchKey]);

  // '내 주변' + 반경: 반경 안 매장을 가까운 순으로 100곳씩 (리뷰 없는 매장 포함) — 반경이 바뀌면 처음부터
  // '전국': 반경 제한 없이 가까운 순으로 전국 끝까지 이어 받는다
  const nearbyKey = !fetchKey ? null : nationTab ? fetchKey : nearbyTab && radius !== null ? `${fetchKey}|${radius}` : null;
  const nearbyCur = nearby?.key === nearbyKey ? nearby : null;

  const loadNearby = useCallback(
    async (key: string, base: NearbyState | null) => {
      if (!center) return;
      if (nationTab) {
        const pager = base?.pager ?? createNationPager(center, filter);
        const start: NearbyState = { ...(base ?? emptyNearby(key)), pager };
        setNearby({ ...start, loading: true });
        try {
          const [page, total] = await Promise.all([pager.next(), base ? base.total : fetchNationEstimate(filter)]);
          const seen = new Set(start.items.map((p) => p.id));
          const items = [...start.items];
          for (const p of page.items) {
            if (seen.has(p.id)) continue;
            seen.add(p.id);
            items.push(p);
          }
          const { frontier, done } = page;
          const next: NearbyState = { ...start, items, offset: items.length, frontier, done, total, loading: false };
          nearbyCache.current.set(key, next);
          setNearby((cur) => (cur?.key === key ? next : cur));
        } catch (e) {
          // 끝난 것으로 치지 않는다 — [더 보기] · [다시 시도] 로 같은 자리부터 이어 받기
          console.warn("[ExploreView] 전국 매장 조회 실패", e);
          setNearby((cur) => (cur?.key === key ? { ...start, loading: false } : cur));
        }
        return;
      }
      if (radius === null) return;
      const offset = base?.offset ?? 0;
      setNearby({ ...(base ?? emptyNearby(key)), loading: true });
      try {
        const [page, total] = await Promise.all([
          fetchNearbyPage(center, filter, radius, offset),
          base ? Promise.resolve(base.total) : fetchNearbyCount(center, filter, radius),
        ]);
        const prev = base?.items ?? [];
        const seen = new Set(prev.map((p) => p.id));
        const next: NearbyState = {
          key,
          items: [...prev, ...page.items.filter((p) => !seen.has(p.id))],
          offset: offset + page.raw,
          frontier: page.done ? Infinity : page.lastDistance,
          done: page.done,
          unsupported: page.unsupported,
          total,
          loading: false,
        };
        nearbyCache.current.set(key, next);
        setNearby((cur) => (cur?.key === key ? next : cur));
      } catch (e) {
        // 시간 초과 등: 받은 데까지로 마무리 (리뷰 있는 매장은 따로 모아 두었으므로 그대로 보인다)
        console.warn("[ExploreView] 반경 매장 조회 실패", e);
        setNearby((cur) => (cur?.key === key ? { ...cur, loading: false, done: true, frontier: Infinity } : cur));
      }
    },
    // center·filter 는 nearbyKey 에 담겨 있다
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [nearbyKey],
  );

  useEffect(() => {
    if (!nearbyKey) return;
    const cached = nearbyCache.current.get(nearbyKey);
    if (cached) {
      Promise.resolve().then(() => setNearby(cached));
      return;
    }
    loadNearby(nearbyKey, null);
  }, [nearbyKey, loadNearby]);

  // 목록이 바뀌면 처음부터 (이전 값과 비교해 렌더 중에 맞춘다)
  const [seenKey, setSeenKey] = useState(fetchKey);
  if (seenKey !== fetchKey) {
    setSeenKey(fetchKey);
    setVisible(PAGE);
  }

  // 거리 기준
  //  - 내 주변 · 전국: 내 위치 (모르면 거리 표시 없음 — 서울시청에서 잰 거리를 내 거리로 오해하지 않게)
  //  - 우리동네: 내가 그 범위 안에 있으면 내 위치, 아니면 동 중심 (멀리서 보면 "241km" 처럼 모두 같은 거리가 되므로)
  //  - 다른 지역: 내가 그 지역 안에 있을 때만 내 위치, 아니면 거리 표시 없음
  const userInTown = !!userPos && !!center && townKm !== null && distanceMeters(center, userPos) <= townKm * 1000;
  const userInOther = !!userPos && !!otherMatch && otherMatch(userPos);
  const distanceFrom: Point | null = townTab
    ? userInTown
      ? userPos
      : center
    : otherTab
      ? userInOther
        ? userPos
        : null
      : userPos;
  /** '내 주변'인데 위치를 몰라 서울시청 주변을 대신 보여 주는 중 */
  const nearFallback = nearbyTab && !userPos;
  // 기본 정렬: 내 주변 · 전국은 내 위치를 알면 거리 순, 우리동네 · 다른 지역은 별점 순 (지역 맛집 보기)
  const sort: Sort =
    sortChoice === "distance" && !distanceFrom
      ? "rating"
      : (sortChoice ?? (userPos && !townTab && !otherTab ? "distance" : "rating"));

  /** 내 위치가 필요한 선택(거리 순 · 반경)인데 모르면: 이미 거부했으면 켜는 방법 안내, 아니면 위치 요청 */
  function askLocationIfNeeded() {
    if (userPos) return;
    if (geo === "denied") setGuideOpen(true);
    else if (geo !== "unsupported" && geo !== "locating") locate();
  }

  function chooseSort(s: Sort) {
    if (s === "distance") askLocationIfNeeded();
    setSortChoice(s);
    window.scrollTo({ top: 0 });
  }

  /** 반경을 리스트에 반영 (null = 전체) */
  function chooseRadius(km: number | null) {
    window.clearTimeout(radiusTimer.current);
    if (km !== null) {
      setDraftRadius(km);
      askLocationIfNeeded();
    }
    if (km === radius) return;
    setRadius(km);
    setVisible(PAGE);
    window.scrollTo({ top: 0 });
  }

  /** 슬라이더 움직이는 중: 숫자는 바로, 리스트는 잠깐 멈추면 */
  function slideRadius(km: number) {
    // '전체' 상태에서 슬라이더를 잡으면 바로 반경 제한으로 돌아온다
    if (radius === null) return chooseRadius(km);
    setDraftRadius(km);
    window.clearTimeout(radiusTimer.current);
    radiusTimer.current = window.setTimeout(() => chooseRadius(km), RADIUS_DEBOUNCE_MS);
  }

  // '내 주변' 거리순 첫 페이지를 받는 중이면 아직 로딩 — 받기 전엔 frontier 가 0 이라 목록이 비어 "매장이 없어요"로 보이던 문제
  const firstNearbyLoading = !!nearbyCur && !nearbyCur.unsupported && nearbyCur.loading && nearbyCur.offset === 0;
  // 다른 지역(시·도 · 시·군·구)은 동 데이터가 와야 지역 판정을 할 수 있다
  const loading = !fetchKey || result?.key !== fetchKey || (!!other && !otherMatch) || firstNearbyLoading;
  const items = loading ? null : (result?.items ?? null);
  // '내 주변' 반경: 기준 좌표(내 위치, 모르면 서울시청)에서 직선거리로 자른다 — 정렬은 반경 안 매장끼리만
  const radiusM = nearbyTab && radius !== null && center ? radius * 1000 : null;
  const radiusText = `${nearFallback ? `${FALLBACK.label} ` : ""}${radiusLabel(radius)}`;
  // 다음 단계 반경 (10km 면 undefined → '전체' 만 제안)
  const nextRadius = nearbyTab && radius !== null ? WIDEN_STEPS.find((km) => km > radius) : undefined;
  // 거리순 페이지를 쓸 수 있으면: 리뷰 있는 매장(별점·사진 포함, 반경 안 전부) + 가까운 순으로 받은 나머지 매장.
  // 아직 안 받은 먼 곳(frontier 너머)은 거리 순일 때만 가린다 — 가까운 매장이 나중에 끼어드는 일이 없도록
  const paged = (nationTab || radiusM !== null) && nearbyCur && !nearbyCur.unsupported ? nearbyCur : null;
  const merged: FeedItem[] | null =
    items && paged
      ? (() => {
          const rated = items.filter((p) => p.reviewer_count > 0 || p.review_count > 0);
          const ids = new Set(rated.map((p) => p.id));
          return [...rated, ...paged.items.filter((p) => !ids.has(p.id))];
        })()
      : items;
  const frontier = paged && sort === "distance" ? paged.frontier : Infinity;
  // 찜 많은 순: 목록에 새로 들어온 매장의 찜 수만 받아 온다 (이미 물어본 매장은 건너뜀)
  const mergedIds = useMemo(() => merged?.map((p) => p.id) ?? [], [merged]);
  useEffect(() => {
    if (sort !== "bookmarks") return;
    const ids = mergedIds.filter((id) => !bookmarkAsked.current.has(id));
    if (ids.length === 0) return;
    ids.forEach((id) => bookmarkAsked.current.add(id));
    fetchBookmarkCounts(createClient(), ids).then(({ counts }) => {
      if (counts.size > 0) setBookmarkCounts((prev) => new Map([...prev, ...counts]));
    });
  }, [sort, mergedIds]);
  const withDistance = merged
    ?.map((p) => ({ ...p, distance: distanceFrom ? distanceMeters(distanceFrom, p) : undefined }))
    .filter((p) => radiusM === null || !center || distanceMeters(center, p) <= radiusM)
    // 우리 동네: 동 중심에서 범위 반경 안 (내 위치와 무관)
    .filter((p) => townKm === null || !center || distanceMeters(center, p) <= townKm * 1000)
    // 다른 지역: 그 시·도 / 시·군·구 / 상권 안
    .filter((p) => !otherMatch || otherMatch(p))
    .filter((p) => (p.distance ?? 0) <= frontier);
  const byDistance = (a: FeedItem, b: FeedItem) => (a.distance ?? 0) - (b.distance ?? 0);
  const bookmarksOf = (p: FeedItem) => bookmarkCounts.get(p.id) ?? 0;
  const sorted = withDistance
    ? [...withDistance].sort((a, b) =>
        sort === "distance"
          ? byDistance(a, b)
          : sort === "reviews"
            ? b.review_count - a.review_count || compareRating(a, b) || byDistance(a, b)
            : sort === "bookmarks"
              ? // 찜 수 → 동점이면 공식 별점 높은 순
                bookmarksOf(b) - bookmarksOf(a) || compareRating(a, b) || byDistance(a, b)
              : compareRating(a, b) || byDistance(a, b),
      )
    : null;
  const valueLabel = tabs.find((t) => t.key === value)?.label ?? value;
  // 반경 안 매장 수: 다 받았으면 목록 수, 아직이면 DB 가 센 수 (업종 상호명 검사로 몇 곳 차이 날 수 있음)
  const canLoadMore = !!paged && !paged.done;
  const shownCount = sorted ? (canLoadMore && paged.total !== null ? Math.max(paged.total, sorted.length) : sorted.length) : 0;

  // 전국: 정확한 수 대신 어림값 (모르면 지금까지 받은 수)
  const countText = !sorted
    ? ""
    : nationTab && canLoadMore
      ? paged.total !== null && paged.total > sorted.length
        ? `약 ${(Math.ceil(paged.total / 100) * 100).toLocaleString("ko-KR")}곳`
        : `${sorted.length.toLocaleString("ko-KR")}곳 이상`
      : `${shownCount.toLocaleString("ko-KR")}곳`;

  function showMore() {
    setVisible((v) => v + PAGE);
    // 받아 둔 매장이 곧 바닥나면 다음 100곳을 미리
    if (paged && canLoadMore && !paged.loading && sorted && visible + PAGE * 2 > sorted.length) loadNearby(paged.key, paged);
  }

  /** 우리 동네 범위 바꾸기 / 다른 동네로 → 같은 카테고리로 주소를 바꿔 다시 조회 */
  function goTown(t: MyTown) {
    setTownSheetOpen(false);
    setStoredTown(t);
    window.scrollTo({ top: 0 });
    router.replace(exploreHref(TOWN_TAB, mode, value, { town: t }));
  }
  /** 다른 지역 바꾸기 → 세션에만 저장하고 같은 카테고리로 다시 조회 (우리동네 저장값은 그대로) */
  function goOther(r: OtherRegion) {
    setOtherSheetOpen(false);
    writeSessionRegion(r);
    setStoredOther(r);
    window.scrollTo({ top: 0 });
    router.replace(exploreHref(OTHER_TAB, mode, value, { other: r }));
  }
  /** '내 주변' 위치를 모를 때: 저장된 동네가 있으면 바로, 없으면 설정 시트 */
  function showTownInstead() {
    if (town) goTown(town);
    else setTownSheetOpen(true);
  }
  const nextStep = town && town.step < 4 ? ((town.step + 1) as TownStep) : null;

  function goBack() {
    if (window.history.length > 1) router.back();
    else router.push("/");
  }

  return (
    <div className="min-h-full bg-white pb-8">
      {/* 고정 상단: 헤더 · 카테고리 탭 · 정렬 칩 */}
      <div className="sticky top-0 z-30 bg-white">
        <header className="flex h-14 items-center gap-1 px-2">
          <button
            type="button"
            onClick={goBack}
            aria-label="뒤로가기"
            className="flex h-11 w-11 items-center justify-center rounded-full text-gray-800 active:bg-gray-100"
          >
            <ArrowLeft size={22} />
          </button>
          {townTab && town ? (
            // 우리 동네: "고산1동 · 가까운 동네 ▾" — 누르면 범위 · 동네 다시 설정
            <button
              type="button"
              onClick={() => setTownSheetOpen(true)}
              aria-haspopup="dialog"
              className="flex min-w-0 flex-1 items-center gap-1 text-left active:opacity-70"
            >
              <h1 className="min-w-0 truncate text-[17px] font-bold">{townSummary(town)}</h1>
              <ChevronDown size={18} className="shrink-0 text-gray-500" />
            </button>
          ) : otherTab && other ? (
            // 다른 지역: "대구 수성구 ▾" — 누르면 지역 바꾸기
            <button
              type="button"
              onClick={() => setOtherSheetOpen(true)}
              aria-haspopup="dialog"
              className="flex min-w-0 flex-1 items-center gap-1 text-left active:opacity-70"
            >
              <h1 className="min-w-0 truncate text-[17px] font-bold">{otherFullName(other)}</h1>
              <ChevronDown size={18} className="shrink-0 text-gray-500" />
            </button>
          ) : (
            <h1 className="min-w-0 flex-1 truncate text-[17px] font-bold">{regionKey}</h1>
          )}
          <Link
            href="/search"
            aria-label="검색"
            className="flex h-11 w-11 items-center justify-center rounded-full text-gray-800 active:bg-gray-100"
          >
            <Search size={21} />
          </Link>
        </header>

        <nav className="border-b border-gray-200" aria-label={mode === "category" ? "업종" : "메뉴"}>
          <div className="flex overflow-x-auto px-2 [scrollbar-width:none]" role="tablist">
            {tabs.map((t) => {
              const active = t.key === value;
              return (
                <button
                  key={t.key}
                  ref={active ? activeTabRef : undefined}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => {
                    setValue(t.key);
                    window.scrollTo({ top: 0 });
                  }}
                  className={`-mb-px h-11 shrink-0 whitespace-nowrap border-b-2 px-3 text-[15px] transition-colors ${
                    active ? "border-neutral-900 font-bold text-neutral-900" : "border-transparent text-gray-400"
                  }`}
                >
                  {t.label}
                </button>
              );
            })}
          </div>
        </nav>

        {/* 한 줄 도구 막대: 왼쪽 매장 수 · 오른쪽 [반경 ▾](내 주변) · [정렬 ▾] */}
        <div className="flex h-11 items-center gap-1.5 border-b border-gray-100 px-4">
          <p className="min-w-0 flex-1 truncate text-[13px] text-gray-400" aria-live="polite">
            {countText}
          </p>

          {/* 반경 · 정렬 버튼은 다른 사람 기록 화면(UserReviewsPage)의 '최신순 ▾' 와 같은 글자 버튼 */}
          {nearbyTab && (
            <button
              type="button"
              onClick={() => {
                setSortMenuOpen(false);
                setRadiusOpen((o) => !o);
              }}
              aria-expanded={radiusOpen}
              aria-controls="radius-panel"
              aria-label={`주변 반경 ${radius === null ? "전체" : `${radiusLabel(draftRadius)} 이내`} · 바꾸기`}
              className="flex h-10 shrink-0 items-center gap-0.5 rounded-full px-3 text-[13px] font-medium tabular-nums text-gray-700 active:bg-gray-100"
            >
              {radius === null ? "전체" : radiusLabel(draftRadius)}
              <ChevronDown size={15} className={`transition-transform ${radiusOpen ? "rotate-180" : ""}`} />
            </button>
          )}

          {/* 정렬: 버튼 하나 → 작은 선택 메뉴 (바깥을 누르거나 Esc 면 닫힘) */}
          <div ref={sortMenuRef} className="relative -mr-2 shrink-0">
            <button
              type="button"
              onClick={() => setSortMenuOpen((v) => !v)}
              aria-haspopup="menu"
              aria-expanded={sortMenuOpen}
              className="flex h-10 items-center gap-0.5 rounded-full px-3 text-[13px] font-medium text-gray-700 active:bg-gray-100"
            >
              {SORTS.find((s) => s.key === sort)?.label}
              <ChevronDown size={15} className={`transition-transform ${sortMenuOpen ? "rotate-180" : ""}`} />
            </button>
            {sortMenuOpen && (
              <ul
                role="menu"
                className="absolute right-2 top-11 z-40 w-40 overflow-hidden rounded-xl border border-gray-200 bg-white py-1 shadow-[0_8px_24px_rgba(0,0,0,0.08)]"
              >
                {SORTS.map((s) => (
                  <li key={s.key} role="none">
                    <button
                      type="button"
                      role="menuitemradio"
                      aria-checked={sort === s.key}
                      onClick={() => {
                        setSortMenuOpen(false);
                        chooseSort(s.key);
                      }}
                      className={`flex h-11 w-full items-center justify-between px-4 text-left text-sm active:bg-gray-50 ${
                        sort === s.key ? "font-semibold text-gray-900" : "text-gray-600"
                      }`}
                    >
                      {s.label}
                      {sort === s.key && <Check size={15} className="text-gray-900" />}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>

        {/* 반경 패널 — [반경 ▾] 를 누를 때만 펼침 (0.5~10km · 0.5km 단위 · 전체) */}
        {nearbyTab && radiusOpen && (
          <div id="radius-panel" className="border-b border-gray-100 bg-gray-50/70 px-4 pb-2.5 pt-2">
            <div className="flex items-center justify-between">
              <p className="text-[13px] text-gray-500">
                반경{" "}
                <span className={`font-bold tabular-nums ${radius === null ? "text-gray-900" : "text-orange-600"}`}>
                  {radius === null ? "전체" : `${radiusLabel(draftRadius)} 이내`}
                </span>
              </p>
              <button
                type="button"
                role="switch"
                aria-checked={radius === null}
                onClick={() => chooseRadius(radius === null ? draftRadius : null)}
                className={`h-7 rounded-full border px-3 text-xs transition-colors ${
                  radius === null
                    ? "border-neutral-900 bg-neutral-900 font-semibold text-white"
                    : "border-gray-200 bg-white text-gray-600 active:bg-gray-50"
                }`}
              >
                전체
              </button>
            </div>
            <input
              type="range"
              min={RADIUS_MIN}
              max={MAX_RADIUS_KM}
              step={RADIUS_STEP}
              value={draftRadius}
              aria-label="주변 반경 (km)"
              aria-valuetext={radius === null ? "전체" : `${radiusLabel(draftRadius)} 이내`}
              // 전체 상태에서 슬라이더를 움직이면 다시 반경 제한으로
              onChange={(e) => slideRadius(Number(e.target.value))}
              onPointerUp={(e) => chooseRadius(Number(e.currentTarget.value))}
              onKeyUp={(e) => chooseRadius(Number(e.currentTarget.value))}
              className={`h-7 w-full cursor-pointer accent-orange-500 transition-opacity ${radius === null ? "opacity-40" : ""}`}
            />
            <div className="flex justify-between text-[11px] tabular-nums text-gray-400" aria-hidden>
              <span>{RADIUS_MIN}km</span>
              <span>5km</span>
              <span>{MAX_RADIUS_KM}km</span>
            </div>
          </div>
        )}
      </div>

      {/* '내 주변'인데 위치를 모를 때: 거리는 숨기고, 우리동네 기준으로 보기를 먼저 권한다 */}
      {nearFallback && geo === "locating" && (
        <p role="status" className="mx-4 mt-2 flex items-center gap-2 rounded-2xl bg-orange-50 px-4 py-3 text-xs text-gray-600">
          <MapPin size={16} className="shrink-0 text-orange-500" /> 내 위치를 찾고 있어요…
        </p>
      )}
      {nearFallback && geo !== "checking" && geo !== "locating" && (
        <section className="mx-4 mt-2 rounded-2xl bg-orange-50 p-4" aria-label="위치 안내">
          <p className="text-sm font-bold text-gray-900">
            {geo === "unsupported" ? "이 기기에서는 내 위치를 쓸 수 없어요" : "아직 내 위치를 몰라요"}
          </p>
          <p className="mt-1 text-xs leading-relaxed text-gray-600">
            지금은 <b className="font-semibold text-gray-800">{FALLBACK.label} 기준</b>으로 찾은 매장이라 거리를 표시하지 않아요.{" "}
            {town ? `${town.dong} 기준으로 볼까요?` : "우리동네를 설정하면 동네 매장을 볼 수 있어요."}
          </p>
          <div className="mt-3 flex gap-2">
            <button
              type="button"
              onClick={showTownInstead}
              className="flex h-11 min-w-0 flex-1 items-center justify-center gap-1.5 rounded-xl bg-orange-500 px-3 text-[13px] font-semibold text-white active:bg-orange-600"
            >
              <Home size={15} className="shrink-0" />
              <span className="truncate">{town ? `${town.dong} 보기` : "우리동네 설정하기"}</span>
            </button>
            {geo !== "unsupported" && (
              <button
                type="button"
                onClick={geo === "denied" ? () => setGuideOpen(true) : locate}
                className="flex h-11 shrink-0 items-center justify-center gap-1.5 rounded-xl border border-orange-200 bg-white px-3 text-[13px] font-semibold text-gray-700 active:bg-orange-100"
              >
                <LocateFixed size={15} /> {geo === "denied" ? "위치 켜는 방법" : "내 위치 찾기"}
              </button>
            )}
          </div>
        </section>
      )}

      {/* 우리 동네가 아직 없을 때 */}
      {townTab && !town && storedTown !== undefined && (
        <div className="px-6 py-16 text-center">
          <p className="text-sm text-gray-500">아직 우리동네를 설정하지 않았어요.</p>
          <button
            type="button"
            onClick={() => setTownSheetOpen(true)}
            className="mt-4 h-10 rounded-full bg-orange-500 px-5 text-sm font-semibold text-white active:bg-orange-600"
          >
            우리동네 설정하기
          </button>
        </div>
      )}

      {/* 다른 지역을 아직 고르지 않았을 때 */}
      {otherTab && !other && storedOther !== undefined && (
        <div className="px-6 py-16 text-center">
          <p className="text-sm text-gray-500">둘러볼 지역을 골라 주세요.</p>
          <button
            type="button"
            onClick={() => setOtherSheetOpen(true)}
            className="mt-4 h-10 rounded-full bg-orange-500 px-5 text-sm font-semibold text-white active:bg-orange-600"
          >
            다른 지역 고르기
          </button>
        </div>
      )}

      {/* 식당 카드 리스트 */}
      {(townTab && !town) || (otherTab && !other) ? null : !sorted ? (
        loading ? (
          <ul className="divide-y divide-gray-100 px-4" aria-hidden>
            {Array.from({ length: 4 }, (_, i) => (
              <li key={i} className="py-4">
                <div className="h-36 animate-pulse rounded-xl bg-gray-100" />
                <div className="mt-3 h-4 w-40 animate-pulse rounded bg-gray-100" />
                <div className="mt-2 h-3 w-56 animate-pulse rounded bg-gray-100" />
              </li>
            ))}
          </ul>
        ) : (
          <p className="px-6 py-16 text-center text-sm text-gray-400">식당을 불러오지 못했어요.</p>
        )
      ) : nationTab && sorted.length === 0 && canLoadMore ? (
        <div className="px-6 py-16 text-center">
          <p className="text-sm text-gray-400">식당을 불러오지 못했어요.</p>
          <button
            type="button"
            onClick={() => loadNearby(paged.key, paged)}
            className="mt-4 h-11 rounded-full bg-gray-900 px-5 text-sm font-semibold text-white active:bg-black"
          >
            다시 시도
          </button>
        </div>
      ) : sorted.length === 0 ? (
        <div className="px-6 py-16 text-center">
          <p className="text-sm text-gray-400">
            {radiusM !== null ? `${radiusText} 안에` : townTab && town ? `${townSummary(town)} 안에` : other ? `${other.name}에` : nationTab ? "전국에" : "근처에"} 등록된{" "}
            {valueLabel} 매장이 없어요.
          </p>
          {radiusM !== null && (
            <WidenRadiusButtons next={nextRadius} onChoose={chooseRadius} className="mt-4 justify-center" />
          )}
          {townTab && town && (
            <WidenTownButtons town={town} next={nextStep} onGo={goTown} onOpen={() => setTownSheetOpen(true)} className="mt-4 justify-center" />
          )}
        </div>
      ) : (
        <>
          {/* 반경 안 매장이 적을 때: 다음 반경으로 넓히거나 전체로 */}
          {radiusM !== null && shownCount < FEW_RESULTS && (
            <div className="mx-4 mt-2 rounded-2xl bg-gray-50 px-4 py-3">
              <p className="text-xs leading-relaxed text-gray-600">
                {radiusText} 안에 {shownCount}곳뿐이에요. 반경을 넓혀 더 찾아볼까요?
              </p>
              <WidenRadiusButtons next={nextRadius} onChoose={chooseRadius} className="mt-2" />
            </div>
          )}
          {/* 우리 동네 범위 안 매장이 적을 때: 다음 단계로 넓히기 */}
          {townTab && town && nextStep && sorted.length < FEW_RESULTS && (
            <div className="mx-4 mt-2 rounded-2xl bg-gray-50 px-4 py-3">
              <p className="text-xs leading-relaxed text-gray-600">
                {townSummary(town)} 안에 {sorted.length}곳뿐이에요. 범위를 넓혀 더 찾아볼까요?
              </p>
              <WidenTownButtons town={town} next={nextStep} onGo={goTown} onOpen={() => setTownSheetOpen(true)} className="mt-2" />
            </div>
          )}
          <ul className="divide-y divide-gray-100 px-4">
            {sorted.slice(0, visible).map((p) => (
              <li key={p.id}>
                <ExploreCard item={p} bookmarks={bookmarkCounts.get(p.id) ?? 0} />
              </li>
            ))}
          </ul>
          {(visible < sorted.length || canLoadMore) && (
            <div className="px-4 pt-2">
              <button
                type="button"
                onClick={showMore}
                disabled={visible >= sorted.length && !!paged?.loading}
                className="h-11 w-full rounded-xl border border-gray-200 text-sm font-medium text-gray-600 active:bg-gray-50 disabled:text-gray-400"
              >
                {visible >= sorted.length && paged?.loading
                  ? "불러오는 중..."
                  : nationTab && canLoadMore
                    ? "더 보기"
                    : `더 보기 (${Math.max(shownCount - visible, 0).toLocaleString("ko-KR")}곳)`}
              </button>
            </div>
          )}
        </>
      )}

      {guideOpen && <LocationPermissionGuide onClose={() => setGuideOpen(false)} />}
      {townSheetOpen && <MyTownSheet initial={town} onClose={() => setTownSheetOpen(false)} onSaved={goTown} />}
      {otherSheetOpen && <OtherRegionSheet current={other} onClose={() => setOtherSheetOpen(false)} onSelect={goOther} />}
    </div>
  );
}

/** 우리 동네 범위 넓히기: [다음 단계로 넓히기] (넓은 동네면 생략) + [범위 · 동네 설정] */
function WidenTownButtons({
  town,
  next,
  onGo,
  onOpen,
  className = "",
}: {
  town: MyTown;
  next: TownStep | null;
  onGo: (t: MyTown) => void;
  onOpen: () => void;
  className?: string;
}) {
  return (
    <div className={`flex gap-2 ${className}`}>
      {next && (
        <button
          type="button"
          onClick={() => onGo({ ...town, step: next })}
          className="flex h-9 shrink-0 items-center gap-1 rounded-full bg-gray-900 px-3.5 text-xs font-semibold text-white active:bg-black"
        >
          <Expand size={14} /> {stepInfo(next).label}로 넓히기
        </button>
      )}
      <button
        type="button"
        onClick={onOpen}
        className="flex h-9 shrink-0 items-center rounded-full border border-gray-300 bg-white px-3.5 text-xs font-semibold text-gray-700 active:bg-gray-50"
      >
        범위 · 동네 설정
      </button>
    </div>
  );
}

/** 반경 넓히기: [다음 단계 km 로 넓히기] (10km 면 생략) + [전체 보기] */
function WidenRadiusButtons({
  next,
  onChoose,
  className = "",
}: {
  next: number | undefined;
  onChoose: (km: number | null) => void;
  className?: string;
}) {
  return (
    <div className={`flex gap-2 ${className}`}>
      {next !== undefined && (
        <button
          type="button"
          onClick={() => onChoose(next)}
          className="flex h-9 shrink-0 items-center gap-1 rounded-full bg-gray-900 px-3.5 text-xs font-semibold text-white active:bg-black"
        >
          <Expand size={14} /> {radiusLabel(next)}로 넓히기
        </button>
      )}
      <button
        type="button"
        onClick={() => onChoose(null)}
        className="flex h-9 shrink-0 items-center rounded-full border border-gray-300 bg-white px-3.5 text-xs font-semibold text-gray-700 active:bg-gray-50"
      >
        전체 보기
      </button>
    </div>
  );
}

/** 카드: (사진 1~2장) · 상호명 · 별점 + 리뷰어 수 · 거리 · 카테고리 · 동네 */
function ExploreCard({ item: p, bookmarks }: { item: FeedItem; bookmarks: number }) {
  const tier = ratingTier(p);
  const area = shortAddress(p);
  return (
    <Link href={`/places/${p.id}`} className="block py-4 active:opacity-80">
      {p.photos.length > 0 && (
        <div className={`mb-3 grid gap-1 overflow-hidden rounded-xl ${p.photos.length > 1 ? "grid-cols-2" : "grid-cols-1"}`}>
          {p.photos.map((url) => (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              key={url}
              src={url}
              alt=""
              loading="lazy"
              className={`w-full bg-gray-100 object-cover ${p.photos.length > 1 ? "h-32" : "h-40"}`}
            />
          ))}
        </div>
      )}
      <p className="truncate text-[16px] font-bold text-gray-900">{p.name}</p>
      <div className="mt-1 flex items-center gap-1.5 text-[13px]">
        <RatingBadge stats={p} size="sm" />
        {tier !== "none" && (
          <span className="text-gray-500">
            {tier === "reference" ? "참고 · " : ""}
            {p.reviewer_count}명 평가
          </span>
        )}
        {p.review_count > 0 && <span className="text-gray-400">· 리뷰 {p.review_count}</span>}
        {bookmarks > 0 && <span className="text-gray-400">· 찜 {bookmarks}</span>}
      </div>
      <p className="mt-1 truncate text-[13px] text-gray-500">
        {p.distance !== undefined && <span className="font-semibold text-gray-700">{formatDistance(p.distance)} · </span>}
        {categoryLabel(p.category)}
        {area && ` · ${area}`}
      </p>
    </Link>
  );
}
