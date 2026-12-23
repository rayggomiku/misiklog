"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { Copy, Download } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { loginHref } from "@/lib/loginNext";
import { copyText } from "@/lib/share";
import { isInAppBrowser } from "@/lib/openMapApp";
import { EXPORT_MAX, fetchMatply, matplyErrorMessage, matplyUrl, MATPLY_MIN, postText, replyText, type Matply, type MatplySnapshot } from "@/lib/matply";
import { exportImageUrl, feedFiles, STICKER_VARIANTS, stickerFiles, type ExportKind, type StickerBoard, type StickerVariant } from "@/lib/matplyExport";
import { preloadFile, saveImages, type SaveItem } from "@/lib/matplySave";
import { EmptyState, MatplyHeader, PRIMARY, RatingValue, SECONDARY, useMyId, useNotices } from "@/components/matply/ui";

const KINDS: { key: ExportKind; label: string; hint: string }[] = [
  { key: "feed", label: "피드 묶음", hint: "표지 · 가게 · 지도" },
  { key: "story", label: "스토리", hint: "한 장" },
  { key: "sticker", label: "릴스 스티커", hint: "투명 배경" },
];
type Made = { id: string; kind: ExportKind; snapshot: MatplySnapshot };

/** 인스타 이미지 만들기. 내 맛플리 = 피드·스토리·스티커, 남의 맛플리 = 만든 사람 이름이 든 스토리 한 장 */
export default function MatplyExport({ id }: { id: string }) {
  const myId = useMyId();
  const [m, setM] = useState<Matply | null | undefined>(undefined);

  useEffect(() => {
    if (!myId) return;
    let cancelled = false;
    fetchMatply(createClient(), id)
      .then((data) => !cancelled && setM(data))
      .catch((e) => {
        console.error("[matply] 이미지 만들기 조회 실패", e);
        if (!cancelled) setM(null);
      });
    return () => {
      cancelled = true;
    };
  }, [id, myId]);

  return (
    <div className="min-h-full bg-white pb-8">
      <MatplyHeader title="인스타 이미지" fallback={`/matply/${id}`} />
      {myId === null ? (
        <EmptyState title="로그인이 필요해요">
          <Link href={loginHref(`/matply/${id}/images`)} className={`mt-5 ${PRIMARY}`}>로그인하기</Link>
        </EmptyState>
      ) : m === undefined ? (
        <div className="p-5"><div className="h-80 animate-pulse rounded-2xl bg-gray-100" /></div>
      ) : !m || m.status !== "published" ? (
        <EmptyState title="이미지를 만들 수 없는 맛플리예요" body="올린 맛플리만 이미지로 만들 수 있어요." />
      ) : m.is_mine ? (
        <OwnerExport m={m} />
      ) : (
        <SharedStory m={m} />
      )}
    </div>
  );
}

function SharedStory({ m }: { m: Matply }) {
  const base = `/api/matply/${m.id}/story`;
  return (
    <div className="px-5 pt-5">
      <p className="pb-4 text-sm leading-relaxed text-gray-600">{m.author.nickname ?? "만든 사람"} 님의 이름이 함께 들어가요. 사진은 만든 사람의 것이라 넣지 않아요.</p>
      <Images items={[{ name: "matply-story.png", url: base, downloadUrl: `${base}?download=1` }]} kind="story" />
    </div>
  );
}

