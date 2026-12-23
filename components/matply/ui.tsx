"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, Star } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import LoginRequiredDialog from "@/components/LoginRequiredDialog";
import { formatRating, VISIBILITY, type MatplyCard } from "@/lib/matply";

/** 5칸 게이지 + 3.0 맛집선 — 맛플리 공통 시그니처 */
export function RatingGauge({ rating, label = false }: { rating: number; label?: boolean }) {
  return (
    <div role="img" aria-label={`별점 ${formatRating(rating)}점, 맛집 기준 3.0점`} className="relative w-full">
      <div className="flex gap-0.5 py-1">
        {[0, 1, 2, 3, 4].map((i) => (
          <span key={i} className="h-1.5 flex-1 overflow-hidden rounded-sm bg-gray-200">
            <span className="block h-full bg-orange-500" style={{ width: `${Math.max(0, Math.min(1, rating - i)) * 100}%` }} />
          </span>
        ))}
      </div>
      <span className="absolute left-[60%] top-0 h-3.5 w-0.5 -translate-x-1/2 rounded bg-gray-900" aria-hidden />
      {label && <span className="absolute left-[60%] top-4 -translate-x-1/2 whitespace-nowrap text-[10px] font-semibold text-gray-600">3.0 맛집선</span>}
    </div>
  );
}

export const SponsorBadge = () => (
  <span className="inline-flex shrink-0 items-center rounded bg-gray-900 px-1.5 py-0.5 text-[11px] font-extrabold leading-none text-white">협찬</span>
);

/** 불러오지 못한 사진(지워진 파일 등)은 비워 두고 뒤의 글자 카드가 보이게 한다 */
export function SafeImg({ src, alt = "", className }: { src: string; alt?: string; className: string }) {
  const [broken, setBroken] = useState<string | null>(null);
  if (broken === src) return null;
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={src} alt={alt} loading="lazy" className={className} onError={() => setBroken(src)} />;
}

/** 액자 한 칸 (3:4). 사진이 없거나 불러오지 못하면 메뉴 이름이 보인다 */
export function PhotoCell({ src, word, className = "" }: { src?: string | null; word: string; className?: string }) {
  return (
    <span className={`relative block aspect-[3/4] w-full overflow-hidden bg-white ${className}`}>
      <span className="absolute inset-0 flex items-center justify-center p-1.5 text-center text-xs leading-tight text-gray-600"><span className="line-clamp-3 break-words">{word}</span></span>
      {src && <SafeImg src={src} className="absolute inset-0 h-full w-full object-cover" />}
    </span>
  );
}

/** 자동 표지 = 액자: 사진 4장을 얇은 틀에. 모자란 칸은 사진 없는 가게의 메뉴 이름, 사진이 1장이면 그 한 장만 크게 */
export function MatplyCover({ covers, words, count }: { covers: string[]; words: string[]; count: number }) {
  const rest = `가게 ${count}곳`;
  return (
    <div className="overflow-hidden rounded-md bg-gray-300 p-[3px]" aria-hidden>
      {covers.length === 1 ? (
        <PhotoCell src={covers[0]} word={rest} className="rounded-[3px]" />
      ) : (
        <div className="grid grid-cols-2 gap-[3px]">
          {[0, 1, 2, 3].map((i) => <PhotoCell key={i} src={covers[i]} word={covers[i] ? "" : words[i - covers.length] ?? rest} className="rounded-[3px]" />)}
        </div>
      )}
    </div>
  );
}

export function MatplyCardItem({ m, href, children }: { m: MatplyCard; href?: string; children?: ReactNode }) {
  const counts = [`가게 ${m.place_count}곳`, `좋아요 ${m.like_count.toLocaleString("ko-KR")}`, m.comment_count != null ? `댓글 ${m.comment_count}` : null].filter(Boolean).join(" · ");
  return (
    <li className="min-w-0">
      <Link href={href ?? `/matply/${m.id}`} className="block active:opacity-80">
        <MatplyCover covers={m.covers} words={m.words ?? []} count={m.place_count} />
        <p className="mt-2.5 line-clamp-2 break-keep text-[15px] font-medium leading-snug">{m.title || "제목 없음"}</p>
        {m.description && <p className="mt-1 line-clamp-2 text-[13px] leading-snug text-gray-500">{m.description}</p>}
        <p className="mt-1.5 flex items-center gap-1.5 text-xs text-gray-700">
          {m.is_sponsored && <SponsorBadge />}
          <span className="truncate">{m.author.nickname ?? "스푼마크 회원"}</span>
          {m.visibility !== "public" && <span className="shrink-0 text-gray-400">{VISIBILITY.find((v) => v.key === m.visibility)?.label}</span>}
        </p>
        <p className="mt-0.5 truncate text-xs tracking-tight text-gray-500">{counts}</p>
      </Link>
      {children}
    </li>
  );
}

