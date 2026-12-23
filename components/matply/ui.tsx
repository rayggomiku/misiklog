"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, Heart, Bookmark, Star } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import LoginRequiredDialog from "@/components/LoginRequiredDialog";
import { formatRating, titleLines, VISIBILITY, type MatplyCard } from "@/lib/matply";

/** 5칸 게이지 + 3.0 맛집선 — 맛플리 공통 시그니처 (이미지는 lib/matplyImages.tsx 의 Gauge 와 같은 모양) */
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

/** 자동 표지: 사진 4장이면 2×2, 1~3장이면 첫 사진, 없으면 메뉴 이름 카드 */
export function MatplyCover({ covers, names, title }: { covers: string[]; names: string[]; title: string }) {
  const shown = covers.length >= 4 ? covers.slice(0, 4) : covers.slice(0, 1);
  return (
    <div className="relative aspect-[3/4] w-full overflow-hidden rounded-2xl bg-orange-500">
      <div className="absolute inset-0 flex flex-col justify-between p-3 text-lg font-extrabold leading-tight text-white/90" aria-hidden>
        <span className="line-clamp-2 break-all">{names[0]}</span>
        <span className="line-clamp-2 break-all text-right">{names[1]}</span>
      </div>
      <div className={`absolute inset-0 grid ${shown.length === 4 ? "grid-cols-2 grid-rows-2" : ""}`}>
        {shown.map((src, i) => (
          <SafeImg key={src + i} src={src} className="h-full min-h-0 w-full object-cover" />
        ))}
      </div>
      <div className={`absolute inset-x-0 top-1/2 -translate-y-1/2 px-3 py-3 text-white ${covers.length ? "bg-orange-500" : "bg-gray-900"}`}>
        {titleLines(title || "제목 없음").map((line, i) => (
          <span key={i} className="block whitespace-nowrap text-[15px] font-[850] leading-snug tracking-tight">{line}</span>
        ))}
      </div>
    </div>
  );
}

export function MatplyCardItem({ m, href, children }: { m: MatplyCard; href?: string; children?: ReactNode }) {
  return (
    <li className="min-w-0">
      <Link href={href ?? `/matply/${m.id}`} className="block active:opacity-80">
        <MatplyCover covers={m.covers} names={m.names} title={m.title} />
        <p className="mt-2 flex items-center gap-1.5 text-xs text-gray-500">
          {m.is_sponsored && <SponsorBadge />}
          <span className="truncate">{m.author.nickname ?? "스푼마크 회원"}</span>
          <span className="shrink-0">· {m.place_count}곳</span>
        </p>
        {m.description && <p className="mt-0.5 line-clamp-1 text-[13px] text-gray-800">{m.description}</p>}
        <p className="mt-1 flex items-center gap-2.5 text-xs font-semibold text-gray-600">
          <span className="flex items-center gap-0.5" aria-label={`담은 사람 ${m.save_count}명`}><Bookmark size={13} />{m.save_count}</span>
          <span className="flex items-center gap-0.5" aria-label={`좋아요 ${m.like_count}개`}><Heart size={13} />{m.like_count}</span>
          {m.visibility !== "public" && <span className="text-gray-400">{VISIBILITY.find((v) => v.key === m.visibility)?.label}</span>}
        </p>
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
