"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ChevronDown, ChevronUp, GripVertical, ImagePlus, X } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { compressImage } from "@/lib/imageCompress";
import { FIVE_STAR_LIMIT, fetchFiveStarSlots } from "@/lib/ratingGuide";
import { PLACE_COLUMNS, pickPlace, type Place } from "@/lib/places";
import { REVIEW_PHOTO_BUCKET } from "@/lib/reviews";
import { reviewPhotosOf } from "@/lib/reviewMedia";
import { loginHref } from "@/lib/loginNext";
import { DESCRIPTION_MAX, dongOf, fetchMatply, MATPLY_MAX, MATPLY_MIN, matplyErrorMessage, MEMO_MAX, suggestTitles, TITLE_MAX, VISIBILITY } from "@/lib/matply";
import { clearDraft, EMPTY_DRAFT, readDraft, toDraftPlace, writeDraft, type Draft, type DraftPlace } from "@/lib/matplyDraft";
import StarRatingInput from "@/components/StarRatingInput";
import PlacePicker from "@/components/matply/PlacePicker";
import { EmptyState, MatplyCover, MatplyHeader, PRIMARY, RatingGauge, RatingValue, SafeImg, SECONDARY, Sheet, useMyId, useNotices } from "@/components/matply/ui";

/** 매장별 내 최신 기록 (별점 · 메뉴) + 그 매장에 올린 내 사진 */
export type MyRecord = { place: Place; rating: number; menu: string | null; photos: string[] };
type ReviewRow = {
  place_id: string; rating: number; recommended_menu: string | null; photo_url: string | null; photo_urls: string[] | null; photo_tag: string | null; place: Place | null;
};
const MENU_MAX = 30;

async function fetchMyRecords(userId: string) {
  const { data, error } = await createClient()
    .from("reviews")
    .select(`place_id, rating, recommended_menu, photo_url, photo_urls, photo_tag, place:places(${PLACE_COLUMNS})`)
    .eq("user_id", userId)
    .order("visited_at", { ascending: false })
    .order("created_at", { ascending: false })
    .limit(1000)
    .overrideTypes<ReviewRow[], { merge: false }>();
  if (error) throw error;
  const map = new Map<string, MyRecord>();
  for (const r of data ?? []) {
    if (!r.place) continue;
    const photos = r.photo_tag === "메뉴판" ? [] : reviewPhotosOf(r);
    const prev = map.get(r.place_id); // 정렬상 처음 나온 것이 최신
    if (prev) prev.photos.push(...photos);
    else map.set(r.place_id, { place: pickPlace(r.place), rating: Number(r.rating), menu: r.recommended_menu, photos: [...photos] });
  }
  return map;
}
const fromRecord = (r: MyRecord | undefined): Partial<DraftPlace> => (r ? { rating: r.rating, menu: r.menu, reviewPhoto: r.photos[0] ?? null } : {});

function today() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/**
 * 맛플리 만들기(id = null) · 고치기. ① 가게 담기 → ② 제목 · 메모 · 순서 · 공개 범위.
 * 비로그인도 끝까지 만들 수 있고, 저장할 때 로그인한다 (작성 내용은 이 기기에 보관).
 */
