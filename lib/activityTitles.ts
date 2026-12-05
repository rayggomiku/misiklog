/**
 * 누적 기록 수(내 리뷰 수)에 따른 활동 칭호.
 * 이름 옆에 장착하면 users.equipped_badge = 'title:<id>'
 */
export const ACTIVITY_TITLES = [
  { id: "first_spoon", min: 0, label: "아직 첫 숟가락을 들기 전" },
  { id: "rookie", min: 1, label: "갓 입문한 미식 기록자" },
  { id: "collector", min: 5, label: "동네 맛집 수집가" },
  { id: "busy_spoon", min: 15, label: "숟가락이 바쁜 기록러" },
  { id: "archiver", min: 30, label: "믿고 보는 미식 아카이버" },
  { id: "walking_guide", min: 50, label: "걸어 다니는 맛집 도감" },
  { id: "veteran_critic", min: 100, label: "스푼마크 베테랑 평론가" },
  { id: "living_history", min: 300, label: "살아있는 미식의 역사" },
] as const;

export type ActivityTitle = (typeof ACTIVITY_TITLES)[number];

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
