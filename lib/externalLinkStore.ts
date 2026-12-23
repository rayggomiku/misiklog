import type { ExternalCandidate, LinkPlace, MatchMeta } from "@/lib/externalMapMatcher";

/**
 * 외부 지도 연결 DB 캐시(place_external_links, supabase/external_links.sql) — 서버·브라우저가 함께 쓰는 순수 함수.
 *
 *  - 자동 매칭 결과(카카오 매장 id, 못 찾음도)를 매장 내용 지문(fingerprint)과 만료 시각으로 저장 → 같은 매장은 외부 API 를 다시 부르지 않는다
 *  - 유저가 [맞아요] 로 확인하거나 직접 고른 카카오 연결(kakao_verified_at)은 만료 없이 최우선, 자동 매칭이 덮어쓰지 않는다
 *  - 네이버는 공식 API 없이도: 유저가 붙여 넣은 네이버 지도 링크 → 유저가 정한 검색어 → 정제한 검색어 순
 */

export type StoredExternalLink = {
  place_id: string;
  kakao_place_id: string | null;
  kakao_place_name: string | null;
  kakao_confidence: number | null;
  kakao_matched_by: string | null;
  kakao_verified_at: string | null;
  naver_query_override: string | null;
  naver_place_url_override: string | null;
  naver_verified_by_user: boolean;
  alias_queries: string[] | null;
  source_fingerprint: string | null;
  last_error_code: string | null;
  expires_at: string | null;
  updated_at: string | null;
};

/** select 할 칸 (StoredExternalLink 와 같은 순서) */
export const STORE_COLUMNS =
  "place_id, kakao_place_id, kakao_place_name, kakao_confidence, kakao_matched_by, kakao_verified_at, " +
  "naver_query_override, naver_place_url_override, naver_verified_by_user, alias_queries, source_fingerprint, " +
  "last_error_code, expires_at, updated_at";

/** 네이버 지도 링크로 인정하는 주소 — SQL 의 check 와 같아야 한다 (tests/externalLinkStore.test.ts 가 확인) */
export const NAVER_URL_HOSTS = [
  "map.naver.com",
  "m.map.naver.com",
  "naver.me",
  "m.place.naver.com",
  "pcmap.place.naver.com",
  "place.map.naver.com",
] as const;
export const NAVER_URL_MAX = 300;
export const NAVER_QUERY_MAX = 60;
export const KAKAO_NAME_MAX = 100;

/**
 * 붙여 넣은 글에서 네이버 지도 링크만 꺼내기. 네이버 지도 [공유] → 복사하면 "가게명\n주소\nhttps://naver.me/…" 처럼 와서
 * 글 안의 첫 https 주소를 쓴다. 네이버 지도 주소가 아니거나 너무 길면 null.
 */
