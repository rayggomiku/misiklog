"use client";

import { useEffect, useMemo, useRef, type ReactNode } from "react";
import Link from "next/link";
import { ChevronDown, X } from "lucide-react";
import { GLOBAL_CATEGORY } from "@/lib/categories";
import { pct, type TasteAnalysis, type tasteMbti } from "@/lib/tasteAnalysis";
import { formatVisitDate } from "@/lib/visitDate";
import { reviewPhotosOf } from "@/lib/reviewMedia";
import type { MyReview } from "@/components/mypage/MyReviewList";

/** 1위 카테고리별 한 줄 멘트 */
const CATEGORY_COMMENT: Record<string, string> = {
  한식: "밥심으로 사는 정통 한식파",
  고깃집: "불판 앞에서 진심이 되는 고기 마니아",
  "해산물·회": "바다 향을 따라가는 해산물 미식가",
  중식: "웍의 불맛을 사랑하는 중식 마니아",
  일식: "섬세한 한 점을 즐기는 일식 애호가",
  양식: "파스타와 스테이크 앞에서 진심인 양식파",
  치킨: "1인 1닭을 실천하는 치킨 마니아",
  햄버거: "번과 패티의 조화를 아는 버거 러버",
  피자: "치즈 늘어나는 한 조각에 행복한 피자파",
  카페: "커피 향 따라 다니는 카페 탐험가",
  분식: "떡볶이 앞에서 무장해제되는 분식러",
  술집: "좋은 안주와 한 잔을 아는 술자리 미식가",
  [GLOBAL_CATEGORY]: "국경을 넘나드는 글로벌 미식가",
};

const WEEKDAYS = ["일", "월", "화", "수", "목", "금", "토"];
const CHAPTERS = 6;

type Mbti = ReturnType<typeof tasteMbti>;

