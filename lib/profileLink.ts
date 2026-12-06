/** 유저 프로필 주소: 나 자신이면 마이페이지, 아니면 공개 프로필 (/users/[id]) */
export const profileHref = (userId: string, myId?: string | null) =>
  myId && userId === myId ? "/mypage" : `/users/${userId}`;
