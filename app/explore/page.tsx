import { Suspense } from "react";
import ExploreView from "@/components/explore/ExploreView";
import RecentPlacesView from "@/components/explore/RecentPlacesView";
import { townFromParams } from "@/lib/myTown";
import { otherFromParams } from "@/lib/otherRegion";

/**
 * 카테고리 식당 리스트 (/explore?region=&mode=category|menu&value=) — 홈 카테고리 아이콘에서 들어온다.
 * region=우리동네 면 &town=&sido=&sgg=&lat=&lng=&step= (동 중심 좌표 + 범위 단계, lib/myTown.ts townParams).
 * region=다른 지역 이면 &rk=&rname=&rsido=&rsgg=&olat=&olng=&okm= (lib/otherRegion.ts otherParams).
 * /explore?mode=recent&value= — 홈 [더 많은 매장 보기] → 최근 기록이 올라온 매장 전체 목록.
 * Cache Components 에서는 주소 값이 요청 시점에만 정해지므로 Suspense 안에서 searchParams 를 꺼낸다.
 */
export default function ExplorePage({ searchParams }: PageProps<"/explore">) {
  return (
    <Suspense fallback={<div className="h-14 border-b border-gray-100" aria-hidden />}>
      <ExploreContent searchParams={searchParams} />
    </Suspense>
  );
}

/** Promise 를 자식으로 바로 넘기지 않고 async 컴포넌트에서 await (React use() 경고 방지) */
async function ExploreContent({ searchParams }: Pick<PageProps<"/explore">, "searchParams">) {
  const sp = await searchParams;
  const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? null;
  // mode=recent: 홈 '최근 기록이 올라온 매장' 전체 목록 (내 위치·GPS 조회 없이 별도 화면)
  if (one(sp.mode) === "recent") return <RecentPlacesView value={one(sp.value)} />;
  return (
    <ExploreView
      region={one(sp.region)}
      mode={one(sp.mode)}
      value={one(sp.value)}
      town={townFromParams((key) => one(sp[key]))}
      other={otherFromParams((key) => one(sp[key]))}
    />
  );
}
