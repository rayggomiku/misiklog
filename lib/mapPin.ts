/**
 * 지도 핀(물방울 모양) DOM 생성. 카카오 CustomOverlay 의 content 로 쓴다.
 * 모든 핀은 아래 뾰족한 끝이 좌표를 가리키므로 overlay 의 yAnchor 는 1.
 *
 * 종류별 스타일 — 7~8단계에서 리뷰/북마크 표시를 바꿀 때 PIN_STYLES 만 고치면 된다.
 *  - reviewed:   스푼마크 기록(리뷰)이 있는 매장
 *  - bookmarked: 내가 북마크한 매장
 *  - general:    '전체 매장 보기'의 일반 매장
 *  - selected:   사용자가 누른 매장 (가장 크고 진한 강조색 + 이름 라벨)
 */
export type PinKind = "reviewed" | "bookmarked" | "general";

const BRAND = "#f97316"; // 스푼마크 메인 오렌지
const ACCENT = "#c2410c"; // 선택 강조 (진한 오렌지)

type PinStyle = { width: number; fill: string; glyph: "dot" | "star" | "none" };

const PIN_STYLES: Record<PinKind | "selected", PinStyle> = {
  reviewed: { width: 30, fill: BRAND, glyph: "dot" },
  bookmarked: { width: 30, fill: BRAND, glyph: "star" },
  general: { width: 22, fill: "#fb923c", glyph: "none" },
  selected: { width: 40, fill: ACCENT, glyph: "dot" },
};

const GLYPHS = {
  dot: '<circle cx="12" cy="11.5" r="3.6" fill="#fff"/>',
  star: '<path fill="#fff" d="M12 6.6l1.5 3.1 3.4.4-2.5 2.3.7 3.3L12 14l-3.1 1.7.7-3.3-2.5-2.3 3.4-.4z"/>',
  none: "",
};

// ───────── 점수 알약 핀 (꼬리 달린 말풍선) ─────────

/** 점수 핀: 공식 별점(3명 이상) · 참고 별점(1~2명, 연한 회색) · 공식 별점 전 '내 별점' */
export type PinScore =
  | { kind: "official"; rating: number; reviewers?: number }
  | { kind: "reference"; rating: number; reviewers: number }
  | { kind: "mine"; rating: number };

/**
 * 핀 표시 방식
 *  - normal:   기존 (점수 알약 또는 물방울)
 *  - featured: 화면 전체 별점 상위 핀 (pinLayoutOf 의 개수·간격으로 고른 곳) — 더 크고 선명한 점수 알약
 */
export type PinVariant = "normal" | "featured";

/**
 * 줌 레벨별 점수 핀 배치 규칙.
 *  - max: 화면에 띄울 점수 핀 최대 개수
 *  - boxW · boxH: 충돌 판정 사각형(px). 알약 핀 글자가 서로 겹쳐 읽히지 않을 만큼만 —
 *    두 핀의 가로 거리 < boxW 이고 세로 거리 < boxH 일 때만 겹침으로 본다 (먹자골목처럼 모인 곳은 자연스럽게 모여 보이게)
 *  - showAll: true 면 일반 매장(별점 없음)도 충돌 제한 없이 모두 표시 (골목 확대)
 *             false 면 별점 있는 매장만 실제 위치 그대로 (넓은 줌)
 */
export type PinLayout = { max: number; boxW: number; boxH: number; showAll: boolean };
const PIN_BOX = { boxW: 48, boxH: 24 };
export function pinLayoutOf(level: number): PinLayout {
  if (level <= 2) return { max: 18, ...PIN_BOX, showAll: true };
  if (level === 3) return { max: 12, ...PIN_BOX, showAll: false };
  return { max: 10, ...PIN_BOX, showAll: false };
}

/** 배치 우선순위: 공식 별점 높은 순 → 참고(·내) 별점 높은 순 → 리뷰 수 많은 순 → 점수 없음 */
export function comparePinPriority(a: PinScore | undefined, b: PinScore | undefined) {
  const tier = (s?: PinScore) => (s?.kind === "official" ? 2 : s ? 1 : 0);
  const reviewers = (s?: PinScore) => (s && s.kind !== "mine" ? (s.reviewers ?? 0) : 0);
  return tier(b) - tier(a) || (b?.rating ?? 0) - (a?.rating ?? 0) || reviewers(b) - reviewers(a);
}