export default function MatplyEditor({ id }: { id: string | null }) {
  const router = useRouter();
  const myId = useMyId();
  const { showToast, askLogin, notices } = useNotices();
  const [draft, setDraft] = useState<Draft>(EMPTY_DRAFT);
  const [load, setLoad] = useState<"loading" | "choose" | "ready" | "denied">("loading");
  /** 만들던 내용이 있을 때: 이어서(saved) · 새로(fresh) 중 고르기 전 */
  const [choice, setChoice] = useState<{ saved: Draft; fresh: Draft } | null>(null);
  const [published, setPublished] = useState(false);
  const [records, setRecords] = useState<Map<string, MyRecord> | null>(null);
  const [step, setStep] = useState<"pick" | "arrange">("pick");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [photoFor, setPhotoFor] = useState<string | null>(null);
  /** 임시저장하면 새 id 가 생긴다 */
  const savedId = useRef(id);
  /** 이번에 들어와서 내용을 다 불러온 뒤에만 기기에 보관한다 (화면이 되살아날 때 예전 내용을 되쓰지 않게) */
  const canKeep = useRef(false);

  useEffect(() => {
    if (myId === undefined) return;
    let cancelled = false;
    canKeep.current = false;
    // 나갔다 다시 들어오면 화면 상태가 남아 있을 수 있다 → 방금 저장한 맛플리를 덮어쓰지 않게 처음부터
    savedId.current = id;
    (async () => {
      const supabase = createClient();
      const mine = myId
        ? await fetchMyRecords(myId).catch((e) => {
            console.error("[matply] 내 기록 조회 실패", e);
            return new Map<string, MyRecord>();
          })
        : new Map<string, MyRecord>();
      if (cancelled) return;
      if (id) {
        const m = myId ? await fetchMatply(supabase, id).catch(() => null) : null;
        if (cancelled) return;
        if (!m?.is_mine) return setLoad("denied");
        setPublished(m.status === "published");
        setDraft({
          title: m.title,
          description: m.description ?? "",
          visibility: m.visibility,
          places: m.places.map((p) =>
            toDraftPlace(pickPlace({ ...p, image_url: null }), {
              rating: p.rating, menu: p.menu, ...fromRecord(mine.get(p.id)), memo: p.memo ?? "", photo: p.custom_photo_url ?? null, sponsored: p.is_sponsored,
            }),
          ),
        });
        if (m.places.length >= MATPLY_MIN) setStep("arrange");
      } else {
        const query = new URLSearchParams(window.location.search);
        const placeId = query.get("placeId");
        let saved = readDraft(myId);
        // 이미 남긴 기록이 있는 가게는 그 별점을 따른다
        if (saved) saved = { ...saved, places: saved.places.map((p) => (mine.has(p.place.id) ? { ...p, ...fromRecord(mine.get(p.place.id)), newRating: null } : p)) };
        let fresh = EMPTY_DRAFT;
        if (placeId) {
          const { data } = await supabase.from("places").select(PLACE_COLUMNS).eq("id", placeId).maybeSingle().overrideTypes<Place, { merge: false }>();
          if (cancelled) return;
          if (data) {
            const added = toDraftPlace(pickPlace(data), fromRecord(mine.get(placeId)));
            fresh = { ...EMPTY_DRAFT, places: [added] };
            if (saved && saved.places.length < MATPLY_MAX && !saved.places.some((p) => p.place.id === placeId)) saved = { ...saved, places: [...saved.places, added] };
          }
        }
        setRecords(mine);
        setError(null);
        setStep("pick");
        if (saved && !query.has("resume")) {
          setChoice({ saved, fresh });
          return setLoad("choose");
        }
        // 저장하려고 로그인하고 돌아온 경우만 묻지 않고 이어서 연다
        if (saved) {
          window.history.replaceState(null, "", "/matply/new");
          if (saved.places.length >= MATPLY_MIN) setStep("arrange");
          showToast("만들던 맛플리를 이어서 열었어요");
        }
        setDraft(saved ?? fresh);
      }
      setRecords(mine);
      canKeep.current = true;
      setLoad("ready");
    })();
    return () => {
      cancelled = true;
    };
  }, [id, myId, showToast]);

  // 아직 저장하지 않은 새 맛플리는 이 기기에 보관
  useEffect(() => {
    if (canKeep.current && load === "ready" && !id && !savedId.current) writeDraft(draft, myId ?? null);
  }, [draft, load, id, myId]);

  function start(next: Draft, resume: boolean) {
    if (!resume) clearDraft();
    canKeep.current = true;
    setDraft(next);
    setStep(resume && next.places.length >= MATPLY_MIN ? "arrange" : "pick");
    setChoice(null);
    setLoad("ready");
  }
  /** 새로 만들기에서 나가기: 로그인 화면을 거쳤으면 '뒤로'가 다시 이 화면일 수 있어 갈 곳을 정해 둔다 */
  function leave() {
    const placeId = new URLSearchParams(window.location.search).get("placeId");
    router.replace(placeId ? `/places/${placeId}` : "/matply");
  }

  const patch = useCallback((placeId: string, change: Partial<DraftPlace>) => {
    setDraft((d) => ({ ...d, places: d.places.map((p) => (p.place.id === placeId ? { ...p, ...change } : p)) }));
  }, []);
  const toggle = useCallback((place: Place) => {
    setDraft((d) => ({
      ...d,
      places: d.places.some((p) => p.place.id === place.id)
        ? d.places.filter((p) => p.place.id !== place.id)
        : d.places.length >= MATPLY_MAX ? d.places : [...d.places, toDraftPlace(place, fromRecord(records?.get(place.id)))],
    }));
  }, [records]);
  const move = useCallback((from: number, to: number) => {
    setDraft((d) => {
      if (to < 0 || to >= d.places.length || from === to) return d;
      const places = [...d.places];
      places.splice(to, 0, ...places.splice(from, 1));
      return { ...d, places };
    });
  }, []);

  const suggestions = useMemo(() => suggestTitles(draft.places.map((p) => ({ ...p.place, menu: p.newMenu || p.menu }))), [draft.places]);
  const missing =
    draft.places.length < MATPLY_MIN ? `가게를 ${MATPLY_MIN - draft.places.length}곳 더 담아 주세요`
    : !draft.title.trim() ? "제목을 써 주세요"
    : null;

  /** 새로 매긴 별점 → 첫 리뷰 (날짜 미지정). 이미 기록이 생긴 가게는 건너뛴다. 실패하면 안내 문구 */
  async function saveNewRatings(userId: string): Promise<string | null> {
    const fresh = draft.places.filter((p) => p.rating === null && p.newRating);
    if (fresh.length === 0) return null;
    const supabase = createClient();
    const slots = await fetchFiveStarSlots(supabase, userId).catch(() => null);
    if (!slots) return "내 기록을 확인하지 못했어요. 다시 시도해 주세요.";
    const todo = fresh.filter((p) => !slots.latestReviewByPlace.has(p.place.id));
    if (slots.places.length + todo.filter((p) => p.newRating === 5).length > FIVE_STAR_LIMIT) {
      return `5.0점은 ${FIVE_STAR_LIMIT}곳까지만 줄 수 있어요. 지금 ${slots.places.length}곳에 쓰고 있어요. 새 별점을 4.5 이하로 바꿔 주세요.`;
    }
    if (todo.length === 0) return null;
    const { error } = await supabase.from("reviews").insert(
      todo.map((p) => ({
        user_id: userId, place_id: p.place.id, rating: p.newRating, comment: p.memo.trim() || null, recommended_menu: p.newMenu.trim() || null,
        visited_at: today(), visited_precision: "none", visit_count: 1, is_quick: true,
      })),
    );
    if (!error) {
      todo.forEach((p) => patch(p.place.id, { rating: p.newRating, menu: p.newMenu.trim() || null, newRating: null }));
      return null;
    }
    console.error("[matply] 첫 리뷰 저장 실패", error);
    return error.code === "SM003" ? "지금은 리뷰 작성이 제한돼 있어요. 새로 매긴 별점을 지우면 저장할 수 있어요." : "별점을 저장하지 못했어요. 다시 시도해 주세요.";
  }

  async function save(publish: boolean) {
    if (busy || (publish && missing)) return;
    if (!myId) {
      writeDraft(draft, null);
      return askLogin("지금까지 만든 내용은 이 기기에 남아 있어요. 로그인하면 이어서 저장하고, 새로 매긴 별점은 첫 리뷰가 돼요.", "/matply/new?resume=1");
    }
    setBusy(true);
    setError(null);
    const failed = await saveNewRatings(myId);
    if (failed) {
      setBusy(false);
      return setError(failed);
    }
    const { data, error } = await createClient().rpc("save_matply", {
      p_id: savedId.current,
      p_title: draft.title,
      p_description: draft.description,
      p_visibility: draft.visibility,
      p_publish: publish,
      p_places: draft.places.map((p) => ({ place_id: p.place.id, memo: p.memo, photo_url: p.photo, is_sponsored: p.sponsored ?? false })),
    });
    setBusy(false);
    if (error) {
      console.error("[matply] 저장 실패", error);
      return setError(matplyErrorMessage(error, "저장하지 못했어요. 다시 시도해 주세요."));
    }
    savedId.current = data as string;
    clearDraft();
    if (publish) router.replace(`/matply/${data}${published ? "" : "?created=1"}`);
    else showToast("임시저장했어요. 내 맛플리에서 이어 만들 수 있어요");
  }

  if (load === "denied") {
    return (
      <div className="min-h-full bg-white">
        <MatplyHeader title="맛플리 고치기" />
        <EmptyState title={myId ? "고칠 수 없는 맛플리예요" : "로그인이 필요해요"}>
          <Link href={myId ? "/matply" : loginHref(`/matply/${id}/edit`)} className={`mt-5 ${PRIMARY}`}>{myId ? "맛플리로 가기" : "로그인하기"}</Link>
        </EmptyState>
      </div>
    );
  }

  return (
    <div className="min-h-full bg-white pb-24">
      <MatplyHeader
        title={id ? "맛플리 고치기" : "맛플리 만들기"}
        onBack={id ? undefined : leave}
        right={
          myId && !published && load === "ready" ? (
            <button type="button" onClick={() => save(false)} disabled={busy || draft.places.length === 0} className="h-11 px-3 text-sm font-semibold text-gray-700 disabled:text-gray-300">임시저장</button>
          ) : undefined
        }
      />
      {load === "loading" ? (
        <div className="space-y-3 p-5" role="status" aria-label="불러오는 중">{[0, 1, 2].map((i) => <div key={i} className="h-20 animate-pulse rounded-2xl bg-gray-100" />)}</div>
      ) : load === "choose" && choice ? (
        <div className="px-5 pt-10">
          <h2 className="text-xl font-extrabold">만들던 맛플리가 있어요</h2>
          <p className="mt-1.5 text-[15px] text-gray-700">{choice.saved.title || "제목 없음"} · {choice.saved.places.length}곳</p>
          <div className="mt-6 grid gap-2">
            <button type="button" onClick={() => start(choice.saved, true)} className={PRIMARY}>이어서 만들기</button>
            <button type="button" onClick={() => start(choice.fresh, false)} className={SECONDARY}>새로 만들기</button>
          </div>
          <p className="mt-3 text-center text-sm text-gray-500">새로 만들면 만들던 내용은 지워져요.</p>
        </div>
      ) : step === "pick" ? (
        <>
          <div className="px-5 pt-5">
            <h2 className="text-xl font-extrabold">어떤 가게를 담을까요?</h2>
            <p className="mt-1 text-sm text-gray-600">{MATPLY_MIN}곳부터 {MATPLY_MAX}곳까지 담을 수 있어요.</p>
          </div>
          <PlacePicker userId={myId ?? null} records={records} picked={draft.places} onToggle={toggle} />
        </>
      ) : (
        <Arrange
          draft={draft}
          setDraft={setDraft}
          suggestions={suggestions}
          canUpload={!!myId}
          patch={patch}
          move={move}
          onRemove={toggle}
          onPhoto={setPhotoFor}
        />
      )}

      {load === "ready" && (
        <div className="fixed inset-x-0 bottom-[var(--nav-space)] z-40 mx-auto max-w-[430px] px-4">
          {error && <p role="alert" className="mb-2 rounded-xl bg-red-50 px-4 py-3 text-sm font-medium leading-relaxed text-red-700 shadow">{error}</p>}
          {step === "pick" ? (
            <button type="button" onClick={() => { setStep("arrange"); window.scrollTo(0, 0); }} disabled={draft.places.length < MATPLY_MIN} className={`w-full shadow-lg ${PRIMARY}`}>
              {draft.places.length < MATPLY_MIN ? `${MATPLY_MIN - draft.places.length}곳 더 담아 주세요` : `${draft.places.length}곳으로 만들기`}
            </button>
          ) : (
            <div className="flex gap-2">
              <button type="button" onClick={() => setStep("pick")} className={`shrink-0 bg-white shadow-lg ${SECONDARY}`}>가게 추가</button>
              <button type="button" onClick={() => save(true)} disabled={busy || !!missing} className={`min-w-0 flex-1 shadow-lg ${PRIMARY}`}>
                {busy ? "저장 중…" : (missing ?? (published ? "저장" : "올리기"))}
              </button>
            </div>
          )}
        </div>
      )}
      {photoFor && myId && (
        <PhotoSheet
          userId={myId}
          item={draft.places.find((p) => p.place.id === photoFor)!}
          photos={records?.get(photoFor)?.photos ?? []}
          onClose={() => setPhotoFor(null)}
          onPick={(photo) => { patch(photoFor, { photo }); setPhotoFor(null); }}
        />
      )}
      {notices}
    </div>
  );
}

