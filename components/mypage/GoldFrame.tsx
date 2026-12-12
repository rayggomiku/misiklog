/**
 * 명예의 전당 금박 액자: 샴페인 골드 ~ 딥 브론즈 금속성 사선 그라데이션 외곽 프레임
 * + 얇은 아이보리 매트(이중 테두리) + 은은한 입체 그림자. 사진이 없으면 액자 안에 타이포그래피 폴백.
 * 크기(className)는 바깥에서 정한다 — 예: "aspect-[3/4] w-full".
 */

/** 금박 테두리 · 매트는 사진이 또렷하게 보이도록 얇게 (한 단계 슬림화: sm 3→2px · md 4→3px · lg 10→7px, 매트도 한 단계씩) */
const SIZES = {
  /** 5칸 그리드 썸네일 */
  sm: { frame: "p-[2px] rounded-[3px]", mat: "p-[1.5px]", fallback: "text-[10px] leading-tight", star: "text-[8px]" },
  /** 목록 한 줄 썸네일 (64px 안팎) */
  md: { frame: "p-[3px] rounded-[4px]", mat: "p-[2px]", fallback: "text-[11px] leading-tight", star: "text-[9px]" },
  /** 시상식 스포트라이트 */
  lg: { frame: "p-[7px] rounded-[5px]", mat: "p-[5px]", fallback: "text-[26px] leading-[1.15]", star: "text-xs" },
} as const;

/** 금속 결: 밝은 샴페인 → 골드 → 딥 브론즈를 사선으로 몇 번 반사시켜 광택처럼 */
const METAL =
  "bg-[linear-gradient(135deg,#f6e7bd_0%,#d8b46a_16%,#9c7232_34%,#e9d199_50%,#b88a42_66%,#6e4c1c_84%,#c9a35a_100%)]";

export default function GoldFrame({
  photo,
  name,
  size = "sm",
  className = "",
}: {
  photo: string | null;
  /** 사진이 없을 때 액자 안에 쓸 상호명 */
  name: string;
  size?: keyof typeof SIZES;
  className?: string;
}) {
  const s = SIZES[size];
  return (
    <div
      className={`${METAL} ${s.frame} shadow-[inset_0_1px_0_rgba(255,248,225,0.7),inset_0_-1px_0_rgba(70,45,10,0.45),0_6px_14px_-6px_rgba(30,20,5,0.4),0_1px_3px_rgba(30,20,5,0.22)] ${className}`}
    >
      {/* 안쪽 매트: 아이보리 + 금박과 맞닿는 얇은 선 */}
      <div className={`h-full w-full bg-[#f7f1e3] ${s.mat} shadow-[inset_0_0_0_1px_rgba(110,76,28,0.45)]`}>
        <div className="relative h-full w-full overflow-hidden shadow-[0_0_0_1px_rgba(110,76,28,0.3)]">
          {photo ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={photo} alt="" className="h-full w-full object-cover" />
          ) : (
            // 사진 없음: 깊은 벨벳 바탕 위 샴페인 골드 상호명 + ★ 5.0
            <div className="flex h-full w-full flex-col items-center justify-center gap-1 bg-[radial-gradient(ellipse_at_50%_20%,#2a1f1a_0%,#141010_70%)] px-1.5 text-center">
              <span className={`line-clamp-3 break-keep font-serif font-semibold text-[#DFC58E] ${s.fallback}`}>{name}</span>
              <span className={`font-serif tracking-[0.2em] text-[#DFC58E]/70 ${s.star}`}>★ 5.0</span>
            </div>
          )}
          {/* 유리 반사 한 줄 (아주 옅게) */}
          <span
            className="pointer-events-none absolute inset-0 bg-[linear-gradient(125deg,rgba(255,255,255,0.14)_0%,transparent_32%)]"
            aria-hidden
          />
        </div>
      </div>
    </div>
  );
}
