"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Camera, CircleHelp, MapPin, Plus, Search, UserRound, X, Zap } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { PLACE_COLUMNS, formatDistance, distanceMeters, pickPlace, type Place } from "@/lib/places";
import { searchPlaces } from "@/lib/placeSearch";
import { compressImage } from "@/lib/imageCompress";
import { formatVisitDate, type VisitPrecision } from "@/lib/visitDate";
import { prefersMonthVisit } from "@/lib/preferences";
import {
  FIVE_STAR_DEMOTE_TO,
  FIVE_STAR_LIMIT,
  fetchFiveStarSlots,
  fiveStarSlotText,
  markRatingGuideSeen,
  needsSwap,
  setMyReviewRating,
  shouldShowRatingGuide,
  usesNewSlot,
  type FiveStarPlace,
  type FiveStarSlots,
} from "@/lib/ratingGuide";
import {
  MENU_NAME_MAX,
  PRICE_RANGES,
  REVIEW_COMMENT_MAX,
  fetchPlaceMenus,
  isMissingSchema,
  normalizeMenuName,
  type PlaceMenu,
  type PriceRange,
} from "@/lib/placeMenus";
import StarRatingInput from "@/components/StarRatingInput";
import RatingGuideDialog, { RatingGuideLine } from "@/components/RatingGuideDialog";
import FiveStarSwapDialog from "@/components/FiveStarSwapDialog";
import QuickRateOnboarding, { QUICK_RATE_GOAL, hasFinishedQuickRate } from "@/components/QuickRateOnboarding";
import type { PhotoTag } from "@/lib/spoonGrade";
import {
  RECOMMENDED_MENU_MAX,
  REVIEW_MEDIA_COLUMNS,
  REVIEW_PHOTO_MAX,
  reviewMenusOf,
  reviewPhotosOf,
} from "@/lib/reviewMedia";
import { hasMenuPhoto } from "@/lib/menuPhotos";
import { useMenuPhotoUpload } from "@/components/place/useMenuPhotoUpload";
import { withOptionalColumns } from "@/lib/optionalColumns";
import type { SupabaseClient } from "@supabase/supabase-js";
import { showSaveFeedback } from "@/lib/saveFeedback";
import { TASTE_UNLOCK_COUNT } from "@/components/mypage/TasteLock";
import {
  REVIEW_PHOTO_BUCKET as PHOTO_BUCKET,
  deleteMyReview,
  fetchMyPlaceRecords,
  isBareQuickRating,
  keepUndatedBehind,
  removeReviewPhotoIfUnused,
} from "@/lib/reviews";
import { categoryLabel } from "@/lib/categories";
import { currentPath, loginHref, onboardingHref } from "@/lib/loginNext";
import {
  REVIEW_SUSPENDED_MESSAGE,
  fetchUserSanctions,
  isReviewSuspendedError,
  type ActiveSanction,
} from "@/lib/sanctions";
import SanctionNotice from "@/components/SanctionNotice";

/** "12000" → 12000, 비었거나 0이면 null (place_menus.price) */
const parseMenuPrice = (s: string) => {
  const n = Number(s);
  return s && Number.isFinite(n) && n > 0 ? n : null;
};

/** 오늘 날짜 (기기 시간대 기준 YYYY-MM-DD) */
const today = () => {
  const d = new Date();
  return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
};
/** 매장 검색에서 한 번에 보여주는 최대 매장 수 */
const PLACE_SEARCH_LIMIT = 100;

const MONTH_PATTERN = /^\d{4}-(0[1-9]|1[0-2])$/;
const MULTI_NOT_READY = "사진 여러 장 · 추천 메뉴 2개 기능이 아직 준비 중이에요. 사진 1장 · 추천 메뉴 1개로 저장해 주세요.";

/** 첨부 사진 한 장: 수정 중인 리뷰에 이미 있던 사진 / 새로 고른 사진(압축본) */
type PhotoItem = { kind: "existing"; url: string } | { kind: "new"; key: string; blob: Blob; previewUrl: string };
/** 고른 추천 메뉴 (price: 새 메뉴로 등록할 때 쓸 가격, 없으면 null) */
type PickedMenu = { name: string; price: number | null };
/** 매장 검색 결과 (query: 어떤 검색어의 결과인지 — 입력 중인 검색어와 같을 때만 보여준다) */
type PlaceSearch = { query: string; items: Place[]; error: boolean };
type LastVisit = { visited_at: string; visited_precision: VisitPrecision };

/** 수정할 내 리뷰 (/write?edit=리뷰id) */
type EditRow = {
  id: string;
  rating: number;
  comment: string | null;
  photo_url: string | null;
  visited_at: string;
  visited_precision: VisitPrecision;
  visit_count: number;
  /** 새 SQL 실행 전 DB 에는 없음 → undefined */
  recommended_menu?: string | null;
  recommended_menu_2?: string | null;
  photo_urls?: string[] | null;
  price_range?: string | null;
  photo_tag?: PhotoTag | null;
  place: Place | null;
};
type Editing = {
  id: string;
  originalRating: number;
  /** 원래 사진들 (빼면 저장 후 파일 정리) */
  originalPhotoUrls: string[];
  /** 해당 칸이 DB 에 있는지 (없으면 수정 저장에서 뺀다) */
  hasMenuColumns: boolean;
  hasPhotoTag: boolean;
  hasMenu2: boolean;
  hasPhotoUrls: boolean;
  /** 원래 날짜 미지정(빠른 별점) 기록이었는지 — 정식 리뷰로 저장하면 is_quick 을 풀어 일반 가중치로 */
  wasUndated: boolean;
};

