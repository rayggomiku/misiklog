import { Suspense } from "react";
import PlaceDetail from "@/components/PlaceDetail";

/**
 * 가게 상세 페이지 (/places/[id]).
 * Cache Components 에서는 id 가 요청 시점에만 정해지므로 Suspense 안에서 params 를 꺼낸다.
 */
export default function PlaceDetailPage({ params }: PageProps<"/places/[id]">) {
  return (
    <Suspense fallback={<div className="h-14 border-b border-gray-100" aria-hidden />}>
      {params.then(({ id }) => (
        <PlaceDetail key={id} id={id} />
      ))}
    </Suspense>
  );
}
