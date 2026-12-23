import { buildExternalLinks, type ExternalLinks, type LinkSource } from "@/lib/externalPlace";
import {
  matchExternalPlace,
  type ExternalCandidate,
  type LinkPlace,
  type MatchMeta,
  type MatchResult,
  type NearbyFn,
  type SearchFn,
} from "@/lib/externalMapMatcher";
import {
  autoRecordOf,
  fingerprintOf,
  storedKakao,
  storedNaver,
  type AutoRecord,
  type StoredExternalLink,
} from "@/lib/externalLinkStore";

/**
 * 외부 지도 링크 찾기 — 3단 조회 (서버 /api/places/external-link 가 실제 의존성을 넣어 부른다, 테스트는 가짜로).
 *
 *   L1 메모리(이 서버 인스턴스, 매장 지문별 매칭 결과)
 *   L2 DB place_external_links (유저 확인 연결 · 저장된 자동 매칭 · 네이버 링크/검색어) — 매 요청 읽는다(기본키 한 줄)
 *   L3 외부 API (카카오 로컬 REST · 네이버 지역 검색은 키가 있을 때만, 선택)
 *
 * 카카오: 유저 확인 → DB 자동 매칭(유효) → 메모리 → API(결과를 DB 에 저장) → 키 없음(브라우저 지도 SDK 가 대신)
 * 네이버: 유저가 정한 링크·검색어 → (키가 있으면) 메모리 → API → 없으면 정제한 검색어 (공식 API 없이도 항상 동작)
 */

/** 매칭 결과 메모리 (L1) — 만료 시각과 최대 개수 */
export class TtlMemory<V> {
  private map = new Map<string, { expires: number; value: V }>();
  private maxEntries: number;
  private now: () => number;
  constructor(maxEntries = 2000, now: () => number = Date.now) {
    this.maxEntries = maxEntries;
    this.now = now;
  }
  get(key: string): V | undefined {
    const hit = this.map.get(key);
    if (!hit) return undefined;
    if (hit.expires <= this.now()) {
      this.map.delete(key);
      return undefined;
    }
    return hit.value;
  }
  set(key: string, value: V, ttlMs: number) {
    if (this.map.size >= this.maxEntries) {
      // 가장 오래 넣은 것부터 (Map 은 넣은 순서를 기억한다)
      for (const k of this.map.keys()) {
        this.map.delete(k);
        if (this.map.size < this.maxEntries * 0.9) break;
      }
    }
    this.map.delete(key);
    this.map.set(key, { expires: this.now() + ttlMs, value });
  }
  get size() {
    return this.map.size;
  }
}

export type ResolverDeps = {
  /** L2 읽기 — 테이블이 없거나 실패하면 null (DB 캐시 없이 계속) */
  readStore?: ((placeId: string) => Promise<StoredExternalLink | null>) | null;
  /** L2 쓰기 (서버 관리자 키가 있을 때만) */
  writeStore?: ((record: AutoRecord) => Promise<void>) | null;
  /** 카카오 로컬 REST (키가 없으면 null) */
  kakao?: { search: SearchFn; nearby?: NearbyFn | null } | null;
  /** 네이버 지역 검색 (선택 — 키가 없으면 null, 경고 없이 건너뜀) */
  naver?: SearchFn | null;
  /** L1 */
  memory?: TtlMemory<MatchResult> | null;
  now?: () => number;
  /** 매칭 엔진 옵션 (테스트에서 시간 제한 등) */
  budgetMs?: number;
  onError?: (label: string, error: unknown) => void;
};

const MIN = 60 * 1000;
/** L1 보관: 찾음·못 찾음 6시간, 시간 초과·오류 5분 */
const memoryTtl = (r: MatchResult) =>
  r.match || r.meta.fallbackReason === "no-candidates" || r.meta.fallbackReason === "below-threshold" ? 6 * 60 * MIN : 5 * MIN;

const notSearched = (reason: string): MatchMeta => ({
  matchedBy: null,
  query: null,
  confidence: 0,
  rule: null,
  distanceM: null,
  candidatesTried: 0,
  candidatesSeen: 0,
  fallbackReason: reason,
});

