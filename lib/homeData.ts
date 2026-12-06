import { cacheLife } from "next/cache";
import { createClient } from "@supabase/supabase-js";
import { fetchHomeStats, fetchRecentPlaces, fetchReviewCount, type HomeStatsMap, type RecentPlace } from "@/lib/homeQueries";

export type HomeSnapshot = {
  /** 전체 기록 수 (실패하면 null → 화면에서 다시 조회) */
  reviewCount: number | null;
  /** 최근 기록이 올라온 매장 + 공식 별점 (실패하면 null → 화면에서 다시 조회) */
  recent: { places: RecentPlace[]; stats: HomeStatsMap; agoById: Record<string, string> } | null;
};

/**
 * 홈(/) 첫 화면에 쓰는 공개 데이터 — 누구에게나 같으므로 서버에서 1분 단위로 캐시한다.
 * (cacheLife 'minutes': 1분마다 뒤에서 새로 고치고, 그동안은 저장된 결과를 바로 보낸다)
 * 로그인 쿠키를 쓰지 않는 공개 키 클라이언트로만 조회한다 — 캐시 안에서는 쿠키를 읽을 수 없고, 읽어서도 안 된다.
 */
export async function getHomeSnapshot(): Promise<HomeSnapshot> {
  "use cache";
  cacheLife("minutes");

  const supabase = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    { auth: { persistSession: false, autoRefreshToken: false } },
  );

  // 서로 독립적인 두 조회는 동시에
  const [reviewCount, recent] = await Promise.all([
    fetchReviewCount(supabase).catch((e) => {
      console.error("[home] 리뷰 수 조회 실패", e);
      return null;
    }),
    fetchRecentPlaces(supabase)
      .then(async (places) => ({
        places,
        stats: await fetchHomeStats(supabase, places.map((p) => p.id)),
        // "3분 전" 같은 시점 문구 — 캐시 안에서 계산 (1분 단위로 갱신)
        agoById: Object.fromEntries(places.map((p) => [p.id, timeAgo(p.latest.created_at)])),
      }))
      .catch((e) => {
        console.error("[home] 최근 매장 조회 실패", e);
        return null;
      }),
  ]);
  return { reviewCount, recent };
}

/** 작성 시각 → "방금 전" / "N분 전" / "N시간 전" / "N일 전" / "2026.11.30" */
function timeAgo(iso: string) {
  const diff = Date.now() - new Date(iso).getTime();
  const min = Math.floor(diff / 60_000);
  if (min < 1) return "방금 전";
  if (min < 60) return `${min}분 전`;
  const hour = Math.floor(min / 60);
  if (hour < 24) return `${hour}시간 전`;
  const day = Math.floor(hour / 24);
  if (day < 7) return `${day}일 전`;
  return iso.slice(0, 10).replace(/-/g, ".");
}
