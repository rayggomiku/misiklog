"use client";

import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import Link from "next/link";
import { ChevronDown, ChevronUp, MapPin, Sparkles, Star, Utensils, X } from "lucide-react";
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
function buildReport(reviews: MyReview[], topCategory: string | null) {
  // 매장마다 내 최신 리뷰 1개 (처음 만나는 것이 최신) · 처음 방문일 · 방문 횟수
  const latestByPlace = new Map<string, MyReview>();
  const firstVisit = new Map<string, string>();
  const visitCount = new Map<string, number>();
  for (const r of reviews) {
    if (!latestByPlace.has(r.place_id)) latestByPlace.set(r.place_id, r);
    const prev = firstVisit.get(r.place_id);
    if (!prev || r.visited_at < prev) firstVisit.set(r.place_id, r.visited_at);
    visitCount.set(r.place_id, (visitCount.get(r.place_id) ?? 0) + 1);
  }
  const latest = [...latestByPlace.values()];

  // 인생 맛집 스포트라이트: 최근 5.0점 매장 → 없으면 가장 높은 별점 매장
  const spotlightReview =
    latest.find((r) => Number(r.rating) === 5) ??
    [...latest].sort((x, y) => Number(y.rating) - Number(x.rating))[0] ??
    null;
  const spotlight = spotlightReview
    ? (() => {
        const same = reviews.filter((r) => r.place_id === spotlightReview.place_id);
        return {
          placeId: spotlightReview.place_id,
          name: spotlightReview.place?.name ?? "삭제된 식당",
          rating: Number(spotlightReview.rating),
          visits: visitCount.get(spotlightReview.place_id) ?? 1,
          photo:
            spotlightReview.hall_of_fame_photo_url ??
            same.flatMap((r) => reviewPhotosOf(r))[0] ??
            spotlightReview.place?.image_url ??
            null,
          note: spotlightReview.hall_of_fame_note?.trim() || same.map((r) => r.comment?.trim()).find(Boolean) || null,
        };
      })()
    : null;

  // 화면을 채울 음식 사진들 (최근 기록 순, 중복 제거)
  const photos = [...new Set(reviews.flatMap((r) => reviewPhotosOf(r)))];
  // 최애 장르 매장에서 찍은 사진 1장 (없으면 null)
  const categoryPhoto = topCategory
    ? (reviews.flatMap((r) => (r.place && labelMatches(r.place.category, topCategory) ? reviewPhotosOf(r) : []))[0] ?? null)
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
  const firstDates = [...firstVisit.values()];
  const placesBefore6m = firstDates.filter((d) => d.slice(0, 7) < months[0].key).length;
  const since = firstDates.length ? firstDates.reduce((x, y) => (x < y ? x : y)) : null;

  return {
    spotlight,
    photos,
    categoryPhoto,
    fiveCount: reviews.filter((r) => Number(r.rating) === 5).length,
    recent: reviews[0] ?? null,
    weekday,
    months,
    newPlaces6m: firstDates.length - placesBefore6m,
    since,
  };
}

/** DB category → 화면 이름 비교 (옛 '기타' 는 글로벌·아시안) */
function labelMatches(dbCategory: string, label: string) {
  return dbCategory === label || (dbCategory === "기타" && label === GLOBAL_CATEGORY);
}

/* ── 과거 시대에 태어났다면 (마지막 챕터 줄글) ─────────────────── */

/** 마지막 글자 받침 유무 → 조사 고르기 (한글이 아니면 받침 없음으로) */
function josa(word: string, pair: "이/가" | "을/를" | "은/는" | "과/와") {
  const code = word.charCodeAt(word.length - 1) - 0xac00;
  const batchim = code >= 0 && code <= 11171 && code % 28 !== 0;
  const [withB, withoutB] = pair.split("/");
  return word + (batchim ? withB : withoutB);
}

