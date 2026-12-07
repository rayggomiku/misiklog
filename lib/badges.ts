import type { SupabaseClient } from "@supabase/supabase-js";
import { GLOBAL_CATEGORY, MEAT_CATEGORY, SEAFOOD_CATEGORY, categoryLabel } from "@/lib/categories";

/** 그랜드 슬램 7개 카테고리 (처음 정한 그대로 — 술집 · 고깃집 · 해산물·회는 나중에 생긴 칸이라 제외) */
const GRAND_SLAM_CATEGORIES = ["한식", "중식", "일식", "양식", "분식", "카페", GLOBAL_CATEGORY];
import { regionTextOf } from "@/lib/regions";
import { isMissingSchema } from "@/lib/placeMenus";

/**
 * 뱃지 등급 2가지: 홀로(HOLO, 가장 어려운 소수 · 프리즘 톤) / 골드(GOLD, 나머지)
 */
export type BadgeTier = "holo" | "gold";
export const BADGE_TIERS: { id: BadgeTier; label: string; en: string }[] = [
  { id: "holo", label: "홀로", en: "HOLO" },
  { id: "gold", label: "골드", en: "GOLD" },
];
export const badgeTierOf = (tier: BadgeTier) => BADGE_TIERS.find((t) => t.id === tier)!;

/**
 * 고난도 히든 뱃지 10종. 기존 DB 데이터(reviews · places · place_menus · review_likes)로 자동 판정한다.
 * 이름 옆에 장착하면 users.equipped_badge = 'badge:<id>'
 */
export const BADGES = [
  { id: "thousand_plates", name: "천 개의 접시", condition: "리뷰를 1,000개 남겼어요", tier: "gold" },
  { id: "paldo", name: "팔도유람", condition: "17개 시·도 중 10곳 이상을 정복했어요", tier: "gold" },
  { id: "local_legend", name: "동네 터줏대감", condition: "한 시·군·구에서 서로 다른 식당 50곳 이상을 기록했어요", tier: "gold" },
  { id: "the_usual", name: "사장님, 늘 먹던 걸로", condition: "같은 식당을 10번 이상 방문했어요", tier: "gold" },
  { id: "perfect_five", name: "완벽한 다섯 별", condition: "5.0점 5곳을 모두 채우고, 5곳 모두에 명예의 전당 한 줄 평을 남겼어요", tier: "gold" },
  { id: "ice_pick", name: "얼음 송곳", condition: "리뷰 50개 이상, 평균 별점 2.8 이하의 냉정한 입맛이에요", tier: "gold" },
  { id: "pioneer", name: "개척자", condition: "아무도 기록하지 않은 식당의 첫 리뷰를 30곳 이상 남겼어요", tier: "gold" },
  { id: "menu_guardian", name: "메뉴판의 수호자", condition: "식당 메뉴를 30개 이상 직접 등록했어요", tier: "gold" },
  { id: "evangelist", name: "미식 전도사", condition: "내 리뷰들이 좋아요를 100개 이상 받았어요", tier: "holo" },
  { id: "grand_slam", name: "그랜드 슬램", condition: "7개 카테고리에서 각각 15곳 이상을 기록했어요", tier: "holo" },
] as const satisfies readonly { id: string; name: string; condition: string; tier: BadgeTier }[];

export type BadgeId = (typeof BADGES)[number]["id"];
export const badgeById = (id: string) => BADGES.find((b) => b.id === id) ?? null;

/** 판정에 필요한 내 리뷰 정보 (최신 방문순으로 정렬돼 있어야 한다) */
export type BadgeReview = {
  id: string;
  place_id: string;
  rating: number;
  hall_of_fame_note?: string | null;
  place: { category: string; address: string | null; road_address: string | null } | null;
};

const CHUNK = 100;
const chunks = <T,>(list: T[], size = CHUNK) =>
  Array.from({ length: Math.ceil(list.length / size) }, (_, i) => list.slice(i * size, (i + 1) * size));

/**
 * 내가 획득한 뱃지 판정.
 * 내 리뷰 목록으로 바로 알 수 있는 것은 화면에서 계산하고, 다른 사람 데이터가 필요한 것
 * (개척자 · 미식 전도사)이나 전체 개수(천 개의 접시 · 메뉴판의 수호자)만 따로 조회한다.
 * 이미 조건을 넘을 수 없는 경우(예: 기록 식당 30곳 미만이면 개척자 불가)는 조회를 건너뛴다.
 */
