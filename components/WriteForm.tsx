"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Camera, CircleHelp, MapPin, Search, UserRound, X, Zap } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { PLACE_COLUMNS, pickPlace, type Place } from "@/lib/places";
import { compressImage } from "@/lib/imageCompress";
import { formatVisitDate, type VisitPrecision } from "@/lib/visitDate";
import {
  FIVE_STAR_DEMOTE_TO,
  RATING_GUIDE_SEEN_KEY,
  fetchFiveStarSlots,
  fiveStarSlotText,
  needsSwap,
  setMyReviewRating,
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
import { PHOTO_TAGS, type PhotoTag } from "@/lib/spoonGrade";
import { hasMenuPhoto } from "@/lib/menuPhotos";
import { useMenuPhotoUpload } from "@/components/place/useMenuPhotoUpload";
import { withOptionalColumns } from "@/lib/optionalColumns";
import { REVIEW_PHOTO_BUCKET as PHOTO_BUCKET, removeReviewPhotoIfUnused } from "@/lib/reviews";
import { categoryLabel } from "@/lib/categories";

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
const escapeLike = (s: string) => s.replace(/[\\%_]/g, (c) => `\\${c}`);

const MONTH_PATTERN = /^\d{4}-(0[1-9]|1[0-2])$/;

type Photo = { blob: Blob; previewUrl: string };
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
  price_range?: string | null;
  photo_tag?: PhotoTag | null;
  place: Place | null;
};
type Editing = {
  id: string;
  originalRating: number;
  /** 원래 사진 (바꾸거나 빼면 저장 후 파일 정리) */
  originalPhotoUrl: string | null;
  /** 해당 칸이 DB 에 있는지 (없으면 수정 저장에서 뺀다) */
  hasMenuColumns: boolean;
  hasPhotoTag: boolean;
};

