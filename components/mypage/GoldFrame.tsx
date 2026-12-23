import { Star } from "lucide-react";
import ExpandableText from "@/components/ui/ExpandableText";

/**
 * 명예의 전당 금박 액자: 샴페인 골드 ~ 딥 브론즈 금속성 사선 그라데이션 외곽 프레임
 * + 얇은 아이보리 매트(이중 테두리) + 은은한 입체 그림자. 사진이 없으면 크림 · 파치먼트 톤의 '아카이브 카드'(ArchiveCard)로 바뀐다.
 * 크기(className)는 바깥에서 정한다 — 예: "aspect-[3/4] w-full".
 */

/** 금박 테두리 · 매트는 사진이 또렷하게 보이도록 얇게 (한 단계 슬림화: sm 3→2px · md 4→3px · lg 10→7px, 매트도 한 단계씩) */
const SIZES = {
  /** 5칸 그리드 썸네일 */
  sm: { frame: "p-[2px] rounded-[3px]", mat: "p-[1.5px]" },
  /** 목록 한 줄 썸네일 (64px 안팎) */
  md: { frame: "p-[3px] rounded-[4px]", mat: "p-[2px]" },
  /** 시상식 스포트라이트 */
  lg: { frame: "p-[7px] rounded-[5px]", mat: "p-[5px]" },
} as const;

/** 금속 결: 밝은 샴페인 → 골드 → 딥 브론즈를 사선으로 몇 번 반사시켜 광택처럼 */
const METAL =
  "bg-[linear-gradient(135deg,#f6e7bd_0%,#d8b46a_16%,#9c7232_34%,#e9d199_50%,#b88a42_66%,#6e4c1c_84%,#c9a35a_100%)]";

export default function GoldFrame({
  photo,
  name,
  note,
  size = "sm",
  className = "",
}: {
  photo: string | null;
  /** 사진이 없을 때 카드 안에 쓸 상호명 (lg 만 — 작은 썸네일은 바로 옆·아래에 이름이 있다) */
  name: string;
  /** 사진이 없을 때 카드 안에 쓸 한 줄 평 (lg 만) */
  note?: string | null;
  size?: keyof typeof SIZES;
  className?: string;
}) {
  if (!photo) return <ArchiveCard name={name} note={note} large={size === "lg"} className={className} />;
  const s = SIZES[size];
  return (
    <div
      className={`${METAL} ${s.frame} shadow-[inset_0_1px_0_rgba(255,248,225,0.7),inset_0_-1px_0_rgba(70,45,10,0.45),0_6px_14px_-6px_rgba(30,20,5,0.4),0_1px_3px_rgba(30,20,5,0.22)] ${className}`}
    >
      {/* 안쪽 매트: 아이보리 + 금박과 맞닿는 얇은 선 */}
      <div className={`h-full w-full bg-[#f7f1e3] ${s.mat} shadow-[inset_0_0_0_1px_rgba(110,76,28,0.45)]`}>
        <div className="relative h-full w-full overflow-hidden shadow-[0_0_0_1px_rgba(110,76,28,0.3)]">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={photo} alt="" className="h-full w-full object-cover" />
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

/**
 * 사진 없는 5.0 슬롯: 얇은 샴페인 골드 선 + 크림 → 웜 골드 그라데이션 위 스푼·별 심볼.
 * 작은 썸네일은 심볼과 5.0 만, 큰 카드(large)는 상호명 · ★ 5.0 · 한 줄 평까지 잡지 한 면처럼.
 */
function ArchiveCard({
  name,
  note,
  large,
  className,
}: {
  name: string;
  note?: string | null;
  large: boolean;
  className: string;
}) {
  return (
    <div
      className={`rounded-[4px] bg-[linear-gradient(135deg,#f0deb0_0%,#c9a35a_48%,#ecd9a8_100%)] p-px shadow-[0_6px_14px_-8px_rgba(120,80,20,0.45)] ${className}`}
    >
      <div className="relative flex h-full w-full flex-col items-center justify-center overflow-hidden rounded-[3px] bg-[radial-gradient(ellipse_120%_90%_at_50%_8%,#fffaf0_0%,#fbeed6_52%,#f3d3a4_100%)] text-center">
        {/* 안쪽 얇은 엠버 선 */}
        <span
          aria-hidden
          className={`pointer-events-none absolute rounded-[2px] border border-[#b07a35]/30 ${large ? "inset-3" : "inset-[3px]"}`}
        />
        {large ? (
          <div className="flex max-h-full w-full flex-col items-center overflow-y-auto px-8 py-6">
            <SpoonStar className="h-14" />
            <p className="mt-5 line-clamp-3 text-balance break-keep font-serif text-[26px] font-semibold leading-[1.2] tracking-tight text-[#3b2a18]">
              {name}
            </p>
            <p className="mt-3 flex items-center gap-1.5 font-serif text-[15px] font-semibold lining-nums tabular-nums text-[#8a5a1c]">
              <Star size={13} className="fill-current" aria-hidden /> 5.0
            </p>
            {note && (
              <>
                <span aria-hidden className="mt-5 h-px w-10 bg-[#b07a35]/50" />
                {/* 펼치면 카드 안에서 스크롤 (액자 크기는 그대로) */}
                <ExpandableText
                  maxLines={4}
                  wrapperClassName="mt-5 w-full"
                  className="text-balance break-keep text-center font-serif text-[15px] leading-relaxed text-[#5c4630]"
                  iconClassName="text-[#8a5a1c]"
                >
                  &ldquo;{note}&rdquo;
                </ExpandableText>
              </>
            )}
          </div>
        ) : (
          <>
            <SpoonStar className="h-[46%] max-h-12" />
            <p className="mt-1 font-serif text-[11px] font-semibold leading-none lining-nums tabular-nums text-[#8a5a1c]">5.0</p>
          </>
        )}
      </div>
    </div>
  );
}

/** 스푼 머리 안에 작은 별 — 선으로만 그린 심볼 */
function SpoonStar({ className }: { className: string }) {
  return (
    <svg viewBox="0 0 24 48" fill="none" className={`w-auto ${className}`} aria-hidden>
      <path
        d="M12 2.5c5 0 8.2 4.4 8.2 10 0 5-2.9 8.6-6.6 9.6l.9 20.4a2.5 2.5 0 0 1-5 0l.9-20.4c-3.7-1-6.6-4.6-6.6-9.6 0-5.600 3.200-10 8.200-10z"
        fill="#fffaf0"
        fillOpacity="0.7"
        stroke="#a8742f"
        strokeWidth="1.2"
        strokeLinejoin="round"
      />
      <path
        d="M12 7.300l1.470 3.180 3.480.42-2.570 2.380.68 3.440L12 15l-3.060 1.720.68-3.440-2.570-2.380 3.480-.42z"
        fill="#d97a1e"
      />
    </svg>
  );
}