export function normalizeNaverUrl(input: string | null | undefined): string | null {
  const raw = input?.match(/https:\/\/[^\s<>"']+/)?.[0]?.replace(/[),.]+$/, "");
  if (!raw || raw.length > NAVER_URL_MAX) return null;
  try {
    const url = new URL(raw);
    if (url.protocol !== "https:" || url.username || url.password || url.port) return null;
    if (!(NAVER_URL_HOSTS as readonly string[]).includes(url.hostname)) return null;
    // SQL check 는 "https://{host}/" 로 시작해야 한다 → 경로가 없으면 / 를 붙인 형태로
    return url.href;
  } catch {
    return null;
  }
}

/** 검색어 정리: 앞뒤 공백 · 겹친 공백 제거, 60자까지. 비면 null */
export function normalizeNaverQuery(input: string | null | undefined): string | null {
  const q = input?.replace(/\s+/g, " ").trim() ?? "";
  return q ? q.slice(0, NAVER_QUERY_MAX) : null;
}

/** 매장 내용 지문 — 이름·주소·좌표가 바뀌면 달라져 자동 매칭을 다시 한다 (FNV-1a, 16진수) */
export function fingerprintOf(place: LinkPlace): string {
  const coord = (v: number | null | undefined) => (Number.isFinite(v) ? (v as number).toFixed(5) : "");
  const text = [place.name, place.road_address ?? "", place.address ?? "", coord(place.lat), coord(place.lng)].join("|");
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return `v1-${(h >>> 0).toString(16).padStart(8, "0")}`;
}

/** 카카오 연결이 DB 에서 정해졌는지 */
export type StoredKakao =
  /** 유저가 확인·선택 (만료 없음). candidate 가 null 이면 '연결 해제 — 검색으로 열기' */
  | { state: "user"; candidate: ExternalCandidate | null }
  /** 자동 매칭 결과가 아직 유효 (candidate null = 못 찾음으로 기억). searched=false 면 오류로 끝난 기록 */
  | { state: "fresh"; candidate: ExternalCandidate | null; searched: boolean }
  /** 기록이 없거나 만료 · 매장 정보가 바뀜 → 다시 찾아야 함 */
  | { state: "stale" };

const storedCandidate = (row: StoredExternalLink, place: LinkPlace): ExternalCandidate | null =>
  row.kakao_place_id
    ? {
        id: row.kakao_place_id,
        name: row.kakao_place_name || place.name,
        roadAddress: place.road_address ?? "",
        lat: place.lat ?? 0,
        lng: place.lng ?? 0,
        isFood: true,
      }
    : null;

export function storedKakao(row: StoredExternalLink | null, place: LinkPlace, now = Date.now()): StoredKakao {
  if (!row) return { state: "stale" };
  if (row.kakao_verified_at) return { state: "user", candidate: storedCandidate(row, place) };
  const expires = row.expires_at ? Date.parse(row.expires_at) : NaN;
  if (row.source_fingerprint !== fingerprintOf(place) || !(expires > now)) return { state: "stale" };
  // 시간 초과·API 오류로 끝난 기록만 "검색 못 함" — 못 찾음(후보 없음·임계치 미달)은 끝까지 찾아본 결과
  const transient = row.last_error_code === "api-error" || row.last_error_code === "budget-exceeded";
  return { state: "fresh", candidate: storedCandidate(row, place), searched: !transient };
}

/** 유저가 정한 네이버 연결 (링크 → 검색어). 없으면 null */
export function storedNaver(row: StoredExternalLink | null): { url: string | null; query: string | null; verified: boolean } | null {
  if (!row) return null;
  const url = normalizeNaverUrl(row.naver_place_url_override);
  const query = normalizeNaverQuery(row.naver_query_override);
  if (!url && !query) return null;
  return { url, query, verified: row.naver_verified_by_user };
}

const HOUR = 60 * 60;
const DAY = 24 * HOUR;

/**
 * 자동 매칭 결과를 DB 에 얼마나 둘지(초). null 이면 저장하지 않는다.
 *  - 찾음 30일 (가게가 옮기거나 문을 닫으면 그 뒤 다시) / 후보 없음·임계치 미달·좌표 없음 7일 / 시간 초과·API 오류 1시간
 *  - 키가 없어 검색하지 않음(not-configured)은 저장하지 않는다
 */
export function ttlSecondsFor(meta: MatchMeta, matched: boolean): number | null {
  if (matched) return 30 * DAY;
  switch (meta.fallbackReason) {
    case "no-candidates":
    case "below-threshold":
    case "no-coords":
      return 7 * DAY;
    case "budget-exceeded":
    case "api-error":
      return HOUR;
    default:
      return null;
  }
}

/** record_place_external_auto RPC 인자 */
export type AutoRecord = {
  p_place_id: string;
  p_fingerprint: string;
  p_kakao_place_id: string | null;
  p_kakao_place_name: string | null;
  p_kakao_confidence: number | null;
  p_kakao_matched_by: string | null;
  p_alias_query: string | null;
  p_error_code: string | null;
  p_ttl_seconds: number;
};

export function autoRecordOf(
  placeId: string,
  place: LinkPlace,
  match: ExternalCandidate | null,
  meta: MatchMeta,
): AutoRecord | null {
  const ttl = ttlSecondsFor(meta, match !== null);
  if (ttl === null) return null;
  const id = match?.id && /^\d{1,20}$/.test(match.id) ? match.id : null;
  return {
    p_place_id: placeId,
    p_fingerprint: fingerprintOf(place),
    p_kakao_place_id: id,
    p_kakao_place_name: id ? (match?.name ?? "").slice(0, KAKAO_NAME_MAX) || null : null,
    p_kakao_confidence: id ? Math.round(Math.min(1, Math.max(0, meta.confidence)) * 100) / 100 : null,
    p_kakao_matched_by: meta.matchedBy?.slice(0, 60) ?? null,
    // 원래 상호명과 다른 검색어로 찾았을 때만 '대체 검색어' 로 남긴다
    p_alias_query: id && meta.query && meta.query !== place.name ? meta.query.slice(0, NAVER_QUERY_MAX) : null,
    p_error_code: id ? null : meta.fallbackReason,
    p_ttl_seconds: ttl,
  };
}

/** 테이블·함수가 아직 없을 때(SQL 미실행) 나는 에러인지 — 이때는 DB 캐시 없이 그대로 동작 */
export const isMissingLinkSchema = (error: { code?: string } | null | undefined) =>
  !!error && ["42P01", "42703", "42883", "PGRST202", "PGRST205"].includes(error.code ?? "");
