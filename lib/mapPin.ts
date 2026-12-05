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

export function createPinElement(kind: PinKind, selected: boolean, name: string, onClick: () => void) {
  const style = PIN_STYLES[selected ? "selected" : kind];
  const height = Math.round(style.width * (32 / 24));

  const el = document.createElement("button");
  el.type = "button";
  el.setAttribute("aria-label", name);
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
    el.append(label);
  }

  const pin = document.createElement("span");
  pin.style.display = "block";
  pin.style.filter = "drop-shadow(0 2px 2px rgba(0,0,0,0.35))";
  pin.innerHTML = `<svg width="${style.width}" height="${height}" viewBox="0 0 24 32" aria-hidden="true">
    <path d="M12 30.5C12 30.5 2.5 20.6 2.5 12a9.5 9.5 0 0 1 19 0c0 8.6-9.5 18.5-9.5 18.5z"
      fill="${style.fill}" stroke="#fff" stroke-width="2.4" stroke-linejoin="round"/>
    ${GLYPHS[style.glyph]}
  </svg>`;
  el.append(pin);
  return el;
}