export default function WriteForm() {
  const router = useRouter();
  const [auth, setAuth] = useState<"loading" | "guest" | "ready">("loading");
  const [userId, setUserId] = useState<string | null>(null);
  /** 빠른 별점 온보딩 화면을 보여줄지 (처음 들어온 유저 / [빠른 별점 매기기] / ?quick=1) */
  const [quickRate, setQuickRate] = useState(false);
  /** 운영자가 건 리뷰 작성 제한 (새 리뷰만 막음 — 기존 기록 수정은 가능, supabase/user_sanctions.sql) */
  const [reviewBan, setReviewBan] = useState<ActiveSanction | null>(null);

  const [place, setPlace] = useState<Place | null>(null);
  const [placeQuery, setPlaceQuery] = useState("");
  const [placeSearch, setPlaceSearch] = useState<PlaceSearch | null>(null);
  /** 내 위치 (권한이 이미 허용된 경우만) — 가까운 지점을 먼저 보여주는 데 쓴다 */
  const [myPos, setMyPos] = useState<{ lat: number; lng: number } | null>(null);

  const [rating, setRating] = useState(0);
  const [comment, setComment] = useState("");
  /** 선택한 매장의 메뉴 (추천 메뉴 칩) */
  const [placeMenus, setPlaceMenus] = useState<PlaceMenu[]>([]);
  /** 고른 추천 메뉴 (최대 RECOMMENDED_MENU_MAX 개, 고른 순서대로 저장) */
  const [pickedMenus, setPickedMenus] = useState<PickedMenu[]>([]);
  /** 직접 입력 중인 메뉴 이름 */
  const [menuInput, setMenuInput] = useState("");
  /** 새 추천 메뉴의 가격 (숫자만, 선택) */
  const [menuPrice, setMenuPrice] = useState("");
  /** 2개를 넘게 고르려 할 때 안내 */
  const [menuLimitHit, setMenuLimitHit] = useState(false);
  /** 선택한 매장에 메뉴판 사진이 0장이면 true (모르면 null) */
  const [menuPhotoMissing, setMenuPhotoMissing] = useState<boolean | null>(null);
  const [menuNotice, setMenuNotice] = useState<string | null>(null);
  const [priceRange, setPriceRange] = useState<PriceRange | null>(null);
  const menuPlaceRef = useRef<string | null>(null);
  // 오늘 날짜는 브라우저에서만 계산 (cacheComponents 사전 렌더링 중 new Date() 금지)
  const [todayStr, setTodayStr] = useState("");
  const [visitedAt, setVisitedAt] = useState(""); // YYYY-MM-DD
  const [monthOnly, setMonthOnly] = useState(false);
  const [visitedMonth, setVisitedMonth] = useState(""); // YYYY-MM
  /** 날짜 미지정 기록(빠른 별점)을 수정 중 — 날짜 칸을 비워 두면 미지정 그대로 저장 */
  const [noDate, setNoDate] = useState(false);
  /** 이 매장에 남긴 내 기존 리뷰 수 (null = 아직 조회 전). 방문 횟수는 이 값 + 1 로 자동 고정 */
  const [previousCount, setPreviousCount] = useState<number | null>(null);
  /** 이 매장에 남겨 둔 별점만 있는 빠른 별점 — 저장하면 이 기록이 정식 리뷰로 바뀐다 */
  const [quickRecord, setQuickRecord] = useState<{ id: string; rating: number; visited_at: string; created_at: string } | null>(null);
  const [lastVisit, setLastVisit] = useState<LastVisit | null>(null);
  /** 첨부 사진 (최대 REVIEW_PHOTO_MAX 장, 첫 장이 대표 사진) */
  const [photos, setPhotos] = useState<PhotoItem[]>([]);
  const [photoBusy, setPhotoBusy] = useState(false);
  const [photoNotice, setPhotoNotice] = useState<string | null>(null);

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  /** 기존 리뷰 수정 중이면 그 정보 (null = 새 기록) */
  const [editing, setEditing] = useState<Editing | null>(null);
  const editingRef = useRef<string | null>(null);

  // 별점 기준 가이드 · 5.0점 5곳 한정 슬롯
  const [guideOpen, setGuideOpen] = useState(false);
  /** 첫 진입 기준표를 보여줄지 확인을 마쳤는지 — 끝나기 전엔 빠른 별점이 위치 권한을 묻지 않는다 (팝업 순서: 기준표 → 위치) */
  const [guideChecked, setGuideChecked] = useState(false);
  const [slots, setSlots] = useState<FiveStarSlots | null>(null);
  /** 5곳이 다 찼을 때 교체 후보 (null = 모달 닫힘) */
  const [swapCandidates, setSwapCandidates] = useState<FiveStarPlace[] | null>(null);
  /** 5.0 을 골랐을 때 펼친 5칸 슬롯에서 미리 고른 교체 대상 (기존 인생 맛집의 최신 리뷰 id) */
  const [swapPick, setSwapPick] = useState<string | null>(null);

  function closeGuide() {
    setGuideOpen(false);
    markRatingGuideSeen();
  }

  /** 매장 선택 → 내 기존 리뷰 수(N, 별점만 있는 빠른 별점 제외)와 마지막 방문일 조회 → N+1 번째 방문으로 자동 고정 */
  async function choosePlace(next: Place, uid: string) {
    setPlace(next);
    setPlaceQuery("");
    setPlaceSearch(null);
    setPreviousCount(null);
    setQuickRecord(null);
    setSwapPick(null);
    setLastVisit(null);
    clearMenus();
    setPlaceMenus([]);
    setMenuPhotoMissing(null);
    setMenuNotice(null);
    menuPlaceRef.current = next.id;
    // 그 사이 다른 매장으로 바꿨으면 늦게 온 결과는 버린다
    fetchPlaceMenus(createClient(), next.id).then((list) => menuPlaceRef.current === next.id && setPlaceMenus(list));
    hasMenuPhoto(createClient(), next.id).then((has) => menuPlaceRef.current === next.id && setMenuPhotoMissing(has === false));
    const records = await fetchMyPlaceRecords(createClient(), uid, next.id);
    if (menuPlaceRef.current !== next.id) return;
    const quick = records.find(isBareQuickRating);
    const visits = records.filter((r) => r !== quick);
    setPreviousCount(visits.length);
    setQuickRecord(quick ? { id: quick.id, rating: Number(quick.rating), visited_at: quick.visited_at, created_at: quick.created_at } : null);
    setLastVisit(visits[0] ?? null);
  }

  /** /write?edit=리뷰id : 내 리뷰의 기존 내용을 폼에 모두 채운다 (식당은 고정) */
  async function loadForEdit(reviewId: string, uid: string) {
    const supabase = createClient();
    const { data, error: loadError } = await withOptionalColumns(["recommended_menu", "price_range", "photo_tag", ...REVIEW_MEDIA_COLUMNS], (enabled) =>
      supabase
        .from("reviews")
        .select(
          [
            "id, rating, comment, photo_url, visited_at, visited_precision, visit_count",
            ...enabled,
            `place:places(${PLACE_COLUMNS})`,
          ].join(", "),
        )
        .eq("id", reviewId)
        .eq("user_id", uid)
        .maybeSingle()
        .overrideTypes<EditRow, { merge: false }>(),
    );
    if (loadError || !data?.place) {
      if (loadError) console.error("[WriteForm] 수정할 리뷰 조회 실패", loadError);
      setError("수정할 기록을 찾지 못했어요. 삭제되었을 수 있어요.");
      return;
    }
    const p = pickPlace(data.place);
    const originalPhotoUrls = reviewPhotosOf(data);
    clearPhotos();
    editingRef.current = data.id;
    setEditing({
      id: data.id,
      originalRating: Number(data.rating),
      originalPhotoUrls,
      hasMenuColumns: data.recommended_menu !== undefined,
      hasPhotoTag: data.photo_tag !== undefined,
      hasMenu2: data.recommended_menu_2 !== undefined,
      hasPhotoUrls: data.photo_urls !== undefined,
      wasUndated: data.visited_precision === "none",
    });
    setPlace(p);
    setPlaceQuery("");
    setPlaceSearch(null);
    setRating(Number(data.rating));
    setComment(data.comment ?? "");
    clearMenus();
    setPickedMenus(reviewMenusOf(data).map((name) => ({ name, price: null })));
    setPriceRange((data.price_range as PriceRange | null | undefined) ?? null);
    setMonthOnly(data.visited_precision === "month");
    // 날짜 미지정(빠른 별점) 기록은 빈 칸으로 — 원할 때 입력하면 그 날짜로 저장
    const unset = data.visited_precision === "none";
    setNoDate(unset);
    setVisitedAt(unset ? "" : data.visited_at);
    setVisitedMonth(unset ? "" : data.visited_at.slice(0, 7));
    setPhotos(originalPhotoUrls.map((url) => ({ kind: "existing", url })));
    // 방문 횟수는 그 리뷰 값 그대로
    setPreviousCount(Math.max(0, data.visit_count - 1));
    setLastVisit(null);
    setError(null);
    setMenuNotice(null);
    setPlaceMenus([]);
    setMenuPhotoMissing(null);
    menuPlaceRef.current = p.id;
    fetchPlaceMenus(supabase, p.id).then((list) => menuPlaceRef.current === p.id && setPlaceMenus(list));
    hasMenuPhoto(supabase, p.id).then((has) => menuPlaceRef.current === p.id && setMenuPhotoMissing(has === false));
  }

  // 화면이 보일 때마다: 로그인 확인 + ?placeId= 로 들어왔으면 그 매장 미리 선택 (?edit= 이면 그 리뷰 수정)
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const supabase = createClient();
      const { data: { user } } = await supabase.auth.getUser();
      if (cancelled) return;
      if (!user) return setAuth("guest");
      const { data: profile } = await supabase.from("users").select("agreed_terms").eq("id", user.id).maybeSingle();
      if (profile && !profile.agreed_terms) return router.replace(onboardingHref(currentPath()));
      setUserId(user.id);
      // 이용 제한은 다른 조회와 함께 미리 불러 둔다 (기간이 지났으면 제한 없음으로 나온다)
      const sanctionsPromise = fetchUserSanctions(supabase, user.id);

      // 빠른 별점 온보딩: ?quick=1 이면 항상, 아니면 (?placeId 없이 + 리뷰 10개 미만 + 완료/건너뛰기 전) 처음에 보여준다
      const params = new URLSearchParams(window.location.search);
      const editId = params.get("edit");
      if (editId) {
        setQuickRate(false);
      } else if (params.get("quick") === "1") {
        window.history.replaceState(null, "", "/write");
        setQuickRate(true);
      } else if (!params.get("placeId") && !editingRef.current && !hasFinishedQuickRate()) {
        const { count } = await supabase
          .from("reviews")
          .select("id", { count: "exact", head: true })
          .eq("user_id", user.id);
        if (cancelled) return;
        if ((count ?? 0) < QUICK_RATE_GOAL) setQuickRate(true);
      }

      const now = today();
      setTodayStr(now);
      setVisitedAt((v) => v || now);
      setVisitedMonth((v) => v || now.slice(0, 7));
      // 새 리뷰(수정 모드 아님): 개인 설정 '월 단위 기본'이 켜져 있으면 월까지만 입력으로 시작 (작성 중 자유롭게 변경 가능)
      if (!editId && !editingRef.current && prefersMonthVisit()) setMonthOnly(true);
      // 수정 모드가 아니면 화면을 열기 전에 제한 여부를 반영 (작성 화면이 잠깐 보였다 막히지 않도록)
      if (!editId) {
        const sanctions = await sanctionsPromise;
        if (cancelled) return;
        setReviewBan(sanctions.review);
      }
      setAuth("ready");

      // 처음 기록하는 사람에게 별점 기준표를 한 번 보여준다 (빠른 별점 화면에서도)
      shouldShowRatingGuide(supabase, user.id)
        .then((show) => !cancelled && show && setGuideOpen(true))
        .catch(() => {})
        .finally(() => !cancelled && setGuideChecked(true));
      // 남은 5점 슬롯 (화면이 다시 보일 때마다 최신으로)
      fetchFiveStarSlots(supabase, user.id)
        .then((s) => !cancelled && setSlots(s))
        .catch((e) => console.error("[WriteForm] 5.0점 슬롯 조회 실패", e));

      if (editId) {
        // 다시 보여질 때 수정 중인 내용을 덮어쓰지 않도록 주소에서 지운다
        window.history.replaceState(null, "", "/write");
        if (!cancelled) await loadForEdit(editId, user.id);
        // 수정을 마치고 새 기록으로 돌아갈 때를 위해 제한 여부도 반영
        const sanctions = await sanctionsPromise;
        if (!cancelled) setReviewBan(sanctions.review);
        return;
      }

      const placeId = new URLSearchParams(window.location.search).get("placeId");
      if (!placeId) return;
      // 다시 보여질 때 작성 중인 내용을 덮어쓰지 않도록 주소에서 지운다
      window.history.replaceState(null, "", "/write");
      const { data } = await supabase
        .from("places")
        .select(PLACE_COLUMNS)
        .eq("id", placeId)
        .maybeSingle()
        .overrideTypes<Place, { merge: false }>();
      if (!cancelled && data) choosePlace(pickPlace(data), user.id);
    })();
    return () => {
      cancelled = true;
    };
    // loadForEdit·choosePlace 는 상태 setter 만 쓰는 함수 — 화면이 다시 보일 때만 이 effect 를 돌린다
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [router]);

  // 위치 권한이 이미 허용돼 있으면 조용히 내 위치를 받아 둔다 (여기서 새로 묻지는 않는다)
  useEffect(() => {
    let cancelled = false;
    navigator.permissions
      ?.query({ name: "geolocation" })
      .then((status) => {
        if (cancelled || status.state !== "granted") return;
        navigator.geolocation.getCurrentPosition(
          ({ coords }) => !cancelled && setMyPos({ lat: coords.latitude, lng: coords.longitude }),
          () => {}, // 못 받으면 거리 없이 검색
          { enableHighAccuracy: false, timeout: 10_000, maximumAge: 5 * 60_000 },
        );
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  // 매장 검색: 검색 화면(/search)과 같은 통합 검색 — 단어마다 상호명 · 지역 · 음식 종류를 맞춰 본다
  // (입력 멈춘 뒤 0.3초, 새 입력이 오면 이전 요청은 끊는다)
  const trimmedQuery = placeQuery.trim();
  useEffect(() => {
    if (!trimmedQuery) return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const items = await searchPlaces(createClient(), trimmedQuery, {
          limit: PLACE_SEARCH_LIMIT,
          near: myPos,
          areaInName: true,
          signal: controller.signal,
        });
        if (!controller.signal.aborted) setPlaceSearch({ query: trimmedQuery, items, error: false });
      } catch (e) {
        if (controller.signal.aborted) return;
        console.error("[WriteForm] 매장 검색 실패", e);
        setPlaceSearch({ query: trimmedQuery, items: [], error: true });
      }
    }, 300);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [trimmedQuery, myPos]);

  /** 사진 여러 장 고르기 → 한 장씩 압축해서 뒤에 붙인다 (최대 REVIEW_PHOTO_MAX 장) */
  async function onPickPhotos(fileList: FileList | null) {
    const files = Array.from(fileList ?? []);
    if (fileInputRef.current) fileInputRef.current.value = "";
    if (files.length === 0) return;
    const room = REVIEW_PHOTO_MAX - photos.length;
    setPhotoNotice(files.length > room ? `사진은 최대 ${REVIEW_PHOTO_MAX}장까지 올릴 수 있어요.` : null);
    if (room <= 0) return;
    setPhotoBusy(true);
    setError(null);
    let failed = 0;
    for (const file of files.slice(0, room)) {
      try {
        const blob = await compressImage(file);
        const item: PhotoItem = { kind: "new", key: crypto.randomUUID(), blob, previewUrl: URL.createObjectURL(blob) };
        setPhotos((list) => [...list, item]);
      } catch {
        failed++;
      }
    }
    if (failed > 0) setError(`사진 ${failed}장은 사용할 수 없어 빼고 올렸어요.`);
    setPhotoBusy(false);
  }

  function removePhotoAt(index: number) {
    setPhotos((list) => {
      const target = list[index];
      if (target?.kind === "new") URL.revokeObjectURL(target.previewUrl);
      return list.filter((_, i) => i !== index);
    });
    setPhotoNotice(null);
  }

  function clearPhotos() {
    setPhotos((list) => {
      list.forEach((p) => p.kind === "new" && URL.revokeObjectURL(p.previewUrl));
      return [];
    });
    setPhotoNotice(null);
  }

  function clearMenus() {
    setPickedMenus([]);
    setMenuInput("");
    setMenuPrice("");
    setMenuLimitHit(false);
  }

  const isPicked = (name: string) => pickedMenus.some((m) => normalizeMenuName(m.name) === normalizeMenuName(name));

  /** 가게 메뉴 칩: 누르면 선택/해제. 이미 2개면 더 고르지 않고 안내 */
  function togglePlaceMenu(name: string) {
    if (isPicked(name)) {
      setPickedMenus((list) => list.filter((m) => normalizeMenuName(m.name) !== normalizeMenuName(name)));
      setMenuLimitHit(false);
      return;
    }
    if (pickedMenus.length >= RECOMMENDED_MENU_MAX) return setMenuLimitHit(true);
    setPickedMenus((list) => [...list, { name, price: null }]);
  }

  /** 직접 입력한 메뉴 추가 (가게 메뉴와 이름이 같으면 그 메뉴로) */
  function addTypedMenu() {
    const typed = menuInput.trim().replace(/\s+/g, " ");
    if (!typed) return;
    if (isPicked(typed)) {
      setMenuInput("");
      setMenuPrice("");
      return;
    }
    if (pickedMenus.length >= RECOMMENDED_MENU_MAX) return setMenuLimitHit(true);
    const known = placeMenus.find((m) => normalizeMenuName(m.name) === normalizeMenuName(typed));
    setPickedMenus((list) => [...list, known ? { name: known.name, price: null } : { name: typed, price: parseMenuPrice(menuPrice) }]);
    setMenuInput("");
    setMenuPrice("");
  }

  function resetForm() {
    clearPhotos();
    setPlace(null);
    setRating(0);
    setComment("");
    setPlaceMenus([]);
    clearMenus();
    setMenuPhotoMissing(null);
    setMenuNotice(null);
    setPriceRange(null);
    const now = today();
    setVisitedAt(now);
    setVisitedMonth(now.slice(0, 7));
    setMonthOnly(prefersMonthVisit()); // 개인 설정 '월 단위 기본'이면 월까지만으로 시작
    setNoDate(false);
    setPreviousCount(null);
    setQuickRecord(null);
    setSwapPick(null);
    setLastVisit(null);
    setError(null);
    setEditing(null);
    editingRef.current = null;
  }

  /** 수정 그만두기 → 이전 화면(없으면 마이페이지)으로 */
  function leaveEdit() {
    resetForm();
    if (window.history.length > 1) router.back();
    else router.push("/mypage");
  }

  const visitCount = (previousCount ?? 0) + 1;
  const thisMonth = todayStr.slice(0, 7);
  // 미래 날짜/월은 불가 (YYYY-MM(-DD) 문자열은 사전순 비교 = 날짜 비교)
  const dateEmpty = monthOnly ? !visitedMonth : !visitedAt;
  /** 날짜 미지정 기록을 수정하면서 날짜를 비워 두면 미지정 그대로 */
  const keepNoDate = noDate && dateEmpty;
  const dateValid =
    keepNoDate ||
    (monthOnly
      ? MONTH_PATTERN.test(visitedMonth) && visitedMonth <= thisMonth
      : /^\d{4}-\d{2}-\d{2}$/.test(visitedAt) && visitedAt <= todayStr);
  /** 저장할 방문 날짜 칸 (미지정 유지면 보내지 않음 → visited_at · visited_precision 그대로) */
  const visitFields = keepNoDate
    ? {}
    : {
        visited_at: monthOnly ? `${visitedMonth}-01` : visitedAt,
        visited_precision: monthOnly ? "month" : "day",
      };
  const canSubmit = !!place && previousCount !== null && rating > 0 && dateValid && !saving && !photoBusy;

  /** 직접 입력한 추천 메뉴가 매장 메뉴에 없으면 메뉴로도 등록 (입력한 가격, 없으면 null) — 실패해도 리뷰는 저장된 것 */
  async function registerMenus(menus: PickedMenu[]) {
    if (!place) return;
    for (const menu of menus) {
      if (placeMenus.some((m) => normalizeMenuName(m.name) === normalizeMenuName(menu.name))) continue;
      const { error: menuError } = await createClient()
        .from("place_menus")
        .insert({ place_id: place.id, name: menu.name, price: menu.price });
      // 23505: 그 사이 누가 같은 메뉴를 등록함 → 괜찮음
      if (menuError && menuError.code !== "23505") console.error("[WriteForm] 추천 메뉴 자동 등록 실패", menuError);
    }
  }

  /** 저장할 추천 메뉴: 고른 것 + 입력칸에 남아 있는 메뉴(자리가 남았으면 함께) */
  function menusToSave(): PickedMenu[] {
    const typed = menuInput.trim().replace(/\s+/g, " ");
    if (!typed || isPicked(typed) || pickedMenus.length >= RECOMMENDED_MENU_MAX) return pickedMenus;
    const known = placeMenus.find((m) => normalizeMenuName(m.name) === normalizeMenuName(typed));
    return [...pickedMenus, known ? { name: known.name, price: null } : { name: typed, price: parseMenuPrice(menuPrice) }];
  }

  /** swapReviewId: 교체 모달에서 고른 기존 인생 맛집의 최신 리뷰 (4.5로 내린 뒤 저장) */
  async function submit(swapReviewId?: string) {
    if (!canSubmit || !place || !userId) return;
    const menus = menusToSave();
    // review_multi.sql 실행 전 DB 면 사진 2장 이상 · 추천 메뉴 2개는 저장할 칸이 없다
    if (editing && ((photos.length > 1 && !editing.hasPhotoUrls) || (menus.length > 1 && !editing.hasMenu2))) {
      setError(MULTI_NOT_READY);
      return;
    }
    setSaving(true);
    setError(null);
    const supabase = createClient();

    // 0) 5.0점이면 저장 직전에 슬롯을 다시 확인 → 5곳이 다 찼고 새 매장이면 교체 모달
    //    (수정: 원래 5.0점이던 리뷰는 슬롯을 이미 쓰고 있으니 확인하지 않는다)
    if (rating === 5 && !swapReviewId && !(editing && editing.originalRating === 5)) {
      let latest: FiveStarSlots;
      try {
        latest = await fetchFiveStarSlots(supabase, userId);
      } catch (e) {
        console.error("[WriteForm] 5.0점 슬롯 조회 실패", e);
        setError("인생 맛집 정보를 확인하지 못했어요. 다시 시도해 주세요.");
        setSaving(false);
        return;
      }
      setSlots(latest);
      if (needsSwap(latest, place.id, editing?.id)) {
        setSaving(false);
        // 펼친 슬롯에서 이미 교체 대상을 골랐고 그 매장이 아직 5.0이면 모달 없이 바로 교체 저장
        const picked = swapPick ? latest.places.find((p) => p.reviewId === swapPick) : undefined;
        if (picked) return submit(picked.reviewId);
        setSwapCandidates(latest.places);
        return;
      }
    }
    // 교체: 기존 인생 맛집의 최신 리뷰를 4.5점으로 내린다 (아래 저장이 실패하면 5.0으로 되돌림)
    if (swapReviewId) {
      if (await setMyReviewRating(supabase, userId, swapReviewId, FIVE_STAR_DEMOTE_TO)) {
        setError("기존 인생 맛집을 바꾸지 못했어요. 다시 시도해 주세요.");
        setSaving(false);
        return;
      }
    }
    const undoSwap = async () => {
      if (swapReviewId) await setMyReviewRating(supabase, userId, swapReviewId, 5);
    };

    // 1) 새로 고른 사진 업로드 (화면 순서 그대로, 첫 장이 대표 사진)
    const uploadedPaths: string[] = [];
    const finalPhotoUrls: string[] = [];
    const removeUploads = async () => {
      if (uploadedPaths.length > 0) await supabase.storage.from(PHOTO_BUCKET).remove(uploadedPaths);
    };
    for (const item of photos) {
      if (item.kind === "existing") {
        finalPhotoUrls.push(item.url);
        continue;
      }
      const path = `${userId}/${crypto.randomUUID()}.jpg`;
      const { error: uploadError } = await supabase.storage
        .from(PHOTO_BUCKET)
        .upload(path, item.blob, { contentType: "image/jpeg", upsert: false });
      if (uploadError) {
        await removeUploads();
        await undoSwap();
        setError("사진을 올리지 못했어요. 다시 시도해 주세요.");
        setSaving(false);
        return;
      }
      uploadedPaths.push(path);
      finalPhotoUrls.push(supabase.storage.from(PHOTO_BUCKET).getPublicUrl(path).data.publicUrl);
    }
    const firstPhotoUrl = finalPhotoUrls[0] ?? null;

    // 2') 수정: 기존 리뷰를 UPDATE (방문 횟수는 그대로) → 바뀌거나 뺀 예전 사진 정리 → 이전 화면으로
    if (editing) {
      const update: Record<string, unknown> = {
        rating,
        comment: comment.trim() || null,
        photo_url: firstPhotoUrl,
        ...visitFields,
      };
      if (editing.hasMenuColumns) {
        update.recommended_menu = menus[0]?.name ?? null;
        update.price_range = priceRange;
      }
      if (editing.hasMenu2) update.recommended_menu_2 = menus[1]?.name ?? null;
      if (editing.hasPhotoUrls) update.photo_urls = finalPhotoUrls.length > 0 ? finalPhotoUrls : null;
      // 빠른 별점에 날짜 · 글 · 사진 · 메뉴 · 가격대를 더해 저장 = 정식 리뷰 → 새로 쓸 때 빠른 별점을 통합하는 것과 같게 일반 가중치로.
      // 별점만 바꾼 경우는 그대로 빠른 별점. ('none' 기록이 있다는 건 quick_rating.sql 실행 후라 is_quick 칸이 있다)
      const becameFull =
        !keepNoDate || !!comment.trim() || finalPhotoUrls.length > 0 || menus.length > 0 || !!priceRange;
      if (editing.wasUndated && becameFull) update.is_quick = false;
      // 사진 분류 UI 는 없앴다 — 대표 사진이 바뀌면 예전 분류는 지운다
      if (editing.hasPhotoTag && firstPhotoUrl !== (editing.originalPhotoUrls[0] ?? null)) update.photo_tag = null;
      const { error: updateError } = await supabase
        .from("reviews")
        .update(update)
        .eq("id", editing.id)
        .eq("user_id", userId);
      if (updateError) {
        console.error("[WriteForm] 리뷰 수정 실패", updateError);
        await removeUploads(); // 올린 사진 정리
        await undoSwap();
        setError("수정하지 못했어요. 다시 시도해 주세요.");
        setSaving(false);
        return;
      }
      if (visitFields.visited_at) await keepUndatedBehind(supabase, userId, place.id, visitFields.visited_at);
      // 뺀 예전 사진 파일 정리
      for (const url of editing.originalPhotoUrls) {
        if (!finalPhotoUrls.includes(url)) await removeReviewPhotoIfUnused(supabase, userId, url, editing.id);
      }
      await registerMenus(menus);
      setSwapCandidates(null);
      fetchFiveStarSlots(supabase, userId)
        .then(setSlots)
        .catch((e) => console.error("[WriteForm] 5.0점 슬롯 조회 실패", e));
      setSaving(false);
      leaveEdit();
      return;
    }

    // 2) 리뷰 저장 (추천 메뉴·가격대는 고른 경우에만 보낸다)
    const row = {
      user_id: userId,
      place_id: place.id,
      rating,
      comment: comment.trim() || null,
      photo_url: firstPhotoUrl,
      visited_at: monthOnly ? `${visitedMonth}-01` : visitedAt,
      visited_precision: monthOnly ? "month" : "day",
      visit_count: visitCount,
      // 첫 번째 값은 예전 칸에, 두 번째부터는 새 칸에 (review_multi.sql)
      ...(menus[0] ? { recommended_menu: menus[0].name } : {}),
      ...(menus[1] ? { recommended_menu_2: menus[1].name } : {}),
      ...(finalPhotoUrls.length > 1 ? { photo_urls: finalPhotoUrls } : {}),
      ...(priceRange ? { price_range: priceRange } : {}),
    };
    // 별점만 있는 빠른 별점이 있으면 새로 쌓지 않고 그 기록을 정식 리뷰로 바꾼다 (일반 가중치 · 지금 작성한 것으로).
    // 그대로 두면 정렬용 날짜(빠른 별점을 남긴 날) 때문에 과거 방문일로 쓴 이 리뷰 대신 빠른 별점이 반영된다.
    let insertError: { code?: string; message?: string } | null = null;
    let replaced = false;
    if (quickRecord) {
      // 리뷰 작성 제한은 DB 가 새 글(INSERT)만 막으므로 여기서 직접 확인한다
      if ((await fetchUserSanctions(supabase, userId)).review) insertError = { code: "SM003" };
      else {
        const { data, error: replaceError } = await supabase
          .from("reviews")
          .update({ ...row, is_quick: false, created_at: new Date().toISOString() })
          .eq("id", quickRecord.id)
          .eq("user_id", userId)
          .eq("place_id", place.id)
          .eq("visited_precision", "none")
          .select("id");
        insertError = replaceError;
        replaced = (data ?? []).length > 0; // 그 사이 지웠거나 날짜를 적었으면 0줄 → 아래에서 새로 저장
      }
    }
    /** 저장된 리뷰 id (되돌리기용). 빠른 별점을 바꿨으면 그 기록 id */
    let savedId: string | null = replaced && quickRecord ? quickRecord.id : null;
    if (!insertError && !replaced) {
      const { data, error } = await supabase.from("reviews").insert(row).select("id").single();
      insertError = error;
      savedId = (data?.id as string | undefined) ?? null;
    }
    if (insertError) {
      console.error("[WriteForm] 리뷰 저장 실패", insertError);
      await removeUploads(); // 올린 사진 정리
      await undoSwap();
      const message = insertError.message ?? "";
      if (isReviewSuspendedError(insertError)) {
        // 작성 중에 제한이 걸린 경우 — 안내 화면으로 바꾼다
        setError(REVIEW_SUSPENDED_MESSAGE);
        fetchUserSanctions(supabase, userId).then((s) => setReviewBan(s.review));
        setSaving(false);
        return;
      }
      setError(
        !isMissingSchema(insertError)
          ? "기록을 저장하지 못했어요. 다시 시도해 주세요."
          : message.includes("photo_urls") || message.includes("recommended_menu_2")
            ? MULTI_NOT_READY
            : "추천 메뉴·가격대 기능이 아직 준비 중이에요. 두 항목을 비우고 저장해 주세요.",
      );
      setSaving(false);
      return;
    }

    await keepUndatedBehind(supabase, userId, place.id, row.visited_at);

    // 2-1) 직접 입력한 추천 메뉴가 매장 메뉴에 없으면 메뉴로도 등록
    await registerMenus(menus);

    // 2-2) 저장 직후 피드백 + [되돌리기] (지도로 넘어가도 하단 토스트로 이어서 보인다)
    const quickBefore = replaced ? quickRecord : null;
    showSaveFeedback({
      title: quickBefore ? "빠른 별점을 정식 리뷰로 저장했어요" : "기록 저장됨",
      detail: await saveFeedbackDetail(supabase, userId, place),
      undo: savedId
        ? undoSavedReview({
            userId,
            reviewId: savedId,
            quickBefore,
            savedColumns: Object.keys(row),
            photoUrls: finalPhotoUrls,
            swapReviewId: swapReviewId ?? null,
          })
        : undefined,
    });

    // 3) 지도로 이동 → 그 매장 상세 시트가 열리고 기록 매장 핀으로 표시됨
    const placeId = place.id;
    setSwapCandidates(null);
    // 슬롯이 바뀌었을 수 있으니 다시 조회 (다음 기록 때 남은 슬롯이 맞게 보이도록)
    fetchFiveStarSlots(supabase, userId)
      .then(setSlots)
      .catch((e) => console.error("[WriteForm] 5.0점 슬롯 조회 실패", e));
    resetForm();
    setSaving(false);
    router.push(`/map?placeId=${placeId}`);
  }

  // 메뉴판 사진 올리기 (메뉴판이 없는 매장일 때 배너에서)
  const menuPhotoUpload = useMenuPhotoUpload({
    placeId: place?.id ?? "",
    userId,
    menus: placeMenus,
    onUploaded: () => setMenuPhotoMissing(false),
    onMenusAdded: (added) => setPlaceMenus((list) => [...added, ...list]),
    onToast: setMenuNotice,
  });

  if (auth === "loading") return <p className="p-5 text-sm text-gray-400">불러오는 중…</p>;

  if (auth === "guest") {
    return (
      <section className="flex min-h-[calc(100dvh-var(--nav-space))] flex-col items-center justify-center px-6 text-center">
        <UserRound size={48} className="text-gray-300" />
        <h1 className="mt-4 text-lg font-bold">로그인이 필요해요</h1>
        <p className="mt-2 text-sm text-gray-500">로그인하면 다녀온 맛집을 기록할 수 있어요.</p>
        {/* 누르는 순간의 주소로 (?placeId= 로 들어왔으면 그 매장을 고른 채 돌아온다) */}
        <button
          type="button"
          onClick={() => router.push(loginHref(currentPath()))}
          className="mt-6 flex h-12 w-full max-w-[280px] items-center justify-center rounded-xl bg-orange-500 text-base font-semibold text-white active:bg-orange-600"
        >
          로그인하러 가기
        </button>
      </section>
    );
  }

  /** 직접 입력 중인 추천 메뉴가 이 가게 메뉴에 없는 새 메뉴인지 */
  const isNewMenu =
    !!menuInput.trim() && !placeMenus.some((m) => normalizeMenuName(m.name) === normalizeMenuName(menuInput));
  const menuFull = pickedMenus.length >= RECOMMENDED_MENU_MAX;

  // 리뷰 작성 제한 중: 새 기록(빠른 별점 포함)은 막고 사유·해제 일시를 안내 (기존 기록 수정은 그대로)
  if (reviewBan && !editing) {
    return (
      <section className="flex min-h-[calc(100dvh-var(--nav-space))] flex-col px-5 pt-5">
        <h1 className="text-xl font-bold">기록하기</h1>
        <SanctionNotice type="review" sanction={reviewBan} className="mt-5" />
        <p className="mt-3 px-1 text-xs leading-relaxed text-gray-500">
          이미 남긴 기록은 마이페이지에서 수정할 수 있어요. 제한 기간이 지나면 자동으로 다시 작성할 수 있어요.
        </p>
        <Link
          href="/mypage"
          className="mt-6 flex h-12 w-full items-center justify-center rounded-xl border border-gray-300 text-sm font-medium text-gray-700 active:bg-gray-50"
        >
          마이페이지로 가기
        </Link>
      </section>
    );
  }

  if (quickRate && userId) {
    return (
      <>
        <QuickRateOnboarding userId={userId} onExit={() => setQuickRate(false)} holdLocation={!guideChecked || guideOpen} />
        {guideOpen && <RatingGuideDialog onClose={closeGuide} />}
      </>
    );
  }

  /** 지금 검색어의 결과 (아직 찾는 중이면 null) */
  const found = placeSearch?.query === trimmedQuery ? placeSearch : null;
  /** 지도의 장소 직접 등록으로 (검색어를 가게 이름으로 미리 채움, 이름 칸은 최대 50자) */
  const addPlaceHref = `/map?add=${encodeURIComponent([...trimmedQuery].slice(0, 50).join(""))}`;

  return (
    <section className="px-5 pt-5">
      <div className="flex items-center justify-between gap-2">
        <h1 className="text-xl font-bold">{editing ? "기록 수정" : "기록하기"}</h1>
        {editing ? (
          <button
            type="button"
            onClick={leaveEdit}
            disabled={saving}
            className="h-9 rounded-full px-3 text-sm font-medium text-gray-500 active:bg-gray-100"
          >
            수정 취소
          </button>
        ) : (
          <button
            type="button"
            onClick={() => setQuickRate(true)}
            className="flex h-9 items-center gap-1 rounded-full bg-orange-50 px-3 text-xs font-semibold text-orange-600 active:bg-orange-100"
          >
            <Zap size={14} className="fill-orange-500 text-orange-500" /> 빠른 별점 매기기
          </button>
        )}
      </div>

      {/* 1. 식당 */}
      <div className="mt-5">
        <h2 className="mb-2 text-sm font-semibold text-gray-700">어디를 다녀오셨나요?</h2>
        {place ? (
          <div className="flex items-start gap-3 rounded-2xl border border-orange-200 bg-orange-50 px-4 py-3">
            <MapPin size={18} className="mt-0.5 shrink-0 text-orange-500" />
            <div className="min-w-0 flex-1">
              <p className="truncate font-semibold">{place.name}</p>
              <p className="truncate text-xs text-gray-500">
                {categoryLabel(place.category)} · {place.road_address ?? place.address ?? ""}
              </p>
            </div>
            {!editing && (
              <button
                type="button"
                onClick={() => setPlace(null)}
                className="h-9 shrink-0 rounded-lg px-2 text-sm text-gray-600 active:bg-orange-100"
              >
                변경
              </button>
            )}
          </div>
        ) : null}
        {/* n번째 방문 (내 기존 리뷰 수 + 1 로 자동 고정) + 마지막 방문일 */}
        {place && (
          <div className="mt-2 flex flex-wrap items-center gap-2">
            {previousCount === null ? (
              <span className="text-xs text-gray-400">방문 기록 확인 중…</span>
            ) : (
              <>
                <span className="rounded-full bg-orange-500 px-3 py-1 text-xs font-bold text-white">
                  {visitCount}번째 방문
                </span>
                {lastVisit && (
                  <span className="text-xs text-gray-500">
                    마지막 방문: {formatVisitDate(lastVisit.visited_at, lastVisit.visited_precision)}
                  </span>
                )}
                {quickRecord && !editing && (
                  <p className="w-full break-keep text-xs leading-relaxed text-gray-500">
                    빠른 별점 <b className="font-semibold text-gray-700">★ {quickRecord.rating.toFixed(1)}</b>을 남긴 곳이에요. 저장하면 이
                    기록으로 바뀌어요.
                  </p>
                )}
              </>
            )}
          </div>
        )}
        {!place && (
          <div>
            <div className="relative">
              <Search size={18} className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-gray-400" />
              <input
                value={placeQuery}
                onChange={(e) => setPlaceQuery(e.target.value)}
                placeholder="가게 이름, 지역 (예: 스타벅스 강남)"
                enterKeyHint="search"
                className="h-12 w-full rounded-xl border border-gray-300 pl-11 pr-4 text-base outline-none focus:border-orange-500"
              />
            </div>
            {trimmedQuery && !found && (
              <p role="status" className="mt-2 rounded-xl border border-gray-200 px-4 py-4 text-sm text-gray-400">
                매장을 찾는 중…
              </p>
            )}
            {trimmedQuery && found?.error && (
              <p role="alert" className="mt-2 rounded-xl border border-gray-200 px-4 py-4 text-sm text-gray-500">
                검색하지 못했어요. 잠시 후 다시 시도해 주세요.
              </p>
            )}
            {trimmedQuery && found && !found.error && found.items.length === 0 && (
              <div className="mt-2 rounded-xl border border-gray-200 px-4 py-5 text-center">
                <p role="status" className="break-words text-sm font-medium text-gray-700">
                  &lsquo;{trimmedQuery}&rsquo; 검색 결과가 없어요
                </p>
                <p className="mt-1 text-xs text-gray-400">가게 이름만 짧게 검색해 보거나, 새 장소로 등록해 주세요.</p>
                <Link
                  href={addPlaceHref}
                  className="mt-4 flex h-12 w-full items-center justify-center gap-1.5 rounded-xl bg-orange-500 text-sm font-semibold text-white active:bg-orange-600"
                >
                  <Plus size={17} /> 장소 직접 등록
                </Link>
              </div>
            )}
            {trimmedQuery && found && found.items.length > 0 && (
              <ul className="mt-2 max-h-72 overflow-y-auto rounded-xl border border-gray-200">
                {found.items.map((p) => (
                  <li key={p.id} className="border-b border-gray-100 last:border-0">
                    <button
                      type="button"
                      onClick={() => userId && choosePlace(pickPlace(p), userId)}
                      className="w-full px-4 py-3 text-left active:bg-gray-50"
                    >
                      <span className="block truncate text-sm font-medium">{p.name}</span>
                      <span className="block truncate text-xs text-gray-400">
                        {myPos && `${formatDistance(distanceMeters(myPos, p))} · `}
                        {categoryLabel(p.category)} · {p.road_address ?? p.address ?? ""}
                      </span>
                    </button>
                  </li>
                ))}
                {found.items.length >= PLACE_SEARCH_LIMIT && (
                  <li className="px-4 py-3 text-xs text-gray-400">
                    결과가 많아 {PLACE_SEARCH_LIMIT}곳만 보여 드려요. 동네 이름을 함께 입력하면 더 정확해요.
                  </li>
                )}
              </ul>
            )}
            {/* 결과는 있지만 찾는 가게가 없을 때 (0곳이면 위의 큰 버튼이 대신한다) */}
            {!(found && !found.error && found.items.length === 0 && trimmedQuery) && (
              <Link
                href={addPlaceHref}
                className="mt-1 inline-flex h-10 items-center gap-1 text-xs text-gray-500 active:opacity-60"
              >
                찾는 가게가 없나요? <span className="font-semibold text-orange-600">장소 직접 등록</span>
              </Link>
            )}
          </div>
        )}
      </div>

      {/* 2. 별점 */}
      <div className="mt-8">
        <div className="mb-3 flex items-center gap-1">
          <h2 className="text-sm font-semibold text-gray-700">별점</h2>
          <button
            type="button"
            onClick={() => setGuideOpen(true)}
            aria-label="별점 기준 보기"
            className="-my-2 flex h-9 w-9 items-center justify-center rounded-full text-gray-400 active:bg-gray-100"
          >
            <CircleHelp size={18} />
          </button>
        </div>
        <StarRatingInput value={rating} onChange={setRating} />
        <RatingGuideLine rating={rating} slotText={rating === 5 ? fiveStarSlotText(slots, place?.id ?? null, editing?.id) : null} />
        {/* 5.0 을 고르면 5칸 슬롯을 펼친다 — 꽉 찼으면 여기서 바로 교체할 곳을 고른다 (저장 때 모달 없이) */}
        {rating === 5 && slots && place && usesNewSlot(slots, place.id, editing?.id) && (
          <FiveStarSlotPanel
            slots={slots}
            full={needsSwap(slots, place.id, editing?.id)}
            picked={swapPick}
            onPick={(id) => setSwapPick((v) => (v === id ? null : id))}
          />
        )}
      </div>

      {/* 3. 한 줄 평 */}
      <div className="mt-8">
        <h2 className="mb-2 text-sm font-semibold text-gray-700">한 줄 평 (선택)</h2>
        <textarea
          value={comment}
          onChange={(e) => setComment(e.target.value)}
          maxLength={REVIEW_COMMENT_MAX}
          rows={3}
          placeholder="정성껏 기록할수록 내 별점의 신뢰도가 높아지고, 가게 점수에 더 크게 반영돼요."
          className="w-full resize-none rounded-xl border border-gray-300 px-4 py-3 text-base leading-relaxed outline-none focus:border-orange-500"
        />
        <p className="mt-1 text-right text-xs text-gray-400">
          {comment.length}/{REVIEW_COMMENT_MAX}
        </p>
      </div>

      {/* 3-1. 추천 메뉴 (최대 2개: 매장 메뉴 칩 선택 또는 직접 입력) */}
      <div className="mt-4">
        <div className="mb-2 flex items-baseline justify-between">
          <h2 className="text-sm font-semibold text-gray-700">추천 메뉴 (선택)</h2>
          <span className="text-xs text-gray-400">
            최대 {RECOMMENDED_MENU_MAX}개 · {pickedMenus.length}/{RECOMMENDED_MENU_MAX}
          </span>
        </div>
        {/* 고른 메뉴 (X 로 빼기) */}
        {pickedMenus.length > 0 && (
          <ul className="mb-2 flex flex-wrap gap-1.5">
            {pickedMenus.map((m) => (
              <li key={normalizeMenuName(m.name)}>
                <button
                  type="button"
                  onClick={() => togglePlaceMenu(m.name)}
                  aria-label={`${m.name} 빼기`}
                  className="flex h-9 max-w-full items-center gap-1 rounded-full bg-orange-500 pl-3 pr-2 text-sm font-semibold text-white active:bg-orange-600"
                >
                  <span className="truncate">{m.name}</span>
                  {m.price !== null && <span className="font-normal opacity-80">{m.price.toLocaleString("ko-KR")}원</span>}
                  <X size={15} className="shrink-0" />
                </button>
              </li>
            ))}
          </ul>
        )}
        {placeMenus.length > 0 && (
          <div className="mb-2 flex flex-wrap gap-1.5">
            {placeMenus.slice(0, 20).map((m) => {
              const on = isPicked(m.name);
              return (
                <button
                  key={m.id}
                  type="button"
                  aria-pressed={on}
                  onClick={() => togglePlaceMenu(m.name)}
                  className={`h-9 max-w-full truncate rounded-full px-3 text-sm transition-colors ${
                    on ? "border border-orange-500 bg-orange-50 font-semibold text-orange-600" : "border border-gray-300 bg-white text-gray-700 active:bg-gray-50"
                  }`}
                >
                  {m.name}
                </button>
              );
            })}
          </div>
        )}
        <div className="flex gap-2">
          <input
            value={menuInput}
            onChange={(e) => {
              setMenuInput(e.target.value);
              setMenuLimitHit(false);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.nativeEvent.isComposing) {
                e.preventDefault();
                addTypedMenu();
              }
            }}
            maxLength={MENU_NAME_MAX}
            disabled={!place || menuFull}
            placeholder={
              menuFull
                ? `추천 메뉴 ${RECOMMENDED_MENU_MAX}개를 모두 골랐어요`
                : placeMenus.length > 0
                  ? "목록에 없으면 직접 입력"
                  : "메뉴 이름 직접 입력 (예: 김치찌개)"
            }
            className="h-12 min-w-0 flex-1 rounded-xl border border-gray-300 px-4 text-base outline-none focus:border-orange-500 disabled:bg-gray-50"
          />
          {/* 새 메뉴를 직접 입력할 때만: 가격(선택) */}
          {isNewMenu && (
            <div className="relative w-[104px] shrink-0">
              <input
                value={menuPrice ? Number(menuPrice).toLocaleString("ko-KR") : ""}
                onChange={(e) => setMenuPrice(e.target.value.replace(/[^\d]/g, "").slice(0, 8))}
                inputMode="numeric"
                placeholder="가격(선택)"
                aria-label="가격(선택, 원)"
                className="h-12 w-full rounded-xl border border-gray-300 pl-3 pr-7 text-right text-base tabular-nums outline-none placeholder:text-sm focus:border-orange-500"
              />
              <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-sm text-gray-400">원</span>
            </div>
          )}
          {menuInput.trim() && (
            <button
              type="button"
              onClick={addTypedMenu}
              className="h-12 shrink-0 rounded-xl bg-gray-900 px-4 text-sm font-semibold text-white active:bg-gray-700"
            >
              추가
            </button>
          )}
        </div>
        {isNewMenu && <p className="mt-1 text-xs text-gray-400">새 메뉴예요. 저장하면 이 가게 메뉴에도 함께 등록돼요.</p>}
        {menuLimitHit && (
          <p className="mt-1 text-xs text-orange-600">
            추천 메뉴는 최대 {RECOMMENDED_MENU_MAX}개까지 고를 수 있어요. 바꾸려면 고른 메뉴를 먼저 빼 주세요.
          </p>
        )}
      </div>

      {/* 3-2. 1인당 가격대 */}
      <div className="mt-6">
        <h2 className="mb-2 text-sm font-semibold text-gray-700">1인당 가격대 (선택)</h2>
        <div className="flex flex-wrap gap-1.5">
          {PRICE_RANGES.map((range) => {
            const on = priceRange === range;
            return (
              <button
                key={range}
                type="button"
                aria-pressed={on}
                onClick={() => setPriceRange(on ? null : range)}
                className={`h-9 rounded-full px-3.5 text-sm transition-colors ${
                  on ? "bg-orange-500 font-semibold text-white" : "border border-gray-300 bg-white text-gray-700 active:bg-gray-50"
                }`}
              >
                {range}
              </button>
            );
          })}
        </div>
      </div>

      {/* 4. 방문 날짜 (기본 연·월·일, 기억 안 나면 월까지만) */}
      <div className="mt-4">
        <div className="mb-2 flex items-center justify-between">
          <h2 className="text-sm font-semibold text-gray-700">방문 날짜</h2>
          <label className="flex h-9 cursor-pointer items-center gap-2 text-sm text-gray-600">
            <input
              type="checkbox"
              checked={monthOnly}
              onChange={(e) => {
                setMonthOnly(e.target.checked);
                if (e.target.checked && visitedAt) setVisitedMonth(visitedAt.slice(0, 7));
              }}
              className="h-5 w-5 accent-orange-500"
            />
            월까지만 입력
          </label>
        </div>
        {monthOnly ? (
          <input
            key="month"
            type="month"
            value={visitedMonth}
            max={thisMonth || undefined}
            placeholder="YYYY-MM"
            onChange={(e) => setVisitedMonth(e.target.value)}
            className="h-12 w-full rounded-xl border border-gray-300 px-3 text-base outline-none focus:border-orange-500"
          />
        ) : (
          <input
            key="day"
            type="date"
            value={visitedAt}
            max={todayStr || undefined}
            onChange={(e) => setVisitedAt(e.target.value)}
            className="h-12 w-full rounded-xl border border-gray-300 px-3 text-base outline-none focus:border-orange-500"
          />
        )}
        {noDate && (
          <p className="mt-1.5 flex items-center justify-between gap-2 text-xs text-gray-500">
            <span>{dateEmpty ? "날짜 미지정 기록이에요. 원할 때 방문 날짜를 입력해 주세요." : "입력한 날짜로 저장돼요."}</span>
            {!dateEmpty && (
              <button
                type="button"
                onClick={() => {
                  setVisitedAt("");
                  setVisitedMonth("");
                }}
                className="h-8 shrink-0 rounded-full px-2.5 font-medium text-gray-600 active:bg-gray-100"
              >
                미지정으로 두기
              </button>
            )}
          </p>
        )}
        {!dateValid && (monthOnly ? visitedMonth : visitedAt) && (
          <p className="mt-1 text-xs text-red-500">
            {monthOnly ? "올바른 연·월(YYYY-MM)을 입력해 주세요. 미래는 선택할 수 없어요." : "미래 날짜는 선택할 수 없어요."}
          </p>
        )}
      </div>

      {/* 5. 사진 (여러 장, 첫 장이 대표 사진) */}
      <div className="mt-8">
        <div className="mb-2 flex items-baseline justify-between">
          <h2 className="text-sm font-semibold text-gray-700">사진 (선택)</h2>
          {photos.length > 0 && (
            <span className="text-xs text-gray-400">
              {photos.length}/{REVIEW_PHOTO_MAX}
            </span>
          )}
        </div>
        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          multiple
          className="hidden"
          onChange={(e) => onPickPhotos(e.target.files)}
        />
        {photos.length > 0 ? (
          <div className="-mx-5 flex gap-2 overflow-x-auto px-5 pb-1 [scrollbar-width:none]">
            {photos.map((p, i) => (
              <div key={p.kind === "new" ? p.key : p.url} className="relative h-24 w-24 shrink-0">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={p.kind === "new" ? p.previewUrl : p.url}
                  alt={`첨부한 사진 ${i + 1}`}
                  className="h-full w-full rounded-xl bg-gray-100 object-cover"
                />
                {i === 0 && (
                  <span className="absolute bottom-1 left-1 rounded-full bg-black/60 px-1.5 text-[10px] font-semibold leading-[18px] text-white">
                    대표
                  </span>
                )}
                <button
                  type="button"
                  aria-label={`사진 ${i + 1} 빼기`}
                  onClick={() => removePhotoAt(i)}
                  className="absolute right-1 top-1 flex h-7 w-7 items-center justify-center rounded-full bg-black/60 text-white"
                >
                  <X size={15} />
                </button>
              </div>
            ))}
            {photos.length < REVIEW_PHOTO_MAX && (
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={photoBusy}
                className="flex h-24 w-24 shrink-0 flex-col items-center justify-center gap-1 rounded-xl border border-dashed border-gray-300 text-xs text-gray-500 active:bg-gray-50"
              >
                <Camera size={20} />
                {photoBusy ? "줄이는 중…" : "추가"}
              </button>
            )}
          </div>
        ) : (
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            disabled={photoBusy}
            className="flex h-28 w-full flex-col items-center justify-center gap-1 rounded-xl border border-dashed border-gray-300 text-sm text-gray-500 active:bg-gray-50"
          >
            <Camera size={24} />
            {photoBusy ? "사진 줄이는 중…" : `사진 추가 (최대 ${REVIEW_PHOTO_MAX}장)`}
          </button>
        )}
        {photoNotice && <p className="mt-1.5 text-xs text-orange-600">{photoNotice}</p>}
        <p className="mt-1.5 text-xs text-gray-400">사진이 담긴 리뷰는 신뢰도가 높아져요. 첫 번째 사진이 대표 사진이에요.</p>
      </div>

      {/* 5-1. 메뉴판 사진이 없는 매장이면 함께 올리기 권유 */}
      {place && userId && menuPhotoMissing && (
        <div className="mt-3 flex items-center gap-3 rounded-xl bg-orange-50/70 px-3.5 py-3">
          <p className="min-w-0 flex-1 text-xs leading-relaxed text-gray-700">
            이 가게는 메뉴판 사진이 아직 없어요. 메뉴판도 함께 올려주실래요?
          </p>
          <button
            type="button"
            onClick={menuPhotoUpload.pick}
            disabled={menuPhotoUpload.busy}
            className="flex h-9 shrink-0 items-center gap-1 rounded-full bg-orange-500 px-3 text-xs font-semibold text-white active:bg-orange-600 disabled:opacity-60"
          >
            <Camera size={14} /> {menuPhotoUpload.busy ? "준비 중…" : "메뉴판 올리기"}
          </button>
        </div>
      )}
      {menuNotice && <p className="mt-2 text-xs text-orange-600">{menuNotice}</p>}
      {menuPhotoUpload.element}

      {/* 저장 (하단 탭 바로 위에 고정) */}
      <div className="sticky bottom-[var(--nav-space)] -mx-5 mt-8 bg-white px-5 pb-3 pt-2">
        {error && <p className="mb-2 text-sm text-red-500">{error}</p>}
        {!place && <p className="mb-2 text-xs text-gray-400">가게를 먼저 선택해 주세요.</p>}
        {place && rating === 0 && <p className="mb-2 text-xs text-gray-400">별점을 선택해 주세요.</p>}
        <button
          type="button"
          onClick={() => submit()}
          disabled={!canSubmit}
          className="h-14 w-full rounded-xl bg-orange-500 text-base font-semibold text-white active:bg-orange-600 disabled:bg-gray-200 disabled:text-gray-400"
        >
          {saving ? "저장 중…" : editing ? "수정 저장하기" : "기록 저장하기"}
        </button>
      </div>

      {guideOpen && <RatingGuideDialog onClose={closeGuide} />}
      {swapCandidates && place && (
        <FiveStarSwapDialog
          places={swapCandidates}
          newPlaceName={place.name}
          busy={saving}
          onConfirm={(reviewId) => submit(reviewId)}
          onClose={() => setSwapCandidates(null)}
        />
      )}
    </section>
  );
}

