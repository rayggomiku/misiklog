import { Suspense } from "react";
import ExploreView from "@/components/explore/ExploreView";

/**
 * 카테고리 식당 리스트 (/explore?region=&mode=category|menu&value=) — 홈 카테고리 아이콘에서 들어온다.
 * Cache Components 에서는 주소 값이 요청 시점에만 정해지므로 Suspense 안에서 searchParams 를 꺼낸다.
 */
export default function ExplorePage({ searchParams }: PageProps<"/explore">) {
  return (
    <Suspense fallback={<div className="h-14 border-b border-gray-100" aria-hidden />}>
      {searchParams.then((sp) => {
        const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? null;
        return <ExploreView region={one(sp.region)} mode={one(sp.mode)} value={one(sp.value)} />;
      })}
    </Suspense>
  );
}