export function MatplyHeader({ title, right, fallback = "/matply", onBack }: { title: string; right?: ReactNode; fallback?: string; onBack?: () => void }) {
  const router = useRouter();
  return (
    <header className="sticky top-0 z-30 flex h-14 items-center gap-1 border-b border-gray-100 bg-white/90 px-2 backdrop-blur-md">
      <button
        type="button"
        onClick={onBack ?? (() => (window.history.length > 1 ? router.back() : router.push(fallback)))}
        aria-label="뒤로가기"
        className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-gray-700 active:bg-gray-100"
      >
        <ArrowLeft size={22} />
      </button>
      <h1 className="min-w-0 flex-1 truncate text-base font-bold">{title}</h1>
      {right}
    </header>
  );
}

export function EmptyState({ title, body, children }: { title: string; body?: string; children?: ReactNode }) {
  return (
    <div className="flex flex-col items-center px-8 py-14 text-center">
      <p className="text-base font-bold text-gray-900">{title}</p>
      {body && <p className="mt-1.5 text-sm leading-relaxed text-gray-500">{body}</p>}
      {children}
    </div>
  );
}
export const PRIMARY = "flex h-12 items-center justify-center gap-1.5 rounded-xl bg-orange-500 px-5 text-[15px] font-bold text-white active:bg-orange-600 disabled:bg-gray-200 disabled:text-gray-400";
export const SECONDARY = "flex h-12 items-center justify-center gap-1.5 rounded-xl border border-gray-300 px-5 text-[15px] font-semibold text-gray-800 active:bg-gray-50 disabled:opacity-50";

/** 아래에서 올라오는 시트 */
export function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  return (
    <div className="fixed inset-0 z-[80] mx-auto flex max-w-[430px] flex-col justify-end bg-black/40" role="dialog" aria-modal aria-label={title}>
      <button type="button" aria-label="닫기" onClick={onClose} className="flex-1 cursor-default" />
      <div className="max-h-[85dvh] animate-[sheet-up_0.22s_ease-out] overflow-y-auto rounded-t-3xl bg-white px-5 pb-[calc(1rem+env(safe-area-inset-bottom))] pt-5">
        <h2 className="text-lg font-bold">{title}</h2>
        {children}
      </div>
    </div>
  );
}

/** 짧은 안내 + 로그인 안내 (두 가지를 화면마다 함께 쓴다) */
export function useNotices() {
  const [toast, setToast] = useState<string | null>(null);
  const [login, setLogin] = useState<{ message: string; next?: string } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const showToast = useCallback((message: string) => {
    setToast(message);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setToast(null), 2600);
  }, []);
  const askLogin = useCallback((message: string, next?: string) => setLogin({ message, next }), []);
  const notices = (
    <>
      {toast && (
        <p role="status" className="pointer-events-none fixed inset-x-0 bottom-[calc(var(--nav-space)+4.5rem)] z-[90] mx-auto w-fit max-w-[360px] rounded-2xl bg-gray-900/90 px-4 py-2 text-center text-[13px] text-white">
          {toast}
        </p>
      )}
      {login && (
        <div className="fixed inset-0 z-[85] mx-auto max-w-[430px]">
          <LoginRequiredDialog {...login} onClose={() => setLogin(null)} />
        </div>
      )}
    </>
  );
  return { showToast, askLogin, notices };
}

/** 내 id (undefined = 확인 중, null = 비로그인) */
export function useMyId() {
  const [myId, setMyId] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    let cancelled = false;
    createClient().auth.getSession().then(({ data }) => !cancelled && setMyId(data.session?.user.id ?? null));
    return () => {
      cancelled = true;
    };
  }, []);
  return myId;
}

/** 별표 + 별점 숫자 (예: ★ 4.5). 크기·색은 글자 크기와 색을 따라간다 */
export function RatingValue({ rating, className = "" }: { rating: number; className?: string }) {
  return (
    <span className={`inline-flex items-center gap-1 ${className}`}>
      <Star aria-hidden className="h-[0.9em] w-[0.9em] shrink-0 fill-orange-500 text-orange-500" />
      {formatRating(rating)}
    </span>
  );
}
