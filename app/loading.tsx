import Bone from "@/components/skeleton/Bone";

/**
 * 홈(/) 로딩 스켈레톤 — 실제 홈과 같은 뼈대(파스텔 헤더 · 검색창 · 지역 탭 · 카테고리 · 매장 리스트).
 * 하위 화면에 자기 loading.tsx 가 없으면 이동 중 잠깐 이 화면이 보인다.
 */
export default function Loading() {
  return (
    <div className="min-h-full bg-[#FFF7EE]" role="status" aria-label="불러오는 중">
      <div className="bg-gradient-to-b from-[#FFE7D6] via-[#FFF1E4] to-[#FFF7EE] px-5 pb-12 pt-[calc(0.75rem+env(safe-area-inset-top))]">
        <div className="flex h-11 items-center gap-2">
          <Bone className="h-8 w-8 rounded-[10px] bg-white/80" />
          <Bone className="h-5 w-28 bg-white/80" />
          <Bone className="ml-auto h-9 w-28 rounded-full bg-white/80" />
        </div>
        <Bone className="mt-3 h-12 w-full rounded-full bg-white/90" />
        <Bone className="mt-4 h-20 w-full rounded-2xl bg-white/70" />
      </div>
      <div className="relative -mt-6 rounded-t-3xl bg-white pb-6 pt-1">
        <div className="flex gap-3 border-b border-gray-100 px-5 py-3.5">
          {Array.from({ length: 5 }, (_, i) => (
            <Bone key={i} className="h-5 w-12" />
          ))}
        </div>
        <div className="grid grid-cols-4 gap-x-2 gap-y-4 px-5 pt-5">
          {Array.from({ length: 8 }, (_, i) => (
            <div key={i} className="flex flex-col items-center gap-1.5">
              <Bone className="h-14 w-14 rounded-2xl" />
              <Bone className="h-3 w-10" />
            </div>
          ))}
        </div>
        <div className="px-5 pt-8">
          <Bone className="h-5 w-40" />
          <div className="mt-3 space-y-2">
            {Array.from({ length: 3 }, (_, i) => (
              <Bone key={i} className="h-[68px] w-full rounded-2xl bg-gray-100" />
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