/**
 * 픽셀 사각형 충돌 방지 배치. items 는 이미 우선순위 순으로 정렬돼 있어야 한다.
 * 앞에서부터 하나씩 실제 위치에 놓되, 이미 놓인 핀과 글자가 겹칠 만큼(boxW × boxH 안) 가까울 때만 건너뛴다.
 * 위치를 옮기거나 빈 곳을 억지로 채우지 않는다.
 */
export function placeWithoutOverlap<T>(
  items: T[],
  pointOf: (item: T) => { x: number; y: number },
  { max, boxW, boxH }: Pick<PinLayout, "max" | "boxW" | "boxH">,
) {
  const placed: { item: T; x: number; y: number }[] = [];
  for (const item of items) {
    if (placed.length >= max) break;
    const { x, y } = pointOf(item);
    if (placed.some((p) => Math.abs(p.x - x) < boxW && Math.abs(p.y - y) < boxH)) continue;
    placed.push({ item, x, y });
  }
  return placed.map((p) => p.item);
}

/** 공식 별점 이 점수 이상은 최상위 맛집(다크 차콜)으로 강조 */
export const TOP_RATING = 4.0;

type PillStyle = { bg: string; border: string; text: string; star: string };
const PILL_STYLES = {
  top: { bg: "#1F2937", border: "#ffffff", text: "#ffffff", star: BRAND }, // 공식 4.0 이상
  official: { bg: BRAND, border: "#ffffff", text: "#ffffff", star: "#ffffff" }, // 공식 4.0 미만
  mine: { bg: "#ffffff", border: BRAND, text: "#ea580c", star: BRAND }, // 공식 전 · 내 별점
  reference: { bg: "#F9FAFB", border: "#D1D5DB", text: "#6B7280", star: "#9CA3AF" }, // 참고 별점 (1~2명)
} satisfies Record<string, PillStyle>;

/** 겹칠 때 위에 보일 순서 (선택 핀 > 점수 핀 > 물방울 핀) — CustomOverlay zIndex 로 쓴다 */
export function pinZIndex(kind: PinKind, score: PinScore | undefined, selected: boolean, variant: PinVariant = "normal") {
  if (selected) return 100;
  if (variant === "featured") return 60 + Math.round((score?.rating ?? 0) * 2); // 상위 N곳끼리도 높은 점수가 위
  if (score?.kind === "official") return score.rating >= TOP_RATING ? 40 : 30;
  if (score?.kind === "mine") return 20;
  if (score?.kind === "reference") return 10;
  return kind === "general" ? 1 : 2;
}

function createScorePill(score: PinScore, selected: boolean, big = false) {
  const style =
    score.kind === "mine"
      ? PILL_STYLES.mine
      : score.kind === "reference"
        ? PILL_STYLES.reference
        : score.rating >= TOP_RATING
          ? PILL_STYLES.top
          : PILL_STYLES.official;
  const wrap = document.createElement("span");
  wrap.style.cssText = `display:flex;flex-direction:column;align-items:center;filter:drop-shadow(0 2px 3px rgba(0,0,0,0.3));${
    selected ? "transform:scale(1.18);transform-origin:50% 100%;" : ""
  }`;

  const pill = document.createElement("span");
  pill.style.cssText = `display:inline-flex;align-items:center;gap:${big ? 3 : 2}px;height:${big ? 30 : 24}px;padding:0 ${big ? 11 : 8}px;border-radius:9999px;white-space:nowrap;font-size:${big ? 14 : 12}px;font-weight:700;line-height:1;letter-spacing:-0.01em;background:${style.bg};color:${style.text};border:2px solid ${style.border};${
    selected ? `box-shadow:0 0 0 2px ${ACCENT};` : ""
  }`;
  if (score.kind === "mine") {
    const mine = document.createElement("span");
    mine.textContent = "내";
    mine.style.cssText = "font-size:11px;font-weight:600;margin-right:1px;";
    pill.append(mine);
  }
  const star = document.createElement("span");
  star.textContent = "★";
  star.style.color = style.star;
  const value = document.createElement("span");
  value.textContent = score.rating.toFixed(1);
  pill.append(star, value);

  // 아래쪽 작은 꼬리: 끝이 좌표를 가리킨다 (yAnchor 1)
  const tail = document.createElement("span");
  tail.style.cssText = "display:block;margin-top:-2px;";
  tail.innerHTML = `<svg width="14" height="8" viewBox="0 0 14 8" aria-hidden="true">
    <path d="M1 0L7 7L13 0" fill="${style.bg}" stroke="${style.border}" stroke-width="2" stroke-linejoin="round"/>
    <rect x="1" y="0" width="12" height="1.6" fill="${style.bg}"/>
  </svg>`;
  wrap.append(pill, tail);
  return wrap;
}

