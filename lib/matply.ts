import type { SupabaseClient } from "@supabase/supabase-js";
import copy from "@/content/matply-copy.json";
import { placeRegionKeyword, type Place } from "@/lib/places";

/**
 * 맛플리(맛집 모음) 공용 타입 · DB 호출 · 문구 (supabase/matply.sql).
 * 읽기·쓰기 규칙은 DB 함수(RPC)가 지킨다. 문구는 content/matply-copy.json 에서만 고친다.
 */

export const MATPLY_MIN = 3;
export const MATPLY_MAX = 50;
/** 이미지로 뽑을 때 고르는 가게 수 */
export const EXPORT_MAX = 5;
export const TITLE_LINE_MAX = 9;
export const TITLE_MAX = TITLE_LINE_MAX * 2;
export const MEMO_MAX = 40;
export const DESCRIPTION_MAX = 200;
export const COMMENT_MAX = 300;

export type Visibility = "public" | "link" | "private";
export const VISIBILITY: { key: Visibility; label: string; hint: string }[] = [
  { key: "public", label: "전체 공개", hint: "둘러보기에 보여요" },
  { key: "link", label: "링크만", hint: "링크를 받은 사람만 볼 수 있어요" },
  { key: "private", label: "나만 보기", hint: "나에게만 보여요" },
];

export type MatplyAuthor = { id: string; nickname: string | null; avatar_url: string | null };
export type MatplyPlace = Omit<Place, "image_url"> & {
  memo: string | null;
  photo_url: string | null;
  custom_photo_url?: string | null;
  is_sponsored: boolean | null;
  /** 만든 사람의 최신 별점 (없으면 '가고 싶은 곳') */
  rating: number | null;
  menu: string | null;
  my_rating?: number | null;
  bookmarked?: boolean;
};
export type Matply = {
  id: string;
  title: string;
  description: string | null;
  visibility: Visibility;
  status: "draft" | "published";
  is_sponsored: boolean;
  is_team_pick: boolean;
  is_mine: boolean;
  author: MatplyAuthor;
  following: boolean;
  like_count: number;
  liked: boolean;
  save_count: number;
  saved: boolean;
  hidden: boolean;
  comment_count: number;
  published_at?: string | null;
  places: MatplyPlace[];
};
export type MatplyCard = Pick<Matply, "id" | "title" | "description" | "visibility" | "status" | "is_sponsored" | "author"> & {
  save_count: number;
  like_count: number;
  place_count: number;
  covers: string[];
  names: string[];
  /** 사진 없는 가게의 메뉴(없으면 가게) 이름 — 액자 빈칸용 (matply_frames.sql 실행 전이면 없음) */
  words?: string[];
  comment_count?: number;
  place_ids: string[] | null;
  direction_count: number | null;
  top_place: { id: string; name: string; count: number } | null;
  /** 이미지를 한 번이라도 뽑아 본 사람인지 */
  exported: boolean | null;
};
export type MatplyScope = "popular" | "following" | "team" | "mine" | "draft" | "saved";

/** matply_exports.snapshot — 뽑을 당시 값 그대로 */
export type MatplySnapshot = {
  title: string;
  is_sponsored: boolean;
  nickname: string | null;
  place_total: number;
  places: MatplyPlace[];
  /** 담긴 가게 전체 (matply_frames.sql 실행 뒤에 만든 이미지부터) */
  all_places?: Pick<MatplyPlace, "name" | "road_address" | "address" | "rating" | "menu">[];
};

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
export const isUuid = (s: string) => UUID.test(s);

type DbError = { code?: string; message?: string } | null;
/** matply.sql 실행 전 DB */
export const isMatplyMissing = (e: DbError) => ["PGRST202", "PGRST205", "42P01", "42883"].includes(e?.code ?? "");
/** DB 가 보낸 한국어 안내면 그대로, 아니면 기본 문구 */
export function matplyErrorMessage(e: DbError, fallback: string) {
  if (isMatplyMissing(e)) return "맛플리 기능이 아직 준비 중이에요.";
  return e?.message && ["22023", "P0002", "SM006", "SM008"].includes(e.code ?? "") ? e.message : fallback;
}

