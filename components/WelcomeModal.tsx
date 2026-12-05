"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { Download, Share, X } from "lucide-react";

/** 첫 방문 웰컴 팝업을 이미 봤는지 (닫기 · 다시 보지 않기 · 시작하기 모두 저장) */
export const WELCOME_SEEN_KEY = "spoonmark_welcome_seen";

export function hasSeenWelcome() {
  try {
    return Boolean(localStorage.getItem(WELCOME_SEEN_KEY));
  } catch {
    return true; // 저장소를 못 쓰는 환경(사생활 보호 모드 등)에서는 매번 뜨지 않도록 본 것으로 처리
  }
}

function markWelcomeSeen() {
  try {
    localStorage.setItem(WELCOME_SEEN_KEY, "1");
  } catch {
    // 저장 불가 → 무시
  }
}

// ---------- 앱 설치(PWA) 이벤트: 페이지가 뜨자마자 오므로 모듈이 읽힐 때부터 받아 둔다 ----------
type InstallPromptEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> };
let installEvent: InstallPromptEvent | null = null;
const installListeners = new Set<() => void>();
if (typeof window !== "undefined") {
  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault(); // 브라우저 기본 배너 대신 우리 버튼으로 설치
    installEvent = e as InstallPromptEvent;
    installListeners.forEach((fn) => fn());
  });
  window.addEventListener("appinstalled", () => {
    installEvent = null;
    installListeners.forEach((fn) => fn());
  });
}

type Device = "kakao" | "ios" | "android" | "pc";

function detectEnv(): { standalone: boolean; device: Device } {
  const ua = navigator.userAgent;
  const standalone =
    window.matchMedia("(display-mode: standalone)").matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true;
  const isIOS = /iPhone|iPad|iPod/i.test(ua) || (/Macintosh/i.test(ua) && navigator.maxTouchPoints > 1);
  const device: Device = /KAKAOTALK/i.test(ua) ? "kakao" : isIOS ? "ios" : /Android/i.test(ua) ? "android" : "pc";
  return { standalone, device };
}

/**
 * 첫 방문 웰컴 팝업 (4장 슬라이드: 별점 철학 · 가중치 점수 · 5.0점 5곳 & 명예의 전당 · 홈 화면에 추가).
 * 이미 앱(standalone)으로 실행 중이면 4장은 생략한다. 어떻게 닫든 다시 자동으로 뜨지 않는다.
 */
export default function WelcomeModal({ onClose }: { onClose: () => void }) {
  const [env] = useState(detectEnv);
  const [index, setIndex] = useState(0);
  const [canInstall, setCanInstall] = useState(() => installEvent !== null);
  const touchX = useRef<number | null>(null);

  useEffect(() => {
    const update = () => setCanInstall(installEvent !== null);
    installListeners.add(update);
    return () => {
      installListeners.delete(update);
    };
  }, []);

  const slides = [<RatingSlide key="rating" />, <WeightedSlide key="weighted" />, <FiveStarSlide key="five" />];
  if (!env.standalone) slides.push(<InstallSlide key="install" device={env.device} canInstall={canInstall} />);
  const last = index === slides.length - 1;

  function close() {
    markWelcomeSeen();
    onClose();
  }

  async function install() {
    if (!installEvent) return;
    await installEvent.prompt();
    await installEvent.userChoice.catch(() => null);
    installEvent = null;
    setCanInstall(false);
  }

  return (
    <div
      className="fixed inset-0 z-[60] mx-auto flex max-w-[430px] items-end justify-center bg-black/45 sm:items-center"
      role="dialog"
      aria-modal
      aria-label="스푼마크 가이드"
    >
      <div className="relative w-full animate-[sheet-up_0.25s_ease-out] overflow-hidden rounded-t-3xl bg-white pb-[calc(1rem+env(safe-area-inset-bottom))] sm:mx-5 sm:rounded-3xl sm:pb-4">
        <button
          type="button"
          onClick={close}
          aria-label="닫기"
          className="absolute right-3 top-3 z-10 flex h-10 w-10 items-center justify-center rounded-full text-gray-400 active:bg-gray-100"
        >
          <X size={20} />
        </button>

        {/* 슬라이드 (좌우 스와이프) */}
        <div
          className="overflow-hidden"
          onTouchStart={(e) => (touchX.current = e.touches[0].clientX)}
          onTouchEnd={(e) => {
            if (touchX.current === null) return;
            const dx = e.changedTouches[0].clientX - touchX.current;
            touchX.current = null;
            if (dx < -50 && !last) setIndex(index + 1);
            else if (dx > 50 && index > 0) setIndex(index - 1);
          }}
        >
          <div className="flex transition-transform duration-300 ease-out" style={{ transform: `translateX(-${index * 100}%)` }}>
            {slides.map((slide, i) => (
              <div key={i} className="w-full shrink-0 px-6 pt-10" aria-hidden={i !== index}>
                {slide}
              </div>
            ))}
          </div>
        </div>

        {/* 점 인디케이터 */}
        <div className="mt-5 flex justify-center gap-1.5">
          {slides.map((_, i) => (
            <button
              key={i}
              type="button"
              onClick={() => setIndex(i)}
              aria-label={`${i + 1}번째 안내`}
              className="flex h-6 items-center px-0.5"
            >
              <span className={`block h-2 rounded-full transition-all ${i === index ? "w-5 bg-orange-500" : "w-2 bg-gray-200"}`} />
            </button>
          ))}
        </div>

        {/* 앱 설치 버튼 (안드로이드 Chrome 등 지원될 때만. iOS · 카카오톡 인앱은 직접 추가해야 함) */}
        {last && !env.standalone && canInstall && (env.device === "android" || env.device === "pc") && (
          <div className="mt-3 px-6">
            <button
              type="button"
              onClick={install}
              className="flex h-12 w-full items-center justify-center gap-1.5 rounded-xl border border-orange-300 text-sm font-semibold text-orange-600 active:bg-orange-50"
            >
              <Download size={17} /> 앱으로 설치하기
            </button>
          </div>
        )}

        <div className="mt-3 flex gap-2 px-6">
          <button type="button" onClick={close} className="h-12 shrink-0 rounded-xl px-4 text-sm text-gray-500 active:bg-gray-100">
            다시 보지 않기
          </button>
          <button
            type="button"
            onClick={() => (last ? close() : setIndex(index + 1))}
            className="h-12 flex-1 rounded-xl bg-orange-500 text-[15px] font-semibold text-white active:bg-orange-600"
          >
            {last ? "시작하기" : "다음"}
          </button>
        </div>
      </div>
    </div>
  );
}

