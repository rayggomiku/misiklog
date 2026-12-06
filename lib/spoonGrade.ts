/**
 * 스푼 등급(7단계 신뢰도 레벨) + 타베로그식 가중치 별점.
 *
 * 실제 저장값(users.reviewer_level, users.trust_weight)은 DB 함수 recalc_reviewer_grade 가
 * 리뷰·좋아요·메뉴가 바뀔 때마다 트리거로 다시 계산한다 (supabase/spoon_grade.sql).
 * 이 파일은 같은 규칙의 상수와 계산 함수 — 화면 표시와 규칙 확인(테스트)용이다.
 * ⚠️ 숫자를 바꿀 때는 supabase/spoon_grade.sql 도 같이 바꿔야 실제 반영된다.
 */

export type SpoonLevel = 1 | 2 | 3 | 4 | 5 | 6 | 7;

export type SpoonGrade = {
  level: SpoonLevel;
  name: string;
  /** 이 등급의 기본 가중치 (패널티 전) */
  baseWeight: number;
  /** 이 신뢰도 점수 이상이면 이 등급 */
  minScore: number;
  /** 가게 평점 영향력 안내 (Lv.1~3 은 없음) */
  influence: string | null;
};

export const SPOON_GRADES: readonly SpoonGrade[] = [
  { level: 1, name: "새싹 스푼", baseWeight: 0.6, minScore: 0, influence: null },
  { level: 2, name: "오렌지 스푼", baseWeight: 0.8, minScore: 30, influence: null },
  { level: 3, name: "실버 스푼", baseWeight: 1.0, minScore: 100, influence: null },
  { level: 4, name: "골드 스푼", baseWeight: 1.2, minScore: 250, influence: "내 점수가 가게 평점에 더 높게 반영돼요" },
  { level: 5, name: "플래티넘 스푼", baseWeight: 1.5, minScore: 500, influence: "내 점수가 가게 평점에 훨씬 높게 반영돼요" },
  { level: 6, name: "블랙 스푼", baseWeight: 1.8, minScore: 1000, influence: "내 점수가 가게 평점에 아주 크게 반영돼요" },
  { level: 7, name: "마스터 스푼", baseWeight: 2.0, minScore: 2000, influence: "내 점수가 가게 평점에 최고 비중으로 반영돼요" },
];

/** 신뢰도 점수 배점 */
export const TRUST_POINTS = {
  /** 서로 다른 식당 1곳 */
  perPlace: 10,
  /** 사진 포함 리뷰 1개 */
  perPhoto: 5,
  /** 사진 태그가 '메뉴판' 또는 '가게 내·외부'면 추가 */
  perInfoPhotoBonus: 3,
  /** 30자 이상 리뷰 1개 (복붙 제외) */
  perLongReview: 5,
  longReviewMinLength: 30,
  /** 직접 등록한 메뉴 1개 (최대 menuCap 개까지) */
  perMenu: 3,
  menuCap: 30,
  /** 받은 좋아요 1개 (리뷰 1개당 최대 likesCapPerReview 개, 사진 리뷰는 photoLikeMultiplier 배) */
  perLike: 1,
  likesCapPerReview: 10,
  photoLikeMultiplier: 1.5,
} as const;

/** 어뷰징 방어 */
export const TRUST_GUARDS = {
  /** 공백·특수문자 제거 후 이 길이 이상인 본문을 다른 식당에 그대로 붙이면 복붙 (그 리뷰는 경험치 0) */
  copyPasteMinLength: 20,
  /** 복붙이 이만큼 쌓이면 가중치 패널티 */
  copyPastePenaltyCount: 3,
  copyPastePenalty: 0.3,
  /** 리뷰가 이만큼 이상인데 별점 표준편차가 biasMaxStddev 미만이면 편향 평가 패널티 */
  biasMinReviews: 5,
  biasMaxStddev: 0.2,
  biasPenalty: 0.3,
} as const;

export const TRUST_WEIGHT_MIN = 0.3;
export const TRUST_WEIGHT_MAX = 2.0;

export const INFO_PHOTO_TAGS = ["메뉴판", "가게 내·외부"] as const;
export const PHOTO_TAGS = ["음식", ...INFO_PHOTO_TAGS] as const;
export type PhotoTag = (typeof PHOTO_TAGS)[number];

/** 계산에 필요한 내 리뷰 정보 */
export type TrustReview = {
  id: string;
  place_id: string;
  rating: number;
  comment: string | null;
  photo_url: string | null;
  photo_tag?: PhotoTag | null;
  created_at: string;
  /** 이 리뷰가 받은 좋아요 수 */
  likes?: number;
};