export async function fetchMatply(supabase: SupabaseClient, id: string): Promise<Matply | null> {
  if (!isUuid(id)) return null;
  const { data, error } = await supabase.rpc("get_matply", { p_id: id });
  if (error) throw error;
  return data as Matply | null;
}

export const PAGE_SIZE = 20;
export async function fetchMatplies(
  supabase: SupabaseClient,
  scope: MatplyScope,
  { area, offset = 0, limit = PAGE_SIZE }: { area?: { lat: number; lng: number; km: number } | null; offset?: number; limit?: number } = {},
): Promise<MatplyCard[]> {
  const { data, error } = await supabase.rpc("list_matplies", {
    p_scope: scope,
    p_lat: area?.lat ?? null,
    p_lng: area?.lng ?? null,
    p_km: area?.km ?? null,
    p_limit: limit,
    p_offset: offset,
  });
  if (error) throw error;
  return (data ?? []) as MatplyCard[];
}

export type PlaceMatply = Pick<MatplyCard, "id" | "title" | "is_sponsored" | "like_count" | "place_count" | "covers"> & { words: string[] };
/** 이 가게가 담긴 전체 공개 맛플리. SQL 실행 전이거나 실패하면 null → 화면에서 그 칸만 숨긴다 */
export async function fetchPlaceMatplies(supabase: SupabaseClient, placeId: string): Promise<{ total: number; items: PlaceMatply[] } | null> {
  const { data, error } = await supabase.rpc("list_place_matplies", { p_place_id: placeId });
  if (error) {
    if (!isMatplyMissing(error)) console.warn("[matply] 가게별 맛플리 조회 실패", error.message);
    return null;
  }
  return data as { total: number; items: PlaceMatply[] };
}

// ── 행동 집계 ────────────────────────────────────────────────

const VIEWER_KEY = "spoonmark:matply-viewer";
function viewerId() {
  try {
    let id = localStorage.getItem(VIEWER_KEY);
    if (!id) localStorage.setItem(VIEWER_KEY, (id = Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16)).join("")));
    return id;
  } catch {
    return null; // 저장이 막힌 브라우저 → 비로그인이면 세지 않는다
  }
}
/** 실패해도 화면을 막지 않는다 */
export function logMatplyEvent(supabase: SupabaseClient, matplyId: string, kind: "open" | "link_open" | "directions", placeId?: string) {
  supabase
    .rpc("log_matply_event", { p_matply: matplyId, p_kind: kind, p_place: placeId ?? null, p_viewer: viewerId() })
    .then(({ error }) => error && console.warn("[matply] 집계 실패", error.message));
}

// ── 글자 ────────────────────────────────────────────────────

/** 제목을 한 줄 9자 이하 두 줄로. 띄어쓰기에서 나누되, 안 되면 9자에서 자른다 */
export function titleLines(title: string): string[] {
  const chars = [...title.trim()];
  if (chars.length <= TITLE_LINE_MAX) return [chars.join("")];
  const breaks = chars.flatMap((c, i) => (c === " " && i <= TITLE_LINE_MAX && chars.length - i - 1 <= TITLE_LINE_MAX ? [i] : []));
  if (breaks.length === 0) return [chars.slice(0, TITLE_LINE_MAX).join(""), chars.slice(TITLE_LINE_MAX).join("").trim()];
  const mid = chars.length / 2;
  const at = breaks.reduce((a, b) => (Math.abs(b - mid) < Math.abs(a - mid) ? b : a));
  return [chars.slice(0, at).join(""), chars.slice(at + 1).join("")];
}

/** "성동구 성수동2가" → "성수동" */
export function dongOf(p: Pick<Place, "address" | "road_address">) {
  const last = placeRegionKeyword(p).split(" ").pop() ?? "";
  return last.replace(/^(\D+동)\d+가$/, "$1");
}

export const formatRating = (r: number) => Number(r).toFixed(1);