function Arrange({ draft, setDraft, suggestions, canUpload, patch, move, onRemove, onPhoto }: {
  draft: Draft;
  setDraft: (update: (d: Draft) => Draft) => void;
  suggestions: string[];
  canUpload: boolean;
  patch: (placeId: string, change: Partial<DraftPlace>) => void;
  move: (from: number, to: number) => void;
  onRemove: (place: Place) => void;
  onPhoto: (placeId: string) => void;
}) {
  const list = useRef<HTMLOListElement>(null);
  const [dragging, setDragging] = useState<string | null>(null);

  /** 손잡이를 끌면 손가락이 지나간 카드와 자리를 바꾼다 */
  function onDrag(e: PointerEvent) {
    if (!dragging || !list.current) return;
    const from = draft.places.findIndex((p) => p.place.id === dragging);
    const rects = [...list.current.children].map((el) => el.getBoundingClientRect());
    const up = rects[from - 1];
    const down = rects[from + 1];
    if (up && e.clientY < up.top + up.height / 2) move(from, from - 1);
    else if (down && e.clientY > down.top + down.height / 2) move(from, from + 1);
  }
  const covers = draft.places.map((p) => p.photo ?? p.reviewPhoto).filter((v): v is string => !!v);
  const wordCells = draft.places.filter((p) => !p.photo && !p.reviewPhoto).map((p) => p.newMenu || p.menu || p.place.name);

  return (
    <>
      <section className="flex gap-4 px-5 pt-5">
        <div className="w-32 shrink-0"><MatplyCover covers={covers} words={wordCells} count={draft.places.length} /></div>
        <div className="min-w-0 flex-1">
          <label htmlFor="matply-title" className="text-sm font-bold">제목</label>
          <input
            id="matply-title"
            value={draft.title}
            onChange={(e) => setDraft((d) => ({ ...d, title: [...e.target.value].slice(0, TITLE_MAX).join("") }))}
            maxLength={TITLE_MAX}
            placeholder="제목을 써 주세요"
            className="mt-1.5 h-12 w-full rounded-xl border border-gray-300 px-3 text-base font-bold outline-none focus:border-orange-500"
          />
          <p className="mt-1 text-right text-xs text-gray-500">{[...draft.title].length}/{TITLE_MAX}</p>
        </div>
      </section>
      {suggestions.length > 0 && (
        <div className="px-5 pt-3">
          <p className="text-xs font-semibold text-gray-500">추천 제목</p>
          <div className="mt-1.5 flex flex-wrap gap-2">
            {suggestions.map((t) => (
              <button key={t} type="button" onClick={() => setDraft((d) => ({ ...d, title: t }))} aria-pressed={draft.title === t}
                className={`h-10 rounded-full border px-3.5 text-sm ${draft.title === t ? "border-orange-500 bg-orange-50 font-bold text-orange-700" : "border-gray-200 text-gray-800 active:bg-gray-50"}`}>{t}</button>
            ))}
          </div>
        </div>
      )}
      <div className="px-5 pt-5">
        <label htmlFor="matply-desc" className="text-sm font-bold">소개 <span className="font-medium text-gray-500">선택</span></label>
        <textarea id="matply-desc" value={draft.description} onChange={(e) => setDraft((d) => ({ ...d, description: e.target.value }))} maxLength={DESCRIPTION_MAX} rows={2}
          placeholder="어떤 기준으로 골랐나요?" className="mt-1.5 w-full resize-none rounded-xl border border-gray-300 p-3 text-base outline-none focus:border-orange-500" />
      </div>

      <h2 className="px-5 pt-6 text-lg font-extrabold">담은 가게 {draft.places.length}곳</h2>
      <ol ref={list} className="px-5 pt-2">
        {draft.places.map((p, i) => (
          <PlaceCard key={p.place.id} p={p} index={i} last={i === draft.places.length - 1} dragging={dragging === p.place.id} canUpload={canUpload}
            patch={patch} move={move} onRemove={onRemove} onPhoto={onPhoto}
            handle={{
              onPointerDown: (e) => { e.currentTarget.setPointerCapture(e.pointerId); setDragging(p.place.id); },
              onPointerMove: onDrag,
              onPointerUp: () => setDragging(null),
              onPointerCancel: () => setDragging(null),
            }} />
        ))}
      </ol>

      <fieldset className="px-5 pt-6">
        <legend className="text-lg font-extrabold">누가 볼 수 있나요?</legend>
        <div className="mt-2 divide-y divide-gray-100" role="radiogroup" aria-label="공개 범위">
          {VISIBILITY.map((v) => (
            <button key={v.key} type="button" role="radio" aria-checked={draft.visibility === v.key} onClick={() => setDraft((d) => ({ ...d, visibility: v.key }))} className="flex min-h-14 w-full items-center gap-3 py-2 text-left">
              <span className={`h-5 w-5 shrink-0 rounded-full border-2 ${draft.visibility === v.key ? "border-[6px] border-orange-500" : "border-gray-300"}`} />
              <span><span className="block text-[15px] font-bold">{v.label}</span><span className="block text-xs text-gray-500">{v.hint}</span></span>
            </button>
          ))}
        </div>
      </fieldset>
    </>
  );
}

