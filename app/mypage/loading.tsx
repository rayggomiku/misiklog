import Bone from "@/components/skeleton/Bone";

/** 마이페이지(/mypage) 로딩 스켈레톤 — 제목줄 · 프로필 · 팔로우 · 지표 카드 · 탭 · 기록 목록 */
export default function Loading() {
  return (
    <section className="p-5" role="status" aria-label="불러오는 중">
      <div className="flex h-11 items-center justify-between">
        <Bone className="h-6 w-24" />
        <div className="flex items-center gap-2">
          <Bone className="h-9 w-32 rounded-full" />
          <Bone className="h-9 w-9 rounded-full" />
        </div>
      </div>
      <div className="mt-5 flex items-center gap-4">
        <Bone className="h-16 w-16 shrink-0 rounded-full" />
        <div className="flex-1 space-y-2">
          <Bone className="h-6 w-32" />
          <Bone className="h-4 w-24" />
        </div>
      </div>
      <div className="mt-5 flex gap-4">
        <Bone className="h-4 w-20" />
        <Bone className="h-4 w-20" />
      </div>
      <div className="mt-4 grid grid-cols-3 gap-2">
        {Array.from({ length: 3 }, (_, i) => (
          <Bone key={i} className="h-[72px] rounded-2xl bg-gray-100" />
        ))}
      </div>
      <div className="mt-6 flex gap-4 border-b border-gray-100 pb-3">
        {Array.from({ length: 4 }, (_, i) => (
          <Bone key={i} className="h-5 w-14" />
        ))}
      </div>
      <div className="mt-4 space-y-3">
        {Array.from({ length: 3 }, (_, i) => (
          <Bone key={i} className="h-24 w-full rounded-2xl bg-gray-100" />
        ))}
      </div>
    </section>
  );
}