function SlideText({ step, title, children }: { step: string; title: string; children: ReactNode }) {
  return (
    <div className="mt-6 text-center">
      <p className="text-xs font-bold tracking-wide text-orange-500">{step}</p>
      <h2 className="mt-1.5 text-[21px] font-extrabold leading-snug text-gray-900">{title}</h2>
      <p className="mt-2.5 text-[14px] leading-relaxed text-gray-600">{children}</p>
    </div>
  );
}

/** 1장: 별점 거품 없는 기준 */
function RatingSlide() {
  const levels = [
    { score: "3.0", label: "충분히 맛있는 집", tone: "bg-orange-50 text-orange-500", h: "h-12" },
    { score: "3.5", label: "추천 맛집", tone: "bg-orange-100 text-orange-600", h: "h-16" },
    { score: "4.0", label: "일부러 찾아갈 맛집", tone: "bg-orange-500 text-white", h: "h-20" },
  ];
  return (
    <div>
      <div className="flex h-28 items-end justify-center gap-2.5" aria-hidden>
        {levels.map((l) => (
          <div key={l.score} className="flex w-[88px] flex-col items-center">
            <div className={`flex w-full ${l.h} flex-col items-center justify-center rounded-2xl ${l.tone}`}>
              <span className="text-lg font-extrabold leading-none">★ {l.score}</span>
            </div>
            <span className="mt-1.5 whitespace-nowrap text-[11px] font-medium text-gray-500">{l.label}</span>
          </div>
        ))}
      </div>
      <SlideText step="STEP 1 · 스푼마크 별점" title="5점만 가득한 리뷰는 이제 그만">
        별점 거품을 뺀 진짜 미식가들의 평가. 스푼마크의 <b className="text-gray-900">3.0점</b>은 충분히 맛있는 집,{" "}
        <b className="text-gray-900">3.5점</b>은 추천 맛집, <b className="text-gray-900">4.0점</b>은 일부러 찾아갈 엄청난 맛집이에요.
      </SlideText>
    </div>
  );
}