/** 최애 장르 → 시대 · 인물 · 장면 */
const PAST_LIVES: Record<string, { era: string; role: string; scene: string }> = {
  한식: { era: "조선 한양", role: "수라간 최고 상궁", scene: "임금님 수라상에 오를 국 한 숟갈까지 직접 간을 보며 궁궐 부엌을 호령했을 거예요" },
  고깃집: { era: "조선 저잣거리", role: "숯불 너비아니 명인", scene: "석쇠 위 고기가 익는 소리만 듣고도 뒤집을 때를 알아 장꾼들 사이에서 이름을 날렸을 거예요" },
  "해산물·회": { era: "조선 마포나루", role: "포구의 생선 감별사", scene: "배가 닿기 무섭게 아가미 빛깔 하나로 그날 가장 싱싱한 놈을 골라냈을 거예요" },
  중식: { era: "개화기 제물포", role: "청관 거리 요릿집의 단골 식객", scene: "웍 달구는 불 냄새를 따라 골목 끝 요릿집 문턱이 닳도록 드나들었을 거예요" },
  일식: { era: "조선 동래 왜관", role: "바다 건너 맛을 알아본 미식 상인", scene: "낯선 손님들이 내놓은 한 점 생선 앞에서 누구보다 먼저 젓가락을 들었을 거예요" },
  양식: { era: "개화기 정동", role: "호텔 양식당의 첫 번째 손님", scene: "처음 보는 나이프와 포크 앞에서도 망설임 없이 스테이크를 썰어 냈을 거예요" },
  치킨: { era: "조선 장터", role: "통닭 굽는 냄새를 쫓던 장돌뱅이", scene: "닷새마다 서는 장을 돌며 가장 바삭하게 구운 닭집을 귀신같이 찾아냈을 거예요" },
  햄버거: { era: "개화기 제물포", role: "서양 빵을 처음 맛본 신문물 탐험가", scene: "배에서 내린 낯선 빵 사이에 고기를 끼워 먹어 보고는 동네방네 소문을 냈을 거예요" },
  피자: { era: "개화기 제물포", role: "서양 빵을 처음 맛본 신문물 탐험가", scene: "치즈라는 낯선 것이 늘어나는 모습에 홀려 그날로 단골이 되었을 거예요" },
  카페: { era: "개화기 경성", role: "다방 거리의 단골 문인", scene: "커피 한 잔을 앞에 두고 해가 질 때까지 원고지를 채우며 다방을 사랑방 삼았을 거예요" },
  분식: { era: "전통 오일장", role: "장터 좌판의 큰손 단골", scene: "떡 굽는 좌판과 국밥 솥 사이를 누비며 장날마다 주머니를 탈탈 털었을 거예요" },
  술집: { era: "고려 개경", role: "벽란도 주막의 이름난 주객", scene: "세상 각지의 상인들과 잔을 기울이며 안주 하나로도 밤새 이야기꽃을 피웠을 거예요" },
  [GLOBAL_CATEGORY]: { era: "고려 벽란도", role: "향신료를 흥정하던 무역 미식가", scene: "먼 나라 상인들이 싣고 온 향신료 냄새만으로도 어느 땅에서 왔는지 맞혔을 거예요" },
};
const PAST_LIFE_DEFAULT = { era: "조선 팔도", role: "주막을 떠도는 미식 나그네", scene: "고개 하나 넘을 때마다 그 고을에서 가장 맛있는 집을 먼저 찾아 들어갔을 거예요" };

