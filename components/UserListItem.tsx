"use client";

import { UserRound } from "lucide-react";
import FollowButton from "@/components/FollowButton";
import { userTag } from "@/lib/nickname";
import type { SocialUser } from "@/lib/social";

/** 프로필 사진 (없으면 기본 아이콘) */
export function UserAvatar({ url, size = 36 }: { url: string | null | undefined; size?: number }) {
  const style = { width: size, height: size };
  if (url) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={url} alt="" style={style} className="shrink-0 rounded-full object-cover" />;
  }
  return (
    <span style={style} className="flex shrink-0 items-center justify-center rounded-full bg-gray-100">
      <UserRound size={Math.round(size * 0.45)} className="text-gray-400" />
    </span>
  );
}

/**
 * 유저 한 줄: 사진 · 닉네임 + 식별 태그 · (선택) 보조 문구 · 팔로우 버튼.
 * 마이페이지 팔로워/팔로잉 목록과 닉네임 검색 결과에서 쓰도록 만든 공용 부품.
 * isMe 이면 팔로우 버튼 대신 '나' 표시.
 */
export default function UserListItem({
  user,
  subtitle,
  isMe = false,
  following,
  followBusy,
  onToggleFollow,
}: {
  user: SocialUser;
  subtitle?: string;
  isMe?: boolean;
  following: boolean;
  followBusy?: boolean;
  onToggleFollow: () => void;
}) {
  return (
    <div className="flex min-h-14 items-center gap-3 py-2">
      <UserAvatar url={user.avatar_url} size={40} />
      <div className="min-w-0 flex-1">
        <p className="flex items-baseline gap-1">
          <span className="truncate text-sm font-medium">{user.nickname ?? "알 수 없음"}</span>
          <span className="shrink-0 text-[11px] text-gray-400">{userTag(user.id)}</span>
        </p>
        {subtitle && <p className="truncate text-xs text-gray-400">{subtitle}</p>}
      </div>
      {isMe ? (
        <span className="shrink-0 rounded-full bg-gray-100 px-3 py-1 text-xs text-gray-500">나</span>
      ) : (
        <FollowButton following={following} busy={followBusy} onClick={onToggleFollow} />
      )}
    </div>
  );
}
