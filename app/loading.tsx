import Bone from "@/components/skeleton/Bone";

/**
 * 홈(/) 로딩 스켈레톤 — 실제 홈과 같은 뼈대(가이드 ? · 기록 수 · 검색창 · 지역 탭 · 카테고리 · 매장 리스트).
 * 하위 화면에 자기 loading.tsx 가 없으면 이동 중 잠깐 이 화면이 보인다.
 */
export default function Loading() {
  return (
    <div className="min-h-full bg-white pb-6" role="status" aria-label="불러오는 중">
      <div className="px-5 pb-2 pt-[calc(0.5rem+env(safe-area-inset-top))]">
        <div className="flex h-11 items-center justify-end">
          <Bone className="h-6 w-6 rounded-full" />
        </div>
        <Bone className="h-6 w-40" />
        <Bone className="mt-2 h-6 w-24" />
        <Bone className="mt-5 h-12 w-full rounded-full bg-gray-100" />
      </div>
      <div className="flex gap-3 border-b border-gray-100 px-5 py-3.5">
        {Array.from({ length: 5 }, (_, i) => (
          <Bone key={i} className="h-5 w-12" />
        ))}
      </div>
      <div className="px-5 pt-5">
        <Bone className="h-10 w-36 rounded-full" />
        <div className="mt-4 grid grid-cols-5 gap-x-1 gap-y-3">
          {Array.from({ length: 9 }, (_, i) => (
            <div key={i} className="flex flex-col items-center gap-1.5">
              <Bone className="h-[52px] w-[52px] rounded-2xl" />
              <Bone className="h-3 w-9" />
            </div>
          ))}
        </div>
      </div>
      <div className="px-5 pt-7">
        <Bone className="h-5 w-40" />
        <div className="mt-3 space-y-2">
          {Array.from({ length: 3 }, (_, i) => (
            <Bone key={i} className="h-[64px] w-full rounded-2xl bg-gray-100" />
          ))}
        </div>
      </div>
    </div>
  );
}
