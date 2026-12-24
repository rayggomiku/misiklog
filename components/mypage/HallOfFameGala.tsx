"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { ArrowRight, ChevronDown, ChevronUp, X } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { FIVE_STAR_LIMIT, HALL_OF_FAME_DEFAULT_NOTE } from "@/lib/ratingGuide";
import GoldFrame from "@/components/mypage/GoldFrame";
import ExpandableText from "@/components/ui/ExpandableText";

export type GalaEntry = {
  placeId: string;
  name: string;
  category: string;
  region: string;
  photo: string | null;
  note: string | null;
};

const IVORY = "text-[#F7F3EB]";
const GOLD = "text-[#DFC58E]";

/**
 * 명예의 전당 [전체 보기] — '시상식 갈라' 세로 풀페이지 스냅 (입맛 리포트 TasteDetail 과 같은 방식).
 * 표지(HALL OF FAME) → 헌액 맛집 1곳당 1화면(NO. 01~05) → 엔딩 크레딧(프로그램북 라인업 · 빈 자리 안내 · 돌아가기).
 * 옵시디언 블랙 바탕 + 가장자리 버건디 벨벳 커튼 + 위에서 내려오는 샴페인 골드 스포트라이트. 박스·카드 없이 타이포그래피와 금박 액자만.
 * 휴대폰 뒤로가기로도 닫힌다. onEdit 가 있으면(내 명예의 전당) 엔딩에 [한 줄 평 · 사진 편집].
 */
