"use client";

import { useId } from "react";
import Link from "next/link";
import { profileHref } from "@/lib/profileLink";
import FollowButton from "@/components/FollowButton";
import { userTag } from "@/lib/nickname";
import type { SocialUser } from "@/lib/social";

/** 프로필 사진 (없으면 부드러운 기본 실루엣) */
export function UserAvatar({ url, size = 36 }: { url: string | null | undefined; size?: number }) {
  const style = { width: size, height: size };
  if (url) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={url} alt="" style={style} className="shrink-0 rounded-full object-cover" />;
  }
  return <DefaultAvatar size={size} />;
}

/** 기본 프로필: 연한 하늘빛 회색 배경 + 흰 사람 실루엣 (메신저 기본 프로필 느낌) */
export function DefaultAvatar({ size = 36 }: { size?: number }) {
  // 한 화면에 여러 개가 그려져도 SVG id 가 겹치지 않게
  // (useId 의 ':' '«' 같은 문자는 url(#…) 참조를 깨뜨릴 수 있어 영문·숫자만 남긴다)
  const id = `avatar-${useId().replace(/[^a-zA-Z0-9]/g, "")}`;
  const bg = `${id}-bg`;
  const clip = `${id}-clip`;
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" className="shrink-0 rounded-full" aria-hidden>
      <defs>
        <linearGradient id={bg} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#D5DFEA" />
          <stop offset="1" stopColor="#BFCCDA" />
        </linearGradient>
        <clipPath id={clip}>
          <circle cx="32" cy="32" r="32" />
        </clipPath>
      </defs>
      <g clipPath={`url(#${clip})`}>
        <rect width="64" height="64" fill={`url(#${bg})`} />
        <circle cx="32" cy="25" r="11" fill="#fff" />
        <path d="M10 64c0-13 9.8-22 22-22s22 9 22 22z" fill="#fff" />
      </g>
    </svg>
  );
}

/**
 * 유저 한 줄: 사진 · 닉네임 + 식별 태그 · (선택) 보조 문구 · 팔로우 버튼.
 * 마이페이지 팔로워/팔로잉 목록과 닉네임 검색 결과에서 쓰도록 만든 공용 부품.
 * isMe 이면 팔로우 버튼 대신 '나' 표시.
 * 사진·닉네임을 누르면 그 사람 프로필 (나 자신이면 마이페이지). onOpenProfile: 이동 직전 (시트 닫기 등)
 */
export default function UserListItem({
  user,
  subtitle,
  isMe = false,
  following,
  followBusy,
  onToggleFollow,
  onOpenProfile,
}: {
  user: SocialUser;
  onOpenProfile?: () => void;
  subtitle?: string;
  isMe?: boolean;
  following: boolean;
  followBusy?: boolean;
  onToggleFollow: () => void;
}) {
  return (
    <div className="flex min-h-14 items-center gap-3 py-2">
      <Link
        href={isMe ? "/mypage" : profileHref(user.id)}
        onClick={onOpenProfile}
        className="flex min-w-0 flex-1 items-center gap-3 rounded-xl active:opacity-70"
      >
        <UserAvatar url={user.avatar_url} size={40} />
        <div className="min-w-0 flex-1">
          <p className="flex items-baseline gap-1">
            <span className="truncate text-sm font-medium">{user.nickname ?? "알 수 없음"}</span>
            <span className="shrink-0 text-[11px] text-gray-400">{userTag(user.id)}</span>
          </p>
          {subtitle && <p className="truncate text-xs text-gray-400">{subtitle}</p>}
        </div>
      </Link>
      {isMe ? (
        <span className="shrink-0 rounded-full bg-gray-100 px-3 py-1 text-xs text-gray-500">나</span>
      ) : (
        <FollowButton following={following} busy={followBusy} onClick={onToggleFollow} />
      )}
    </div>
  );
}