type HandleEvents = Record<"onPointerDown" | "onPointerMove" | "onPointerUp" | "onPointerCancel", (e: PointerEvent<HTMLButtonElement>) => void>;

function PlaceCard({ p, index, last, dragging, canUpload, patch, move, onRemove, onPhoto, handle }: {
  p: DraftPlace; index: number; last: boolean; dragging: boolean; canUpload: boolean;
  patch: (placeId: string, change: Partial<DraftPlace>) => void;
  move: (from: number, to: number) => void;
  onRemove: (place: Place) => void;
  onPhoto: (placeId: string) => void;
  handle: HandleEvents;
}) {
  const [ratingOpen, setRatingOpen] = useState(p.newRating !== null);
  const { id, name } = p.place;
  const photo = p.photo ?? p.reviewPhoto;
  const rating = p.rating ?? p.newRating;
  const small = "flex h-11 w-9 items-center justify-center text-gray-500 disabled:text-gray-200";

  return (
    <li className={`border-b border-gray-100 py-4 ${dragging ? "relative z-10 rounded-xl bg-orange-50" : "bg-white"}`}>
      <div className="flex items-center gap-1">
        <button type="button" aria-label={`${name} 끌어서 순서 바꾸기`} className="flex h-11 w-7 shrink-0 cursor-grab touch-none items-center justify-center text-gray-400" {...handle}><GripVertical size={18} /></button>
        <span className="w-6 shrink-0 text-lg font-extrabold text-orange-500">{index + 1}</span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-base font-extrabold">{name}</span>
          <span className="block truncate text-xs text-gray-500">{[dongOf(p.place), p.newMenu || p.menu].filter(Boolean).join(" · ")}</span>
        </span>
        <button type="button" aria-label={`${name} 위로`} disabled={index === 0} onClick={() => move(index, index - 1)} className={small}><ChevronUp size={19} /></button>
        <button type="button" aria-label={`${name} 아래로`} disabled={last} onClick={() => move(index, index + 1)} className={small}><ChevronDown size={19} /></button>
        <button type="button" aria-label={`${name} 빼기`} onClick={() => onRemove(p.place)} className={small}><X size={18} /></button>
      </div>

      <div className="mt-2 flex gap-3">
        <button type="button" onClick={() => onPhoto(id)} disabled={!canUpload} aria-label={`${name} 대표 사진 고르기`} className="relative flex h-20 w-20 shrink-0 flex-col items-center justify-center gap-1 overflow-hidden rounded-xl bg-orange-50 text-[11px] font-semibold text-orange-700 disabled:bg-gray-50 disabled:text-gray-500">
          {canUpload ? <><ImagePlus size={18} />사진 고르기</> : "글자 카드"}
          {photo && <SafeImg src={photo} className="absolute inset-0 h-full w-full object-cover" />}
        </button>
        <div className="min-w-0 flex-1">
          {rating !== null ? (
            <div className="flex items-center gap-2.5 pb-1"><RatingValue rating={rating} className="text-lg font-extrabold leading-none text-orange-600" /><RatingGauge rating={rating} /></div>
          ) : (
            <button type="button" onClick={() => setRatingOpen((v) => !v)} aria-expanded={ratingOpen} className="flex min-h-7 items-center gap-1.5 pb-1 text-xs">
              <span className="rounded-full border border-orange-300 px-2 py-0.5 font-bold text-orange-600">가고 싶은 곳</span>
              <span className="text-gray-600 underline">가 봤다면 별점 매기기</span>
            </button>
          )}
          <input value={p.memo} onChange={(e) => patch(id, { memo: e.target.value })} maxLength={MEMO_MAX} placeholder="한 줄 메모" aria-label={`${name} 한 줄 메모`} className="h-11 w-full rounded-xl border border-gray-300 px-3 text-base outline-none focus:border-orange-500" />
        </div>
      </div>

      {p.rating === null && ratingOpen && (
        <div className="mt-3 rounded-xl bg-gray-50 p-4">
          <StarRatingInput value={p.newRating ?? 0} onChange={(v) => patch(id, { newRating: v })} />
          <input value={p.newMenu} onChange={(e) => patch(id, { newMenu: e.target.value })} maxLength={MENU_MAX} placeholder="추천 메뉴 (선택)" aria-label={`${name} 추천 메뉴`} className="mt-3 h-11 w-full rounded-xl border border-gray-300 bg-white px-3 text-base outline-none focus:border-orange-500" />
          <div className="mt-2 flex items-center justify-between text-xs text-gray-600">
            <span>저장하면 메모와 함께 내 첫 리뷰로 남아요.</span>
            <button type="button" onClick={() => { patch(id, { newRating: null, newMenu: "" }); setRatingOpen(false); }} className="min-h-9 shrink-0 px-2 font-semibold underline">지우기</button>
          </div>
        </div>
      )}
    </li>
  );
}