/** "서울특별시 성북구 …" → { key: "서울|성북구", label: "성북구" } (도로명 · 지번 주소 어느 쪽이든 같은 키) */
function districtOf(p: { road_address?: string | null; address?: string | null } | null) {
  const [sido = "", sigungu = ""] = (p?.road_address || p?.address || "").trim().split(/\s+/);
  if (!sido || !sigungu) return null;
  return { key: `${sido.replace(/(특별자치시|특별자치도|특별시|광역시|도)$/, "")}|${sigungu}`, label: sigungu };
}

/**
 * 저장 직후 피드백 한 줄: "N번째 기록 · OO구 +1 · 입맛 분석까지 N개".
 *  - N번째 기록: 지금까지 남긴 내 기록 수 (빠른 별점 포함, 빠른 별점을 정식 리뷰로 바꾼 경우는 늘지 않음)
 *  - OO구 +1: 이 시·군·구에 처음 남긴 기록이면 (미식 정복 지도에 새로 칠해짐)
 *  - 입맛 분석까지 N개: 아직 잠겨 있을 때만
 * 조회에 실패하면 null (토스트는 제목만)
 */
async function saveFeedbackDetail(supabase: SupabaseClient, userId: string, place: Place): Promise<string | null> {
  const { data, error } = await supabase
    .from("reviews")
    .select("place_id, place:places(address, road_address)")
    .eq("user_id", userId)
    .limit(5000)
    .overrideTypes<{ place_id: string; place: { address: string | null; road_address: string | null } | null }[], { merge: false }>();
  if (error || !data) {
    if (error) console.error("[WriteForm] 저장 피드백 조회 실패", error);
    return null;
  }
  const parts = [`${data.length.toLocaleString("ko-KR")}번째 기록`];
  const here = districtOf(place);
  if (here && !data.some((r) => r.place_id !== place.id && districtOf(r.place)?.key === here.key)) parts.push(`${here.label} +1`);
  const left = TASTE_UNLOCK_COUNT - data.length;
  if (left > 0) parts.push(`입맛 분석까지 ${left}개`);
  return parts.join(" · ");
}

