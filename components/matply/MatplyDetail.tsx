"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type MouseEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Bookmark, EllipsisVertical, Heart, ImageDown, LayoutGrid, List, MessageCircle, Navigation, Share2 } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { currentPath, loginHref } from "@/lib/loginNext";
import { fetchMyAccount } from "@/lib/myAccount";
import { distanceMeters, formatDistance } from "@/lib/places";
import { iosWebUrlOf, isInAppBrowser, openMapApp } from "@/lib/openMapApp";
import { shareLink } from "@/lib/share";
import { setFollow } from "@/lib/social";
import { dongOf, fetchMatply, isMatplyMissing, logMatplyEvent, matplyErrorMessage, matplyUrl, naverRouteLink, type Matply, type MatplyPlace } from "@/lib/matply";
import { categoryLabel } from "@/lib/categories";
import { RATING_ANCHORS } from "@/lib/ratingGuide";
import FollowButton from "@/components/FollowButton";
import ReportSheet from "@/components/ReportSheet";
import ExpandableText from "@/components/ui/ExpandableText";
import { SortButton } from "@/components/rankings/RankingControls";
import MatplyComments from "@/components/matply/MatplyComments";
import MatplyMap from "@/components/matply/MatplyMap";
import { EmptyState, MatplyCover, MatplyHeader, PhotoCell, PRIMARY, RatingValue, SafeImg, SECONDARY, Sheet, SponsorBadge, useMyId, useNotices } from "@/components/matply/ui";

type Sort = "order" | "rating" | "near";
const SORTS: { key: Sort; label: string }[] = [
  { key: "order", label: "추천순" },
  { key: "rating", label: "별점 높은 순" },
  { key: "near", label: "가까운 순" },
];
/** 비로그인으로 [저장]을 누르고 로그인하러 간 맛플리 — 돌아오면 이어서 저장한다 (이 탭에서만 유효) */
const PENDING_SAVE = "spoonmark:matply-save";