/** 2장: 단순 평균이 아닌 가중치 점수 */
function WeightedSlide() {
  const reviewers = [
    { label: "첫 기록", size: "h-9 w-9 text-sm", tone: "bg-orange-50 text-orange-300" },
    { label: "꾸준한 기록", size: "h-12 w-12 text-base", tone: "bg-orange-100 text-orange-500" },
    { label: "경험 많은 미식가", size: "h-16 w-16 text-xl", tone: "bg-orange-500 text-white shadow-sm" },
  ];
  const points = [
    { mark: "X", tone: "bg-gray-200 text-gray-600", text: "단순 평균 X · 일회성 리뷰 거품 차단" },
    { mark: "O", tone: "bg-orange-500 text-white", text: "경험 가중치 O · 꾸준히 기록할수록 높아지는 영향력" },
    { mark: "3", tone: "bg-orange-100 text-orange-600", text: "3명 이상 기록 시 공식 별점 공개" },
  ];
  return (
    <div>
      <div className="flex h-28 items-end justify-center gap-4" aria-hidden>
        {reviewers.map((r) => (
          <div key={r.label} className="flex flex-col items-center">
            <span className={`flex items-center justify-center rounded-full font-extrabold ${r.size} ${r.tone}`}>★</span>
            <span className="mt-1.5 whitespace-nowrap text-[11px] font-medium text-gray-500">{r.label}</span>
          </div>
        ))}
      </div>
      <SlideText step="STEP 2 · 스푼마크 점수" title="단순 평균이 아닌, 가중치 점수">
        스푼마크의 점수는 모든 별점을 똑같이 나누는 단순 평균이 아니에요. 다양한 식당을 꾸준히 기록한 경험 많은 미식가의
        평가에 더 높은 가중치를 반영해, 조작이나 이벤트 리뷰에 흔들리지 않는 진짜 점수를 만듭니다.
      </SlideText>
      <ul className="mt-3 space-y-1.5">
        {points.map((p) => (
          <li key={p.text} className="flex items-center gap-2 rounded-xl bg-gray-50 px-3 py-2 text-left text-[12.5px] font-medium text-gray-700">
            <span className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] font-bold ${p.tone}`}>
              {p.mark}
            </span>
            {p.text}
          </li>
        ))}
      </ul>
    </div>
  );
}

/** 3장: 5.0점 5곳 한정 & 명예의 전당 */
function FiveStarSlide() {
  return (
    <div>
      <div className="flex h-28 flex-col items-center justify-center" aria-hidden>
        <div className="flex gap-1.5">
          {[0, 1, 2, 3, 4].map((i) => (
            <span
              key={i}
              className={`flex h-12 w-12 items-center justify-center rounded-xl text-lg ${
                i < 3 ? "bg-orange-500 text-white shadow-sm" : "border-2 border-dashed border-orange-200 text-orange-200"
              }`}
            >
              ★
            </span>
          ))}
        </div>
        <span className="mt-2.5 rounded-full bg-gray-900 px-3 py-1 text-[11px] font-bold text-white">🏆 명예의 전당 3 / 5</span>
      </div>
      <SlideText step="STEP 3 · 인생 맛집" title="인생 맛집 5.0점은 딱 5곳만">
        아무 곳에나 줄 수 없는 특별한 5.0점! 내가 아껴둔 인생 맛집 5곳은 마이페이지 &lsquo;명예의 전당&rsquo;에 전시되고,
        나만의 입맛 분석과 히든 뱃지도 모을 수 있어요.
      </SlideText>
    </div>
  );
}

/** 4장: 홈 화면에 추가 (기기별 안내) */
function InstallSlide({ device, canInstall }: { device: Device; canInstall: boolean }) {
  const guide: Record<Device, ReactNode> = {
    kakao: (
      <span className="block rounded-2xl bg-amber-50 px-4 py-3 text-left font-medium text-amber-900">
        카카오톡 안에서는 홈 화면 추가가 안 돼요. 우측 하단 <b>[⋮]</b> → <b>[다른 브라우저로 열기]</b> 후 추가해 주세요!
      </span>
    ),
    ios: (
      <>
        Safari 하단 공유 버튼{" "}
        <Share size={15} className="inline -translate-y-0.5 text-blue-500" aria-label="공유" /> → <b className="text-gray-900">&lsquo;홈 화면에 추가&rsquo;</b>를
        누르면 앱처럼 바로 열려요.
      </>
    ),
    android: canInstall ? (
      <>
        아래 <b className="text-gray-900">[앱으로 설치하기]</b>를 누르거나, Chrome 우측 상단 메뉴(⋮) →{" "}
        <b className="text-gray-900">&lsquo;홈 화면에 추가&rsquo;</b>를 눌러 주세요.
      </>
    ) : (
      <>
        Chrome 우측 상단 메뉴(⋮) → <b className="text-gray-900">&lsquo;홈 화면에 추가&rsquo;</b>를 누르면 앱처럼 바로 열려요.
      </>
    ),
    pc: <>모바일 브라우저에서 접속해 홈 화면에 추가하면 앱처럼 편하게 쓸 수 있어요.</>,
  };
  return (
    <div>
      <div className="flex h-28 items-center justify-center" aria-hidden>
        <div className="relative flex h-24 w-16 items-start justify-center rounded-2xl border-[3px] border-gray-800 bg-orange-50 pt-3">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/icons/icon.svg" alt="" className="h-8 w-8 rounded-lg shadow" />
          <span className="absolute -right-3 -top-2 flex h-7 w-7 items-center justify-center rounded-full bg-orange-500 text-base font-bold text-white shadow">
            +
          </span>
        </div>
      </div>
      <SlideText step="STEP 4 · 앱처럼 쓰기" title="홈 화면에 추가해 보세요">
        {guide[device]}
      </SlideText>
    </div>
  );
}