export type TrustResult = {
  /** 비공개 내부 점수 (화면에 숫자로 보여주지 않는다) */
  score: number;
  level: SpoonLevel;
  weight: number;
  copyPasteCount: number;
  penalties: { copyPaste: boolean; bias: boolean };
};

/** 복붙 판정용: 공백·특수문자 제거 + 소문자 */
export const normalizeComment = (s: string | null) => (s ?? "").toLowerCase().replace(/[^0-9a-z가-힣]/g, "");

export function gradeOf(level: number): SpoonGrade {
  return SPOON_GRADES.find((g) => g.level === level) ?? SPOON_GRADES[0];
}

export function levelForScore(score: number): SpoonLevel {
  let level: SpoonLevel = 1;
  for (const g of SPOON_GRADES) if (score >= g.minScore) level = g.level;
  return level;
}

const stddevPop = (xs: number[]) => {
  if (xs.length === 0) return 0;
  const mean = xs.reduce((a, b) => a + b, 0) / xs.length;
  return Math.sqrt(xs.reduce((a, b) => a + (b - mean) ** 2, 0) / xs.length);
};

/**
 * 신뢰도 점수 → 등급 → 가중치 (DB 함수 recalc_reviewer_grade 와 같은 규칙).
 * menuCount: place_menus 에 직접 등록한 메뉴 수
 */
export function computeTrust(reviews: TrustReview[], menuCount: number): TrustResult {
  const P = TRUST_POINTS;
  const G = TRUST_GUARDS;

  // 먼저 쓴 순서대로 보며, 20자 이상 본문이 '다른 식당'의 앞선 리뷰와 같으면 복붙
  const ordered = [...reviews].sort((a, b) => a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id));
  const firstPlacesByText = new Map<string, Set<string>>();
  const valid: TrustReview[] = [];
  let copyPasteCount = 0;
  for (const r of ordered) {
    const norm = normalizeComment(r.comment);
    if (norm.length >= G.copyPasteMinLength) {
      const places = firstPlacesByText.get(norm) ?? new Set<string>();
      const isDupe = [...places].some((p) => p !== r.place_id);
      places.add(r.place_id);
      firstPlacesByText.set(norm, places);
      if (isDupe) {
        copyPasteCount++;
        continue; // 경험치 0
      }
    }
    valid.push(r);
  }

  const distinctPlaces = new Set(valid.map((r) => r.place_id)).size;
  const photoPoints = valid.reduce(
    (sum, r) =>
      r.photo_url
        ? sum + P.perPhoto + ((INFO_PHOTO_TAGS as readonly string[]).includes(r.photo_tag ?? "") ? P.perInfoPhotoBonus : 0)
        : sum,
    0
  );
  const longReviews = valid.filter((r) => (r.comment ?? "").trim().length >= P.longReviewMinLength).length;
  const likePoints = valid.reduce(
    (sum, r) =>
      sum + Math.min(r.likes ?? 0, P.likesCapPerReview) * P.perLike * (r.photo_url ? P.photoLikeMultiplier : 1),
    0
  );

  const score =
    distinctPlaces * P.perPlace +
    photoPoints +
    longReviews * P.perLongReview +
    Math.min(menuCount, P.menuCap) * P.perMenu +
    likePoints;

  const level = levelForScore(score);
  let weight = gradeOf(level).baseWeight;
  const copyPaste = copyPasteCount >= G.copyPastePenaltyCount;
  if (copyPaste) weight -= G.copyPastePenalty;
  const bias = reviews.length >= G.biasMinReviews && stddevPop(reviews.map((r) => Number(r.rating))) < G.biasMaxStddev;
  if (bias) weight -= G.biasPenalty;
  weight = Math.round(Math.min(TRUST_WEIGHT_MAX, Math.max(TRUST_WEIGHT_MIN, weight)) * 100) / 100;

  return { score, level, weight, copyPasteCount, penalties: { copyPaste, bias } };
}

/** 가중 평균 공식 별점 (place_stats 뷰와 같은 식). 리뷰어 3명 미만이면 null = '평가 중' */
export function weightedAverage(entries: { rating: number; weight: number }[]): number | null {
  if (entries.length < 3) return null;
  const w = entries.reduce((s, e) => s + e.weight, 0);
  if (w === 0) return null;
  return Math.round((entries.reduce((s, e) => s + e.weight * e.rating, 0) / w) * 100) / 100;
}
