import { regionTextOf } from "@/lib/regions";
import { PRICE_RANGES, normalizeMenuName } from "@/lib/placeMenus";
import { categoryLabel } from "@/lib/categories";
import { reviewMenusOf, reviewPhotosOf } from "@/lib/reviewMedia";
import type { MyReview } from "@/components/mypage/MyReviewList";

/** Map → 많은 순 [key, count][] */
const ranked = (counts: Map<string, number>) => [...counts.entries()].sort((a, b) => b[1] - a[1]);
export const pct = (n: number, total: number) => (total ? Math.round((n / total) * 100) : 0);
const mean = (xs: number[]) => (xs.length ? xs.reduce((s, n) => s + n, 0) / xs.length : 0);
const stddev = (xs: number[]) => {
  if (xs.length === 0) return 0;
  const m = mean(xs);
  return Math.sqrt(mean(xs.map((x) => (x - m) ** 2)));
};

/** 내가 직접 한 제보 (메뉴 등록 · 메뉴판 사진) — 모르면 0 */
export type Contributions = { menus: number; menuPhotos: number };

const WEEKDAYS = ["일", "월", "화", "수", "목", "금", "토"];

/** [입맛 분석] 전체 계산 (메인 요약 + 내 분석 더보기 공용) */
export function analyzeTaste(reviews: MyReview[], contrib: Contributions = { menus: 0, menuPhotos: 0 }) {
  const total = reviews.length;
  const ratings = reviews.map((r) => Number(r.rating));
  const average = total ? mean(ratings) : null;
  const spread = stddev(ratings);

  const categoryCounts = new Map<string, number>();
  const categoryRatings = new Map<string, number[]>();
  const regionCounts = new Map<string, number>();
  const priceCounts = new Map<string, number>();
  const menuCounts = new Map<string, { name: string; count: number }>();
  const placeVisits = new Map<string, { id: string; name: string; count: number }>();
  const weekdayCounts = new Map<number, number>();
  const monthCounts = new Map<string, number>();
  let photoReviews = 0;
  let photoTotal = 0;
  let longReviews = 0;
  let commentChars = 0;
  let commentCount = 0;
  let menuPicks = 0;

  for (const r of reviews) {
    if (r.place) {
      const label = categoryLabel(r.place.category); // 옛 '기타' → 글로벌·아시안
      categoryCounts.set(label, (categoryCounts.get(label) ?? 0) + 1);
      categoryRatings.set(label, [...(categoryRatings.get(label) ?? []), Number(r.rating)]);
      const region = regionTextOf(r.place);
      if (region?.label) regionCounts.set(region.label, (regionCounts.get(region.label) ?? 0) + 1);
    }
    if (r.price_range) priceCounts.set(r.price_range, (priceCounts.get(r.price_range) ?? 0) + 1);
    const menus = reviewMenusOf(r);
    menuPicks += menus.length;
    for (const menu of menus) {
      const key = normalizeMenuName(menu);
      const cur = menuCounts.get(key);
      if (cur) cur.count += 1;
      else menuCounts.set(key, { name: menu, count: 1 });
    }
    const pv = placeVisits.get(r.place_id);
    if (pv) pv.count += 1;
    else placeVisits.set(r.place_id, { id: r.place_id, name: r.place?.name ?? "삭제된 식당", count: 1 });

    const photos = reviewPhotosOf(r).length;
    if (photos > 0) photoReviews++;
    photoTotal += photos;
    const text = (r.comment ?? "").trim();
    if (text) {
      commentCount++;
      commentChars += text.length;
      if (text.replace(/\s/g, "").length >= 30) longReviews++;
    }
    // 요일 · 달: 날짜를 아는 기록만 (월까지만 · 날짜 미지정은 요일 제외)
    const precision = r.visited_precision as string;
    if (precision !== "none") {
      monthCounts.set(r.visited_at.slice(5, 7), (monthCounts.get(r.visited_at.slice(5, 7)) ?? 0) + 1);
      if (precision === "day") {
        const day = new Date(`${r.visited_at.slice(0, 10)}T00:00:00`).getDay();
        weekdayCounts.set(day, (weekdayCounts.get(day) ?? 0) + 1);
      }
    }
  }

  const priceTotal = [...priceCounts.values()].reduce((s, n) => s + n, 0);
  // 가장 많이 고른 가격대 (동률이면 낮은 구간)
  let priceMode: string | null = null;
  for (const range of PRICE_RANGES) {
    if ((priceCounts.get(range) ?? 0) > (priceMode ? priceCounts.get(priceMode)! : 0)) priceMode = range;
  }

  const visits = [...placeVisits.values()];
  const revisitPlaces = visits.filter((v) => v.count >= 2).length;
  const topPlace = [...visits].sort((x, y) => y.count - x.count)[0] ?? null;

  // 카테고리별 별점: 평균 · 편차 · 내 전체 평균과의 차이 (2개 이상 기록한 카테고리만)
  const categoryStats = [...categoryRatings.entries()]
    .filter(([, xs]) => xs.length >= 2)
    .map(([name, xs]) => ({
      name,
      count: xs.length,
      average: mean(xs),
      spread: stddev(xs),
      diff: mean(xs) - (average ?? 0),
    }))
    .sort((a, b) => b.average - a.average);

  const topWeekday = [...weekdayCounts.entries()].sort((x, y) => y[1] - x[1])[0];
  const topMonth = ranked(monthCounts)[0];

  return {
    total,
    ratings,
    average,
    spread,
    highRatio: pct(ratings.filter((n) => n >= 4).length, total),
    categories: ranked(categoryCounts),
    categoryStats,
    regions: ranked(regionCounts),
    priceCounts,
    priceTotal,
    priceMode,
    placeCount: visits.length,
    revisitPlaces,
    revisitRate: pct(revisitPlaces, visits.length),
    topPlace,
    menus: [...menuCounts.values()].sort((x, y) => y.count - x.count),
    photoReviews,
    photoTotal,
    longReviews,
    commentCount,
    averageCommentLength: commentCount ? Math.round(commentChars / commentCount) : 0,
    menuPicks,
    contrib,
    topWeekday: topWeekday ? { label: `${WEEKDAYS[topWeekday[0]]}요일`, count: topWeekday[1] } : null,
    topMonth: topMonth ? { label: `${Number(topMonth[0])}월`, count: topMonth[1] } : null,
  };
}

