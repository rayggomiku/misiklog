"use client";

import { useEffect, useMemo, useState } from "react";
import { ChevronRight } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { ratingTitle } from "@/lib/ratingTitles";
import { isMissingSchema } from "@/lib/placeMenus";
import { analyzeTaste, tasteMbti, type Contributions, type MbtiAxis } from "@/lib/tasteAnalysis";
import RatingChart from "@/components/mypage/RatingChart";
import TasteDetail from "@/components/mypage/TasteDetail";
import { TASTE_UNLOCK_COUNT } from "@/components/mypage/TasteLock";
import type { MyReview } from "@/components/mypage/MyReviewList";

/**
 * [입맛 분석] 탭 — 핵심 요약만: 내 미식 MBTI → 별점 분포(+ 평균 별점 칭호) → [내 분석 더보기 ›].
 * 나머지 분석은 [내 분석 더보기] 의 "{닉네임}님의 입맛 리포트" (TasteDetail, 챕터별 풀페이지 스냅).
 * 기간 한정이 아니라 지금까지의 모든 기록으로 늘 새로 계산한다.
 * isMine=false(다른 사람 프로필): "{닉네임}님의 미식 MBTI" · 별점 분포만. 리포트 버튼은 없고,
 * 기록이 TASTE_UNLOCK_COUNT 개 미만이면 MBTI 자리에 '아직 만들어지는 중' 안내를 띄운다 (별점 분포는 그대로).
 */
export default function TasteTab({
  userId,
  reviews,
  isMine = true,
}: {
  userId: string;
  reviews: MyReview[];
  isMine?: boolean;
}) {
  const [contrib, setContrib] = useState<Contributions>({ menus: 0, menuPhotos: 0 });
  const [nickname, setNickname] = useState<string>("");
  const [detailOpen, setDetailOpen] = useState(false);

  // 메뉴 등록 · 메뉴판 사진 제보 수 (MBTI 기록 스타일 · 리포트용, 테이블이 없으면 0) + 리포트 제목용 닉네임
  useEffect(() => {
    let cancelled = false;
    const supabase = createClient();
    const count = async (table: "place_menus" | "place_menu_photos", column: string) => {
      const { count: n, error } = await supabase.from(table).select("id", { count: "exact", head: true }).eq(column, userId);
      if (error && !isMissingSchema(error)) console.error(`[TasteTab] ${table} 수 조회 실패`, error);
      return n ?? 0;
    };
    Promise.all([
      count("place_menus", "created_by"),
      count("place_menu_photos", "user_id"),
      supabase.from("users").select("nickname").eq("id", userId).maybeSingle<{ nickname: string | null }>(),
    ]).then(([menus, menuPhotos, userRes]) => {
      if (cancelled) return;
      setContrib({ menus, menuPhotos });
      if (userRes.error) console.error("[TasteTab] 닉네임 조회 실패", userRes.error);
      setNickname(userRes.data?.nickname ?? "");
    });
    return () => {
      cancelled = true;
    };
  }, [userId]);

  const a = useMemo(() => analyzeTaste(reviews, contrib), [reviews, contrib]);
  const mbti = useMemo(() => tasteMbti(a), [a]);

  if (reviews.length === 0) {
    return (
      <div className="-mx-5 -mt-4 bg-[linear-gradient(180deg,#FFFFFF_0px,#FFF8F5_160px,#FFFAF8_60%,#FFFFFF_100%)] px-6 py-16">
        <p className="text-[20px] font-bold tracking-tight text-neutral-900">아직 분석할 기록이 없어요</p>
        <p className="mt-2 text-[14px] leading-relaxed text-neutral-600">
          {isMine ? "기록을 남기면 나만의 입맛 분석이 채워져요" : "기록이 쌓이면 미식 MBTI와 별점 분포가 채워져요"}
        </p>
      </div>
    );
  }

  const rt = ratingTitle(a.average);
  const mbtiLabel = isMine ? "내 미식 MBTI" : nickname ? `${nickname}님의 미식 MBTI` : "미식 MBTI";
  const mbtiPending = !isMine && reviews.length < TASTE_UNLOCK_COUNT;

  return (
    // 박스 없이 화면 폭 그대로: 흰 바탕에서 시작해 아주 연한 피치빛이 스쳤다 사라지는 MBTI → 별점 분포 → 리포트
    <div className="-mx-5 -mt-4">
      <section className="bg-[linear-gradient(180deg,#FFFFFF_0px,#FFF8F5_160px,#FFFAF8_60%,#FFFFFF_100%)] px-6 pb-10 pt-8">
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-[15px] font-semibold text-neutral-600">{mbtiLabel}</h2>
          {/* 맨 아래까지 내리지 않아도 리포트를 여는 옅은 바로가기 (내 것만) */}
          {isMine && (
            <button
              type="button"
              onClick={() => setDetailOpen(true)}
              className="-my-3 -mr-2 flex h-11 shrink-0 items-center gap-0.5 pl-3 pr-1 text-[13px] text-neutral-500 transition-transform duration-[160ms] ease-[cubic-bezier(0.23,1,0.32,1)] active:scale-[0.97] motion-reduce:transition-none"
            >
              분석 더보기 <ChevronRight size={15} aria-hidden />
            </button>
          )}
        </div>
        {mbtiPending ? (
          // 다른 사람: 기록이 모자라면 MBTI 는 아직 만들어지는 중 (잠금 · 빠른 별점 권유 없이 담백하게)
          <>
            <p className="mt-3 text-[26px] font-bold leading-tight tracking-tight text-neutral-900">아직 만들어지는 중이에요</p>
            <p className="mt-2.5 text-[15px] leading-relaxed text-neutral-600">
              기록이 {TASTE_UNLOCK_COUNT}개 쌓이면 미식 MBTI가 열려요{" "}
              <span className="tabular-nums">
                ({reviews.length}/{TASTE_UNLOCK_COUNT})
              </span>
            </p>
          </>
        ) : (
          <>
            {/* 영문 유형 코드는 화면에 보이지 않음 (판정용 내부 값) */}
            <p className="mt-3 text-balance break-keep text-[30px] font-bold leading-[1.2] tracking-[-0.03em] text-neutral-900">{mbti.name}</p>
            <p className="mt-3 break-keep text-[15px] leading-relaxed text-neutral-600">{mbti.line}</p>

            <ul className="mt-9 flex flex-col gap-8">
              {mbti.axes.map((axis) => (
                <AxisRow key={axis.key} axis={axis} />
              ))}
            </ul>
            <p className="mt-8 text-[12px] leading-relaxed text-neutral-500">평가 성향 · 방문 활동 · 사진/메뉴 제보를 함께 보고 정해져요</p>
          </>
        )}
      </section>

      {/* 별점 분포 — 제목 바로 아래에 평균 별점 칭호 */}
      <RatingChart ratings={a.ratings}>
        {rt && (
          <>
            <p className="mt-3 text-balance break-keep text-[22px] font-bold leading-snug tracking-tight text-neutral-900">{rt.title}</p>
            <p className="mt-1 text-[13px] text-neutral-500">평균 {rt.score}점에게 주는 칭호</p>
          </>
        )}
      </RatingChart>

      {/* 나머지 분석 → 입맛 리포트 (풀페이지). 연한 피치 면 + 오렌지 화살표. 내 것만 */}
      {isMine && (
        <div className="px-6 pb-4">
          <button
            type="button"
            onClick={() => setDetailOpen(true)}
            className="flex min-h-[80px] w-full items-center gap-4 rounded-2xl bg-[#FFEEE1] px-5 py-4 text-left text-neutral-900 transition-transform duration-[160ms] ease-[cubic-bezier(0.23,1,0.32,1)] motion-reduce:transition-none active:scale-[0.98]"
          >
            <span className="min-w-0 flex-1">
              <span className="block text-[18px] font-bold tracking-tight">내 분석 더보기</span>
              <span className="mt-1 block break-keep text-[13px] leading-snug text-neutral-600">
                최애 장르 · 인생 맛집 · 미식 흐름
              </span>
            </span>
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-orange-500 text-white" aria-hidden>
              <ChevronRight size={20} />
            </span>
          </button>
        </div>
      )}

      {detailOpen && (
        <TasteDetail a={a} mbti={mbti} reviews={reviews} nickname={nickname} onClose={() => setDetailOpen(false)} />
      )}
    </div>
  );
}