export default function HallOfFameGala({
  userId,
  nickname,
  entries,
  onClose,
  onEdit,
}: {
  userId: string;
  /** undefined 면 userId 로 직접 조회 (마이페이지처럼 닉네임을 모르는 곳) */
  nickname?: string | null;
  entries: GalaEntry[];
  onClose: () => void;
  onEdit?: () => void;
}) {
  const list = entries.slice(0, FIVE_STAR_LIMIT);
  const pages = list.length + 2;
  const scrollerRef = useRef<HTMLDivElement>(null);
  const [page, setPage] = useState(0);
  const [fetchedName, setFetchedName] = useState<string | null>(null);
  const name = nickname === undefined ? fetchedName : nickname;
  const who = name ? `${name} 님` : "나";

  // 닉네임을 받지 못했으면 조회
  useEffect(() => {
    if (nickname !== undefined) return;
    let cancelled = false;
    createClient()
      .from("users")
      .select("nickname")
      .eq("id", userId)
      .maybeSingle<{ nickname: string | null }>()
      .then(({ data, error }) => {
        if (error) console.error("[HallOfFameGala] 닉네임 조회 실패", error);
        if (!cancelled) setFetchedName(data?.nickname ?? null);
      });
    return () => {
      cancelled = true;
    };
  }, [nickname, userId]);

  // 열릴 때 기록을 하나 쌓아 휴대폰 뒤로가기로 닫히게. [편집] 이면 닫힌 뒤 편집 시트를 연다
  const closedByBack = useRef(false);
  const afterClose = useRef<"edit" | null>(null);
  const handlers = useRef({ onClose, onEdit });
  useEffect(() => {
    handlers.current = { onClose, onEdit };
  }, [onClose, onEdit]);
  useEffect(() => {
    window.history.pushState({ hallOfFameGala: true }, "", window.location.href);
    const onPop = () => {
      closedByBack.current = true;
      handlers.current.onClose();
      if (afterClose.current === "edit") handlers.current.onEdit?.();
    };
    window.addEventListener("popstate", onPop);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("popstate", onPop);
      document.body.style.overflow = prevOverflow;
    };
  }, []);
  const close = (then: "edit" | null = null) => {
    afterClose.current = then;
    if (!closedByBack.current) window.history.back();
  };

  function onScroll() {
    const el = scrollerRef.current;
    if (!el || !el.clientHeight) return;
    setPage(Math.min(pages - 1, Math.max(0, Math.round(el.scrollTop / el.clientHeight))));
  }
  function goTo(i: number) {
    const el = scrollerRef.current;
    if (!el) return;
    el.scrollTo({ top: Math.min(pages - 1, Math.max(0, i)) * el.clientHeight, behavior: "smooth" });
  }

  const remaining = FIVE_STAR_LIMIT - list.length;

  return (
    <div
      className="fixed inset-0 z-[60] mx-auto max-w-[430px] overflow-hidden bg-[#0B0A0A]"
      role="dialog"
      aria-modal
      aria-label={`${who}의 명예의 전당`}
    >
      <Stage />

      <div ref={scrollerRef} onScroll={onScroll} className="relative h-full snap-y snap-mandatory overflow-y-auto overscroll-contain">
        {/* ── 1) 오프닝 표지 ───────────────────────── */}
        <Page>
          <div className="shrink-0" />
          <div className="flex min-h-0 flex-1 flex-col items-center justify-center text-center">
            <p className={`text-[11px] font-medium tracking-[0.45em] ${GOLD}`}>HALL OF FAME</p>
            <GoldRule className="mt-5 w-16" />
            <h1 className={`mt-7 break-keep font-serif text-[38px] font-semibold leading-[1.15] tracking-tight ${IVORY}`}>
              {name ? (
                <>
                  {name} 님의
                  <br />
                  명예의 전당
                </>
              ) : (
                "명예의 전당"
              )}
            </h1>
            <p className={`mt-6 break-keep text-[15px] leading-relaxed ${IVORY} opacity-70`}>
              오직 별점 5.0만 허락된 인생의 맛
              <span className={`ml-1.5 font-serif text-lg font-semibold opacity-100 ${GOLD}`}>{list.length}곳</span>
            </p>
          </div>
          <div className="flex shrink-0 flex-col items-center gap-2 pb-2 text-center">
            <p className={`text-xs tracking-wide ${IVORY} opacity-50`}>
              {list.length > 0 ? "아래로 넘겨 헌액된 맛집을 만나 보세요" : "아래로 넘겨 전당을 둘러보세요"}
            </p>
            <ChevronDown size={18} className={`animate-bounce ${GOLD} opacity-70`} />
          </div>
        </Page>

        {/* ── 2) 헌액 맛집 스포트라이트 (1곳당 1화면) ─────── */}
        {list.map((e, i) => {
          const meta = [e.region, e.category].filter(Boolean).join(" · ");
          return (
            <Page key={e.placeId}>
              <div className="shrink-0 text-center">
                <p className={`font-serif text-sm tracking-[0.35em] ${GOLD}`}>NO. {String(i + 1).padStart(2, "0")}</p>
                {meta && <p className={`mt-1.5 text-xs tracking-wide ${IVORY} opacity-55`}>{meta}</p>}
              </div>

              <div className="my-6 flex min-h-0 flex-1 items-center justify-center">
                {/* 사진이 없으면 이름 · 별점 · 한 줄 평이 모두 카드 안에 들어가므로 더 크게, 아래 글은 생략 */}
                <GoldFrame
                  photo={e.photo}
                  name={e.name}
                  note={e.note ?? HALL_OF_FAME_DEFAULT_NOTE}
                  size="lg"
                  className={`aspect-[4/5] h-full max-w-full ${e.photo ? "max-h-[41dvh]" : "max-h-[52dvh]"}`}
                />
              </div>

              <div className="shrink-0 text-center">
                {e.photo ? (
                  <>
                    <h2 className={`break-keep font-serif text-[30px] font-semibold leading-tight tracking-tight ${IVORY}`}>{e.name}</h2>
                    <p className={`mt-2 font-serif text-sm tracking-[0.25em] ${GOLD}`}>★ 5.0</p>
                  </>
                ) : (
                  <h2 className="sr-only">{e.name}</h2>
                )}
                {/* 한 줄 평: 사진이 없으면 카드 안에 이미 있으므로 생략. 글이 없으면 기본 헌사(옅게) */}
                {e.photo && (
                  <blockquote className="mx-auto mt-5 max-w-[300px]">
                    <span className={`block font-serif text-4xl leading-none ${GOLD} opacity-60`} aria-hidden>
                      &ldquo;
                    </span>
                    <ExpandableText
                      maxLines={3}
                      wrapperClassName="-mt-2"
                      className={`break-keep text-center font-serif text-[17px] italic leading-relaxed ${IVORY} ${e.note ? "opacity-90" : "opacity-50"}`}
                      iconClassName={GOLD}
                    >
                      {e.note ?? HALL_OF_FAME_DEFAULT_NOTE}
                    </ExpandableText>
                  </blockquote>
                )}
                {!e.note && onEdit && (
                  <p className={`mt-3 text-[12px] ${IVORY} opacity-40`}>엔딩의 [한 줄 평 · 사진 편집]에서 헌사를 남겨 보세요</p>
                )}
                <Link
                  href={`/places/${e.placeId}`}
                  className={`mt-6 inline-flex h-11 items-center gap-1.5 border-b border-[#DFC58E]/40 px-1 text-[13px] font-medium tracking-wide ${GOLD} active:opacity-60`}
                >
                  가게 보러 가기 <ArrowRight size={14} />
                </Link>
              </div>
            </Page>
          );
        })}

        {/* ── 3) 엔딩 크레딧 · 프로그램북 ──────────────── */}
        <Page fit>
          <div className="shrink-0 text-center">
            <p className={`text-[11px] font-medium tracking-[0.45em] ${GOLD}`}>THE PROGRAMME</p>
            <h2 className={`mt-3 text-[24px] font-semibold tracking-tight ${IVORY}`}>헌액 라인업</h2>
          </div>

          {/* min-h-0 없이: 화면이 짧으면 이 영역이 줄어들지 않고 아래 버튼을 밀어낸다 (겹침 방지) */}
          <div className="my-5 flex flex-1 flex-col justify-center">
            <ol>
              {Array.from({ length: FIVE_STAR_LIMIT }, (_, i) => {
                const e = list[i];
                return (
                  <li key={e?.placeId ?? `empty-${i}`} className="flex items-center gap-3 py-2.5">
                    <span className={`w-12 shrink-0 font-serif text-xs tracking-[0.2em] ${GOLD} ${e ? "" : "opacity-40"}`}>
                      NO. {String(i + 1).padStart(2, "0")}
                    </span>
                    {e ? (
                      <Link href={`/places/${e.placeId}`} className="flex min-h-11 min-w-0 flex-1 items-center gap-3 active:opacity-60">
                        <span className={`min-w-0 flex-1 truncate text-base font-semibold tracking-tight ${IVORY}`}>{e.name}</span>
                        <span className={`shrink-0 text-[11px] ${IVORY} opacity-50`}>{e.category}</span>
                      </Link>
                    ) : (
                      <span className={`flex min-h-11 flex-1 items-center text-[15px] ${IVORY} opacity-30`}>비어 있는 자리</span>
                    )}
                  </li>
                );
              })}
            </ol>
            <p className={`mt-5 break-keep text-center text-[13px] leading-relaxed ${IVORY} opacity-60`}>
              {list.length === 0
                ? `아직 헌액된 맛집이 없어요. 전당의 다섯 자리는 ${who === "나" ? "" : `${who}의 `}첫 번째 5.0을 조용히 기다리고 있어요.`
                : remaining > 0
                  ? `남은 ${remaining}자리는 ${who === "나" ? "다음" : `${who}의 다음`} 인생의 맛을 기다리고 있어요.`
                  : "다섯 자리가 모두 채워졌어요. 새로운 5.0은 이 중 한 곳과 자리를 바꿔야 해요."}
            </p>
          </div>

          <div className="flex shrink-0 flex-col items-center gap-2">
            {onEdit && (
              <button
                type="button"
                onClick={() => close("edit")}
                className={`h-11 px-4 text-[13px] tracking-wide ${GOLD} active:opacity-60`}
              >
                한 줄 평 · 사진 편집
              </button>
            )}
            <button
              type="button"
              onClick={() => close()}
              className={`h-12 w-full max-w-[280px] rounded-full border border-[#DFC58E]/60 text-sm font-medium tracking-wide ${GOLD} active:bg-[#DFC58E]/10`}
            >
              돌아가기
            </button>
          </div>
        </Page>
      </div>

      {/* ── 고정 UI: N / M · 닫기 · ∧ ∨ ─────────────── */}
      <span
        className={`pointer-events-none absolute left-6 top-[calc(1.1rem+env(safe-area-inset-top))] font-serif text-xs tabular-nums tracking-[0.25em] ${GOLD} opacity-70`}
      >
        {String(page + 1).padStart(2, "0")} / {String(pages).padStart(2, "0")}
      </span>
      <button
        type="button"
        onClick={() => close()}
        aria-label="닫기"
        className={`absolute right-3 top-[calc(0.5rem+env(safe-area-inset-top))] flex h-11 w-11 items-center justify-center rounded-full ${IVORY} opacity-80 active:bg-white/10`}
      >
        <X size={22} strokeWidth={1.6} />
      </button>
      <div className="absolute bottom-[calc(7.5rem+env(safe-area-inset-bottom))] right-3 flex flex-col gap-1.5">
        <NavButton label="이전 페이지" disabled={page === 0} onClick={() => goTo(page - 1)}>
          <ChevronUp size={20} strokeWidth={1.6} />
        </NavButton>
        <NavButton label="다음 페이지" disabled={page === pages - 1} onClick={() => goTo(page + 1)}>
          <ChevronDown size={20} strokeWidth={1.6} />
        </NavButton>
      </div>
    </div>
  );
}

