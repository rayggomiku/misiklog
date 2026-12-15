/**
 * 누적 기록 수(내 리뷰 수)에 따른 활동 칭호 15단계.
 * 지금 칭호는 기록 수로 자동으로 정해지고, 달성한 칭호 중 하나를 골라 이름 옆에 장착할 수 있다
 * (users.equipped_badge = 'title:<id>' — 히든 뱃지와 같은 자리 1개).
 * id 는 DB 에 저장되므로 바꾸지 않는다 (예전 8단계 id 는 같은 이름의 단계에 그대로 남겨 둠).
 * tone: 칭호 글자색(흰 바탕). 단계가 오를수록 오렌지 → 버건디 → 플럼 → 미드나잇, 최고 단계는 금빛 (큰 글자는 GOLD_TEXT 그라데이션, 작은 글자는 tone).
 */
export const ACTIVITY_TITLES = [
  { id: "first_spoon", tone: "#6B6B6B", min: 0, label: "아직 첫 숟가락을 들기 전" },
  { id: "new_spoon", tone: "#D9530F", min: 1, label: "숟가락을 막 든 새내기" },
  { id: "rookie", tone: "#CF4A0E", min: 3, label: "갓 입문한 미식 기록자" },
  { id: "collector", tone: "#C44112", min: 5, label: "동네 맛집 수집가" },
  { id: "alley_explorer", tone: "#B8391B", min: 10, label: "단골 골목 탐험가" },
  { id: "busy_spoon", tone: "#AC3225", min: 15, label: "숟가락이 바쁜 기록러" },
  { id: "taste_seeker", tone: "#A02B30", min: 25, label: "맛의 결을 찾는 기록가" },
  { id: "archiver", tone: "#922638", min: 40, label: "믿고 보는 미식 아카이버" },
  { id: "detail_collector", tone: "#822240", min: 60, label: "한 끼의 디테일 수집가" },
  { id: "walking_guide", tone: "#702048", min: 90, label: "걸어 다니는 맛집 도감" },
  { id: "local_guide", tone: "#5C1F4E", min: 130, label: "동네 미식 길잡이" },
  { id: "veteran_critic", tone: "#482050", min: 180, label: "스푼마크 베테랑 평론가" },
  { id: "data_curator", tone: "#352050", min: 250, label: "미식 데이터 큐레이터" },
  { id: "legend_archivist", tone: "#1F2347", min: 350, label: "전설의 식도락 아카이비스트" },
  { id: "living_history", tone: "#966800", min: 500, label: "살아있는 미식의 역사" },
] as const;

export type ActivityTitle = (typeof ACTIVITY_TITLES)[number];

/** 최고 칭호의 큰 글자용 금빛: 짙은 금 사이로 밝은 빛이 두 번 스친다 */
const GOLD_TEXT = "linear-gradient(100deg, #A87400 0%, #D9A514 22%, #F2CB4E 34%, #C48A00 52%, #A87400 66%, #E3B32A 84%, #B67F00 100%)";

/** 칭호를 크게 쓸 때의 글자색 스타일 */
export function activityTitleStyle(title: ActivityTitle) {
  return title.id === "living_history"
    ? { backgroundImage: GOLD_TEXT, backgroundClip: "text", WebkitBackgroundClip: "text", color: "transparent" }
    : { color: title.tone };
}

/** 지금 칭호 (기록 수 기준 가장 높은 단계) */
export function currentActivityTitle(count: number): ActivityTitle {
  return [...ACTIVITY_TITLES].reverse().find((t) => count >= t.min) ?? ACTIVITY_TITLES[0];
}

/** 지금까지 달성해서 장착할 수 있는 칭호 (기록 0개 단계는 제외) */
export function earnedActivityTitles(count: number): ActivityTitle[] {
  return ACTIVITY_TITLES.filter((t) => t.min > 0 && count >= t.min);
}

/** 다음 칭호까지 남은 기록 수 (최고 단계면 null) */
export function nextActivityTitle(count: number) {
  const next = ACTIVITY_TITLES.find((t) => t.min > count);
  return next ? { title: next, remaining: next.min - count } : null;
}

export const activityTitleById = (id: string) => ACTIVITY_TITLES.find((t) => t.id === id) ?? null;
