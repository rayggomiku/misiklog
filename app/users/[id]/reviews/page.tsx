import { Suspense } from "react";
import UserReviewsPage from "@/components/profile/UserReviewsPage";

/**
 * 다른 유저의 기록 전체 페이지 (/users/[id]/reviews, ?focus=리뷰id 면 그 리뷰 강조).
 * 프로필 [홈] 의 리뷰 [더보기] · 최근 리뷰 · '기록' · '방문 식당' 에서 들어온다.
 * Cache Components 에서는 id 가 요청 시점에만 정해지므로 Suspense 안에서 params 를 꺼낸다 (/users/[id] 와 같은 방식).
 */
export default function UserReviewsRoute({ params, searchParams }: PageProps<"/users/[id]/reviews">) {
  return (
    <Suspense fallback={<div className="h-14 border-b border-gray-100" aria-hidden />}>
      <UserReviewsById params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function UserReviewsById({ params, searchParams }: PageProps<"/users/[id]/reviews">) {
  const [{ id }, query] = await Promise.all([params, searchParams]);
  const focus = typeof query.focus === "string" ? query.focus : null;
  return <UserReviewsPage key={id} id={id} focusReviewId={focus} />;
}
