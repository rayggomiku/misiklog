import type { ReactNode } from "react";
import Link from "next/link";
import { Lock, Zap } from "lucide-react";

/** [입맛 분석] 이 열리는 최소 리뷰 수 */
export const TASTE_UNLOCK_COUNT = 10;

/**
 * 입맛 분석 잠금: 리뷰가 10개 미만이면 내용을 흐리게(클릭 불가) 깔아 두고 잠금 안내 카드를 띄운다.
 * 10개 이상이면 children 을 그대로 보여준다.
 */
export default function TasteLock({ reviewCount, children }: { reviewCount: number; children: ReactNode }) {
  if (reviewCount >= TASTE_UNLOCK_COUNT) return <>{children}</>;

  const remaining = TASTE_UNLOCK_COUNT - reviewCount;
  return (
    <div className="relative min-h-[440px]">
      {/* 미리보기 (흐리게, 누를 수 없음) */}
      <div className="pointer-events-none select-none blur-sm" aria-hidden inert>
        {children}
      </div>

      {/* 잠금 안내 카드 */}
      <div className="absolute inset-x-0 top-10 flex justify-center px-2">
        <div className="w-full max-w-[340px] rounded-3xl bg-white/95 p-6 text-center shadow-[0_10px_40px_rgba(0,0,0,0.12)] ring-1 ring-gray-100 backdrop-blur">
          <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-orange-50 text-orange-500">
            <Lock size={22} />
          </span>
          <p className="mt-3 text-[17px] font-bold text-gray-900">별점 {TASTE_UNLOCK_COUNT}개부터 내 입맛 분석이 열려요</p>

          <div className="mt-4 flex items-center gap-3">
            <div
              className="h-2 flex-1 overflow-hidden rounded-full bg-gray-100"
              role="progressbar"
              aria-valuemin={0}
              aria-valuemax={TASTE_UNLOCK_COUNT}
              aria-valuenow={reviewCount}
            >
              <div
                className="h-full rounded-full bg-orange-500 transition-[width]"
                style={{ width: `${(reviewCount / TASTE_UNLOCK_COUNT) * 100}%` }}
              />
            </div>
            <span className="shrink-0 text-sm font-bold tabular-nums text-gray-900">
              {reviewCount} <span className="font-normal text-gray-400">/ {TASTE_UNLOCK_COUNT}</span>
            </span>
          </div>
          <p className="mt-2 text-xs leading-relaxed text-gray-500">
            현재 {reviewCount} / {TASTE_UNLOCK_COUNT}개 · <b className="text-orange-600">{remaining}곳</b>만 더 평가하면 0.1점 단위
            칭호와 입맛 분석을 볼 수 있어요!
          </p>

          <Link
            href="/write?quick=1"
            className="mt-5 flex h-12 w-full items-center justify-center gap-1.5 rounded-xl bg-orange-500 text-sm font-semibold text-white active:bg-orange-600"
          >
            <Zap size={16} className="fill-white" /> 빠른 별점 매기러 가기
          </Link>
        </div>
      </div>
    </div>
  );
}
