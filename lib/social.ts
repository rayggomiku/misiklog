import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * 9-1단계 소셜 기능(팔로우 · 리뷰 좋아요 · 친구 찾기) DB 함수 모음.
 * 식당 상세 시트와 (나중에) 마이페이지 팔로워/팔로잉 목록 · 닉네임 검색에서 함께 쓴다.
 * 테이블 정의: SCHEMA.md 의 follows / review_likes
 */

/** 목록에 보여줄 유저 한 명 */
export type SocialUser = { id: string; nickname: string | null; avatar_url: string | null };

/** 이미 처리된 상태(중복 추가 등)는 성공으로 취급하기 위한 unique 위반 코드 */
const UNIQUE_VIOLATION = "23505";

// ───────── 팔로우 ─────────

/**
 * 내가 팔로우 중인 유저 id 모음.
 * amongIds 를 주면 그 안에서만 확인한다 (예: 지금 화면의 리뷰 작성자들).
 */
export async function fetchFollowingIds(supabase: SupabaseClient, myId: string, amongIds?: string[]) {
  if (amongIds && amongIds.length === 0) return new Set<string>();
  let query = supabase.from("follows").select("following_id").eq("follower_id", myId);
  if (amongIds) query = query.in("following_id", amongIds);
  const { data, error } = await query.limit(5000);
  if (error) throw error;
  return new Set(data.map((row) => row.following_id as string));
}

/** 팔로우(follow = true) / 언팔로우(false). 실패 시 에러 반환, 성공 시 null */
export async function setFollow(supabase: SupabaseClient, myId: string, targetId: string, follow: boolean) {
  const { error } = follow
    ? await supabase.from("follows").insert({ follower_id: myId, following_id: targetId })
    : await supabase.from("follows").delete().eq("follower_id", myId).eq("following_id", targetId);
  return error && error.code !== UNIQUE_VIOLATION ? error : null;
}

/** 팔로워 수 / 팔로잉 수 */
export async function fetchFollowCounts(supabase: SupabaseClient, userId: string) {
  const [followers, following] = await Promise.all([
    supabase.from("follows").select("follower_id", { count: "exact", head: true }).eq("following_id", userId),
    supabase.from("follows").select("following_id", { count: "exact", head: true }).eq("follower_id", userId),
  ]);
  if (followers.error) throw followers.error;
  if (following.error) throw following.error;
  return { followers: followers.count ?? 0, following: following.count ?? 0 };
}

/**
 * 팔로워 목록("followers": 나를 팔로우한 사람) 또는 팔로잉 목록("following": 내가 팔로우한 사람).
 * 최근에 팔로우한 순.
 */
export async function fetchFollowList(
  supabase: SupabaseClient,
  userId: string,
  kind: "followers" | "following",
): Promise<SocialUser[]> {
  // follows 는 users 를 두 번 참조하므로 어느 외래키로 붙일지 이름으로 지정한다
  const query =
    kind === "followers"
      ? supabase
          .from("follows")
          .select("user:users!follows_follower_id_fkey(id, nickname, avatar_url)")
          .eq("following_id", userId)
      : supabase
          .from("follows")
          .select("user:users!follows_following_id_fkey(id, nickname, avatar_url)")
          .eq("follower_id", userId);
  const { data, error } = await query
    .order("created_at", { ascending: false })
    .limit(500)
    .overrideTypes<{ user: SocialUser | null }[], { merge: false }>();
  if (error) throw error;
  return data.flatMap((row) => (row.user ? [row.user] : []));
}

/** 닉네임 일부로 친구 찾기 (대소문자 무시). 나 자신은 excludeId 로 뺀다 */
export async function searchUsersByNickname(
  supabase: SupabaseClient,
  keyword: string,
  { excludeId, limit = 20 }: { excludeId?: string; limit?: number } = {},
): Promise<SocialUser[]> {
  const trimmed = keyword.trim();
  if (!trimmed) return [];
  // 닉네임에 쓰일 수 있는 '_' 와 검색 기호 '%' 를 글자 그대로 찾도록 이스케이프
  const escaped = trimmed.replace(/[\\%_]/g, (c) => `\\${c}`);
  let query = supabase.from("users").select("id, nickname, avatar_url").ilike("nickname", `%${escaped}%`);
  if (excludeId) query = query.neq("id", excludeId);
  const { data, error } = await query.order("nickname").limit(limit);
  if (error) throw error;
  return data as SocialUser[];
}

// ───────── 리뷰 좋아요 ─────────

/** 리뷰별 좋아요 수 + 그중 내가 누른 리뷰 id 모음 (myId 가 없으면 비로그인) */
export async function fetchReviewLikes(supabase: SupabaseClient, reviewIds: string[], myId: string | null) {
  const counts = new Map<string, number>();
  const mine = new Set<string>();
  if (reviewIds.length === 0) return { counts, mine };
  const { data, error } = await supabase
    .from("review_likes")
    .select("review_id, user_id")
    .in("review_id", reviewIds)
    .limit(10000);
  if (error) throw error;
  data.forEach((row) => {
    counts.set(row.review_id, (counts.get(row.review_id) ?? 0) + 1);
    if (myId && row.user_id === myId) mine.add(row.review_id);
  });
  return { counts, mine };
}

/** 좋아요(like = true) / 취소(false). 실패 시 에러 반환, 성공 시 null */
export async function setReviewLike(supabase: SupabaseClient, myId: string, reviewId: string, like: boolean) {
  const { error } = like
    ? await supabase.from("review_likes").insert({ user_id: myId, review_id: reviewId })
    : await supabase.from("review_likes").delete().eq("user_id", myId).eq("review_id", reviewId);
  return error && error.code !== UNIQUE_VIOLATION ? error : null;
}
