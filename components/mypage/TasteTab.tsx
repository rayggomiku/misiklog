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
 * [입맛 분석] 탭 — 핵심 요약만: 내 미식 MBTI → 별점 분포(+ 평균 별점 칭호) → [내 미식 스토리 펼치기 ›].
 * 나머지 분석은 [내 미식 스토리 펼치기] 의 "{닉네임}님의 입맛 리포트" (TasteDetail, 챕터별 풀페이지 스냅).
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
      <div className="rounded-3xl bg-gradient-to-b from-orange-50/70 to-white px-4 py-12 text-center">
        <p className="text-sm font-medium text-gray-600">아직 분석할 기록이 없어요</p>
        <p className="mt-1 text-xs text-gray-400">
          {isMine ? "기록을 남기면 나만의 입맛 분석이 채워져요" : "기록이 쌓이면 미식 MBTI와 별점 분포가 채워져요"}
        </p>
      </div>
    );
  }

  const rt = ratingTitle(a.average);
  const mbtiLabel = isMine ? "내 미식 MBTI" : nickname ? `${nickname}님의 미식 MBTI` : "미식 MBTI";
  const mbtiPending = !isMine && reviews.length < TASTE_UNLOCK_COUNT;

  return (
    <div className="flex flex-col gap-3">
      {mbtiPending ? (
        // 다른 사람: 기록이 모자라면 MBTI 는 아직 만들어지는 중 (잠금 · 빠른 별점 권유 없이 담백하게)
        <section className="rounded-3xl bg-gradient-to-br from-orange-100/80 via-amber-50 to-rose-50/60 px-5 py-6">
          <p className="text-xs font-medium tracking-wide text-orange-500">{mbtiLabel}</p>
          <p className="mt-2 text-lg font-extrabold tracking-tight text-gray-900">아직 만들어지는 중이에요</p>
          <p className="mt-1.5 text-sm leading-relaxed text-gray-600">
            기록이 {TASTE_UNLOCK_COUNT}개 쌓이면 미식 MBTI가 열려요{" "}
            <span className="tabular-nums text-gray-400">
              ({reviews.length}/{TASTE_UNLOCK_COUNT})
            </span>
          </p>
        </section>
      ) : (
      /* 미식 MBTI — 박스·그림자 없이 은은한 그라데이션 + 타이포그래피 */
      <section className="rounded-3xl bg-gradient-to-br from-orange-100/80 via-amber-50 to-rose-50/60 px-5 pb-6 pt-6">
        <p className="text-xs font-medium tracking-wide text-orange-500">{mbtiLabel}</p>
        {/* 영문 유형 코드는 화면에 보이지 않음 (판정용 내부 값) */}
        <p className="mt-2 text-[24px] font-extrabold leading-tight tracking-tight text-gray-900">{mbti.name}</p>
        <p className="mt-1.5 text-sm leading-relaxed text-gray-600">{mbti.line}</p>

        <ul className="mt-6 flex flex-col gap-4">
          {mbti.axes.map((axis) => (
            <AxisRow key={axis.key} axis={axis} />
          ))}
        </ul>
        <p className="mt-4 text-[11px] text-gray-400">평가 성향 · 방문 활동 · 사진/메뉴 제보를 함께 보고 정해져요</p>
      </section>
      )}

      {/* 별점 분포 — 제목 바로 아래에 평균 별점 칭호 */}
      <RatingChart ratings={a.ratings}>
        {rt && (
          <p className="mt-2 text-lg font-extrabold leading-snug tracking-tight text-gray-900">
            {rt.title}
            <span className="ml-1.5 text-xs font-medium text-gray-400">평균 {rt.score}점의 칭호</span>
          </p>
        )}
      </RatingChart>

      {/* 나머지 분석 → 입맛 리포트 (풀페이지) — 별점 분포와 간격을 두고, 진한 오렌지 카드로 한눈에 보이게. 내 것만 */}
      {isMine && (
      <button
        type="button"
        onClick={() => setDetailOpen(true)}
        className="mt-3 flex min-h-[72px] items-center gap-3 rounded-2xl bg-gradient-to-r from-orange-500 to-amber-500 px-5 py-4 text-left text-white shadow-[0_6px_18px_rgba(234,88,12,0.25)] transition-transform active:scale-[0.98] active:from-orange-600 active:to-amber-600"
      >
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-white/20 text-xl" aria-hidden>
          📖
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-base font-extrabold tracking-tight">내 미식 스토리 펼치기</span>
          <span className="mt-0.5 block truncate text-xs text-white/85">
            {nickname ? `${nickname}님의 입맛 리포트` : "나의 입맛 리포트"} · 최애 장르 · 인생 맛집 · 미식 흐름
          </span>
        </span>
        <ChevronRight size={22} strokeWidth={2.5} className="shrink-0 text-white" />
      </button>
      )}

      {detailOpen && (
        <TasteDetail a={a} mbti={mbti} reviews={reviews} nickname={nickname} onClose={() => setDetailOpen(false)} />
      )}
    </div>
  );
}

/** MBTI 성향 축 한 줄: 왼쪽 성향 ← 얇은 막대 → 오른쪽 성향 (더 가까운 쪽 굵게) */
function AxisRow({ axis }: { axis: MbtiAxis }) {
  const leftWins = axis.leftScore >= 50;
  const leftPct = Math.round(axis.leftScore);
  return (
    <li>
      <div className="flex items-center justify-between text-[13px]">
        <span className={leftWins ? "font-bold text-gray-900" : "text-gray-400"}>{axis.left.name}</span>
        <span className="text-[11px] text-gray-400">{axis.title}</span>
        <span className={leftWins ? "text-gray-400" : "font-bold text-gray-900"}>{axis.right.name}</span>
      </div>
      {/* 가운데(50)를 기준으로 기운 쪽만 채운다 */}
      <div className="relative mt-2 h-1.5 overflow-hidden rounded-full bg-white/80" aria-hidden>
        <span className="absolute inset-y-0 left-1/2 w-px bg-orange-200" />
        <span
          className="absolute inset-y-0 rounded-full bg-gradient-to-r from-orange-400 to-amber-400"
          style={leftWins ? { right: "50%", width: `${leftPct - 50}%` } : { left: "50%", width: `${50 - leftPct}%` }}
        />
      </div>
      <p className="mt-1 text-[11px] text-gray-500">{axis.detail}</p>
    </li>
  );
}