/** "2026-07" 키로 최근 n개월 (오래된 달 → 이번 달) */
function recentMonths(n: number) {
  const now = new Date();
  return Array.from({ length: n }, (_, i) => {
    const d = new Date(now.getFullYear(), now.getMonth() - (n - 1 - i), 1);
    return { key: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`, label: `${d.getMonth() + 1}월` };
  });
}

/** 리포트에만 쓰는 추가 계산 (리뷰는 최신 방문순으로 들어온다) */
function buildReport(reviews: MyReview[]) {
  // 매장마다 내 최신 리뷰 1개 (처음 만나는 것이 최신)
  const latestByPlace = new Map<string, MyReview>();
  const firstVisit = new Map<string, string>(); // 매장 → 처음 방문(가장 오래된 visited_at)
  for (const r of reviews) {
    if (!latestByPlace.has(r.place_id)) latestByPlace.set(r.place_id, r);
    const prev = firstVisit.get(r.place_id);
    if (!prev || r.visited_at < prev) firstVisit.set(r.place_id, r.visited_at);
  }
  const latest = [...latestByPlace.values()];

  // 인생 맛집 스포트라이트: 최근 5.0점 매장 → 없으면 가장 높은 별점 매장
  const spotlightReview =
    latest.find((r) => Number(r.rating) === 5) ??
    [...latest].sort((x, y) => Number(y.rating) - Number(x.rating))[0] ??
    null;
  const spotlight = spotlightReview
    ? (() => {
        const sameplace = reviews.filter((r) => r.place_id === spotlightReview.place_id);
        const photo =
          spotlightReview.hall_of_fame_photo_url ??
          sameplace.flatMap((r) => reviewPhotosOf(r))[0] ??
          spotlightReview.place?.image_url ??
          null;
        const note =
          spotlightReview.hall_of_fame_note?.trim() ||
          sameplace.map((r) => r.comment?.trim()).find(Boolean) ||
          null;
        return {
          placeId: spotlightReview.place_id,
          name: spotlightReview.place?.name ?? "삭제된 식당",
          rating: Number(spotlightReview.rating),
          photo,
          note,
        };
      })()
    : null;

  // 요일 · 최근 6개월 (날짜를 아는 기록만)
  const weekday = Array.from({ length: 7 }, () => 0);
  const monthCounts = new Map<string, number>();
  for (const r of reviews) {
    if (r.visited_precision === "none") continue;
    monthCounts.set(r.visited_at.slice(0, 7), (monthCounts.get(r.visited_at.slice(0, 7)) ?? 0) + 1);
    if (r.visited_precision === "day") weekday[new Date(`${r.visited_at.slice(0, 10)}T00:00:00`).getDay()]++;
  }
  const months = recentMonths(6).map((m) => ({ ...m, count: monthCounts.get(m.key) ?? 0 }));
  // 누적 탐험: 각 달 말까지 처음 가 본 매장 수
  const firstDates = [...firstVisit.values()];
  const cumulative = months.map((m) => ({ ...m, places: firstDates.filter((d) => d.slice(0, 7) <= m.key).length }));
  const since = firstDates.length ? firstDates.reduce((x, y) => (x < y ? x : y)) : null;

  return {
    spotlight,
    fiveCount: reviews.filter((r) => Number(r.rating) === 5).length,
    recent: reviews[0] ?? null,
    weekday,
    months,
    cumulative,
    since,
  };
}

/**
 * [더보기] "{닉네임}님의 입맛 리포트" — 세로 풀페이지 스냅 (챕터 6개, 마이페이지 위에 덮는 뷰).
 * 기간 결산이 아니라 지금까지의 기록으로 늘 새로 계산. 박스·테두리·그림자 없이 그라데이션 + 큰 글씨.
 * 휴대폰 뒤로가기로도 닫히도록 열 때 기록을 하나 쌓고, 닫을 때 되돌린다.
 */
export default function TasteDetail({
  a,
  mbti,
  reviews,
  nickname,
  onClose,
}: {
  a: TasteAnalysis;
  mbti: Mbti;
  reviews: MyReview[];
  nickname: string;
  onClose: () => void;
}) {
  const closedByBack = useRef(false);
  // 열릴 때 한 번만 기록을 쌓도록 최신 onClose 는 ref 로
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    window.history.pushState({ tasteDetail: true }, "", window.location.href);
    const onPop = () => {
      closedByBack.current = true;
      onCloseRef.current();
    };
    window.addEventListener("popstate", onPop);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("popstate", onPop);
      document.body.style.overflow = prevOverflow;
    };
  }, []);

  // [닫기]: 쌓아 둔 기록을 되돌리면 popstate 로 닫힌다
  const close = () => {
    if (!closedByBack.current) window.history.back();
  };

  const r = useMemo(() => buildReport(reviews), [reviews]);
  const who = nickname ? `${nickname}님` : "나";
  const topCategory = a.categories[0]?.[0] ?? null;

  return (
    <div
      className="fixed inset-0 z-[60] mx-auto h-dvh max-w-[430px] snap-y snap-mandatory overflow-y-auto overscroll-contain bg-white"
      role="dialog"
      aria-modal
      aria-label={`${who}의 입맛 리포트`}
    >
      {/* 닫기 (스크롤 컨테이너 안에서 모든 챕터 위에 고정 — 높이 0 이라 스냅에 영향 없음) */}
      <div className="sticky top-0 z-10 h-0">
        <button
          type="button"
          onClick={close}
          aria-label="닫기"
          className="absolute right-3 top-[calc(0.75rem+env(safe-area-inset-top))] flex h-11 w-11 items-center justify-center rounded-full bg-white/60 text-gray-700 backdrop-blur active:bg-white"
        >
          <X size={22} />
        </button>
      </div>

      {/* 1) 인트로 */}
      <Chapter n={1} bg="from-orange-100 via-amber-50 to-white">
        <p className="text-sm font-medium text-orange-500">입맛 리포트</p>
        <h1 className="mt-3 break-keep text-[34px] font-extrabold leading-[1.15] tracking-tight text-gray-900">
          {who}의
          <br />
          입맛 리포트
        </h1>
        <p className="mt-8 text-[15px] leading-relaxed text-gray-600">지금까지 남긴 기록</p>
        <p className="mt-1 text-6xl font-extrabold tabular-nums tracking-tight text-orange-500">
          {a.total}
          <span className="ml-1 text-2xl text-gray-900">개</span>
        </p>
        <p className="mt-2 text-sm text-gray-500">
          {a.placeCount}곳의 가게
          {r.since && ` · ${formatVisitDate(r.since, "month")}부터`}
        </p>
        <p className="mt-1 text-xs text-gray-400">기록을 남길 때마다 새로 업데이트돼요</p>
        <ScrollHint />
      </Chapter>

      {/* 2) 최애 카테고리 & 주 활동 지역 */}
      <Chapter n={2} bg="from-rose-50 via-orange-50 to-white">
        <Eyebrow>가장 많이 찾은 장르</Eyebrow>
        {topCategory ? (
          <>
            <BigTitle>{CATEGORY_COMMENT[topCategory] ?? `${topCategory} 사랑꾼`}</BigTitle>
            <ol className="mt-7 flex flex-col gap-3.5">
              {a.categories.slice(0, 3).map(([name, n], i) => (
                <li key={name} className="flex items-baseline gap-3">
                  <span className="w-5 text-sm font-bold tabular-nums text-orange-400">{i + 1}</span>
                  <span className={`min-w-0 flex-1 truncate font-bold text-gray-900 ${i === 0 ? "text-2xl" : "text-lg"}`}>{name}</span>
                  <span className="text-sm tabular-nums text-gray-500">{pct(n, a.total)}%</span>
                </li>
              ))}
            </ol>
          </>
        ) : (
          <Empty>장르를 알 수 있는 기록이 아직 없어요</Empty>
        )}

        <div className="mt-10">
          <Eyebrow>자주 찾은 동네</Eyebrow>
          {a.regions.length > 0 ? (
            <p className="mt-2 flex flex-wrap gap-x-3 gap-y-1">
              {a.regions.slice(0, 3).map(([label, n], i) => (
                <span key={label} className={i === 0 ? "text-xl font-extrabold text-gray-900" : "text-base font-semibold text-gray-500"}>
                  {label}
                  <span className="ml-1 text-xs font-normal text-gray-400">{n}회</span>
                </span>
              ))}
            </p>
          ) : (
            <Empty>동네를 알 수 있는 기록이 아직 없어요</Empty>
          )}
        </div>
      </Chapter>

      {/* 3) 인생 맛집 스포트라이트 */}
      <Chapter n={3} bg="from-amber-50 via-yellow-50/60 to-white">
        <Eyebrow>{r.spotlight?.rating === 5 ? "인생 맛집" : "가장 높은 별점을 준 곳"}</Eyebrow>
        {r.spotlight ? (
          <>
            {r.spotlight.photo && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={r.spotlight.photo} alt={`${r.spotlight.name} 사진`} className="mt-4 aspect-[4/3] w-full rounded-2xl bg-orange-50 object-cover" />
            )}
            <Link href={`/places/${r.spotlight.placeId}`} className="mt-5 block active:opacity-70">
              <BigTitle>{r.spotlight.name}</BigTitle>
            </Link>
            <p className="mt-1 text-lg font-bold tabular-nums text-orange-500">★ {r.spotlight.rating.toFixed(1)}</p>
            {r.spotlight.note ? (
              <p className="mt-4 line-clamp-3 font-serif text-lg italic leading-relaxed text-gray-700">“{r.spotlight.note}”</p>
            ) : (
              <p className="mt-4 text-sm text-gray-400">명예의 전당에서 나만의 한 줄 평을 남겨 보세요</p>
            )}
          </>
        ) : (
          <Empty>별점을 남기면 이곳에 대표 맛집이 떠요</Empty>
        )}
      </Chapter>

      {/* 4) 나의 기록 디테일 */}
      <Chapter n={4} bg="from-emerald-50/70 via-teal-50/40 to-white">
        <Eyebrow>나의 기록 디테일</Eyebrow>
        <div className="mt-6 grid grid-cols-2 gap-x-6 gap-y-8">
          <Stat value={`${pct(r.fiveCount, a.total)}%`} label="5.0점을 준 기록" sub={`${r.fiveCount}개`} />
          <Stat value={`${pct(a.photoReviews, a.total)}%`} label="사진을 남긴 기록" sub={`사진 ${a.photoTotal}장`} />
          <Stat value={`${a.revisitRate}%`} label="다시 찾은 가게" sub={`${a.revisitPlaces}곳`} />
          <Stat
            value={a.priceMode ?? "-"}
            label="주로 먹는 가격대"
            sub={a.priceMode ? `1인 기준 · ${pct(a.priceCounts.get(a.priceMode) ?? 0, a.priceTotal)}%` : "기록 없음"}
            small
          />
        </div>
        <div className="mt-10 flex flex-col gap-3 text-[15px]">
          {r.recent && (
            <p className="text-gray-700">
              <span className="text-xs text-gray-400">가장 최근 기록 · </span>
              <b className="font-bold text-gray-900">{r.recent.place?.name ?? "삭제된 식당"}</b>
              <span className="ml-1 text-sm text-gray-400">{formatVisitDate(r.recent.visited_at, r.recent.visited_precision)}</span>
            </p>
          )}
          {a.topPlace && a.topPlace.count >= 2 && (
            <p className="text-gray-700">
              <span className="text-xs text-gray-400">가장 많이 간 곳 · </span>
              <b className="font-bold text-gray-900">{a.topPlace.name}</b>
              <span className="ml-1 text-sm text-orange-500">{a.topPlace.count}번</span>
            </p>
          )}
          {a.menus[0] && (
            <p className="text-gray-700">
              <span className="text-xs text-gray-400">가장 많이 추천한 메뉴 · </span>
              <b className="font-bold text-gray-900">{a.menus[0].name}</b>
            </p>
          )}
        </div>
      </Chapter>

      {/* 5) 미식 흐름 */}
      <Chapter n={5} bg="from-sky-50 via-indigo-50/40 to-white">
        <Eyebrow>미식 흐름</Eyebrow>
        <BigTitle>
          {a.topWeekday ? `${a.topWeekday.label}에 가장 자주 기록해요` : "기록 리듬을 모으는 중이에요"}
        </BigTitle>

        {/* 요일별 */}
        <MiniBars
          className="mt-7"
          items={r.weekday.map((n, i) => ({ key: WEEKDAYS[i], label: WEEKDAYS[i], value: n }))}
        />

        {/* 최근 6개월 기록 수 */}
        <p className="mt-9 text-xs text-gray-400">최근 6개월 기록</p>
        <MiniBars className="mt-2" items={r.months.map((m) => ({ key: m.key, label: m.label, value: m.count }))} />

        <p className="mt-7 text-[15px] text-gray-700">
          지금까지 <b className="text-xl font-extrabold tabular-nums text-indigo-500">{a.placeCount}</b>곳을 탐험했어요
          {r.cumulative.length > 0 && r.cumulative[0].places < a.placeCount && (
            <span className="ml-1 text-sm text-gray-400">(최근 6개월 +{a.placeCount - r.cumulative[0].places}곳)</span>
          )}
        </p>
      </Chapter>

      {/* 6) 취향 요약 */}
      <Chapter n={6} bg="from-orange-100 via-rose-50 to-white">
        <Eyebrow>{who}의 입맛 페르소나</Eyebrow>
        <BigTitle>{mbti.name}</BigTitle>
        <p className="mt-3 text-[15px] leading-relaxed text-gray-600">{mbti.line}</p>
        {topCategory && (
          <p className="mt-6 text-[15px] leading-relaxed text-gray-700">
            가장 사랑하는 장르는 <b className="text-gray-900">{topCategory}</b>,
            {a.regions[0] && (
              <>
                {" "}
                주 무대는 <b className="text-gray-900">{a.regions[0][0]}</b>
              </>
            )}
            {a.average !== null && (
              <>
                {" "}
                · 평균 별점 <b className="text-gray-900">{a.average.toFixed(2)}</b>
              </>
            )}
          </p>
        )}
        <div className="mt-12 flex flex-col gap-2">
          <button
            type="button"
            onClick={close}
            className="h-12 rounded-2xl bg-gray-900 text-[15px] font-semibold text-white active:bg-gray-800"
          >
            마이페이지로 돌아가기
          </button>
          <button
            type="button"
            onClick={() => document.querySelector("[data-chapter='1']")?.scrollIntoView({ behavior: "smooth" })}
            className="h-11 text-sm font-medium text-gray-500 active:text-gray-900"
          >
            처음부터 다시 보기
          </button>
        </div>
      </Chapter>
    </div>
  );
}

/** 한 챕터 = 한 화면 (스냅 지점) */
function Chapter({ n, bg, children }: { n: number; bg: string; children: ReactNode }) {
  return (
    <section
      data-chapter={n}
      className={`relative flex h-dvh shrink-0 snap-start flex-col justify-center overflow-hidden bg-gradient-to-b px-7 pb-[calc(2rem+env(safe-area-inset-bottom))] pt-[calc(4rem+env(safe-area-inset-top))] ${bg}`}
    >
      <span className="absolute left-7 top-[calc(1.5rem+env(safe-area-inset-top))] text-xs font-semibold tabular-nums tracking-widest text-gray-400">
        {String(n).padStart(2, "0")} / {String(CHAPTERS).padStart(2, "0")}
      </span>
      {children}
    </section>
  );
}

function Eyebrow({ children }: { children: ReactNode }) {
  return <p className="text-sm font-medium text-gray-500">{children}</p>;
}

function BigTitle({ children }: { children: ReactNode }) {
  return <h2 className="mt-2 break-keep text-[28px] font-extrabold leading-tight tracking-tight text-gray-900">{children}</h2>;
}

function Empty({ children }: { children: ReactNode }) {
  return <p className="mt-3 text-[15px] text-gray-400">{children}</p>;
}

function Stat({ value, label, sub, small = false }: { value: string; label: string; sub: string; small?: boolean }) {
  return (
    <div className="min-w-0">
      <p className={`font-extrabold tabular-nums tracking-tight text-gray-900 ${small ? "text-xl leading-9" : "text-4xl"}`}>{value}</p>
      <p className="mt-1 text-[13px] font-medium text-gray-600">{label}</p>
      <p className="text-xs text-gray-400">{sub}</p>
    </div>
  );
}

/** 얇은 세로 막대 묶음 (가장 큰 값만 진하게) */
function MiniBars({ items, className = "" }: { items: { key: string; label: string; value: number }[]; className?: string }) {
  const max = Math.max(0, ...items.map((x) => x.value));
  return (
    <div className={`flex items-end justify-between gap-2 ${className}`}>
      {items.map((x) => {
        const top = max > 0 && x.value === max;
        return (
          <div key={x.key} className="flex flex-1 flex-col items-center gap-1.5">
            <span className={`text-[10px] tabular-nums ${top ? "font-bold text-indigo-500" : "text-gray-400"}`}>{x.value || ""}</span>
            <div className="flex h-16 w-full items-end justify-center">
              <div
                className={`w-2.5 rounded-full ${top ? "bg-gradient-to-t from-indigo-500 to-sky-300" : "bg-indigo-200/60"}`}
                style={{ height: max ? `${Math.max(x.value ? 8 : 3, (x.value / max) * 100)}%` : "3px" }}
              />
            </div>
            <span className={`text-[11px] ${top ? "font-semibold text-gray-800" : "text-gray-400"}`}>{x.label}</span>
          </div>
        );
      })}
    </div>
  );
}

function ScrollHint() {
  return (
    <p className="absolute inset-x-0 bottom-[calc(2rem+env(safe-area-inset-bottom))] flex flex-col items-center gap-0.5 text-xs text-gray-400">
      아래로 넘겨 보세요
      <ChevronDown size={18} className="animate-bounce" />
    </p>
  );
}