export type TasteAnalysis = ReturnType<typeof analyzeTaste>;

/* ── 내 미식 MBTI ─────────────────────────────────────────────── */

/** 성향 축 하나: 왼쪽/오른쪽 글자 · 이름, 왼쪽 쪽 정도(0~100), 근거 문구 */
export type MbtiAxis = {
  key: string;
  title: string;
  left: { letter: string; name: string };
  right: { letter: string; name: string };
  /** 0~100: 클수록 왼쪽 성향 */
  leftScore: number;
  detail: string;
};

/** 16유형 이름 · 한 줄 설명 (글자 순서: 평가 온도 W/C · 평가 폭 D/S · 발길 E/L · 기록 R/Q) */
const MBTI_TYPES: Record<string, { name: string; line: string }> = {
  WDER: { name: "열정 폭발 맛집 개척자", line: "새로운 곳에서 감동을 찾으면 아낌없이 자세히 남겨요" },
  WDEQ: { name: "직감파 맛집 사냥꾼", line: "새로운 곳을 빠르게 훑고 별점으로 감을 남겨요" },
  WDLR: { name: "단골집 홍보대사", line: "마음에 든 곳은 몇 번이고 찾아가 꼼꼼히 알려요" },
  WDLQ: { name: "기분파 단골 손님", line: "좋아하는 곳은 꾸준히, 별점은 그날의 감동대로" },
  WSER: { name: "다정한 동네 탐방 기자", line: "어디서든 좋은 점을 찾아 정성껏 기록해요" },
  WSEQ: { name: "긍정 에너지 식객", line: "새 맛집을 즐겁게 돌며 넉넉한 별점을 남겨요" },
  WSLR: { name: "믿음직한 단골 기록가", line: "익숙한 곳의 맛을 한결같이 정성껏 남겨요" },
  WSLQ: { name: "편안한 일상 미식가", line: "좋아하는 곳에서 편하게 즐기는 게 최고예요" },
  CDER: { name: "날카로운 미식 평론가", line: "새로운 곳을 냉정하게 가르고 근거를 꼼꼼히 남겨요" },
  CDEQ: { name: "깐깐한 맛집 감별사", line: "새로운 곳을 빠르게 걸러내는 매서운 감각이에요" },
  CDLR: { name: "집요한 단골 분석가", line: "같은 곳도 매번 새로 평가하며 자세히 기록해요" },
  CDLQ: { name: "까다로운 단골 심사위원", line: "익숙한 곳에도 매번 냉정한 별점을 매겨요" },
  CSER: { name: "신중한 미식 아카이버", line: "엄격한 기준으로 새 맛집을 차곡차곡 쌓아 가요" },
  CSEQ: { name: "무심한 듯 정확한 탐색가", line: "말은 적어도 별점 기준은 한결같아요" },
  CSLR: { name: "원칙주의 단골 기록가", line: "믿는 곳만 꾸준히, 기준은 엄격하게 남겨요" },
  CSLQ: { name: "과묵한 정통파 식객", line: "익숙한 맛을 조용히, 그러나 냉정하게 평가해요" },
};