/**
 * 방금 저장한 새 기록 되돌리기 (null = 성공, 문자열 = 실패 안내).
 *  - 새로 만든 리뷰 → 삭제 (올린 사진 파일도 정리)
 *  - 빠른 별점을 정식 리뷰로 바꾼 경우 → 원래 빠른 별점(별점 · 날짜 미지정 · 작성 시각)으로 복구 + 올린 사진 정리
 *  - 5.0 교체로 4.5 가 된 기존 인생 맛집 → 5.0 으로 복구
 * 직접 입력해 매장 메뉴로 등록된 추천 메뉴는 다른 사람도 쓰는 정보라 그대로 둔다.
 */
function undoSavedReview({
  userId,
  reviewId,
  quickBefore,
  savedColumns,
  photoUrls,
  swapReviewId,
}: {
  userId: string;
  reviewId: string;
  quickBefore: { id: string; rating: number; visited_at: string; created_at: string } | null;
  /** 저장할 때 보낸 칸 — 복구할 때 같은 칸만 비운다 (새 SQL 실행 전 DB 에 없는 칸을 건드리지 않게) */
  savedColumns: string[];
  photoUrls: string[];
  swapReviewId: string | null;
}) {
  return async (): Promise<string | null> => {
    const supabase = createClient();
    if (quickBefore) {
      const restore: Record<string, unknown> = {
        rating: quickBefore.rating,
        comment: null,
        photo_url: null,
        visited_at: quickBefore.visited_at,
        visited_precision: "none",
        visit_count: 1,
        is_quick: true,
        created_at: quickBefore.created_at,
      };
      for (const col of ["photo_urls", "recommended_menu", "recommended_menu_2", "price_range"]) {
        if (savedColumns.includes(col)) restore[col] = null;
      }
      const { data, error } = await supabase
        .from("reviews")
        .update(restore)
        .eq("id", reviewId)
        .eq("user_id", userId)
        .select("id");
      // 권한(RLS)에 막히면 에러 없이 0줄 → 실패로 본다
      if (error || (data ?? []).length === 0) {
        console.error("[WriteForm] 되돌리기(빠른 별점 복구) 실패", error ?? "0줄");
        return "되돌리지 못했어요. 마이페이지 [나의 기록]에서 확인해 주세요.";
      }
      for (const url of photoUrls) await removeReviewPhotoIfUnused(supabase, userId, url, reviewId);
    } else if (
      await deleteMyReview(supabase, userId, { id: reviewId, photo_url: photoUrls[0] ?? null, photo_urls: photoUrls })
    ) {
      return "되돌리지 못했어요. 마이페이지 [나의 기록]에서 확인해 주세요.";
    }
    if (swapReviewId && (await setMyReviewRating(supabase, userId, swapReviewId, 5))) {
      return "기록은 되돌렸지만 기존 인생 맛집 5.0을 복구하지 못했어요. 마이페이지에서 확인해 주세요.";
    }
    return null;
  };
}

