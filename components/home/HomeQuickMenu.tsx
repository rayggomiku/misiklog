"use client";

import { useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import LoginRequiredDialog from "@/components/LoginRequiredDialog";

type Item = {
  key: string;
  label: string;
  /** 왓챠피디아 스타일 컬러 그라데이션 그래픽 (배경 패드 없이 흰 화면 위에 바로) */
  icon: ReactNode;
} & ({ href: string; loginMessage: string } | { soon: { title: string; message: string } });

const ICON_SIZE = 44;

/** 나의 기록: 겹쳐진 기록 카드 2장 + 앞 카드의 흰 별 (#FF7A00 → #FF3D5A) */
const RecordsIcon = (
  <svg viewBox="0 0 48 48" width={ICON_SIZE} height={ICON_SIZE} aria-hidden>
    <defs>
      <linearGradient id="qm-rec-front" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" stopColor="#FF7A00" />
        <stop offset="1" stopColor="#FF3D5A" />
      </linearGradient>
      <linearGradient id="qm-rec-back" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" stopColor="#FFB566" />
        <stop offset="1" stopColor="#FF7E93" />
      </linearGradient>
    </defs>
    <rect x="16" y="5" width="24" height="31" rx="5" transform="rotate(13 28 20.5)" fill="url(#qm-rec-back)" />
    <rect x="8" y="10" width="25" height="32" rx="5" fill="url(#qm-rec-front)" />
    <path
      d="M20.5 15 22.26 19.57 27.16 19.84 23.35 22.93 24.61 27.66 20.5 25 16.39 27.66 17.65 22.93 13.84 19.84 18.74 19.57Z"
      fill="#fff"
    />
    <rect x="13.5" y="32.5" width="14" height="2.6" rx="1.3" fill="#fff" opacity=".65" />
  </svg>
);

/** 입맛 분석: 3단 상승 막대 — 뒤쪽 연한 그림자 레이어 + 앞쪽 피치→딥 오렌지→마젠타 막대 */
const TasteIcon = (
  <svg viewBox="0 0 48 48" width={ICON_SIZE} height={ICON_SIZE} aria-hidden>
    <defs>
      <linearGradient id="qm-taste-1" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stopColor="#FFB27A" />
        <stop offset="1" stopColor="#FF7A2F" />
      </linearGradient>
      <linearGradient id="qm-taste-2" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stopColor="#FF7A3D" />
        <stop offset="1" stopColor="#FF4E50" />
      </linearGradient>
      <linearGradient id="qm-taste-3" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stopColor="#F0388F" />
        <stop offset="1" stopColor="#FF5E62" />
      </linearGradient>
    </defs>
    <g fill="#FFD3BD" opacity=".75">
      <rect x="11" y="25" width="9" height="14" rx="3" />
      <rect x="22.5" y="17" width="9" height="22" rx="3" />
      <rect x="34" y="7" width="9" height="32" rx="3" />
    </g>
    <rect x="7" y="28" width="9" height="14" rx="3" fill="url(#qm-taste-1)" />
    <rect x="18.5" y="20" width="9" height="22" rx="3" fill="url(#qm-taste-2)" />
    <rect x="30" y="10" width="9" height="32" rx="3" fill="url(#qm-taste-3)" />
  </svg>
);

/** 추천 매장: 취향 저격 과녁(코랄~오렌지 동심원) 정중앙에 꽂힌 골드 별점 핀 */
const RecommendIcon = (
  <svg viewBox="0 0 48 48" width={ICON_SIZE} height={ICON_SIZE} aria-hidden>
    <defs>
      <linearGradient id="qm-target" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" stopColor="#FF8A00" />
        <stop offset="1" stopColor="#FF3D5A" />
      </linearGradient>
      <linearGradient id="qm-target-in" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" stopColor="#FF6A2B" />
        <stop offset="1" stopColor="#F0304F" />
      </linearGradient>
      <linearGradient id="qm-pin" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stopColor="#FFD54A" />
        <stop offset="1" stopColor="#FF9F00" />
      </linearGradient>
    </defs>
    {/* 과녁: 바깥 링 → 흰 링 → 안쪽 링 → 흰 링 → 정중앙 (안쪽일수록 진하게) */}
    <circle cx="24" cy="29" r="16" fill="url(#qm-target)" />
    <path d="M12.7 21.5A13.5 13.5 0 0 1 24 15.5" stroke="#fff" strokeWidth="1.6" strokeLinecap="round" fill="none" opacity=".35" />
    <circle cx="24" cy="29" r="11.5" fill="#fff" />
    <circle cx="24" cy="29" r="8.5" fill="url(#qm-target-in)" />
    <circle cx="24" cy="29" r="4.8" fill="#fff" />
    <circle cx="24" cy="29" r="2.4" fill="url(#qm-target-in)" />
    {/* 별점 핀: 끝이 과녁 정중앙(24,29)에 꽂힘 · 흰 테두리로 과녁과 분리 */}
    <path
      d="M24 29c-3.5-4.5-8-8-8-14a8 8 0 0 1 16 0c0 6-4.5 9.5-8 14z"
      fill="url(#qm-pin)"
      stroke="#fff"
      strokeWidth="2"
      strokeLinejoin="round"
    />
    <path
      d="M24 10.8 25.06 13.54 27.99 13.7 25.71 15.56 26.47 18.4 24 16.8 21.53 18.4 22.29 15.56 20.01 13.7 22.94 13.54Z"
      fill="#fff"
    />
  </svg>
);

/** 맛플리: 부채꼴로 겹친 플레이리스트 카드 덱 (앰버 → 오렌지 → 레드) + 앞 카드의 재생 버튼 */
const PlaylistIcon = (
  <svg viewBox="0 0 48 48" width={ICON_SIZE} height={ICON_SIZE} aria-hidden>
    <defs>
      <linearGradient id="qm-pl-back" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" stopColor="#FFD166" />
        <stop offset="1" stopColor="#FFA41B" />
      </linearGradient>
      <linearGradient id="qm-pl-mid" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" stopColor="#FFB020" />
        <stop offset="1" stopColor="#FF7A00" />
      </linearGradient>
      <linearGradient id="qm-pl-front" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" stopColor="#FF7A00" />
        <stop offset="1" stopColor="#F0303D" />
      </linearGradient>
    </defs>
    <rect x="11" y="6" width="26" height="28" rx="5" transform="rotate(-14 24 20)" fill="url(#qm-pl-back)" />
    <rect x="11" y="9.5" width="26" height="28" rx="5" transform="rotate(-6 24 23.5)" fill="url(#qm-pl-mid)" />
    <rect x="11" y="14" width="26" height="28" rx="5" fill="url(#qm-pl-front)" />
    <path d="M20.5 22.5v11l9-5.5z" fill="#fff" />
  </svg>
);

const ITEMS: Item[] = [
  {
    key: "records",
    label: "나의 기록",
    href: "/mypage?tab=records",
    loginMessage: "로그인하면 내가 남긴 기록을 한곳에서 모아 볼 수 있어요.",
    icon: RecordsIcon,
  },
  {
    key: "taste",
    label: "입맛 분석",
    href: "/mypage?tab=taste",
    loginMessage: "로그인하고 기록을 남기면 내 입맛을 분석해 드려요.",
    icon: TasteIcon,
  },
  {
    key: "recommend",
    label: "추천 매장",
    soon: {
      title: "추천 매장은 준비 중이에요",
      message:
        "내 입맛 데이터를 바탕으로 예상 별점 기반 맛집을 추천해 드릴 예정이에요. 미리 기록을 쌓아두면 오픈 시 더 정확하게 추천받을 수 있어요!",
    },
    icon: RecommendIcon,
  },
  {
    key: "matply",
    label: "맛플리",
    soon: {
      title: "맛플리는 준비 중이에요",
      message: "상황별·테마별 나만의 맛집 리스트를 만들고 공유하는 '맛플리' 기능을 준비 중이에요. 조금만 기다려 주세요!",
    },
    icon: PlaylistIcon,
  },
];

/**
 * 홈 4열 퀵 메뉴 (카테고리 아래 · '최근 기록이 올라온 매장' 위).
 * 나의 기록 · 입맛 분석 → 마이페이지 해당 탭 (비로그인이면 로그인 안내) / 추천 매장 · 맛플리 → 준비중 안내
 */
export default function HomeQuickMenu() {
  const router = useRouter();
  const [loginPrompt, setLoginPrompt] = useState<{ message: string; next: string } | null>(null);
  const [soon, setSoon] = useState<{ title: string; message: string } | null>(null);

  async function open(item: Item) {
    if ("soon" in item) return setSoon(item.soon);
    // 기기에 저장된 로그인 정보만 확인 (마이페이지와 같은 방식)
    const { data } = await createClient().auth.getSession();
    if (!data.session) return setLoginPrompt({ message: item.loginMessage, next: item.href });
    router.push(item.href);
  }

  return (
    <nav aria-label="바로가기">
      {/* 위 카테고리 영역과 확실히 나누는 섹션 구분 바 (프레임 전체 폭) */}
      <div className="h-2 bg-neutral-100" aria-hidden />
      <ul className="grid grid-cols-4 px-3 pb-2 pt-4">
        {ITEMS.map((item) => {
          const isSoon = "soon" in item;
          return (
            <li key={item.key}>
              <button
                type="button"
                onClick={() => open(item)}
                className="flex w-full flex-col items-center gap-1.5 py-2 transition-transform active:scale-95"
              >
                {/* 배경 패드 없이 그래픽만 */}
                <span className="relative block">
                  {item.icon}
                  {isSoon && (
                    <span className="absolute -right-3 -top-1 rounded-full bg-orange-500 px-1 text-[8.5px] font-bold leading-[13px] text-white ring-2 ring-white">
                      준비중
                    </span>
                  )}
                </span>
                <span className="text-[12px] font-medium text-gray-800">{item.label}</span>
              </button>
            </li>
          );
        })}
      </ul>

      {/* 로그인 안내: 홈은 길게 스크롤되므로 화면에 고정된 430px 칸 안에 띄운다 */}
      {loginPrompt && (
        <div className="fixed inset-0 z-[60] mx-auto max-w-[430px]">
          <LoginRequiredDialog {...loginPrompt} onClose={() => setLoginPrompt(null)} />
        </div>
      )}

      {soon && <SoonDialog {...soon} onClose={() => setSoon(null)} />}
    </nav>
  );
}

/** 준비중 기능 안내 (바텀시트) — 홈 상단 [5.0] 탭에서도 쓴다 */
export function SoonDialog({ title, message, onClose }: { title: string; message: string; onClose: () => void }) {
  return (
    <div
      className="fixed inset-0 z-[60] mx-auto flex max-w-[430px] items-end bg-black/40"
      role="dialog"
      aria-modal
      aria-label={title}
      onClick={onClose}
    >
      <div
        className="w-full rounded-t-3xl bg-white px-6 pb-[calc(1.5rem+env(safe-area-inset-bottom))] pt-6"
        onClick={(e) => e.stopPropagation()}
      >
        <span className="inline-flex rounded-full bg-orange-50 px-2.5 py-1 text-[11px] font-semibold text-orange-600">
          준비중
        </span>
        <h2 className="mt-3 text-lg font-bold text-gray-900">{title}</h2>
        <p className="mt-2 text-sm leading-relaxed text-gray-500">{message}</p>
        <button
          type="button"
          onClick={onClose}
          className="mt-6 h-12 w-full rounded-xl bg-orange-500 text-sm font-semibold text-white active:bg-orange-600"
        >
          기대할게요
        </button>
      </div>
    </div>
  );
}
