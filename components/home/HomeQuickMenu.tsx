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
  href: string;
  /** 없으면 비로그인도 바로 이동 */
  loginMessage?: string;
};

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

/** 핵심 메뉴 3개: 내 기록 → 맛플리(비로그인도 가능) → 입맛 분석(기록이 쌓여야 열림) 순 */
const ITEMS: Item[] = [
  {
    key: "records",
    label: "나의 기록",
    href: "/mypage?tab=records",
    loginMessage: "로그인하면 내가 남긴 기록을 한곳에서 모아 볼 수 있어요.",
    icon: RecordsIcon,
  },
  {
    key: "matply",
    label: "맛플리",
    href: "/matply",
    icon: PlaylistIcon,
  },
  {
    key: "taste",
    label: "입맛 분석",
    href: "/mypage?tab=taste",
    loginMessage: "로그인하고 기록을 남기면 내 입맛을 분석해 드려요.",
    icon: TasteIcon,
  },
];

/**
 * 홈 3열 퀵 메뉴 (카테고리 아래 · '요즘 핫한 최근 기록' 위).
 * 나의 기록 · 입맛 분석 → 마이페이지 해당 탭 (비로그인이면 로그인 안내) / 맛플리 → /matply (비로그인도 가능)
 * '추천 매장'(준비중)은 홈 다이어트로 숨겼다 — 오픈하면 ITEMS 에 다시 넣는다.
 */
export default function HomeQuickMenu() {
  const router = useRouter();
  const [loginPrompt, setLoginPrompt] = useState<{ message: string; next: string } | null>(null);

  async function open(item: Item) {
    if (!item.loginMessage) return router.push(item.href);
    // 기기에 저장된 로그인 정보만 확인 (마이페이지와 같은 방식)
    const { data } = await createClient().auth.getSession();
    if (!data.session) return setLoginPrompt({ message: item.loginMessage, next: item.href });
    router.push(item.href);
  }

  return (
    <nav aria-label="바로가기">
      {/* 위 카테고리 영역과 확실히 나누는 섹션 구분 바 (프레임 전체 폭) */}
      <div className="h-2 bg-gray-100" aria-hidden />
      <ul className="grid grid-cols-3 px-3 pb-2 pt-4">
        {ITEMS.map((item) => (
          <li key={item.key}>
            <button
              type="button"
              onClick={() => open(item)}
              className="flex w-full flex-col items-center gap-1.5 py-2 transition-transform active:scale-95"
            >
              {/* 배경 패드 없이 그래픽만 */}
              <span className="block">{item.icon}</span>
              <span className="text-[12px] font-medium text-gray-800">{item.label}</span>
            </button>
          </li>
        ))}
      </ul>

      {/* 로그인 안내: 홈은 길게 스크롤되므로 화면에 고정된 430px 칸 안에 띄운다 */}
      {loginPrompt && (
        <div className="fixed inset-0 z-[60] mx-auto max-w-[430px]">
          <LoginRequiredDialog {...loginPrompt} onClose={() => setLoginPrompt(null)} />
        </div>
      )}
    </nav>
  );
}