/**
 * 5.0 을 골랐을 때 펼치는 인생 맛집 5칸.
 * 자리가 남았으면 채워진 곳 + 이번 매장이 들어갈 빈 칸을 보여 주고,
 * 5곳이 다 찼으면 채워진 칸을 눌러 교체할 곳(4.5점으로 내려감)을 미리 고른다.
 */
function FiveStarSlotPanel({
  slots,
  full,
  picked,
  onPick,
}: {
  slots: FiveStarSlots;
  full: boolean;
  picked: string | null;
  onPick: (reviewId: string) => void;
}) {
  const cells = Array.from({ length: FIVE_STAR_LIMIT }, (_, i) => slots.places[i] ?? null);
  const firstEmpty = cells.findIndex((c) => !c);
  return (
    <div className="mt-3 rounded-2xl bg-orange-50/70 p-3">
      <p className="text-[12px] font-medium text-orange-900">
        {full
          ? picked
            ? `${slots.places.find((p) => p.reviewId === picked)?.placeName ?? "고른 곳"}을(를) 4.5점으로 내리고 이곳을 올려요`
            : "5곳이 모두 찼어요 · 자리를 내줄 곳을 하나 골라 주세요"
          : `인생 맛집 ${FIVE_STAR_LIMIT}곳 중 ${slots.places.length + 1}번째 자리에 올라가요`}
      </p>
      <ol className="mt-2 grid grid-cols-5 gap-1.5">
        {cells.map((c, i) => {
          if (!c) {
            return (
              <li
                key={`empty-${i}`}
                className={`flex h-14 items-center justify-center rounded-xl border border-dashed text-[11px] ${
                  i === firstEmpty ? "border-orange-400 bg-white font-semibold text-orange-600" : "border-orange-200 text-orange-300"
                }`}
              >
                {i === firstEmpty ? "여기" : i + 1}
              </li>
            );
          }
          const selected = picked === c.reviewId;
          const body = (
            <>
              <span className="text-[10px] tabular-nums text-orange-400">{String(i + 1).padStart(2, "0")}</span>
              <span className="w-full truncate px-1 text-[11px] font-semibold text-gray-800">{c.placeName}</span>
            </>
          );
          return (
            <li key={c.reviewId}>
              {full ? (
                <button
                  type="button"
                  onClick={() => onPick(c.reviewId)}
                  aria-pressed={selected}
                  aria-label={`${c.placeName} 교체하기`}
                  className={`flex h-14 w-full flex-col items-center justify-center rounded-xl bg-white transition-shadow active:scale-95 ${
                    selected ? "ring-2 ring-brand" : "ring-1 ring-orange-100"
                  }`}
                >
                  {body}
                </button>
              ) : (
                <div className="flex h-14 flex-col items-center justify-center rounded-xl bg-white ring-1 ring-orange-100">{body}</div>
              )}
            </li>
          );
        })}
      </ol>
    </div>
  );
}
