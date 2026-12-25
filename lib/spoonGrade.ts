/**
 * 스푼 등급(9단계 신뢰도 레벨 — Lv.7 다이아부터 고난도 구간) + 타베로그식 가중치 별점.
 *
 * 실제 저장값(users.reviewer_level, users.trust_weight)은 DB 함수 recalc_reviewer_grade 가
 * 리뷰·좋아요·메뉴가 바뀔 때마다 트리거로 다시 계산한다 (최신 정의: supabase/beta_rating.sql).
 *
 * 역할 분리 (베타):
 *  - 스푼 레벨(reviewer_level) = 활동 전반 점수 (리뷰 활동 + 메뉴 등록 + 메뉴판 사진 제보)
 *  - 평점 가중치(trust_weight) = 리뷰 활동 점수만 (방문 식당 수 · 사진 · 긴 리뷰 · 받은 좋아요) 로 정한 단계의 기본 가중치
 *                               − 복붙 · 편향 패널티 → 0.30~2.00
 *  - 공식 별점 = 약한 베이지안 평균 (RATING_PRIOR, weightedAverage)
 * 이 파일은 같은 규칙의 상수와 계산 함수 — 화면 표시와 규칙 확인(테스트)용이다.
 * ⚠️ 숫자를 바꿀 때는 supabase/spoon_grade.sql 도 같이 바꿔야 실제 반영된다.
 */

export type SpoonLevel = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9;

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
  { level: 5, name: "플래티넘 스푼", baseWeight: 1.4, minScore: 500, influence: "내 점수가 가게 평점에 훨씬 높게 반영돼요" },
  { level: 6, name: "에메랄드 스푼", baseWeight: 1.55, minScore: 800, influence: "내 점수가 가게 평점에 꽤 크게 반영돼요" },
  // ↓ 고난도 구간
  { level: 7, name: "다이아 스푼", baseWeight: 1.7, minScore: 1800, influence: "내 점수가 가게 평점에 아주 크게 반영돼요" },
  { level: 8, name: "블랙 스푼", baseWeight: 1.85, minScore: 3500, influence: "내 점수가 가게 평점에 최상위 비중으로 반영돼요" },
  { level: 9, name: "마스터 스푼", baseWeight: 2.0, minScore: 6000, influence: "내 점수가 가게 평점에 최고 비중으로 반영돼요" },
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
  /** 메뉴판 사진 제보: 매장 첫 제보 / 6개월 이상 지난 뒤 갱신 (보너스 합계는 menuPhotoCap 까지) */
  menuPhotoFirst: 8,
  menuPhotoRefresh: 4,
  menuPhotoCap: 120,
} as const;

/** place_menu_photos.bonus_type */
export type MenuPhotoBonus = "first" | "refresh" | "none";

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

/**
 * 베이지안 보정 (공식·참고 별점 공통) — DB 함수 rating_prior_weight() · rating_prior_score() 와 같은 값.
 *   별점 = (weight × score + Σ 가중치×별점) / (weight + Σ 가중치)
 * 베타: 약하게 (리뷰 몇 개로도 점수 변화가 보이도록). 성숙기 목표 분포(4.5+ 약 0.07% · 4.0~4.49 약 3%)에 맞춰
 * weight 를 올리거나 score 를 조정한다 — 바꿀 땐 supabase/beta_rating.sql 의 두 함수도 함께 (운영 DB 반영은 rating_prior_3.sql 처럼 함수만 담은 파일로).
 * score 3.0 = RATING_ANCHORS.base (충분히 맛있는 집, lib/ratingGuide.ts) — 기록이 적으면 이 점수 쪽으로 당겨진다.
 */
export const RATING_PRIOR = { weight: 2.0, score: 3.0 } as const;

/**
 * 빠른 별점(코멘트 · 사진 없이 빠른 별점 화면에서 남긴 기록)의 가중치 배수 — DB 함수 quick_rating_factor() 와 같은 값.
 * reviews.quick_only(= is_quick and 코멘트 없음 and 사진 없음, DB 자동 계산)가 true 인 최신 리뷰에만 곱한다.
 * 나중에 코멘트나 사진을 넣으면 quick_only 가 false 가 되어 일반 가중치로 돌아간다 (supabase/quick_rating.sql).
 */
export const QUICK_RATING_FACTOR = 0.5;