export async function evaluateBadges(
  supabase: SupabaseClient,
  userId: string,
  reviews: BadgeReview[],
): Promise<Set<BadgeId>> {
  const earned = new Set<BadgeId>();

  // ── 내 리뷰만으로 계산 ──
  const byPlace = new Map<string, BadgeReview[]>();
  for (const r of reviews) {
    const list = byPlace.get(r.place_id);
    if (list) list.push(r);
    else byPlace.set(r.place_id, [r]);
  }
  const places = [...byPlace.values()].map((list) => list[0]);

  const sidos = new Set<string>();
  const placesBySigungu = new Map<string, number>();
  const placesByCategory = new Map<string, number>();
  for (const r of places) {
    if (r.place) {
      const region = regionTextOf(r.place);
      if (region) {
        sidos.add(region.sido);
        if (region.sigunguKey) placesBySigungu.set(region.sigunguKey, (placesBySigungu.get(region.sigunguKey) ?? 0) + 1);
      }
      // 옛 '기타' 는 '글로벌·아시안' 칸으로 센다
      // 고깃집 · 해산물·회 는 그랜드 슬램에서 한식으로 쳐 준다 (나중에 한식에서 나뉜 칸)
      const raw = categoryLabel(r.place.category);
      const label = raw === MEAT_CATEGORY || raw === SEAFOOD_CATEGORY ? "한식" : raw;
      placesByCategory.set(label, (placesByCategory.get(label) ?? 0) + 1);
    }
  }
  if (sidos.size >= 10) earned.add("paldo");
  if (Math.max(0, ...placesBySigungu.values()) >= 50) earned.add("local_legend");
  if (Math.max(0, ...[...byPlace.values()].map((l) => l.length)) >= 10) earned.add("the_usual");
  // 그랜드 슬램은 처음 정한 7개 카테고리 기준 (나중에 추가된 술집 · 고깃집 · 해산물·회는 제외)
  if (GRAND_SLAM_CATEGORIES.every((c) => (placesByCategory.get(c) ?? 0) >= 15)) earned.add("grand_slam");

  // 완벽한 다섯 별: 매장별 최신 리뷰가 5.0인 곳 5곳 이상 + 모두 한 줄 평 (예전 리뷰에 남긴 것도 인정)
  const fiveStar = [...byPlace.values()].filter((list) => Number(list[0].rating) === 5);
  if (fiveStar.length >= 5 && fiveStar.every((list) => list.some((r) => r.hall_of_fame_note))) earned.add("perfect_five");

  if (reviews.length >= 50) {
    const average = reviews.reduce((sum, r) => sum + Number(r.rating), 0) / reviews.length;
    if (average <= 2.8) earned.add("ice_pick");
  }

  // ── 따로 조회 ──
  const tasks: Promise<void>[] = [];

  // 천 개의 접시: 화면 목록은 최대 1,000개까지만 불러오므로 전체 개수로 확인
  if (reviews.length >= 1000) {
    tasks.push(
      (async () => {
        const { count, error } = await supabase.from("reviews").select("id", { count: "exact", head: true }).eq("user_id", userId);
        if (error) console.error("[badges] 리뷰 수 조회 실패", error);
        if ((count ?? 0) >= 1000) earned.add("thousand_plates");
      })(),
    );
  }

  // 메뉴판의 수호자: 내가 등록한 메뉴 수 (place_menus 가 아직 없으면 0)
  tasks.push(
    (async () => {
      const { count, error } = await supabase
        .from("place_menus")
        .select("id", { count: "exact", head: true })
        .eq("created_by", userId);
      if (error && !isMissingSchema(error)) console.error("[badges] 메뉴 수 조회 실패", error);
      if ((count ?? 0) >= 30) earned.add("menu_guardian");
    })(),
  );

  // 개척자: 내가 기록한 식당 중, 그 식당의 가장 첫 리뷰가 내 것인 곳
  if (byPlace.size >= 30) {
    tasks.push(
      (async () => {
        let pioneered = 0;
        // 한 번에 받을 수 있는 행 수(기본 1,000)를 넘지 않도록 식당 20곳씩
        for (const ids of chunks([...byPlace.keys()], 20)) {
          const { data, error } = await supabase
            .from("reviews")
            .select("place_id, user_id, created_at")
            .in("place_id", ids)
            .order("created_at", { ascending: true })
            .limit(10000);
          if (error) return console.error("[badges] 첫 리뷰 조회 실패", error);
          const first = new Map<string, string>();
          for (const row of data ?? []) if (!first.has(row.place_id)) first.set(row.place_id, row.user_id);
          pioneered += [...first.values()].filter((u) => u === userId).length;
          if (pioneered >= 30) return void earned.add("pioneer");
        }
      })(),
    );
  }

  // 미식 전도사: 내 리뷰들이 받은 좋아요 합계
  if (reviews.length > 0) {
    tasks.push(
      (async () => {
        let likes = 0;
        for (const ids of chunks(reviews.map((r) => r.id))) {
          const { count, error } = await supabase
            .from("review_likes")
            .select("review_id", { count: "exact", head: true })
            .in("review_id", ids);
          if (error) return console.error("[badges] 좋아요 수 조회 실패", error);
          likes += count ?? 0;
          if (likes >= 100) return void earned.add("evangelist");
        }
      })(),
    );
  }

  await Promise.all(tasks);
  return earned;
}

/** 'badge:paldo' / 'title:collector' → 종류와 id */
export function parseEquipped(value: string | null | undefined) {
  const match = value?.match(/^(badge|title):([a-z0-9_]+)$/);
  return match ? { kind: match[1] as "badge" | "title", id: match[2] } : null;
}
