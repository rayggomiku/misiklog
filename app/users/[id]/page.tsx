import { Suspense } from "react";
import UserProfile from "@/components/profile/UserProfile";

/**
 * 다른 유저의 공개 프로필 (/users/[id]). 나 자신이면 /mypage 로 보낸다.
 * Cache Components 에서는 id 가 요청 시점에만 정해지므로 Suspense 안에서 params 를 꺼낸다 (/places/[id] 와 같은 방식).
 */
export default function UserProfilePage({ params }: PageProps<"/users/[id]">) {
  return (
    <Suspense fallback={<div className="h-14 border-b border-gray-100" aria-hidden />}>
      {params.then(({ id }) => (
        <UserProfile key={id} id={id} />
      ))}
    </Suspense>
  );
}