export default function WriteForm() {
  const router = useRouter();
  const [auth, setAuth] = useState<"loading" | "guest" | "ready">("loading");
  const [userId, setUserId] = useState<string | null>(null);
  /** 빠른 별점 온보딩 화면을 보여줄지 (처음 들어온 유저 / [빠른 별점 매기기] / ?quick=1) */
  const [quickRate, setQuickRate] = useState(false);

  const [place, setPlace] = useState<Place | null>(null);
  const [placeQuery, setPlaceQuery] = useState("");
  const [placeResults, setPlaceResults] = useState<Place[]>([]);

  const [rating, setRating] = useState(0);
  const [comment, setComment] = useState("");
  /** 선택한 매장의 메뉴 (추천 메뉴 칩) */
  const [placeMenus, setPlaceMenus] = useState<PlaceMenu[]>([]);
  const [recommendedMenu, setRecommendedMenu] = useState("");
  /** 새 추천 메뉴의 가격 (숫자만, 선택) */
  const [menuPrice, setMenuPrice] = useState("");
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
  /** 이 매장에 남긴 내 기존 리뷰 수 (null = 아직 조회 전). 방문 횟수는 이 값 + 1 로 자동 고정 */
  const [previousCount, setPreviousCount] = useState<number | null>(null);
  const [lastVisit, setLastVisit] = useState<LastVisit | null>(null);
  const [photo, setPhoto] = useState<Photo | null>(null);
  const [photoBusy, setPhotoBusy] = useState(false);
  /** 사진 유형 (사진을 붙이면 기본 '음식') */
  const [photoTag, setPhotoTag] = useState<PhotoTag | null>("음식");

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  /** 기존 리뷰 수정 중이면 그 정보 (null = 새 기록) */
  const [editing, setEditing] = useState<Editing | null>(null);
  const editingRef = useRef<string | null>(null);
  /** 수정 중인 리뷰에 이미 있는 사진 (새 사진을 고르면 그쪽이 우선, X 로 빼면 null) */
  const [existingPhotoUrl, setExistingPhotoUrl] = useState<string | null>(null);

  // 별점 기준 가이드 · 5.0점 5곳 한정 슬롯
  const [guideOpen, setGuideOpen] = useState(false);
  const [slots, setSlots] = useState<FiveStarSlots | null>(null);
  /** 5곳이 다 찼을 때 교체 후보 (null = 모달 닫힘) */
  const [swapCandidates, setSwapCandidates] = useState<FiveStarPlace[] | null>(null);

  function closeGuide() {
    setGuideOpen(false);
    try {
      localStorage.setItem(RATING_GUIDE_SEEN_KEY, "1");
    } catch {
      // 사생활 보호 모드 등 저장 불가 → 다음에 또 보여도 문제없음
    }
  }

  /** 매장 선택 → 내 기존 리뷰 수(N)와 마지막 방문일 조회 → N+1 번째 방문으로 자동 고정 */
  async function choosePlace(next: Place, uid: string) {
    setPlace(next);
    setPlaceQuery("");
    setPlaceResults([]);
    setPreviousCount(null);
    setLastVisit(null);
    setRecommendedMenu("");
    setMenuPrice("");
    setPlaceMenus([]);
    setMenuPhotoMissing(null);
    setMenuNotice(null);
    menuPlaceRef.current = next.id;
    // 그 사이 다른 매장으로 바꿨으면 늦게 온 결과는 버린다
    fetchPlaceMenus(createClient(), next.id).then((list) => menuPlaceRef.current === next.id && setPlaceMenus(list));
    hasMenuPhoto(createClient(), next.id).then((has) => menuPlaceRef.current === next.id && setMenuPhotoMissing(has === false));
    const { data, count } = await createClient()
      .from("reviews")
      .select("visited_at, visited_precision", { count: "exact" })
      .eq("user_id", uid)
      .eq("place_id", next.id)
      .order("visited_at", { ascending: false })
      .order("created_at", { ascending: false })
      .limit(1)
      .overrideTypes<LastVisit[], { merge: false }>();
    setPreviousCount(count ?? 0);
    setLastVisit(data?.[0] ?? null);
  }

  /** /write?edit=리뷰id : 내 리뷰의 기존 내용을 폼에 모두 채운다 (식당은 고정) */
  async function loadForEdit(reviewId: string, uid: string) {
    const supabase = createClient();
    const { data, error: loadError } = await withOptionalColumns(["recommended_menu", "price_range", "photo_tag"], (enabled) =>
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
    removePhoto();
    editingRef.current = data.id;
    setEditing({
      id: data.id,
      originalRating: Number(data.rating),
      originalPhotoUrl: data.photo_url,
      hasMenuColumns: data.recommended_menu !== undefined,
      hasPhotoTag: data.photo_tag !== undefined,
    });
    setPlace(p);
    setPlaceQuery("");
    setPlaceResults([]);
    setRating(Number(data.rating));
    setComment(data.comment ?? "");
    setRecommendedMenu(data.recommended_menu ?? "");
    setMenuPrice("");
    setPriceRange((data.price_range as PriceRange | null | undefined) ?? null);
    setMonthOnly(data.visited_precision === "month");
    setVisitedAt(data.visited_at);
    setVisitedMonth(data.visited_at.slice(0, 7));
    setExistingPhotoUrl(data.photo_url);
    setPhotoTag(data.photo_url ? (data.photo_tag ?? null) : "음식");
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
      if (profile && !profile.agreed_terms) return router.replace("/onboarding");
      setUserId(user.id);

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
      setAuth("ready");

      // 처음 들어온 사람에게만 별점 기준표를 한 번 보여준다
      try {
        if (!localStorage.getItem(RATING_GUIDE_SEEN_KEY)) setGuideOpen(true);
      } catch {
        // localStorage 를 못 쓰는 환경 → 팝업 생략 ([?] 로 언제든 볼 수 있음)
      }
      // 남은 5점 슬롯 (화면이 다시 보일 때마다 최신으로)
      fetchFiveStarSlots(supabase, user.id)
        .then((s) => !cancelled && setSlots(s))
        .catch((e) => console.error("[WriteForm] 5.0점 슬롯 조회 실패", e));

      if (editId) {
        // 다시 보여질 때 수정 중인 내용을 덮어쓰지 않도록 주소에서 지운다
        window.history.replaceState(null, "", "/write");
        if (!cancelled) await loadForEdit(editId, user.id);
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

  // 매장 검색 (입력 멈춘 뒤 0.3초)
  useEffect(() => {
    const q = placeQuery.trim();
    if (!q) return;
    const timer = setTimeout(async () => {
      const { data } = await createClient()
        .from("places")
        .select(PLACE_COLUMNS)
        .ilike("name", `%${escapeLike(q)}%`)
        .limit(20)
        .overrideTypes<Place[], { merge: false }>();
      setPlaceResults(data ?? []);
    }, 300);
    return () => clearTimeout(timer);
  }, [placeQuery]);

  async function onPickPhoto(file: File | undefined) {
    if (!file) return;
    setPhotoBusy(true);
    setError(null);
    try {
      const blob = await compressImage(file);
      if (photo) URL.revokeObjectURL(photo.previewUrl);
      setPhoto({ blob, previewUrl: URL.createObjectURL(blob) });
    } catch {
      setError("이 사진은 사용할 수 없어요. 다른 사진을 골라 주세요.");
    } finally {
      setPhotoBusy(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  }

  function removePhoto() {
    if (photo) URL.revokeObjectURL(photo.previewUrl);
    setPhoto(null);
    setPhotoTag("음식");
  }

  function resetForm() {
    removePhoto();
    setPlace(null);
    setRating(0);
    setComment("");
    setPlaceMenus([]);
    setRecommendedMenu("");
    setMenuPrice("");
    setMenuPhotoMissing(null);
    setMenuNotice(null);
    setPriceRange(null);
    const now = today();
    setVisitedAt(now);
    setVisitedMonth(now.slice(0, 7));
    setMonthOnly(false);
    setPreviousCount(null);
    setLastVisit(null);
    setError(null);
    setEditing(null);
    editingRef.current = null;
    setExistingPhotoUrl(null);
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
  const dateValid = monthOnly
    ? MONTH_PATTERN.test(visitedMonth) && visitedMonth <= thisMonth
    : /^\d{4}-\d{2}-\d{2}$/.test(visitedAt) && visitedAt <= todayStr;
  const canSubmit = !!place && previousCount !== null && rating > 0 && dateValid && !saving && !photoBusy;

  /** 직접 입력한 추천 메뉴가 매장 메뉴에 없으면 메뉴로도 등록 (입력한 가격, 없으면 null) — 실패해도 리뷰는 저장된 것 */
  async function registerMenu(menuName: string) {
    if (!place || !menuName) return;
    if (placeMenus.some((m) => normalizeMenuName(m.name) === normalizeMenuName(menuName))) return;
    const { error: menuError } = await createClient()
      .from("place_menus")
      .insert({ place_id: place.id, name: menuName, price: parseMenuPrice(menuPrice) });
    // 23505: 그 사이 누가 같은 메뉴를 등록함 → 괜찮음
    if (menuError && menuError.code !== "23505") console.error("[WriteForm] 추천 메뉴 자동 등록 실패", menuError);
  }

  /** swapReviewId: 교체 모달에서 고른 기존 인생 맛집의 최신 리뷰 (4.5로 내린 뒤 저장) */
  async function submit(swapReviewId?: string) {
    if (!canSubmit || !place || !userId) return;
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
        setSwapCandidates(latest.places);
        setSaving(false);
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

    // 1) 사진 업로드 (선택)
    let photoUrl: string | null = null;
    let photoPath: string | null = null;
    if (photo) {
      photoPath = `${userId}/${crypto.randomUUID()}.jpg`;
      const { error: uploadError } = await supabase.storage
        .from(PHOTO_BUCKET)
        .upload(photoPath, photo.blob, { contentType: "image/jpeg", upsert: false });
      if (uploadError) {
        await undoSwap();
        setError("사진을 올리지 못했어요. 다시 시도해 주세요.");
        setSaving(false);
        return;
      }
      photoUrl = supabase.storage.from(PHOTO_BUCKET).getPublicUrl(photoPath).data.publicUrl;
    }

    const menuName = recommendedMenu.trim().replace(/\s+/g, " ");

    // 2') 수정: 기존 리뷰를 UPDATE (방문 횟수는 그대로) → 바뀌거나 뺀 예전 사진 정리 → 이전 화면으로
    if (editing) {
      const finalPhotoUrl = photoUrl ?? existingPhotoUrl;
      const update: Record<string, unknown> = {
        rating,
        comment: comment.trim() || null,
        photo_url: finalPhotoUrl,
        visited_at: monthOnly ? `${visitedMonth}-01` : visitedAt,
        visited_precision: monthOnly ? "month" : "day",
      };
      if (editing.hasMenuColumns) {
        update.recommended_menu = menuName || null;
        update.price_range = priceRange;
      }
      if (editing.hasPhotoTag) update.photo_tag = finalPhotoUrl ? photoTag : null;
      const { error: updateError } = await supabase
        .from("reviews")
        .update(update)
        .eq("id", editing.id)
        .eq("user_id", userId);
      if (updateError) {
        console.error("[WriteForm] 리뷰 수정 실패", updateError);
        if (photoPath) await supabase.storage.from(PHOTO_BUCKET).remove([photoPath]); // 올린 사진 정리
        await undoSwap();
        setError("수정하지 못했어요. 다시 시도해 주세요.");
        setSaving(false);
        return;
      }
      if (editing.originalPhotoUrl && editing.originalPhotoUrl !== finalPhotoUrl) {
        await removeReviewPhotoIfUnused(supabase, userId, editing.originalPhotoUrl, editing.id);
      }
      await registerMenu(menuName);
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
      photo_url: photoUrl,
      visited_at: monthOnly ? `${visitedMonth}-01` : visitedAt,
      visited_precision: monthOnly ? "month" : "day",
      visit_count: visitCount,
      ...(menuName ? { recommended_menu: menuName } : {}),
      ...(priceRange ? { price_range: priceRange } : {}),
    };
    const tag = photoUrl ? photoTag : null;
    const withTag: Record<string, unknown> = tag ? { ...row, photo_tag: tag } : row;
    let { error: insertError } = await supabase.from("reviews").insert(withTag);
    // spoon_grade.sql 실행 전이라 photo_tag 칸이 없으면 사진 유형만 빼고 다시 저장
    // (없는 칸에 insert 하면 PGRST204 · 42703 등으로 오므로 에러 메시지의 칸 이름으로 판단)
    if (tag && insertError?.message?.includes("photo_tag")) {
      ({ error: insertError } = await supabase.from("reviews").insert(row));
    }
    if (insertError) {
      console.error("[WriteForm] 리뷰 저장 실패", insertError);
      if (photoPath) await supabase.storage.from(PHOTO_BUCKET).remove([photoPath]); // 올린 사진 정리
      await undoSwap();
      setError(
        isMissingSchema(insertError)
          ? "추천 메뉴·가격대 기능이 아직 준비 중이에요. 두 항목을 비우고 저장해 주세요."
          : "기록을 저장하지 못했어요. 다시 시도해 주세요.",
      );
      setSaving(false);
      return;
    }

    // 2-1) 직접 입력한 추천 메뉴가 매장 메뉴에 없으면 메뉴로도 등록
    await registerMenu(menuName);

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
        <Link
          href="/login"
          className="mt-6 flex h-12 w-full max-w-[280px] items-center justify-center rounded-xl bg-orange-500 text-base font-semibold text-white active:bg-orange-600"
        >
          로그인하러 가기
        </Link>
      </section>
    );
  }

  /** 직접 입력한 추천 메뉴가 이 가게 메뉴에 없는 새 메뉴인지 */
  const isNewMenu =
    !!recommendedMenu.trim() && !placeMenus.some((m) => normalizeMenuName(m.name) === normalizeMenuName(recommendedMenu));

  if (quickRate && userId) {
    return <QuickRateOnboarding userId={userId} onExit={() => setQuickRate(false)} />;
  }

  const trimmedQuery = placeQuery.trim();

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
                placeholder="가게 이름으로 검색"
                className="h-12 w-full rounded-xl border border-gray-300 pl-11 pr-4 text-base outline-none focus:border-orange-500"
              />
            </div>
            {trimmedQuery && placeResults.length > 0 && (
              <ul className="mt-2 max-h-72 overflow-y-auto rounded-xl border border-gray-200">
                {placeResults.map((p) => (
                  <li key={p.id} className="border-b border-gray-100 last:border-0">
                    <button
                      type="button"
                      onClick={() => userId && choosePlace(p, userId)}
                      className="w-full px-4 py-3 text-left active:bg-gray-50"
                    >
                      <span className="block truncate text-sm font-medium">{p.name}</span>
                      <span className="block truncate text-xs text-gray-400">
                        {categoryLabel(p.category)} · {p.road_address ?? p.address ?? ""}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
            <p className="mt-2 text-xs text-gray-400">
              찾는 가게가 없으면 지도 화면의 [+] 버튼으로 직접 등록할 수 있어요.
            </p>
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

      {/* 3-1. 추천 메뉴 (매장 메뉴 칩 선택 또는 직접 입력) */}
      <div className="mt-4">
        <h2 className="mb-2 text-sm font-semibold text-gray-700">추천 메뉴 (선택)</h2>
        {placeMenus.length > 0 && (
          <div className="mb-2 flex flex-wrap gap-1.5">
            {placeMenus.slice(0, 20).map((m) => {
              const on = !!recommendedMenu.trim() && normalizeMenuName(m.name) === normalizeMenuName(recommendedMenu);
              return (
                <button
                  key={m.id}
                  type="button"
                  aria-pressed={on}
                  onClick={() => {
                    setRecommendedMenu(on ? "" : m.name);
                    setMenuPrice("");
                  }}
                  className={`h-9 max-w-full truncate rounded-full px-3 text-sm transition-colors ${
                    on ? "bg-orange-500 font-semibold text-white" : "border border-gray-300 bg-white text-gray-700 active:bg-gray-50"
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
            value={recommendedMenu}
            onChange={(e) => setRecommendedMenu(e.target.value)}
            maxLength={MENU_NAME_MAX}
            disabled={!place}
            placeholder={placeMenus.length > 0 ? "목록에 없으면 직접 입력" : "메뉴 이름 직접 입력 (예: 김치찌개)"}
            className="h-12 min-w-0 flex-1 rounded-xl border border-gray-300 px-4 text-base outline-none focus:border-orange-500 disabled:bg-gray-50"
          />
          {/* 새 메뉴를 직접 입력할 때만: 가격(선택) */}
          {isNewMenu && (
            <div className="relative w-[118px] shrink-0">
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
        </div>
        {isNewMenu && <p className="mt-1 text-xs text-gray-400">새 메뉴예요. 저장하면 이 가게 메뉴에도 함께 등록돼요.</p>}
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
        {!dateValid && (monthOnly ? visitedMonth : visitedAt) && (
          <p className="mt-1 text-xs text-red-500">
            {monthOnly ? "올바른 연·월(YYYY-MM)을 입력해 주세요. 미래는 선택할 수 없어요." : "미래 날짜는 선택할 수 없어요."}
          </p>
        )}
      </div>

      {/* 5. 사진 */}
      <div className="mt-8">
        <h2 className="mb-2 text-sm font-semibold text-gray-700">사진 (선택)</h2>
        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={(e) => onPickPhoto(e.target.files?.[0])}
        />
        {photo || existingPhotoUrl ? (
          <div className="relative">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={photo?.previewUrl ?? existingPhotoUrl!} alt="첨부한 사진" className="h-48 w-full rounded-xl object-cover" />
            {/* 수정 중 기존 사진: 다른 사진으로 바꾸기 */}
            {!photo && (
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={photoBusy}
                className="absolute bottom-2 right-2 h-9 rounded-full bg-black/60 px-3 text-xs font-semibold text-white"
              >
                {photoBusy ? "사진 줄이는 중…" : "사진 바꾸기"}
              </button>
            )}
            <button
              type="button"
              aria-label="사진 빼기"
              onClick={() => (photo ? removePhoto() : setExistingPhotoUrl(null))}
              className="absolute right-2 top-2 flex h-9 w-9 items-center justify-center rounded-full bg-black/60 text-white"
            >
              <X size={18} />
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            disabled={photoBusy}
            className="flex h-28 w-full flex-col items-center justify-center gap-1 rounded-xl border border-dashed border-gray-300 text-sm text-gray-500 active:bg-gray-50"
          >
            <Camera size={24} />
            {photoBusy ? "사진 줄이는 중…" : "사진 추가"}
          </button>
        )}
        <p className="mt-1.5 text-xs text-gray-400">사진이 담긴 리뷰는 신뢰도가 높아져요.</p>

        {/* 사진 유형 (reviews.photo_tag) — 기본 '음식', 다시 누르면 선택 해제 */}
        {(photo || existingPhotoUrl) && (
          <div className="mt-2 flex flex-wrap gap-2" role="radiogroup" aria-label="사진 유형">
            {PHOTO_TAGS.map((tag) => {
              const on = photoTag === tag;
              return (
                <button
                  key={tag}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  onClick={() => setPhotoTag(on ? null : tag)}
                  className={`h-9 rounded-full border px-4 text-sm transition-colors ${
                    on ? "border-orange-500 bg-orange-500 font-semibold text-white" : "border-gray-200 bg-white text-gray-600 active:bg-gray-50"
                  }`}
                >
                  {tag}
                </button>
              );
            })}
          </div>
        )}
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