function OwnerExport({ m }: { m: Matply }) {
  const { showToast, notices } = useNotices();
  const [kind, setKind] = useState<ExportKind>("feed");
  const [picked, setPicked] = useState<string[]>(() => m.places.slice(0, EXPORT_MAX).map((p) => p.id));
  const [made, setMade] = useState<Made | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [variant, setVariant] = useState<StickerVariant>("basic");
  const [board, setBoard] = useState<StickerBoard>("clear");
  const resultRef = useRef<HTMLDivElement>(null);

  // 내 맛플리의 '길찾기 1위 가게' 제안에서 온 경우: ?kind=sticker&place=
  useEffect(() => {
    const query = new URLSearchParams(window.location.search);
    const place = query.get("place");
    if (query.get("kind") !== "sticker") return;
    /* eslint-disable react-hooks/set-state-in-effect -- 주소는 브라우저에서만 읽을 수 있어 처음 한 번 맞춘다 */
    setKind("sticker");
    if (m.places.some((p) => p.id === place)) setPicked([place!]);
    /* eslint-enable react-hooks/set-state-in-effect */
  }, [m.places]);

  const min = kind === "sticker" ? 1 : MATPLY_MIN;
  function toggle(placeId: string) {
    setMade(null);
    if (picked.includes(placeId)) return setPicked(picked.filter((v) => v !== placeId));
    if (picked.length >= EXPORT_MAX) return showToast(`${EXPORT_MAX}곳까지 고를 수 있어요`);
    setPicked([...picked, placeId]);
  }

  async function make() {
    if (busy) return;
    setBusy(true);
    setError(null);
    const supabase = createClient();
    const { data: exportId, error } = await supabase.rpc("create_matply_export", { p_matply: m.id, p_kind: kind, p_place_ids: picked });
    const res = error ? null : await supabase.from("matply_exports").select("snapshot").eq("id", exportId).single<{ snapshot: MatplySnapshot }>();
    setBusy(false);
    if (error || !res?.data) {
      console.error("[matply] 이미지 만들기 실패", error ?? res?.error);
      return setError(matplyErrorMessage(error, "이미지를 만들지 못했어요. 다시 시도해 주세요."));
    }
    setMade({ id: exportId as string, kind, snapshot: res.data.snapshot });
    requestAnimationFrame(() => resultRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }));
  }

  const items = useMemo<SaveItem[]>(() => {
    if (!made) return [];
    const n = made.snapshot.places.length;
    const files = made.kind === "feed" ? feedFiles(n) : made.kind === "story" ? ["story"] : stickerFiles(n, variant, board);
    return files.map((f) => ({ name: `matply-${f}.png`, url: exportImageUrl(made.id, f), downloadUrl: exportImageUrl(made.id, f, true) }));
  }, [made, variant, board]);
  const link = m.visibility === "private" ? null : typeof window === "undefined" ? "" : matplyUrl(m.id);
  const copyThis = async (text: string, what: string) => showToast((await copyText(text)) ? `${what} 복사했어요` : "복사하지 못했어요. 글을 길게 눌러 복사해 주세요.");
  const post = made ? postText(made.snapshot, link) : "";

  return (
    <div className="pt-5">
      <h2 className="px-5 text-lg font-extrabold">무엇을 만들까요?</h2>
      <div role="radiogroup" aria-label="이미지 종류" className="mt-3 grid grid-cols-3 gap-2 px-5">
        {KINDS.map((k) => (
          <button key={k.key} type="button" role="radio" aria-checked={kind === k.key} onClick={() => { setKind(k.key); setMade(null); }}
            className={`min-h-16 rounded-xl border px-2 text-center ${kind === k.key ? "border-orange-500 bg-orange-50" : "border-gray-200"}`}>
            <span className="block text-[15px] font-bold">{k.label}</span>
            <span className="block text-xs text-gray-500">{k.hint}</span>
          </button>
        ))}
      </div>

      <h2 className="mt-7 px-5 text-lg font-extrabold">가게 고르기 <span className="text-sm font-semibold text-gray-500">{picked.length}/{EXPORT_MAX}</span></h2>
      <ul className="mt-1 px-5">
        {m.places.map((p) => {
          const at = picked.indexOf(p.id);
          return (
            <li key={p.id}>
              <button type="button" role="checkbox" aria-checked={at >= 0} onClick={() => toggle(p.id)} className="flex min-h-14 w-full items-center gap-3 border-b border-gray-100 py-2 text-left">
                <span className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-sm font-extrabold ${at >= 0 ? "bg-orange-500 text-white" : "border border-gray-300"}`}>{at >= 0 ? at + 1 : ""}</span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[15px] font-bold">{p.name}</span>
                  <span className="block text-xs text-gray-500">{p.photo_url ? "내 사진 사용" : "내 사진 없음 · 글자 카드로 만들어요"}</span>
                </span>
                <span className="shrink-0 text-sm font-bold text-orange-600">{p.rating != null ? <RatingValue rating={p.rating} /> : "가고 싶은 곳"}</span>
              </button>
            </li>
          );
        })}
      </ul>
      <div className="px-5 pt-4">
        {m.is_sponsored && <p className="mb-3 text-sm text-gray-600">협찬이 있어서 모든 이미지와 본문 맨 위에 ‘협찬’이 들어가요. 끌 수 없어요.</p>}
        <button type="button" onClick={make} disabled={busy || picked.length < min} className={`w-full ${PRIMARY}`}>
          {busy ? "만드는 중…" : picked.length < min ? `${min}곳 이상 골라 주세요` : made ? "다시 만들기" : "이미지 만들기"}
        </button>
        {error && <p role="alert" className="mt-2 text-sm text-red-600">{error}</p>}
      </div>

      {made && (
        <div ref={resultRef} className="scroll-mt-14 px-5 pt-8">
          {made.kind === "sticker" && (
            <div className="mb-4 flex flex-wrap gap-2" role="group" aria-label="스티커 모양">
              {STICKER_VARIANTS.map((v) => (
                <button key={v.key} type="button" aria-pressed={variant === v.key} onClick={() => setVariant(v.key)}
                  className={`h-10 rounded-full border px-4 text-sm ${variant === v.key ? "border-gray-900 bg-gray-900 font-bold text-white" : "border-gray-200"}`}>{v.label}</button>
              ))}
              <button type="button" role="switch" aria-checked={board === "dark"} onClick={() => setBoard(board === "dark" ? "clear" : "dark")}
                className={`h-10 rounded-full border px-4 text-sm ${board === "dark" ? "border-orange-500 bg-orange-50 font-bold text-orange-700" : "border-gray-200"}`}>어두운 판</button>
            </div>
          )}
          <Images key={items[0]?.url} items={items} kind={made.kind} />
          <p className="mt-3 text-xs leading-relaxed text-gray-500">이미지의 별점은 만든 순간의 별점이에요. 나중에 별점을 고쳐도 이 이미지는 바뀌지 않아요.</p>

          <h2 className="mt-8 text-lg font-extrabold">올릴 글</h2>
          <pre className="mt-3 max-h-56 select-text overflow-y-auto whitespace-pre-wrap break-words rounded-xl bg-gray-50 p-4 font-[inherit] text-sm leading-relaxed text-gray-800">{post}</pre>
          <div className="mt-3 grid gap-2">
            <button type="button" onClick={() => copyThis(post, "본문을")} className={SECONDARY}><Copy size={16} /> 본문 복사</button>
            {link ? (
              <div className="grid grid-cols-2 gap-2">
                <button type="button" onClick={() => copyThis(link, "링크를")} className={SECONDARY}>링크 복사</button>
                <button type="button" onClick={() => copyThis(replyText(made.snapshot.is_sponsored, link), "댓글 답장을")} className={SECONDARY}>댓글 답장 복사</button>
              </div>
            ) : (
              <p className="text-sm text-gray-600">나만 보기라서 링크는 빠졌어요. <Link href={`/matply/${m.id}/edit`} className="font-semibold text-orange-600 underline">공개 범위 바꾸기</Link></p>
            )}
          </div>
        </div>
      )}
      {notices}
    </div>
  );
}

/** 이미지 미리보기 + 저장. 한 번에 저장이 막히면 한 장씩, 그것도 막히면 길게 눌러 저장 */
function Images({ items, kind }: { items: SaveItem[]; kind: ExportKind }) {
  const [mode, setMode] = useState<"all" | "one-by-one" | "long-press">("all");
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [failed, setFailed] = useState<Set<string>>(new Set());
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let cancelled = false;
    if (isInAppBrowser()) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setMode("long-press");
      return;
    }
    Promise.allSettled(items.map(preloadFile)).then(() => !cancelled && setReady(true));
    return () => {
      cancelled = true;
    };
  }, [items]);

  async function save(list: SaveItem[]) {
    if (saving) return;
    setSaving(true);
    setMessage(null);
    const result = await saveImages(list);
    setSaving(false);
    if (result === "saved") setMessage("저장했어요");
    if (result === "one-by-one") {
      setMode("one-by-one");
      setMessage("여러 장을 한 번에 저장할 수 없어요. 한 장씩 저장해 주세요.");
    }
    if (result === "long-press") setMode("long-press");
  }
  const size = kind === "feed" ? "aspect-[3/4] w-56" : kind === "story" ? "aspect-[9/16] w-56" : "aspect-[720/460] w-72";

  return (
    <section aria-label="만든 이미지">
      <ul className="-mx-5 flex snap-x gap-3 overflow-x-auto px-5 pb-2 [scrollbar-width:none]">
        {items.map((item, i) => (
          <li key={item.url} className="shrink-0 snap-center">
            <div className={`${size} overflow-hidden rounded-xl ${kind === "sticker" ? "bg-[repeating-conic-gradient(#9ca3af_0_25%,#d1d5db_0_50%)] bg-[length:20px_20px]" : "bg-gray-100"}`}>
              {failed.has(item.url) ? (
                <p className="flex h-full items-center justify-center p-4 text-center text-sm text-gray-600">이 이미지를 불러오지 못했어요. 다시 만들어 주세요.</p>
              ) : (
                // 길게 눌러 저장할 수 있도록 서버 주소를 그대로 쓴다
                // eslint-disable-next-line @next/next/no-img-element
                <img src={item.url} alt={`${i + 1}번째 이미지`} className="h-full w-full object-contain [-webkit-touch-callout:default]" onError={() => setFailed((prev) => new Set(prev).add(item.url))} />
              )}
            </div>
            {mode === "one-by-one" && (
              <button type="button" onClick={() => save([item])} disabled={saving} className="mt-2 flex h-11 w-full items-center justify-center gap-1 rounded-xl border border-gray-300 text-sm font-semibold active:bg-gray-50 disabled:opacity-50">
                <Download size={15} /> {i + 1}번 저장
              </button>
            )}
          </li>
        ))}
      </ul>
      {mode === "long-press" ? (
        <p className="mt-3 rounded-xl bg-orange-50 px-4 py-3 text-sm font-semibold leading-relaxed text-gray-900">이미지를 길게 눌러 저장해 주세요. 안 되면 Safari나 Chrome에서 이 화면을 열어 주세요.</p>
      ) : (
        <>
          {mode === "all" && (
            <button type="button" onClick={() => save(items)} disabled={saving || !ready || failed.size > 0} className={`mt-3 w-full ${PRIMARY}`}>
              <Download size={17} /> {!ready ? "이미지 준비 중…" : items.length > 1 ? `${items.length}장 모두 저장` : "이미지 저장"}
            </button>
          )}
          {mode === "all" && items.length > 1 && (
            <button type="button" onClick={() => setMode("one-by-one")} className="mt-1 h-11 w-full text-sm text-gray-600 underline">한 장씩 저장하기</button>
          )}
        </>
      )}
      {message && <p role="status" className="mt-2 text-center text-sm text-gray-600">{message}</p>}
    </section>
  );
}