/** 실제 기록으로 쓰는 2~3문단 줄글 (데이터가 적어도 자연스럽게 이어지게) */
function pastLife({
  personaName,
  who,
  a,
  topCategory,
  topRegion,
  spotlight,
}: {
  who: string;
  /** 입맛 MBTI 이름 (키워드 칩) */
  personaName: string;
  a: TasteAnalysis;
  topCategory: string | null;
  topRegion: readonly [string, number] | null;
  spotlight: ReturnType<typeof buildReport>["spotlight"];
}) {
  const life = (topCategory && PAST_LIVES[topCategory]) || PAST_LIFE_DEFAULT;

  // 1문단: 시대 · 인물 · 최애 장르
  const p1 =
    `${josa(who, "이/가")} ${life.era}에 태어났다면, 아마 ${josa(life.role, "이/가")} 되었을 거예요. ${life.scene}.` +
    (topCategory && a.categories[0]
      ? ` 지금도 남긴 기록의 ${pct(a.categories[0][1], a.total)}%가 ${topCategory}이니, 그 시절에도 다르지 않았겠지요.`
      : "");

  // 2문단: 입맛 온도(평균 별점) · 주 무대(동네) · 다닌 집 수
  const avg = a.average;
  const temper =
    avg === null
      ? "아직 입맛을 다 드러내지 않은 신비로운 손님이라, 주막 주인들은 늘 반응을 살피느라 바빴을 거예요."
      : avg >= 3.8
        ? `평균 별점 ${avg.toFixed(2)}점의 후한 인심 덕분에 가는 곳마다 상다리가 휘어지게 대접받았을 거예요.`
        : avg < 3.2
          ? `평균 별점 ${avg.toFixed(2)}점의 깐깐한 혀로 유명해서, 온다는 소문만 돌아도 주인들이 국 간부터 다시 봤을 거예요.`
          : `평균 별점 ${avg.toFixed(2)}점, 맛있으면 맛있다 아니면 아니다 말하는 공정한 입맛으로 장터의 신뢰를 한 몸에 받았을 거예요.`;
  const stage = topRegion
    ? ` 주 무대는 단연 ${topRegion[0]} 일대, 그곳 골목을 손바닥 보듯 꿰며 ${a.placeCount}곳의 집 문턱을 넘나들었다고 전해져요.`
    : ` 발길 닿는 고을마다 들러 ${a.placeCount}곳의 집 문턱을 넘나들었다고 전해져요.`;
  const p2 = temper + stage;

  // 3문단: 5.0점 대표 기록 → 문집에 남은 한 줄
  const p3 =
    spotlight && spotlight.rating === 5
      ? `훗날 ${who}의 문집에는 ${josa(spotlight.name, "을/를")} 두고 남긴 극찬이 실려${
          spotlight.note ? ` "${spotlight.note.length > 40 ? `${spotlight.note.slice(0, 40)}…` : spotlight.note}"라는 한 줄이` : ""
        } 오늘까지 전해 내려온다죠. 그렇게 쌓인 ${a.total}개의 기록은 한 권의 맛 기행록이 되었을 거예요.`
      : `아직 만점을 내준 집은 없지만, 언젠가 문집에 남길 단 하나의 집을 찾아 오늘도 길을 나섰을 거예요. 지금까지 쌓은 ${a.total}개의 기록이 그 여정의 첫 장이고요.`;

  const keywords = [
    `#${life.era}`,
    `#${personaName}`,
    ...(topCategory ? [`#${topCategory}`] : []),
    ...(avg !== null ? [`#평균 ${avg.toFixed(1)}점`] : []),
    `#${a.total}개의 기록`,
  ];
  return { era: life.era, role: life.role, paragraphs: [p1, p2, p3], keywords };
}