/** 무대 배경: 옵시디언 블랙 + 좌우 버건디 벨벳 커튼(주름 결) + 위에서 내려오는 샴페인 골드 스포트라이트 */
function Stage() {
  return (
    <div className="pointer-events-none absolute inset-0" aria-hidden>
      <div className="absolute inset-0 bg-[linear-gradient(180deg,#141010_0%,#0B0A0A_55%,#0E0B0B_100%)]" />
      {/* 커튼: 가장자리만 은은하게 */}
      <div className="absolute inset-0 bg-[linear-gradient(90deg,rgba(96,16,28,0.55)_0%,rgba(70,10,20,0.25)_9%,transparent_20%,transparent_80%,rgba(70,10,20,0.25)_91%,rgba(96,16,28,0.55)_100%)]" />
      {/* 벨벳 주름 결 (가장자리에서만 보이도록 마스크) */}
      <div className="absolute inset-0 bg-[repeating-linear-gradient(90deg,rgba(0,0,0,0.22)_0px,rgba(255,255,255,0.025)_9px,rgba(0,0,0,0.22)_18px)] [mask-image:linear-gradient(90deg,black_0%,transparent_18%,transparent_82%,black_100%)]" />
      {/* 스포트라이트 */}
      <div className="absolute inset-0 bg-[radial-gradient(ellipse_70%_55%_at_50%_-8%,rgba(223,197,142,0.26)_0%,rgba(223,197,142,0.08)_45%,transparent_72%)]" />
      {/* 바닥 쪽 은은한 반사 */}
      <div className="absolute inset-x-0 bottom-0 h-1/3 bg-[radial-gradient(ellipse_60%_60%_at_50%_100%,rgba(223,197,142,0.06),transparent_70%)]" />
    </div>
  );
}

/** 한 화면 = 한 스냅 지점. 위 · 가운데(남는 공간) · 아래 3단 */
function Page({ children, fit = false }: { children: ReactNode; /** 내용이 화면보다 길면 아래로 늘어나게 (엔딩 — 글과 버튼이 겹치지 않도록) */ fit?: boolean }) {
  return (
    <section
      className={`relative flex ${fit ? "min-h-dvh" : "h-dvh"} shrink-0 snap-start flex-col px-8 pb-[calc(2rem+env(safe-area-inset-bottom))] pt-[calc(4rem+env(safe-area-inset-top))]`}
    >
      {children}
    </section>
  );
}

function GoldRule({ className = "" }: { className?: string }) {
  return <span className={`block h-px bg-gradient-to-r from-transparent via-[#DFC58E]/80 to-transparent ${className}`} aria-hidden />;
}

function NavButton({ label, disabled, onClick, children }: { label: string; disabled: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
      className={`flex h-10 w-10 items-center justify-center rounded-full bg-white/[0.06] ${GOLD} ring-1 ring-inset ring-[#DFC58E]/25 backdrop-blur transition-opacity active:bg-white/15 disabled:opacity-25`}
    >
      {children}
    </button>
  );
}