/** 대표 사진: 이 가게에 올린 내 리뷰 사진 또는 새로 올리기 (남의 사진 · 매장 사진은 고를 수 없다) */
function PhotoSheet({ userId, item, photos, onClose, onPick }: {
  userId: string; item: DraftPlace; photos: string[]; onClose: () => void; onPick: (photo: string | null) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function upload(file: File | undefined) {
    if (!file || busy) return;
    setBusy(true);
    setError(null);
    try {
      const blob = await compressImage(file);
      const path = `${userId}/matply/${crypto.randomUUID()}.jpg`;
      const bucket = createClient().storage.from(REVIEW_PHOTO_BUCKET);
      const { error } = await bucket.upload(path, blob, { contentType: "image/jpeg", upsert: false });
      if (error) throw error;
      onPick(bucket.getPublicUrl(path).data.publicUrl);
    } catch (e) {
      console.error("[matply] 사진 올리기 실패", e);
      setError("사진을 올리지 못했어요. 다른 사진으로 다시 시도해 주세요.");
      setBusy(false);
    }
  }
  return (
    <Sheet title="대표 사진" onClose={onClose}>
      <p className="mt-0.5 text-sm text-gray-600">직접 찍은 사진만 올려 주세요. 없으면 글자 카드로 만들어요.</p>
      <div className="mt-4 grid grid-cols-3 gap-2">
        <label className={`flex aspect-square cursor-pointer flex-col items-center justify-center gap-1 rounded-xl bg-orange-50 text-xs font-bold text-orange-700 ${busy ? "opacity-50" : ""}`}>
          <ImagePlus size={22} />{busy ? "올리는 중…" : "사진 올리기"}
          <input type="file" accept="image/*" disabled={busy} className="sr-only" onChange={(e) => upload(e.target.files?.[0])} />
        </label>
        {[...new Set([...(item.photo ? [item.photo] : []), ...photos])].map((url) => (
          <button key={url} type="button" onClick={() => onPick(url)} aria-label="이 사진 쓰기" className={`aspect-square overflow-hidden rounded-xl bg-gray-100 ${(item.photo ?? item.reviewPhoto) === url ? "ring-3 ring-orange-500" : ""}`}>
            <SafeImg src={url} className="h-full w-full object-cover" />
          </button>
        ))}
      </div>
      {error && <p role="alert" className="mt-3 text-sm text-red-600">{error}</p>}
      {item.photo && <button type="button" onClick={() => onPick(null)} className="mt-3 h-11 w-full text-sm text-gray-600 underline">직접 고른 사진 빼기</button>}
    </Sheet>
  );
}