/**
 * [더보기] "{닉네임}님의 입맛 리포트" — 세로 풀페이지 스냅 (챕터 6개, 마이페이지 위에 덮는 뷰).
 * 늘 지금까지의 기록으로 새로 계산(기간 한정 아님). 박스·테두리·그림자 없이 그라데이션 + 장식 + 사진 + 큰 숫자.
 * 각 챕터는 위(제목) · 가운데(사진·지표, 남는 공간을 채움) · 아래(짧은 문장·키워드) 로 화면 전체를 쓴다.
 * 오른쪽 아래 [∧][∨] 로 챕터 이동, 왼쪽 위 N / 6. 마지막 챕터는 "과거 시대에 태어났다면" 줄글 인물지. 휴대폰 뒤로가기로도 닫힌다.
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
  const scrollerRef = useRef<HTMLDivElement>(null);
  const [page, setPage] = useState(0);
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

  /** 지금 보이는 챕터 (스크롤 위치 기준) */
  function onScroll() {
    const el = scrollerRef.current;
    if (!el || !el.clientHeight) return;
    setPage(Math.min(CHAPTERS - 1, Math.max(0, Math.round(el.scrollTop / el.clientHeight))));
  }
  function goTo(i: number) {
    const el = scrollerRef.current;
    if (!el) return;
    el.scrollTo({ top: Math.min(CHAPTERS - 1, Math.max(0, i)) * el.clientHeight, behavior: "smooth" });
  }

  const topCategory = a.categories[0]?.[0] ?? null;
  const r = useMemo(() => buildReport(reviews, topCategory), [reviews, topCategory]);
  const who = nickname ? `${nickname}님` : "나";
  const topRegion = a.regions[0] ?? null;
  const weekdayMax = Math.max(...r.weekday);
  const era = useMemo(
    () => pastLife({ personaName: mbti.name, who, a, topCategory, topRegion, spotlight: r.spotlight }),
    [mbti.name, who, a, topCategory, topRegion, r.spotlight],
  );

  return (
    <div className="fixed inset-0 z-[60] mx-auto max-w-[430px] bg-white" role="dialog" aria-modal aria-label={`${who}의 입맛 리포트`}>
      <div ref={scrollerRef} onScroll={onScroll} className="h-full snap-y snap-mandatory overflow-y-auto overscroll-contain">
        {/* ── 1) 인트로 ───────────────────────────── */}
        <Chapter bg="from-orange-100 via-amber-50 to-rose-100">
          <Deco items={[{ k: "star", top: "14%", right: "10%", size: 18 }, { k: "dot", top: "22%", right: "28%" }, { k: "spoon", bottom: "30%", left: "6%", size: 22 }, { k: "spark", bottom: "16%", right: "8%", size: 20 }]} />
          <Top>
            <Eyebrow>입맛 리포트 · 기록할 때마다 업데이트</Eyebrow>
            <h1 className="mt-3 break-keep text-[38px] font-black leading-[1.08] tracking-tight text-gray-900">
              {who}의
              <br />
              <span className="bg-gradient-to-r from-orange-500 to-rose-500 bg-clip-text text-transparent">입맛 리포트</span>
            </h1>
          </Top>

          <Middle>
            {r.photos.length > 0 ? (
              <div className="relative h-full w-full">
                {r.photos.slice(0, 3).map((url, i) => (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    key={url}
                    src={url}
                    alt=""
                    className="absolute rounded-2xl object-cover"
                    style={r.photos.length === 1 ? COLLAGE[3] : COLLAGE[i]}
                  />
                ))}
              </div>
            ) : (
              <PlateArt />
            )}
          </Middle>

          <Bottom>
            <div className="flex items-end justify-between">
              <BigNumber value={a.total} unit="개" label="지금까지 남긴 기록" />
              <BigNumber value={a.placeCount} unit="곳" label="다녀온 가게" align="right" tone="text-rose-500" />
            </div>
            <p className="mt-4 text-sm text-gray-600">
              {r.since ? `${formatVisitDate(r.since, "month")}부터 차곡차곡 쌓은 맛의 기록.` : "차곡차곡 쌓아 가는 맛의 기록."}
            </p>
            <p className="mt-0.5 text-sm font-semibold text-gray-900">한 장씩 넘겨 볼까요?</p>
          </Bottom>
        </Chapter>

        {/* ── 2) 최애 장르 & 동네 ───────────────────── */}
        <Chapter bg="from-rose-100 via-orange-50 to-amber-50">
          <Deco items={[{ k: "dot", top: "12%", right: "12%" }, { k: "star", top: "40%", right: "6%", size: 14 }, { k: "pin", bottom: "22%", right: "10%", size: 20 }]} />
          <Top>
            <Eyebrow>가장 많이 찾은 장르</Eyebrow>
            <BigTitle>{topCategory ? (CATEGORY_COMMENT[topCategory] ?? `${topCategory} 사랑꾼`) : "아직 장르를 모으는 중"}</BigTitle>
          </Top>

          <Middle className="flex-col justify-center gap-5">
            {r.categoryPhoto && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={r.categoryPhoto} alt="" className="absolute right-0 top-0 h-28 w-28 rotate-6 rounded-2xl object-cover" />
            )}
            {a.categories.length > 0 ? (
              a.categories.slice(0, 3).map(([name, n], i) => (
                <div key={name} className={i === 0 ? "pr-28" : ""}>
                  <div className="flex items-baseline gap-2">
                    <span className="text-xs font-bold tabular-nums text-orange-400">0{i + 1}</span>
                    <span className={`truncate font-black tracking-tight text-gray-900 ${i === 0 ? "text-[34px] leading-none" : "text-xl"}`}>{name}</span>
                    <span className="ml-auto text-sm font-semibold tabular-nums text-gray-500">{pct(n, a.total)}%</span>
                  </div>
                  <div className="mt-2 h-2 rounded-full bg-white/70">
                    <div
                      className={`h-full rounded-full ${i === 0 ? "bg-gradient-to-r from-orange-500 to-rose-400" : "bg-orange-300/70"}`}
                      style={{ width: `${Math.max(6, pct(n, a.categories[0][1]))}%` }}
                    />
                  </div>
                </div>
              ))
            ) : (
              <Soft>기록이 쌓이면 최애 장르가 나타나요</Soft>
            )}
          </Middle>

          <Bottom>
            <Eyebrow>자주 찾은 동네</Eyebrow>
            {a.regions.length > 0 ? (
              <>
                <div className="mt-2 flex flex-wrap gap-2">
                  {a.regions.slice(0, 4).map(([label, n], i) => (
                    <span
                      key={label}
                      className={`rounded-full px-3 py-1.5 text-sm ${i === 0 ? "bg-gray-900 font-bold text-white" : "bg-white/70 font-medium text-gray-700"}`}
                    >
                      {label} <span className={i === 0 ? "text-white/60" : "text-gray-400"}>{n}</span>
                    </span>
                  ))}
                </div>
                {topRegion && <p className="mt-3 text-sm text-gray-600">{topRegion[0]}에서만 {topRegion[1]}번 숟가락을 들었어요.</p>}
              </>
            ) : (
              <Soft>동네 정보가 있는 기록이 아직 없어요</Soft>
            )}
          </Bottom>
        </Chapter>

        {/* ── 3) 인생 맛집 스포트라이트 ─────────────── */}
        <Chapter bg="from-amber-100 via-yellow-50 to-orange-50">
          <Deco items={[{ k: "star", top: "10%", right: "12%", size: 22 }, { k: "star", top: "17%", right: "24%", size: 12 }, { k: "spark", bottom: "12%", left: "8%", size: 18 }]} />
          <Top>
            <Eyebrow>{r.spotlight?.rating === 5 ? "나의 인생 맛집" : "가장 높은 별점을 준 곳"}</Eyebrow>
            {r.spotlight ? (
              <Link href={`/places/${r.spotlight.placeId}`} className="block active:opacity-70">
                <BigTitle>{r.spotlight.name}</BigTitle>
              </Link>
            ) : (
              <BigTitle>아직 비어 있는 자리</BigTitle>
            )}
          </Top>

          <Middle>
            <div className="relative h-full w-full overflow-hidden rounded-2xl">
              {r.spotlight?.photo ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={r.spotlight.photo} alt={`${r.spotlight.name} 사진`} className="h-full w-full object-cover" />
              ) : (
                <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-amber-200/70 via-orange-100 to-rose-100">
                  <Star size={120} strokeWidth={1} className="text-white/80" fill="currentColor" />
                </div>
              )}
              {r.spotlight && (
                <span className="absolute left-3 top-3 rounded-full bg-white/85 px-3 py-1 text-sm font-black tabular-nums text-orange-500 backdrop-blur">
                  ★ {r.spotlight.rating.toFixed(1)}
                </span>
              )}
            </div>
          </Middle>

          <Bottom>
            {r.spotlight?.note ? (
              <p className="line-clamp-3 font-serif text-xl italic leading-snug text-gray-800">“{r.spotlight.note}”</p>
            ) : (
              <Soft>{r.spotlight ? "명예의 전당에서 나만의 한 줄 평을 남겨 보세요" : "5.0점을 주면 이곳이 채워져요"}</Soft>
            )}
            {r.spotlight && (
              <p className="mt-3 text-sm text-gray-600">
                {r.spotlight.visits >= 2 ? `벌써 ${r.spotlight.visits}번이나 다녀온 곳.` : "한 번에 마음을 뺏긴 곳."}
              </p>
            )}
          </Bottom>
        </Chapter>

        {/* ── 4) 나의 기록 디테일 ───────────────────── */}
        <Chapter bg="from-emerald-100/80 via-teal-50 to-lime-50">
          <Deco items={[{ k: "dot", top: "14%", right: "14%" }, { k: "spoon", top: "46%", right: "5%", size: 18 }, { k: "dot", bottom: "30%", left: "4%" }]} />
          <Top>
            <Eyebrow>나의 기록 디테일</Eyebrow>
            <BigTitle>숫자로 보는 나의 기록 습관</BigTitle>
          </Top>

          <Middle className="flex-col justify-center gap-6">
            <RatioRow value={pct(r.fiveCount, a.total)} label="5.0점을 준 기록" sub={`${r.fiveCount}개 · 아껴 주는 만점`} />
            <RatioRow value={pct(a.photoReviews, a.total)} label="사진을 남긴 기록" sub={`사진 ${a.photoTotal}장`} />
            <RatioRow value={a.revisitRate} label="다시 찾은 가게" sub={`${a.revisitPlaces}곳은 또 갔어요`} />
          </Middle>

          <Bottom className="grid grid-cols-2 gap-x-5 gap-y-3">
            <MiniFact label="주로 먹는 가격대" value={a.priceMode ? `1인 ${a.priceMode}` : "기록 없음"} />
            <MiniFact label="최근 기록" value={r.recent?.place?.name ?? "—"} sub={r.recent ? formatVisitDate(r.recent.visited_at, r.recent.visited_precision) : undefined} />
            {a.topPlace && a.topPlace.count >= 2 && <MiniFact label="가장 많이 간 곳" value={a.topPlace.name} sub={`${a.topPlace.count}번`} />}
            {a.menus[0] && <MiniFact label="가장 많이 추천한 메뉴" value={a.menus[0].name} />}
          </Bottom>
        </Chapter>

        {/* ── 5) 미식 흐름 ──────────────────────────── */}
        <Chapter bg="from-sky-100 via-indigo-50 to-violet-50">
          <Deco items={[{ k: "star", top: "12%", right: "12%", size: 14 }, { k: "dot", top: "20%", right: "22%" }, { k: "spark", bottom: "26%", right: "6%", size: 16 }]} />
          <Top>
            <Eyebrow>미식 흐름</Eyebrow>
            <BigTitle>{a.topWeekday ? `${a.topWeekday.label}은 맛집 가는 날` : "기록 리듬을 모으는 중"}</BigTitle>
          </Top>

          <Middle className="flex-col justify-center gap-7">
            {/* 요일별 */}
            <div>
              <p className="mb-2 text-xs font-medium text-gray-500">요일별 기록</p>
              <Bars items={WEEKDAYS.map((d, i) => ({ key: d, label: d, value: r.weekday[i] }))} max={weekdayMax} height="h-24" />
            </div>
            {/* 최근 6개월 */}
            <div>
              <p className="mb-2 text-xs font-medium text-gray-500">최근 6개월</p>
              <Bars items={r.months.map((m) => ({ key: m.key, label: m.label, value: m.count }))} max={Math.max(...r.months.map((m) => m.count))} height="h-16" />
            </div>
          </Middle>

          <Bottom>
            <div className="flex items-end justify-between">
              <BigNumber value={a.placeCount} unit="곳" label="지금까지 탐험한 가게" tone="text-indigo-500" />
              {r.newPlaces6m > 0 && <BigNumber value={r.newPlaces6m} unit="곳" label="최근 6개월 새로 발견" align="right" tone="text-violet-500" small />}
            </div>
            <p className="mt-3 text-sm text-gray-600">{a.topMonth ? `${a.topMonth.label}에 특히 바빴던 숟가락.` : "꾸준함이 최고의 소스예요."}</p>
          </Bottom>
        </Chapter>

        {/* ── 6) 과거 시대에 태어났다면 ──────────────── */}
        <Chapter bg="from-amber-100 via-orange-50 to-rose-100">
          <Deco items={[{ k: "star", top: "10%", right: "26%", size: 12 }, { k: "dot", top: "30%", right: "5%" }, { k: "spoon", bottom: "27%", left: "4%", size: 16 }, { k: "spark", bottom: "33%", right: "7%", size: 16 }]} />
          <Top>
            <Eyebrow>과거 시대에 태어났다면</Eyebrow>
            <h2 className="mt-1.5 break-keep font-serif text-[30px] font-black leading-[1.15] tracking-tight text-gray-900">
              <span className="block text-lg font-bold text-orange-600/90">{era.era}의</span>
              {era.role}
            </h2>
            {/* 인장 (장식) */}
            <span
              aria-hidden
              className="absolute right-1 top-0 flex h-12 w-12 rotate-[-8deg] items-center justify-center rounded-xl bg-rose-500/85 font-serif text-lg font-black text-white"
            >
              {(nickname || "미").slice(0, 1)}
            </span>
          </Top>

          <Middle className="flex-col justify-center gap-4">
            {era.paragraphs.map((p, i) => (
              <p
                key={i}
                className={`break-keep leading-relaxed text-gray-800 ${
                  i === 0 ? "text-[16px] first-letter:float-left first-letter:mr-1.5 first-letter:font-serif first-letter:text-[42px] first-letter:font-black first-letter:leading-[0.9] first-letter:text-orange-500" : "text-[15px]"
                }`}
              >
                {p}
              </p>
            ))}
          </Middle>

          <Bottom>
            <div className="flex flex-wrap gap-1.5">
              {era.keywords.map((k) => (
                <span key={k} className="rounded-full bg-white/70 px-3 py-1 text-xs font-semibold text-gray-700">
                  {k}
                </span>
              ))}
            </div>
            <div className="mt-5 flex gap-2">
              <button type="button" onClick={() => goTo(0)} className="h-12 flex-1 rounded-2xl bg-white/70 text-sm font-semibold text-gray-700 active:bg-white">
                처음부터
              </button>
              <button type="button" onClick={close} className="h-12 flex-[2] rounded-2xl bg-gray-900 text-[15px] font-semibold text-white active:bg-gray-800">
                마이페이지로 돌아가기
              </button>
            </div>
          </Bottom>
        </Chapter>
      </div>

      {/* ── 고정 UI: N / M · 닫기 · ∧ ∨ ───────────────── */}
      <span className="pointer-events-none absolute left-6 top-[calc(1.1rem+env(safe-area-inset-top))] text-xs font-bold tabular-nums tracking-widest text-gray-500">
        {String(page + 1).padStart(2, "0")} / {String(CHAPTERS).padStart(2, "0")}
      </span>
      <button
        type="button"
        onClick={close}
        aria-label="닫기"
        className="absolute right-3 top-[calc(0.5rem+env(safe-area-inset-top))] flex h-11 w-11 items-center justify-center rounded-full bg-white/60 text-gray-700 backdrop-blur active:bg-white"
      >
        <X size={22} />
      </button>
      <div className="absolute bottom-[calc(7.5rem+env(safe-area-inset-bottom))] right-3 flex flex-col gap-1.5">
        <NavButton label="이전 페이지" disabled={page === 0} onClick={() => goTo(page - 1)}>
          <ChevronUp size={20} />
        </NavButton>
        <NavButton label="다음 페이지" disabled={page === CHAPTERS - 1} onClick={() => goTo(page + 1)}>
          <ChevronDown size={20} />
        </NavButton>
      </div>
    </div>
  );
}

