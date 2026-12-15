import type { ReactNode } from "react";
import Link from "next/link";
import { Zap } from "lucide-react";

/** [입맛 분석] 이 열리는 최소 리뷰 수 */
export const TASTE_UNLOCK_COUNT = 10;

/**
 * 입맛 분석 잠금: 리뷰가 10개 미만이면 내용을 흐리게(클릭 불가) 깔아 두고, 그 위에 카드 없이 진행 상황과 [빠른 별점 매기기] 를 바로 보여 준다.
 * 10개 이상이면 children 을 그대로 보여준다.
 */
export default function TasteLock({ reviewCount, children }: { reviewCount: number; children: ReactNode }) {
  if (reviewCount >= TASTE_UNLOCK_COUNT) return <>{children}</>;

  const remaining = TASTE_UNLOCK_COUNT - reviewCount;
  return (
    // 좌우 · 위 여백까지 덮어 탭 바로 아래부터 이어지게
    <div className="relative -mx-5 -mt-4 max-h-[640px] min-h-[500px] overflow-hidden px-5 pt-4">
      {/* 미리보기 (흐리게, 누를 수 없음) */}
      <div className="pointer-events-none select-none blur-[6px]" aria-hidden inert>
        {children}
      </div>

      {/* 흰 막: 글자가 또렷하게 읽히도록 가운데로 갈수록 진하게 */}
      <div className="absolute inset-0 bg-[linear-gradient(180deg,#FFFFFF_0%,rgba(255,250,248,0.74)_14%,rgba(255,255,255,0.82)_78%,#FFFFFF_100%)] px-6 pt-14">
        <p className="text-balance break-keep text-[26px] font-bold leading-[1.25] tracking-[-0.03em] text-neutral-900">
          {remaining}개만 더 남기면 내 입맛 분석이 열려요
        </p>
        <p className="mt-3 break-keep text-[15px] leading-relaxed text-neutral-600">
          별점 {TASTE_UNLOCK_COUNT}개부터 내 미식 MBTI와 별점 분포를 볼 수 있어요.
        </p>

        {/* 진행: 별점 1개 = 1칸 */}
        <div className="mt-8 flex items-center gap-4">
          <div
            className="flex flex-1 gap-1"
            role="progressbar"
            aria-label="입맛 분석까지 남긴 별점"
            aria-valuemin={0}
            aria-valuemax={TASTE_UNLOCK_COUNT}
            aria-valuenow={reviewCount}
          >
            {Array.from({ length: TASTE_UNLOCK_COUNT }, (_, i) => (
              <span key={i} className={`h-1.5 flex-1 rounded-full ${i < reviewCount ? "bg-orange-500" : "bg-[#EDEDED]"}`} />
            ))}
          </div>
          <span className="shrink-0 text-[15px] tabular-nums text-neutral-500">
            <b className="text-neutral-900">{reviewCount}</b> / {TASTE_UNLOCK_COUNT}
          </span>
        </div>

        {/* 빠른 별점 추천 → /write?quick=1 (다 매기면 [입맛 분석 보러 가기] 로 이 탭에 돌아온다) */}
        <div className="mt-10 border-t border-[#EDEDED] pt-6">
          <p className="text-[17px] font-bold text-neutral-900">가장 빠른 방법은 빠른 별점이에요</p>
          <p className="mt-1.5 break-keep text-[14px] leading-relaxed text-neutral-600">
            가 본 식당에 별점만 톡톡 누르면 끝이에요. 코멘트와 사진은 나중에 언제든 더할 수 있어요.
          </p>
          <Link
            href="/write?quick=1"
            className="mt-5 flex h-[52px] w-full items-center justify-center gap-1.5 rounded-xl bg-orange-500 text-[16px] font-semibold text-white transition-transform duration-[160ms] ease-[cubic-bezier(0.23,1,0.32,1)] motion-reduce:transition-none active:scale-[0.98]"
          >
            <Zap size={17} className="fill-current" aria-hidden /> 빠른 별점 매기기
          </Link>
        </div>
      </div>
    </div>
  );
}