/** DB 에서 가져온 결과를 meta 로 (화면 디버그용) */
const storedMeta = (row: StoredExternalLink, state: "user" | "fresh"): MatchMeta => ({
  matchedBy: state === "user" ? "user" : row.kakao_matched_by ? `db:${row.kakao_matched_by}` : "db",
  query: row.alias_queries?.[0] ?? null,
  confidence: row.kakao_place_id ? Number(row.kakao_confidence ?? (state === "user" ? 1 : 0)) : 0,
  rule: null,
  distanceM: null,
  candidatesTried: 0,
  candidatesSeen: 0,
  fallbackReason: row.kakao_place_id ? null : state === "user" ? "user-cleared" : (row.last_error_code ?? "no-candidates"),
});

export async function resolveExternalLinks(
  placeId: string,
  place: LinkPlace,
  appname: string,
  deps: ResolverDeps = {},
): Promise<ExternalLinks> {
  const now = deps.now ?? Date.now;
  const fingerprint = fingerprintOf(place);
  const report = (label: string, e: unknown) => deps.onError?.(label, e);

  let row: StoredExternalLink | null = null;
  if (deps.readStore) {
    try {
      row = await deps.readStore(placeId);
    } catch (e) {
      report("DB 연결 조회", e);
    }
  }

  const runMatch = async (
    provider: "kakao" | "naver",
    search: SearchFn,
    nearby?: NearbyFn | null,
  ): Promise<{ result: MatchResult; source: LinkSource }> => {
    const key = `${provider}:${placeId}:${fingerprint}`;
    const hit = deps.memory?.get(key);
    if (hit) return { result: hit, source: "memory" };
    let result: MatchResult;
    try {
      result = await matchExternalPlace(place, { search, nearby, mode: provider, budgetMs: deps.budgetMs });
    } catch (e) {
      report(`${provider} 매칭`, e);
      result = { match: null, meta: notSearched("api-error") };
    }
    deps.memory?.set(key, result, memoryTtl(result));
    return { result, source: "api" };
  };

  // 두 지도는 동시에 찾는다
  const [k, n] = await Promise.all([resolveKakao(), resolveNaver()]);

  async function resolveKakao(): Promise<{ match: ExternalCandidate | null; meta: MatchMeta; source: LinkSource; searched: boolean }> {
    const fromDb = storedKakao(row, place, now());
    if (fromDb.state === "user" && row) return { match: fromDb.candidate, meta: storedMeta(row, "user"), source: "user", searched: true };
    if (fromDb.state === "fresh" && row)
      return { match: fromDb.candidate, meta: storedMeta(row, "fresh"), source: "db", searched: fromDb.searched };
    if (!deps.kakao) return { match: null, meta: notSearched("not-configured"), source: "none", searched: false };
    const { result, source } = await runMatch("kakao", deps.kakao.search, deps.kakao.nearby);
    // 방금 API 로 찾은 결과만 저장 (메모리에서 꺼낸 건 이미 저장됨)
    const record = source === "api" ? autoRecordOf(placeId, place, result.match, result.meta) : null;
    if (record && deps.writeStore) {
      try {
        await deps.writeStore(record);
      } catch (e) {
        report("DB 연결 저장", e);
      }
    }
    return { match: result.match, meta: result.meta, source, searched: result.meta.fallbackReason !== "api-error" };
  }

  async function resolveNaver(): Promise<{ match: ExternalCandidate | null; meta: MatchMeta; source: LinkSource }> {
    if (storedNaver(row)) return { match: null, meta: { ...notSearched("user-override"), matchedBy: "user", confidence: 1 }, source: "user" };
    if (!deps.naver) return { match: null, meta: notSearched("not-configured"), source: "none" };
    const { result, source } = await runMatch("naver", deps.naver);
    return { match: result.match, meta: result.meta, source };
  }
  return {
    ...buildExternalLinks(place, { kakao: k.match, naver: n.match }, appname, row),
    kakaoSearched: k.searched,
    meta: { kakao: k.meta, naver: n.meta, source: { kakao: k.source, naver: n.source } },
  };
}