/* ── 레이아웃 조각 ─────────────────────────────────────────── */

/** 한 챕터 = 한 화면 (스냅 지점). 위 · 가운데(남는 공간 채움) · 아래 3단 */
function Chapter({ bg, children }: { bg: string; children: ReactNode }) {
  return (
    <section
      className={`relative flex h-dvh shrink-0 snap-start flex-col overflow-hidden bg-gradient-to-b px-6 pb-[calc(1.75rem+env(safe-area-inset-bottom))] pt-[calc(3.75rem+env(safe-area-inset-top))] ${bg}`}
    >
      {children}
    </section>
  );
}
const Top = ({ children }: { children: ReactNode }) => <div className="relative shrink-0 pr-10">{children}</div>;
const Middle = ({ children, className = "" }: { children: ReactNode; className?: string }) => (
  <div className={`relative my-5 flex min-h-0 flex-1 ${className}`}>{children}</div>
);
const Bottom = ({ children, className = "" }: { children: ReactNode; className?: string }) => (
  <div className={`relative shrink-0 pr-12 ${className}`}>{children}</div>
);

function Eyebrow({ children }: { children: ReactNode }) {
  return <p className="text-[13px] font-semibold tracking-wide text-orange-600/80">{children}</p>;
}
function BigTitle({ children }: { children: ReactNode }) {
  return <h2 className="mt-1.5 break-keep text-[30px] font-black leading-[1.12] tracking-tight text-gray-900">{children}</h2>;
}
function Soft({ children }: { children: ReactNode }) {
  return <p className="mt-2 text-[15px] text-gray-400">{children}</p>;
}