/** 기준값 (경계에 딱 걸리면 왼쪽) */
const WARM_AVERAGE = 3.5; // 평균 별점 이 이상이면 후한 편
const WIDE_SPREAD = 0.8; // 별점 표준편차 이 이상이면 폭이 넓은 편
const LOYAL_REVISIT = 35; // 재방문 비율(%) 이 이상이면 단골
const RICH_RECORD = 0.6; // 리뷰 1개당 기록 점수 이 이상이면 정성 기록

/** 0~100 으로 자르기 (반올림하지 않음 — 기준값 바로 아래가 50 으로 반올림돼 반대 글자가 나오지 않게) */
const clamp = (n: number) => Math.max(0, Math.min(100, n));

/**
 * 내 미식 MBTI: 평가 성향(평균 · 편차) + 발길(재방문 · 다양성) + 기록 스타일(사진 · 글 · 추천 메뉴 · 메뉴/메뉴판 제보) 4축.
 * 각 축의 leftScore 는 기준값을 50 으로 둔 위치 (막대 표시용).
 */
export function tasteMbti(a: TasteAnalysis) {
  const avg = a.average ?? 0;
  // 1) 평가 온도: 평균 별점 (2.5 → 0, 3.5 → 50, 4.5 → 100)
  const warm = clamp(50 + (avg - WARM_AVERAGE) * 50);
  // 2) 평가 폭: 표준편차 (0.3 → 0, 0.8 → 50, 1.3 → 100)
  const wide = clamp(50 + (a.spread - WIDE_SPREAD) * 100);
  // 3) 발길: 재방문 비율 (기준 35%) — 카테고리 다양성(5종 이상)이면 탐험 쪽으로 조금 기운다
  const diversity = a.categories.length;
  const explore = clamp(50 + (LOYAL_REVISIT - a.revisitRate) * 1.4 + (diversity >= 5 ? 8 : diversity <= 2 ? -8 : 0));
  // 4) 기록 스타일: 리뷰당 (사진 리뷰 + 30자 이상 글 + 추천 메뉴) + 메뉴 등록 · 메뉴판 사진 제보(가중 2)
  const richness =
    a.total > 0
      ? (a.photoReviews + a.longReviews + Math.min(a.menuPicks, a.total) + (a.contrib.menus + a.contrib.menuPhotos * 2) * 0.5) /
        a.total
      : 0;
  const rich = clamp(50 + (richness - RICH_RECORD) * 60);

  const axes: MbtiAxis[] = [
    {
      key: "temp",
      title: "평가 온도",
      left: { letter: "W", name: "후한" },
      right: { letter: "C", name: "깐깐" },
      leftScore: warm,
      detail: `평균 별점 ${avg.toFixed(2)}점 · 4.0점 이상 ${a.highRatio}%`,
    },
    {
      key: "spread",
      title: "평가 폭",
      left: { letter: "D", name: "다채로운" },
      right: { letter: "S", name: "한결같은" },
      leftScore: wide,
      detail: `별점 편차 ±${a.spread.toFixed(2)}`,
    },
    {
      key: "path",
      title: "발길",
      left: { letter: "E", name: "탐험" },
      right: { letter: "L", name: "단골" },
      leftScore: explore,
      detail: `${a.placeCount}곳 · 재방문 ${a.revisitRate}% · 카테고리 ${diversity}종`,
    },
    {
      key: "record",
      title: "기록 스타일",
      left: { letter: "R", name: "정성 기록" },
      right: { letter: "Q", name: "간결 별점" },
      leftScore: rich,
      detail: `사진 리뷰 ${a.photoReviews} · 추천 메뉴 ${a.menuPicks} · 메뉴 제보 ${
        a.contrib.menus + a.contrib.menuPhotos
      }`,
    },
  ];
  const code = axes.map((x) => (x.leftScore >= 50 ? x.left.letter : x.right.letter)).join("");
  return { code, ...MBTI_TYPES[code], axes };
}