/** 맛플리 상세 = 공개 링크. 비로그인은 모두 볼 수 있고, 아래 [저장] 하나로만 가입을 받는다 */
export default function MatplyDetail({ id }: { id: string }) {
  const router = useRouter();
  const myId = useMyId();
  const { showToast, askLogin, notices } = useNotices();
  /** undefined = 불러오는 중, null = 없거나 볼 수 없음 */
  const [m, setM] = useState<Matply | null | undefined>(undefined);
  const [error, setError] = useState<"missing" | "failed" | null>(null);
  const [reload, setReload] = useState(0);
  const [sort, setSort] = useState<Sort>("order");
  const [view, setView] = useState<"grid" | "list">("grid");
  const [here, setHere] = useState<{ lat: number; lng: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const [sheet, setSheet] = useState<"menu" | "share" | "created" | null>(null);
  const [report, setReport] = useState<{ type: "matply" | "matply_comment"; id: string } | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [supervisor, setSupervisor] = useState(false);
  const logged = useRef(false);

  useEffect(() => {
    if (myId === undefined) return;
    let cancelled = false;
    const supabase = createClient();
    fetchMatply(supabase, id)
      .then((data) => {
        if (cancelled) return;
        setError(null);
        setM(data);
        if (!data || logged.current) return;
        logged.current = true;
        const query = new URLSearchParams(window.location.search);
        if (data.status === "published") logMatplyEvent(supabase, id, query.get("via") === "link" ? "link_open" : "open");
        // 올린 직후 한 번만 "인스타에도 올릴래요?"
        if (query.has("created") && data.is_mine) {
          setSheet("created");
          window.history.replaceState(null, "", `/matply/${id}`);
        }
      })
      .catch((e) => {
        console.error("[matply] 상세 조회 실패", e);
        if (!cancelled) setError(isMatplyMissing(e) ? "missing" : "failed");
      });
    return () => {
      cancelled = true;
    };
  }, [id, myId, reload]);

  useEffect(() => {
    if (!myId) return;
    let cancelled = false;
    fetchMyAccount(createClient(), myId).then(({ data }) => !cancelled && setSupervisor(data?.role === "supervisor"));
    return () => {
      cancelled = true;
    };
  }, [myId]);

  const saveAll = useCallback(async () => {
    setBusy(true);
    const { data, error } = await createClient().rpc("save_all_matply_places", { p_matply: id });
    setBusy(false);
    if (error) {
      console.error("[matply] 통째로 담기 실패", error);
      return showToast(matplyErrorMessage(error, "저장하지 못했어요. 다시 시도해 주세요."));
    }
    setM((prev) => prev && { ...prev, save_count: prev.save_count + (prev.saved ? 0 : 1), saved: true, places: prev.places.map((p) => ({ ...p, bookmarked: true })) });
    showToast(data ? `가고 싶은 곳에 ${data}곳을 저장했어요` : "이미 모두 저장돼 있어요");
  }, [id, showToast]);

  // 로그인하고 돌아왔으면 누르려던 저장을 이어서
  const canResume = !!myId && !!m && !m.is_mine;
  useEffect(() => {
    if (!canResume) return;
    try {
      if (sessionStorage.getItem(PENDING_SAVE) !== id) return;
      sessionStorage.removeItem(PENDING_SAVE);
    } catch {
      return;
    }
    // eslint-disable-next-line react-hooks/set-state-in-effect
    saveAll();
  }, [canResume, id, saveAll]);

  const numbers = useMemo(() => new Map(m?.places.map((p, i) => [p.id, i + 1])), [m?.places]);
  const sorted = useMemo(() => {
    const list = [...(m?.places ?? [])];
    if (sort === "rating") list.sort((a, b) => (b.rating ?? -1) - (a.rating ?? -1));
    if (sort === "near" && here) list.sort((a, b) => distanceMeters(here, a) - distanceMeters(here, b));
    return list;
  }, [m?.places, sort, here]);
  const mapPlaces = useMemo(() => m?.places.map(({ id, name, lat, lng }) => ({ id, name, lat, lng }) as MatplyPlace) ?? [], [m?.places]);
  const scrollToPlace = useCallback((placeId: string) => {
    document.getElementById(`place-${placeId}`)?.scrollIntoView({ behavior: "smooth", block: "center" });
  }, []);

  if (error || m === null) {
    return (
      <div className="min-h-full bg-white">
        <MatplyHeader title="맛플리" />
        <EmptyState
          title={error === "missing" ? "맛플리를 준비하고 있어요" : error ? "맛플리를 불러오지 못했어요" : "볼 수 없는 맛플리예요"}
          body={error ? undefined : "지워졌거나 만든 사람만 볼 수 있게 바뀌었어요."}
        >
          {error === "failed" ? (
            <button type="button" onClick={() => { setError(null); setReload((n) => n + 1); }} className={`mt-5 ${SECONDARY}`}>다시 시도</button>
          ) : (
            <Link href="/matply" className={`mt-5 ${PRIMARY}`}>다른 맛플리 보기</Link>
          )}
        </EmptyState>
      </div>
    );
  }
  if (!m) {
    return (
      <div className="min-h-full bg-white" role="status" aria-label="불러오는 중">
        <MatplyHeader title="" />
        <div className="space-y-3 p-5">
          <div className="h-9 w-2/3 animate-pulse rounded bg-gray-100" />
          <div className="h-64 animate-pulse rounded-2xl bg-gray-100" />
          <div className="h-28 animate-pulse rounded-2xl bg-gray-100" />
        </div>
      </div>
    );
  }

  const guest = !myId;
  const visited = m.places.filter((p) => p.my_rating != null).length;
  const authorVisited = m.places.filter((p) => p.rating != null).length;
  const allSaved = !guest && m.saved && m.places.every((p) => p.bookmarked);
  const authorName = m.author.nickname ?? "스푼마크 회원";

  async function toggleLike() {
    if (!m || !myId || busy) return;
    const liked = !m.liked;
    const apply = (on: boolean) => setM((prev) => prev && { ...prev, liked: on, like_count: prev.like_count + (on ? 1 : -1) });
    apply(liked);
    setBusy(true);
    const table = createClient().from("matply_likes");
    const { error } = liked
      ? await table.insert({ user_id: myId, matply_id: id })
      : await table.delete().eq("user_id", myId).eq("matply_id", id);
    setBusy(false);
    if (error && error.code !== "23505") {
      console.error("[matply] 좋아요 실패", error);
      apply(!liked);
      showToast("좋아요를 바꾸지 못했어요. 다시 시도해 주세요.");
    }
  }
  async function toggleFollow() {
    if (!m || !myId || busy) return;
    const following = !m.following;
    setBusy(true);
    const failed = await setFollow(createClient(), myId, m.author.id, following);
    setBusy(false);
    if (failed) return showToast("팔로우를 바꾸지 못했어요. 다시 시도해 주세요.");
    setM((prev) => prev && { ...prev, following });
  }
  async function toggleBookmark(p: MatplyPlace) {
    if (!myId) return;
    const on = !p.bookmarked;
    const apply = (v: boolean) => setM((prev) => prev && { ...prev, places: prev.places.map((x) => (x.id === p.id ? { ...x, bookmarked: v } : x)) });
    apply(on);
    const table = createClient().from("bookmarks");
    const { error } = on ? await table.insert({ user_id: myId, place_id: p.id }) : await table.delete().eq("user_id", myId).eq("place_id", p.id);
    if (error && error.code !== "23505") {
      apply(!on);
      showToast("저장하지 못했어요. 다시 시도해 주세요.");
    }
  }
  function saveAsGuest() {
    try {
      sessionStorage.setItem(PENDING_SAVE, id);
    } catch {}
    router.push(loginHref(currentPath()));
  }
  function sortNear() {
    if (here) return setSort("near");
    if (!navigator.geolocation) return showToast("이 브라우저에서는 위치를 쓸 수 없어요.");
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        setHere({ lat: coords.latitude, lng: coords.longitude });
        setSort("near");
      },
      () => showToast("위치 권한을 허용하면 가까운 순으로 볼 수 있어요."),
      { timeout: 8000, maximumAge: 60_000 },
    );
  }
  function openRoute(e: MouseEvent<HTMLAnchorElement>, p: MatplyPlace) {
    logMatplyEvent(createClient(), id, "directions", p.id);
    const link = naverRouteLink(p, window.location.origin, isInAppBrowser());
    const iosUrl = iosWebUrlOf(link);
    if (iosUrl) e.currentTarget.href = iosUrl; // 링크를 그대로 따라가면 iOS 가 앱으로 넘긴다
    else if (openMapApp(link)) e.preventDefault();
  }
  async function share() {
    if (!m) return;
    const result = await shareLink({ title: `${m.title} | 맛플리`, text: `${m.is_sponsored ? "[협찬] " : ""}${m.title} · ${m.places.length}곳`, url: matplyUrl(id) });
    if (result === "copied") showToast("링크를 복사했어요");
    if (result === "failed") showToast("공유하지 못했어요. 주소창의 주소를 복사해 주세요.");
    if (result !== "failed") setSheet(null);
  }
  async function hide() {
    if (!m || !myId) return;
    const table = createClient().from("matply_hides");
    const { error } = m.hidden ? await table.delete().eq("user_id", myId).eq("matply_id", id) : await table.insert({ user_id: myId, matply_id: id });
    setSheet(null);
    if (error) return showToast("바꾸지 못했어요. 다시 시도해 주세요.");
    showToast(m.hidden ? "숨기기를 풀었어요" : "둘러보기에서 숨겼어요");
    setM({ ...m, hidden: !m.hidden });
  }
  async function remove() {
    if (!confirmDelete) return setConfirmDelete(true);
    const { error } = await createClient().rpc("delete_matply", { p_id: id });
    if (error) return showToast("지우지 못했어요. 다시 시도해 주세요.");
    router.replace("/matply?tab=mine");
  }
  async function toggleTeamPick() {
    if (!m) return;
    const { error } = await createClient().rpc("set_matply_team_pick", { p_id: id, p_on: !m.is_team_pick });
    setSheet(null);
    if (error) return showToast(error.code === "P0002" ? error.message : error.code === "42501" ? "설정 > 운영자 보안에서 2단계 인증을 먼저 해 주세요." : "바꾸지 못했어요.");
    setM({ ...m, is_team_pick: !m.is_team_pick });
    showToast(m.is_team_pick ? "팀 추천에서 뺐어요" : "팀 추천에 올렸어요");
  }

  /** 지도 핀과 같은 번호 */
  const number = (placeId: string) => (
    <span className="absolute left-1 top-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-gray-900/80 px-1 text-[11px] font-semibold text-white">{numbers.get(placeId)}</span>
  );
  const iconButton = "flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-gray-700 active:bg-gray-100";
  const menuItem = "flex h-13 min-h-12 w-full items-center text-left text-[15px] font-medium active:bg-gray-50";

  return (
    <div className="min-h-full bg-white pb-20">
      <MatplyHeader
        title=""
        right={
          <>
            <button type="button" onClick={() => (guest ? share() : setSheet("share"))} aria-label="공유" className={iconButton}><Share2 size={21} /></button>
            {!guest && <button type="button" onClick={() => { setConfirmDelete(false); setSheet("menu"); }} aria-label="더 보기" className={iconButton}><EllipsisVertical size={21} /></button>}
          </>
        }
      />

      {/* 방문 고지: 항상 맨 위 (예전에 협찬으로 표시한 맛플리는 그 표시도) */}
      <p className={`flex flex-wrap items-center gap-x-2 gap-y-1 px-5 py-2.5 text-[13px] ${m.is_sponsored ? "bg-gray-900 font-semibold text-white" : "bg-gray-50 text-gray-600"}`}>
        {m.is_sponsored && <span className="rounded bg-white px-1.5 py-0.5 text-xs font-extrabold leading-none text-gray-900">협찬</span>}
        {m.is_sponsored && <span>협찬받은 가게가 포함돼 있어요 ·</span>}
        <span>{authorVisited === m.places.length ? "모두 직접 가 봤어요" : `${m.places.length}곳 중 ${authorVisited}곳 직접 방문`}</span>
      </p>

      <section className="px-5 pb-5 pt-5">
        <div className="flex gap-4">
          <div className="w-[148px] shrink-0">
            <MatplyCover covers={m.places.flatMap((p) => p.photo_url ?? [])} words={m.places.filter((p) => !p.photo_url).map((p) => p.menu || p.name)} count={m.places.length} />
          </div>
          <div className="flex min-w-0 flex-1 flex-col justify-end">
            <h1 className="break-keep text-xl font-semibold leading-snug">{m.title}</h1>
            <Link href={`/users/${m.author.id}`} className="mt-1 flex min-h-11 min-w-0 items-center gap-2">
              <span className="relative flex h-7 w-7 shrink-0 items-center justify-center overflow-hidden rounded-full bg-gray-100 text-xs font-semibold text-gray-600">
                {authorName[0]}
                {m.author.avatar_url && <SafeImg src={m.author.avatar_url} className="absolute inset-0 h-full w-full object-cover" />}
              </span>
              <span className="truncate text-[13px] font-medium">{authorName}</span>
            </Link>
            {m.published_at && <p className="text-xs text-gray-500">{new Date(m.published_at).toLocaleDateString("ko-KR", { timeZone: "Asia/Seoul" })} 올림</p>}
            {!guest && !m.is_mine && <div className="mt-2"><FollowButton following={m.following} busy={busy} onClick={toggleFollow} size="md" /></div>}
          </div>
        </div>
        {m.description && <ExpandableText maxLines={3} wrapperClassName="mt-4" className="whitespace-pre-line text-[13px] leading-relaxed text-gray-700">{m.description}</ExpandableText>}
        <div className="mt-3 flex items-center gap-4 border-t border-gray-100 pt-1 text-[13px] text-gray-700">
          <button type="button" onClick={toggleLike} disabled={guest || m.is_mine} aria-pressed={m.liked} aria-label={`좋아요 ${m.like_count}`} className="flex min-h-11 items-center gap-1.5">
            <Heart size={20} className={m.liked ? "fill-orange-500 text-orange-500" : ""} /> {m.like_count}
          </button>
          <a href="#comments" aria-label={`댓글 ${m.comment_count}`} className="flex min-h-11 items-center gap-1.5"><MessageCircle size={20} /> {m.comment_count}</a>
          <span className="flex items-center gap-1.5" aria-label={`담은 사람 ${m.save_count}명`}><Bookmark size={20} /> {m.save_count}</span>
        </div>
        {!guest && !m.is_mine && (
          <p className="mt-1 text-[13px] text-gray-700">
            {m.places.length}곳 중 <b className="font-semibold text-gray-900">{visited}곳</b> 가봤어요
          </p>
        )}
      </section>

      <div className="px-5"><MatplyMap places={mapPlaces} onSelect={scrollToPlace} /></div>

      <div className="mt-3 flex h-11 items-center border-b border-gray-100 px-5">
        <h2 className="min-w-0 flex-1 text-[15px] font-semibold">가게 <span className="font-normal text-gray-500">{m.places.length}</span></h2>
        <SortButton tone="light" sorts={SORTS} sort={sort} onSort={(key) => (key === "near" ? sortNear() : setSort(key))} />
        {([["grid", "격자로 보기", LayoutGrid], ["list", "목록으로 보기", List]] as const).map(([key, label, Icon]) => (
          <button key={key} type="button" aria-label={label} aria-pressed={view === key} onClick={() => setView(key)} className={`flex h-11 w-10 shrink-0 items-center justify-center last:-mr-2.5 ${view === key ? "text-gray-900" : "text-gray-300"}`}><Icon size={19} strokeWidth={1.8} /></button>
        ))}
      </div>

      {view === "grid" ? (
        <ol className="grid grid-cols-3 gap-x-2 gap-y-[18px] px-5 py-4">
          {sorted.map((p) => (
            <li key={p.id} id={`place-${p.id}`} className="min-w-0">
              <Link href={`/places/${p.id}`} className="block active:opacity-80">
                <span className="relative block">
                  <PhotoCell src={p.photo_url} word={p.menu || categoryLabel(p.category)} className="rounded-md border border-gray-200" />
                  {number(p.id)}
                  {p.is_sponsored && <span className="absolute bottom-1.5 left-1.5 flex"><SponsorBadge /></span>}
                </span>
                <span className="mt-2 block truncate text-[13px] font-medium">{p.name}</span>
                <span className="flex items-center gap-1.5 text-xs text-gray-500">
                  {p.rating != null ? <RatingValue rating={p.rating} className="shrink-0 font-semibold text-gray-900" /> : <span className="shrink-0">가고 싶은 곳</span>}
                  <span className="truncate">{here && sort === "near" ? formatDistance(distanceMeters(here, p)) : dongOf(p)}</span>
                </span>
              </Link>
            </li>
          ))}
        </ol>
      ) : (
      <ol className="divide-y divide-gray-100 px-5">
        {sorted.map((p) => (
          <li key={p.id} id={`place-${p.id}`} className="py-4">
            <div className="flex gap-3.5">
              <Link href={`/places/${p.id}`} className="relative block w-[72px] shrink-0 self-start" aria-label={`${p.name} 상세`}>
                <PhotoCell src={p.photo_url} word={p.menu || categoryLabel(p.category)} className="rounded-md border border-gray-200" />
                {number(p.id)}
              </Link>
              <div className="min-w-0 flex-1">
                <div className="flex items-start gap-1">
                  <Link href={`/places/${p.id}`} className="min-w-0 flex-1">
                    <span className="block truncate text-[15px] font-medium">{p.name}</span>
                    <span className="block truncate text-[13px] text-gray-500">
                      {[here && sort === "near" ? formatDistance(distanceMeters(here, p)) : null, dongOf(p), p.menu ?? categoryLabel(p.category)].filter(Boolean).join(" · ")}
                    </span>
                  </Link>
                  {p.is_sponsored && <SponsorBadge />}
                  {!guest && (
                    <button type="button" onClick={() => toggleBookmark(p)} aria-pressed={p.bookmarked} aria-label={`${p.name} 가고 싶은 곳에 저장`} className="-mr-2 -mt-2 flex h-11 w-11 shrink-0 items-center justify-center">
                      <Bookmark size={20} className={p.bookmarked ? "fill-orange-500 text-orange-500" : "text-gray-400"} />
                    </button>
                  )}
                </div>
                <p className="mt-1 text-[13px]">{p.rating != null ? <RatingValue rating={p.rating} className="font-semibold text-gray-900" /> : <span className="text-gray-500">가고 싶은 곳</span>}</p>
                {!guest && !m.is_mine && (
                  <p className="mt-1 text-[13px] text-gray-500">내 별점 {p.my_rating != null ? <RatingValue rating={p.my_rating} className="font-bold text-gray-900" /> : "없음"}</p>
                )}
                {p.memo && <p className="mt-1 break-keep text-[13px] leading-snug text-gray-700">{p.memo}</p>}
              </div>
            </div>
            <a
              href={naverRouteLink(p, "", false).webUrl}
              target="_blank"
              rel="noopener noreferrer"
              onClick={(e) => openRoute(e, p)}
              className="mt-3 flex h-11 items-center justify-center gap-1.5 rounded-xl border border-gray-200 text-sm font-semibold active:bg-gray-50"
            >
              <Navigation size={16} className="text-[#03C75A]" /> 네이버 지도 길찾기
            </a>
          </li>
        ))}
      </ol>
      )}
      <p className="px-5 pb-6 text-xs text-gray-500">별점은 5점 만점, {RATING_ANCHORS.base.score}부터 {RATING_ANCHORS.base.label}이에요.</p>

      {m.status === "published" && (
        <MatplyComments
          matplyId={id}
          myId={myId ?? null}
          isMine={m.is_mine}
          onReport={(commentId) => setReport({ type: "matply_comment", id: commentId })}
          onToast={showToast}
          onCount={(d) => setM((prev) => prev && { ...prev, comment_count: prev.comment_count + d })}
        />
      )}

      {/* 하단 고정 버튼 하나 */}
      <div className="fixed inset-x-0 bottom-[var(--nav-space)] z-40 mx-auto max-w-[430px] px-4">
        {m.is_mine ? (
          m.status === "draft" ? (
            <Link href={`/matply/${id}/edit`} className={`${PRIMARY} shadow-lg`}>이어서 만들기</Link>
          ) : (
            <Link href={`/matply/${id}/images`} className={`${PRIMARY} shadow-lg`}><ImageDown size={18} /> 인스타 이미지 만들기</Link>
          )
        ) : (
          <button type="button" onClick={guest ? saveAsGuest : saveAll} disabled={busy || myId === undefined || allSaved} className={`${PRIMARY} w-full shadow-lg`}>
            <Bookmark size={18} /> {allSaved ? `${m.places.length}곳 모두 담았어요` : `${m.places.length}곳 통째로 담기`}
          </button>
        )}
      </div>

      {sheet === "created" && (
        <Sheet title="인스타에도 올릴래요?" onClose={() => setSheet(null)}>
          <p className="mt-1 text-sm leading-relaxed text-gray-600">피드 묶음, 스토리, 릴스 스티커를 바로 뽑을 수 있어요. 나중에 공유 버튼에서 다시 열 수 있어요.</p>
          <div className="mt-5 flex gap-2">
            <button type="button" onClick={() => setSheet(null)} className={`${SECONDARY} flex-1`}>나중에</button>
            <Link href={`/matply/${id}/images`} className={`${PRIMARY} flex-1`}>이미지 만들기</Link>
          </div>
        </Sheet>
      )}
      {sheet === "share" && (
        <Sheet title="공유" onClose={() => setSheet(null)}>
          {m.visibility === "private" && <p className="mt-1 text-sm text-gray-600">나만 보기라서 링크를 받아도 열 수 없어요. 고치기에서 공개 범위를 바꿔 주세요.</p>}
          <div className="mt-4 grid gap-2">
            {m.visibility !== "private" && <button type="button" onClick={share} className={PRIMARY}>링크 공유</button>}
            {m.status === "published" && (m.is_mine || m.visibility !== "private") && (
              <Link href={`/matply/${id}/images`} className={SECONDARY}>{m.is_mine ? "인스타 이미지 만들기" : "스토리 이미지로 공유"}</Link>
            )}
          </div>
        </Sheet>
      )}
      {sheet === "menu" && (
        <Sheet title={m.title || "맛플리"} onClose={() => setSheet(null)}>
          <div className="mt-2 divide-y divide-gray-100">
            {m.is_mine ? (
              <>
                <Link href={`/matply/${id}/edit`} className={menuItem}>고치기</Link>
                <button type="button" onClick={remove} className={`${menuItem} text-red-600`}>{confirmDelete ? "한 번 더 누르면 지워져요" : "지우기"}</button>
              </>
            ) : (
              <>
                <button type="button" onClick={hide} className={menuItem}>{m.hidden ? "숨기기 풀기" : "둘러보기에서 숨기기"}</button>
                <button type="button" onClick={() => { setSheet(null); if (myId) setReport({ type: "matply", id }); else askLogin("신고하려면 로그인해 주세요."); }} className={`${menuItem} text-red-600`}>신고하기</button>
              </>
            )}
            {supervisor && <button type="button" onClick={toggleTeamPick} className={menuItem}>{m.is_team_pick ? "팀 추천에서 빼기 (운영자)" : "팀 추천에 올리기 (운영자)"}</button>}
          </div>
        </Sheet>
      )}
      {report && myId && (
        <ReportSheet targetType={report.type} reviewId={report.id} myId={myId} onClose={() => setReport(null)} onReported={(msg) => { setReport(null); showToast(msg); }} />
      )}
      {notices}
    </div>
  );
}