function BigNumber({
  value,
  unit,
  label,
  align = "left",
  tone = "text-orange-500",
  small = false,
}: {
  value: number;
  unit: string;
  label: string;
  align?: "left" | "right";
  tone?: string;
  small?: boolean;
}) {
  return (
    <div className={align === "right" ? "text-right" : ""}>
      <p className={`font-black tabular-nums leading-none tracking-tight ${tone} ${small ? "text-4xl" : "text-6xl"}`}>
        {value}
        <span className="ml-0.5 text-lg text-gray-900">{unit}</span>
      </p>
      <p className="mt-1.5 text-xs font-medium text-gray-500">{label}</p>
    </div>
  );
}

/** 큰 비율 숫자 + 얇은 진행 막대 */
function RatioRow({ value, label, sub }: { value: number; label: string; sub: string }) {
  return (
    <div>
      <div className="flex items-end justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[15px] font-bold text-gray-900">{label}</p>
          <p className="text-xs text-gray-500">{sub}</p>
        </div>
        <p className="text-5xl font-black tabular-nums leading-none tracking-tight text-emerald-600">
          {value}
          <span className="text-xl">%</span>
        </p>
      </div>
      <div className="mt-2.5 h-2 rounded-full bg-white/70">
        <div className="h-full rounded-full bg-gradient-to-r from-emerald-500 to-lime-400" style={{ width: `${Math.max(3, value)}%` }} />
      </div>
    </div>
  );
}

