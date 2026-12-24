/**
 * 기록 저장 직후 피드백 + [되돌리기] (화면을 옮겨도 이어지게 메모리에 둔다).
 * 기록하기(WriteForm)가 저장 후 지도로 이동하므로, 토스트는 레이아웃의 SaveFeedbackToast 가 그린다.
 *  - showSaveFeedback: 저장 직후 호출 (undo 는 직전 상태로 되돌리는 함수, 실패하면 안내 문구를 돌려준다)
 *  - REVIEWS_CHANGED_EVENT: 되돌리기로 기록이 바뀌면 보내는 신호 → 지도가 핀 · 열린 시트를 새로 불러온다
 */
export type SaveFeedback = {
  /** 같은 내용을 다시 띄울 때도 새 토스트로 보이게 */
  id: number;
  title: string;
  /** "3번째 기록 · 성북구 +1 · 입맛 분석까지 7개" */
  detail: string | null;
  /** 되돌리기 (null = 성공, 문자열 = 실패 안내). 없으면 버튼을 숨긴다 */
  undo?: () => Promise<string | null>;
};

export const REVIEWS_CHANGED_EVENT = "spoonmark:reviews-changed";

let current: SaveFeedback | null = null;
let seq = 0;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

export function showSaveFeedback(feedback: Omit<SaveFeedback, "id">) {
  current = { ...feedback, id: ++seq };
  emit();
}

export function clearSaveFeedback(id?: number) {
  if (id !== undefined && current?.id !== id) return;
  current = null;
  emit();
}

export function subscribeSaveFeedback(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export const getSaveFeedback = () => current;
export const getServerSaveFeedback = () => null;

/** 되돌리기 등으로 내 기록이 바뀌었음을 열린 화면(지도)에 알린다 */
export function notifyReviewsChanged() {
  window.dispatchEvent(new Event(REVIEWS_CHANGED_EVENT));
}