/** MBTI 성향 축 한 줄: 오렌지 한 색 트랙(가운데만 살짝 연하게) + 얇은 테두리의 흰 원이 내 위치. 더 가까운 쪽 라벨에 비율(%) */
function AxisRow({ axis }: { axis: MbtiAxis }) {
  const leftWins = axis.leftScore >= 50;
  const win = leftWins ? "left" : "right";
  const percent = Math.round(leftWins ? axis.leftScore : 100 - axis.leftScore);
  // 왼쪽 성향이 강할수록 마커가 왼쪽으로
  const at = Math.min(100, Math.max(0, 100 - axis.leftScore));
  const label = (side: "left" | "right") =>
    side === win ? (
      <span className="text-[16px] font-bold text-[#B8480A]">
        {axis[side].name} <span className="tabular-nums">{percent}%</span>
      </span>
    ) : (
      <span className="text-[14px] text-neutral-500">{axis[side].name}</span>
    );
  return (
    <li>
      <p className="text-[13px] text-neutral-500">{axis.title}</p>
      <div className="mt-1 flex items-baseline justify-between gap-3">
        {label("left")}
        {label("right")}
      </div>
      {/* 마커가 양 끝에서 잘리지 않게 트랙 안쪽 11px 범위에서만 움직인다 */}
      <div
        className="relative mt-2.5 h-2.5 rounded-full bg-[linear-gradient(90deg,#FFB37A_0%,#FFD3B0_50%,#FFB37A_100%)] px-[11px]"
        aria-hidden
      >
        <div className="relative h-full">
          <span
            className="absolute top-1/2 h-5 w-5 -translate-x-1/2 -translate-y-1/2 rounded-full border-[2.5px] border-[#EA6A12] bg-white shadow-[0_2px_5px_rgba(23,23,23,0.12)]"
            style={{ left: `${at}%` }}
          />
        </div>
      </div>
      <p className="mt-3 text-[12px] leading-relaxed text-neutral-500">{axis.detail}</p>
    </li>
  );
}
