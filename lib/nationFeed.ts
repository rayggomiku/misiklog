import { createClient } from "@/lib/supabase/client";
import { PLACE_COLUMNS, distanceMeters, type Place } from "@/lib/places";
import { LEGACY_OTHER, categoryDbValue, categoryLabel } from "@/lib/categories";
import {
  NEARBY_PAGE,
  fetchNearbyPage,
  matchesFilter,
  orFilterOf,
  toFeedItem,
  type FeedFilter,
  type FeedItem,
  type Point,
} from "@/lib/exploreFeed";

/**
 * '전국' 카테고리 목록 — 기준 좌표에서 가까운 순으로 전국 끝까지 이어 받는다.
 * 매장이 수십만 곳이라 한 번에 정렬하거나 개수를 세면 DB 시간 제한(3초)에 걸리므로 두 단계로 나눈다.
 *  ① 30km 까지: nearby_places RPC 를 좁은 반경부터 (앞 반경에서 받은 거리는 건너뜀)
 *  ② 그 밖: 전국을 작은 네모 칸으로 나눠 가까운 칸부터 100곳씩 (칸 안에서는 위도 순 — (lat, lng) 인덱스를 따라 100곳만 읽고 멈춘다)
 */
const BANDS_KM = [1, 3, 6, 10, 20, 30];
/** 이 반경부터는 시간 초과가 나면 ② 칸 조회로 넘어간다 (도심은 네모 범위 안 매장이 너무 많을 수 있어서) */
const BAND_FALLBACK_KM = 6;
/** 우리나라 전체 범위 (제주 ~ 강원 고성, 백령도 ~ 독도) */
const KOREA = { minLat: 33, maxLat: 39, minLng: 124, maxLng: 132 };
const TILE_DEG = 0.25;
/** 시간 초과가 난 칸은 이 높이까지 반으로 나눠 다시 조회 */
const MIN_TILE_DEG = 0.015;
/** 한 번에 같이 조회하는 칸 수 */
const TILE_PARALLEL = 4;
/** 먼 칸 단계에서 [더 보기] 한 번에 채우는 최소 매장 수 */
const TILE_MIN_ITEMS = 30;

type Tile = { minLat: number; maxLat: number; minLng: number; maxLng: number; offset: number; min: number };
type Item = FeedItem & { distance: number };

export type NationPage = {
  items: Item[];
  /** 여기까지의 거리(m)는 빠짐없이 받음 (② 단계부터는 Infinity — 받은 매장을 모두 보여 준다) */
  frontier: number;
  done: boolean;
};
export type NationPager = { next: () => Promise<NationPage> };

/**
 * DB 조건. 메뉴별은 키워드마다 ilike 를 거는 대신 정규식 한 번으로 (menuOrFilter 와 같은 기준, 넓은 범위에서 시간 초과 방지)
 */
function nationOrFilter(f: FeedFilter) {
  if (f.kind !== "menu") return orFilterOf(f);
  return [`name.imatch.${f.menu.keywords.join("|")}`, ...(f.menu.categories ?? []).map((c) => `category.eq.${c}`)].join(",");
}

/** 시간 초과 (statement timeout) */
const isTimeout = (e: unknown) => (e as { code?: string } | null)?.code === "57014";

/** 기준 좌표에서 칸까지 가장 짧은 거리(m). 구면 오차만큼 살짝 줄여 잡는다 */
function tileDistance(center: Point, t: Omit<Tile, "offset" | "min">) {
  const lat = Math.min(Math.max(center.lat, t.minLat), t.maxLat);
  const lng = Math.min(Math.max(center.lng, t.minLng), t.maxLng);
  return distanceMeters(center, { lat, lng }) * 0.99;
}

function koreaTiles(center: Point): Tile[] {
  const tiles: Tile[] = [];
  for (let lat = KOREA.minLat; lat < KOREA.maxLat; lat += TILE_DEG) {
    for (let lng = KOREA.minLng; lng < KOREA.maxLng; lng += TILE_DEG) {
      const box = { minLat: lat, maxLat: lat + TILE_DEG, minLng: lng, maxLng: lng + TILE_DEG };
      tiles.push({ ...box, offset: 0, min: tileDistance(center, box) });
    }
  }
  return tiles.sort((a, b) => a.min - b.min);
}

