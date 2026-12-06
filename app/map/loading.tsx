import Bone from "@/components/skeleton/Bone";

/** 지도(/map) 로딩 스켈레톤 — 지도 영역 + 상단 검색창 · 칩 줄 + 오른쪽 아래 버튼 자리 */
export default function Loading() {
  return (
    <div
      className="relative h-[calc(100dvh-var(--nav-space))] w-full overflow-hidden bg-gray-100"
      role="status"
      aria-label="지도를 불러오는 중"
    >
      <div className="absolute inset-x-0 top-0 space-y-2 p-3 pt-[calc(0.75rem+env(safe-area-inset-top))]">
        <Bone className="h-12 w-full rounded-full bg-white shadow-sm" />
        <div className="flex gap-2">
          {Array.from({ length: 5 }, (_, i) => (
            <Bone key={i} className="h-8 w-16 rounded-full bg-white shadow-sm" />
          ))}
        </div>
      </div>
      <div className="absolute inset-0 flex items-center justify-center">
        <p className="text-sm text-gray-400">지도를 불러오는 중…</p>
      </div>
      <Bone className="absolute bottom-4 right-3 h-12 w-12 rounded-full bg-white shadow-sm" />
    </div>
  );
}