/** 같은 위치에 겹친 매장 수 배지 ("+2") — 핀 그림의 오른쪽 위 */
function appendGroupBadge(target: HTMLElement, extra: number) {
  target.style.position = "relative";
  const badge = document.createElement("span");
  badge.textContent = `+${extra}`;
  badge.style.cssText =
    "position:absolute;top:-7px;right:-10px;min-width:20px;height:20px;padding:0 5px;border-radius:9999px;display:flex;align-items:center;justify-content:center;font-size:11px;font-weight:700;line-height:1;color:#fff;background:#111827;border:2px solid #fff;box-shadow:0 1px 3px rgba(0,0,0,0.3);";
  target.append(badge);
}

/**
 * 지도 핀 DOM. score 가 있으면 점수 알약 핀, 없으면 기존 물방울 핀.
 * selected 이면 크게 + 위쪽에 상호명 라벨.
 * groupExtra 가 1 이상이면 같은 위치의 다른 매장 수를 "+N" 배지로 붙인다.
 */
export function createPinElement(
  kind: PinKind,
  selected: boolean,
  name: string,
  onClick: () => void,
  score?: PinScore,
  variant: PinVariant = "normal",
  groupExtra = 0,
) {
  const el = document.createElement("button");
  el.type = "button";
  el.setAttribute(
    "aria-label",
    score
      ? `${name} ${score.kind === "mine" ? "내 별점" : score.kind === "reference" ? "참고 별점" : "별점"} ${score.rating.toFixed(1)}`
      : name,
  );
  el.className = "flex flex-col items-center";
  el.onclick = (e) => {
    e.stopPropagation();
    onClick();
  };

  if (selected) {
    const label = document.createElement("span");
    label.className =
      "mb-1 max-w-[160px] truncate rounded-full bg-white px-3 py-1 text-xs font-semibold text-gray-900 shadow-md";
    label.textContent = name;
    if (score) label.style.marginBottom = "8px"; // 커진 알약과 겹치지 않게
    el.append(label);
  }

  if (score) {
    const pill = createScorePill(score, selected, variant === "featured" && !selected);
    if (groupExtra > 0) appendGroupBadge(pill, groupExtra);
    el.append(pill);
    return el;
  }

  const style = PIN_STYLES[selected ? "selected" : kind];
  const height = Math.round(style.width * (32 / 24));
  const pin = document.createElement("span");
  pin.style.display = "block";
  pin.style.filter = "drop-shadow(0 2px 2px rgba(0,0,0,0.35))";
  pin.innerHTML = `<svg width="${style.width}" height="${height}" viewBox="0 0 24 32" aria-hidden="true">
    <path d="M12 30.5C12 30.5 2.5 20.6 2.5 12a9.5 9.5 0 0 1 19 0c0 8.6-9.5 18.5-9.5 18.5z"
      fill="${style.fill}" stroke="#fff" stroke-width="2.4" stroke-linejoin="round"/>
    ${GLYPHS[style.glyph]}
  </svg>`;
  if (groupExtra > 0) appendGroupBadge(pin, groupExtra);
  el.append(pin);
  return el;
}