/** next() 를 부를 때마다 다음 매장을 한 페이지(100곳 안팎) 받는다. 실패하면 throw — 다시 부르면 같은 자리부터 이어 받는다 */
export function createNationPager(center: Point, f: FeedFilter): NationPager {
  let band = 0;
  let bandOffset = 0;
  /** 시간 초과로 같은 페이지를 다시 시도하는 중 (한 번만 — 두 번째는 DB 캐시 덕에 대개 성공) */
  let retried = false;
  /** ① 에서 빠짐없이 받은 거리(m) */
  let nearFrontier = 0;
  let tiles: Tile[] | null = null;
  const or = nationOrFilter(f);

  async function nextBandPage(): Promise<Item[]> {
    const km = BANDS_KM[band];
    const minMeters = band > 0 ? BANDS_KM[band - 1] * 1000 : null;
    try {
      const page = await fetchNearbyPage(center, f, km, bandOffset, NEARBY_PAGE, minMeters, or);
      retried = false;
      if (page.unsupported) {
        band = BANDS_KM.length;
        return [];
      }
      if (page.done) {
        band += 1;
        bandOffset = 0;
        nearFrontier = km * 1000;
      } else {
        bandOffset += page.raw;
        nearFrontier = page.lastDistance;
      }
      return page.items;
    } catch (e) {
      if (!isTimeout(e)) throw e;
      if (!retried) {
        retried = true;
        return [];
      }
      retried = false;
      if (km < BAND_FALLBACK_KM) throw e;
      band = BANDS_KM.length;
      return [];
    }
  }

  /** 칸 하나 조회 → 받은 매장 + 이 칸에서 더 받을 것 */
  async function fetchTile(t: Tile): Promise<{ items: Item[]; rest: Tile[] }> {
    let q = createClient()
      .from("places")
      .select(PLACE_COLUMNS)
      .gte("lat", t.minLat)
      .lt("lat", t.maxLat)
      .gte("lng", t.minLng)
      .lt("lng", t.maxLng);
    if (or) q = q.or(or);
    const { data, error } = await q
      .order("lat", { ascending: true })
      .order("id", { ascending: true })
      .range(t.offset, t.offset + NEARBY_PAGE - 1)
      .overrideTypes<Place[], { merge: false }>();
    if (error) {
      const half = (t.maxLat - t.minLat) / 2;
      if (!isTimeout(error) || half < MIN_TILE_DEG) throw error;
      // 나눈 칸은 처음부터 다시 받는다 (이미 받은 매장은 화면에서 id 로 거른다)
      const mid = t.minLat + half;
      const split = [
        { ...t, maxLat: mid, offset: 0 },
        { ...t, minLat: mid, offset: 0 },
      ];
      return { items: [], rest: split.map((s) => ({ ...s, min: tileDistance(center, s) })) };
    }
    const rows = data ?? [];
    const items = rows
      .filter((p) => matchesFilter(p, f))
      .map((p) => ({ ...toFeedItem(p), distance: distanceMeters(center, p) }))
      // ① 에서 이미 받은 거리는 제외 (계산 오차 1m 여유)
      .filter((p) => p.distance >= nearFrontier - 1);
    return { items, rest: rows.length < NEARBY_PAGE ? [] : [{ ...t, offset: t.offset + NEARBY_PAGE }] };
  }

  async function nextTileItems(): Promise<Item[]> {
    tiles ??= koreaTiles(center);
    const batch = tiles.slice(0, TILE_PARALLEL);
    const results = await Promise.all(batch.map(fetchTile));
    // 모두 성공했을 때만 자리를 옮긴다 (실패하면 같은 칸부터 다시)
    tiles = [...results.flatMap((r) => r.rest), ...tiles.slice(batch.length)];
    return results.flatMap((r) => r.items);
  }

  /** 모으다가 실패해도 잃어버리지 않도록 next() 사이에 유지 */
  let out: Item[] = [];
  const finished = () => band >= BANDS_KM.length && tiles?.length === 0;
  return {
    async next() {
      while (out.length < NEARBY_PAGE && !finished()) {
        if (band < BANDS_KM.length) out.push(...(await nextBandPage()));
        // 먼 칸은 TILE_MIN_ITEMS 곳이 모일 때까지만 조회 (바다 등 빈 칸은 건너뜀)
        else if (out.length < TILE_MIN_ITEMS) out.push(...(await nextTileItems()));
        else break;
      }
      const items = out;
      out = [];
      return {
        items,
        frontier: tiles ? Infinity : nearFrontier,
        done: finished(),
      };
    },
  };
}

/**
 * 전국 매장 수 어림값. 정확히 세면 시간 초과라 DB 통계(planned)를 쓴다.
 * 상호명 키워드로 찾는 메뉴별 · 글로벌·아시안은 통계가 부정확해서 null (화면에는 받은 수만)
 */
export async function fetchNationEstimate(f: FeedFilter): Promise<number | null> {
  if (f.kind === "menu") return null;
  const category = categoryDbValue(categoryLabel(f.category));
  if (category === LEGACY_OTHER) return null;
  let q = createClient().from("places").select("id", { head: true, count: "planned" });
  if (f.category !== "전체") q = q.eq("category", category);
  const { count, error } = await q;
  if (error) console.warn("[nationFeed] 전국 매장 수 조회 실패", error.message);
  return error ? null : count;
}