function MiniFact({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="min-w-0">
      <p className="text-[11px] text-gray-500">{label}</p>
      <p className="truncate text-[15px] font-bold text-gray-900">{value}</p>
      {sub && <p className="text-[11px] text-gray-400">{sub}</p>}
    </div>
  );
}

/** 세로 막대 묶음 (가장 큰 값만 진하게) */
function Bars({ items, max, height }: { items: { key: string; label: string; value: number }[]; max: number; height: string }) {
  return (
    <div className="flex items-end justify-between gap-2">
      {items.map((x) => {
        const top = max > 0 && x.value === max;
        return (
          <div key={x.key} className="flex flex-1 flex-col items-center gap-1">
            <span className={`text-[11px] tabular-nums ${top ? "font-bold text-indigo-600" : "text-gray-400"}`}>{x.value || ""}</span>
            <div className={`flex w-full items-end justify-center ${height}`}>
              <div
                className={`w-full max-w-[26px] rounded-xl ${top ? "bg-gradient-to-t from-indigo-500 to-sky-300" : "bg-white/80"}`}
                style={{ height: max ? `${Math.max(x.value ? 10 : 4, (x.value / max) * 100)}%` : "4%" }}
              />
            </div>
            <span className={`text-xs ${top ? "font-bold text-gray-900" : "text-gray-500"}`}>{x.label}</span>
          </div>
        );
      })}
    </div>
  );
}