const mostCommon = (list: string[]) => {
  const n = new Map<string, number>();
  list.filter(Boolean).forEach((v) => n.set(v, (n.get(v) ?? 0) + 1));
  return [...n].sort((a, b) => b[1] - a[1])[0] ?? null;
};
const fill = (template: string, values: Record<string, string>) => {
  const out = template.replace(/\{(.+?)\}/g, (_, k: string) => values[k] ?? "\0");
  return out.includes("\0") ? null : out;
};

/** 제목 추천 3종: 동네 리스트 · 메뉴 비교 · 코스 (절반 이상이 같을 때만 지역·메뉴 이름을 쓴다) */
export function suggestTitles(places: (Pick<Place, "address" | "road_address" | "category"> & { menu?: string | null })[]): string[] {
  if (places.length === 0) return [];
  const half = places.length / 2;
  const common = (list: string[]) => {
    const top = mostCommon(list);
    return top && top[1] >= half ? top[0] : null;
  };
  const category = common(places.map((p) => (p.category === "기타" ? "" : p.category)));
  const region = common(places.map(dongOf)) ?? common(places.map((p) => placeRegionKeyword(p).split(" ")[0]));
  const menu = common(places.map((p) => p.menu?.trim() ?? ""));
  const values: Record<string, string> = { 개수: String(places.length), 종류: category ?? "맛집" };
  if (region) values["지역"] = region;
  if (menu) values["메뉴"] = menu;
  return [copy.titles.list, copy.titles.compare, copy.titles.course].flatMap((templates) => {
    const hit = templates.map((t) => fill(t, values)).find((t) => t && [...t].length <= TITLE_MAX);
    return hit ? [hit] : [];
  });
}

export const matplyUrl = (id: string) => `${window.location.origin}/matply/${id}?via=link`;

/** 인스타 본문. 협찬이 하나라도 있으면 맨 첫 줄이 협찬 표시 */
export function postText(s: MatplySnapshot, link: string | null) {
  const list = s.places
    .map((p, i) => {
      const facts = [dongOf(p), p.rating != null ? `★ ${formatRating(p.rating)}` : "가고 싶은 곳", p.menu].filter(Boolean).join(" · ");
      return `${i + 1}. ${p.name}${p.is_sponsored ? " (협찬)" : ""}\n${facts}${p.memo ? `\n${p.memo}` : ""}`;
    })
    .join("\n\n");
  const body = fill(link ? copy.post.body : copy.post.bodyNoLink, { 제목: s.title, 목록: list, 링크: link ?? "" }) ?? "";
  return s.is_sponsored ? `${copy.post.sponsored}\n\n${body}` : body;
}
export const replyText = (sponsored: boolean, link: string) =>
  (sponsored ? copy.reply.sponsored : "") + (fill(copy.reply.body, { 링크: link }) ?? link);

// ── 네이버 지도 길찾기 ────────────────────────────────────────

/** 네이버 지도 웹은 구형 메르카토르(EPSG:3857) 좌표를 쓴다 */
function mercator(lat: number, lng: number) {
  const R = 6378137;
  return [(R * lng * Math.PI) / 180, R * Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360))];
}
export function naverRouteLink(p: Pick<Place, "name" | "lat" | "lng">, origin: string, inApp: boolean) {
  const name = encodeURIComponent(p.name.replace(/[,/\\]/g, " "));
  const [x, y] = mercator(p.lat, p.lng);
  const query = `route/public?dlat=${p.lat}&dlng=${p.lng}&dname=${name}&appname=${encodeURIComponent(origin)}`;
  const webUrl = `https://map.naver.com/p/directions/-/${x},${y},${name},,/-/transit`;
  return {
    appUrl: `nmap://${query}`,
    androidPackage: "com.nhn.android.nmap",
    webUrl,
    // iOS: 앱이 없을 때 오류 팝업이 뜨지 않게 네이버 유니버설 링크로 (lib/places.ts naverMapIosUrl 과 같은 방식)
    iosWebUrl: inApp ? webUrl : `https://app.map.naver.com/launchApp/${query}&fallbackUrl=${encodeURIComponent(webUrl)}`,
  };
}
