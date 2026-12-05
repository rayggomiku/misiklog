"use client";

/**
 * 팔로우 / 팔로잉 토글 버튼 (상태는 부모가 관리).
 * 식당 상세 리뷰 작성자 옆, 마이페이지 팔로워·팔로잉 목록, 친구 찾기 결과에서 같이 쓴다.
 */
export default function FollowButton({
  following,
  busy = false,
  onClick,
  size = "sm",
}: {
  following: boolean;
  busy?: boolean;
  onClick: () => void;
  size?: "sm" | "md";
}) {
  const sizeClass = size === "md" ? "h-10 min-w-[84px] px-4 text-sm" : "h-8 min-w-[64px] px-3 text-xs";
  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        onClick();
      }}
      disabled={busy}
      aria-pressed={following}
      className={`relative shrink-0 rounded-full font-semibold transition-colors before:absolute before:-inset-1.5 before:content-[''] disabled:opacity-50 ${sizeClass} ${
        following
          ? "border border-gray-300 bg-white text-gray-600 active:bg-gray-50"
          : "bg-orange-500 text-white active:bg-orange-600"
      }`}
    >
      {following ? "팔로잉" : "팔로우"}
    </button>
  );
}