function NavButton({ label, disabled, onClick, children }: { label: string; disabled: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
      className="flex h-10 w-10 items-center justify-center rounded-full bg-white/70 text-gray-700 backdrop-blur transition-opacity active:bg-white disabled:opacity-30"
    >
      {children}
    </button>
  );
}

/* ── 장식 ──────────────────────────────────────────────────── */

/** 인트로 사진 콜라주 위치 (3장 · 1장일 땐 마지막 값) */
const COLLAGE: CSSProperties[] = [
  { left: "0%", top: "4%", width: "58%", height: "62%", transform: "rotate(-4deg)" },
  { right: "0%", top: "18%", width: "46%", height: "46%", transform: "rotate(5deg)" },
  { left: "22%", bottom: "0%", width: "44%", height: "40%", transform: "rotate(-2deg)" },
  { left: "8%", top: "6%", width: "84%", height: "88%", transform: "rotate(-2deg)" },
];

/** 사진이 없을 때: 그라데이션 접시 + 스푼 */
function PlateArt() {
  return (
    <div className="relative flex h-full w-full items-center justify-center">
      <div className="aspect-square h-[85%] max-h-72 rounded-full bg-gradient-to-br from-white via-orange-50 to-amber-100" />
      <div className="absolute aspect-square h-[55%] max-h-48 rounded-full bg-gradient-to-br from-orange-100 to-rose-100" />
      <Utensils size={56} strokeWidth={1.25} className="absolute text-orange-400/80" />
    </div>
  );
}

type DecoItem = { k: "star" | "dot" | "spoon" | "spark" | "pin"; size?: number } & Pick<CSSProperties, "top" | "bottom" | "left" | "right">;

/** 은은한 별 · 점 · 스푼 포인트 (장식, 읽기 도구에서는 숨김) */
function Deco({ items }: { items: DecoItem[] }) {
  return (
    <div className="pointer-events-none absolute inset-0" aria-hidden>
      {items.map(({ k, size = 16, ...pos }, i) => (
        <span key={i} className="absolute" style={pos}>
          {k === "star" && <Star size={size} className="fill-amber-300 text-amber-300" />}
          {k === "spark" && <Sparkles size={size} className="text-orange-300" />}
          {k === "spoon" && <Utensils size={size} className="text-rose-300" />}
          {k === "pin" && <MapPin size={size} className="text-rose-300" />}
          {k === "dot" && <span className="block h-2 w-2 rounded-full bg-orange-300/70" />}
        </span>
      ))}
    </div>
  );
}
