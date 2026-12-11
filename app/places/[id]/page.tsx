import { Suspense } from "react";
import PlaceDetail from "@/components/PlaceDetail";

/**
 * 가게 상세 페이지 (/places/[id]).
 * Cache Components 에서는 id 가 요청 시점에만 정해지므로 Suspense 안에서 params 를 꺼낸다.
 * (Promise 를 그대로 자식으로 넘기면 화면 전환 때 React 의 use() 경고가 나므로 async 컴포넌트에서 await)
 */
export default function PlaceDetailPage({ params }: PageProps<"/places/[id]">) {
  return (
    <Suspense fallback={<div className="h-14 border-b border-gray-100" aria-hidden />}>
      <PlaceDetailById params={params} />
    </Suspense>
  );
}

async function PlaceDetailById({ params }: Pick<PageProps<"/places/[id]">, "params">) {
  const { id } = await params;
  return <PlaceDetail key={id} id={id} />;
}