/** 베타 보류 규칙 — 표본이 쌓일 때까지 0 (적용 안 함) */
export const RATING_WEIGHT_DEFERRED = {
  /** 초저성실 단문 리뷰 감점 */
  lowEffortPenalty: 0,
  /** 장르별(카테고리 전문성) 가중치 */
  genreBonus: 0,
} as const;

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
  /** 비공개 내부 점수 — 활동 전반 (스푼 레벨용, 화면에 숫자로 보여주지 않는다) */
  score: number;
  /** 리뷰 활동 점수 (평점 가중치용 — 메뉴 · 메뉴판 사진 제외) */
  reviewScore: number;
  level: SpoonLevel;
  /** 평점 가중치를 정한 단계 (reviewScore 기준) */
  ratingLevel: SpoonLevel;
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
 * menuPhotoBonuses: 내가 올린 메뉴판 사진들의 bonus_type
 */
export function computeTrust(
  reviews: TrustReview[],
  menuCount: number,
  menuPhotoBonuses: MenuPhotoBonus[] = []
): TrustResult {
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

  const menuPhotoPoints = menuPhotoBonuses.reduce(
    (sum, b) => sum + (b === "first" ? P.menuPhotoFirst : b === "refresh" ? P.menuPhotoRefresh : 0),
    0
  );

  // 리뷰 활동 점수 → 평점 가중치 / 여기에 메뉴 · 메뉴판 사진을 더한 활동 전반 점수 → 스푼 레벨
  const reviewScore = distinctPlaces * P.perPlace + photoPoints + longReviews * P.perLongReview + likePoints;
  const score =
    reviewScore + Math.min(menuCount, P.menuCap) * P.perMenu + Math.min(menuPhotoPoints, P.menuPhotoCap);

  const level = levelForScore(score);
  const ratingLevel = levelForScore(reviewScore);
  let weight = gradeOf(ratingLevel).baseWeight;
  const copyPaste = copyPasteCount >= G.copyPastePenaltyCount;
  if (copyPaste) weight -= G.copyPastePenalty;
  const bias = reviews.length >= G.biasMinReviews && stddevPop(reviews.map((r) => Number(r.rating))) < G.biasMaxStddev;
  if (bias) weight -= G.biasPenalty;
  weight = Math.round(Math.min(TRUST_WEIGHT_MAX, Math.max(TRUST_WEIGHT_MIN, weight)) * 100) / 100;

  return { score, reviewScore, level, ratingLevel, weight, copyPasteCount, penalties: { copyPaste, bias } };
}

/** 공식 별점 공개에 필요한 서로 다른 리뷰어 수 (place_stats 뷰의 count(*) >= 3) */
export const OFFICIAL_MIN_REVIEWERS = 3;
/** trust_weight 를 모를 때 쓰는 기본값 (place_stats 뷰의 coalesce(u.trust_weight, 0.60)) */
export const DEFAULT_TRUST_WEIGHT = 0.6;

/**
 * 공식 별점 = place_stats 뷰(supabase/quick_rating.sql)와 완전히 같은 식 (약한 베이지안 평균).
 *   w = coalesce(trust_weight, 0.60) × (quick_only ? QUICK_RATING_FACTOR : 1)
 *   round( (prior_weight × prior_score + SUM(w × rating)) / (prior_weight + SUM(w)), 2 )
 * entries 는 '리뷰어당 그 매장 최신 리뷰 1개'. 리뷰어가 minReviewers 명 미만이면 null.
 * (기본 3명 = 공식 별점. 1 을 넘기면 1~2명 '참고 별점'도 같은 식으로 계산 — place_stats 뷰와 같음, lib/ratingTier.ts)
 *
 * 소수점 오차 없이 맞추려고 정수로 계산한다: trust_weight ×100 · 빠른 별점 배수 ×10 → 가중치 ×1000, 점수(rating · prior score) → ×100.
 * Postgres numeric round 는 .5 를 0 에서 먼 쪽으로 올린다 (별점은 양수라 일반 반올림과 같음).
 */
export function weightedAverage(
  entries: { rating: number; weight: number | null | undefined; quickOnly?: boolean | null }[],
  minReviewers = OFFICIAL_MIN_REVIEWERS,
): number | null {
  if (entries.length < Math.max(1, minReviewers)) return null;
  const quickFactor = Math.round(QUICK_RATING_FACTOR * 10);
  const priorWeight = Math.round(RATING_PRIOR.weight * 1000);
  let num = priorWeight * Math.round(RATING_PRIOR.score * 100); // Σ (w×1000)(r×100), 보정값 포함
  let den = priorWeight; // Σ (w×1000), 보정값 포함
  for (const e of entries) {
    const w = Math.round(Number(e.weight ?? DEFAULT_TRUST_WEIGHT) * 100) * (e.quickOnly ? quickFactor : 10);
    num += w * Math.round(Number(e.rating) * 100);
    den += w;
  }
  if (den === 0) return null;
  // 평균×100 = num / den 을 정수로 반올림
  return Math.floor((num * 2 + den) / (2 * den)) / 100;
}
