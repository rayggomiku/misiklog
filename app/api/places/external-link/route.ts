import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { hasCoords } from "@/lib/places";
import { fromKakaoDoc, type ExternalLinks, type KakaoPlaceDoc } from "@/lib/externalPlace";
import type { ExternalCandidate, LinkPlace, MatchResult, NearbyFn, SearchFn } from "@/lib/externalMapMatcher";
import { resolveExternalLinks, TtlMemory } from "@/lib/externalLinkResolver";
import {
  fingerprintOf,
  isMissingLinkSchema,
  STORE_COLUMNS,
  type AutoRecord,
  type StoredExternalLink,
} from "@/lib/externalLinkStore";

/**
 * GET /api/places/external-link?id={places.id}[&v=버전][&r=수정 번호][&debug=1] → ExternalLinks
 * 카카오맵·네이버 지도에 등록된 같은 가게를 찾아 링크를 돌려준다. 3단 조회 (lib/externalLinkResolver.ts):
 *   L1 이 서버 인스턴스 메모리(매칭 결과) → L2 DB place_external_links(유저 확인 · 저장된 자동 매칭 · 네이버 링크/검색어) → L3 외부 API
 *
 * - 상호명·주소·좌표는 요청 값이 아니라 DB 에서 읽는다 (아무 검색어나 넣어 우리 API 한도를 쓰지 못하게)
 * - 서버 환경변수 (모두 없어도 동작 — 정제한 검색 링크를 준다, NEXT_PUBLIC_ 금지):
 *     KAKAO_REST_API_KEY   — 카카오 로컬 키워드·카테고리 검색 (없으면 브라우저가 지도 SDK 로 대신 찾는다)
 *     SUPABASE_SECRET_KEY  — 자동 매칭 결과를 DB 에 저장 (없으면 메모리에만)
 *   선택(기본 꺼짐 — 키를 넣었을 때만 보조 신호로): NAVER_CLIENT_ID · NAVER_CLIENT_SECRET 또는 NAVER_API_HUB_CLIENT_ID · NAVER_API_HUB_CLIENT_SECRET
 * - DB 는 매 요청 읽는다(기본키 한 줄) → 유저가 고친 연결이 바로 반영. 외부 API 결과는 DB 에 30일(못 찾음 7일 · 오류 1시간) 저장.
 *   브라우저에도 5분 보관(private) — 유저가 고친 뒤에는 화면이 r= 값을 바꿔 새로 받는다.
 * - 응답 meta: 지도별 matchedBy · confidence · candidatesTried · fallbackReason · source, 개발 환경(또는 debug=1)에서는 missingEnv · optionalEnv 도.
 */
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const TIMEOUT_MS = 3000;

/** L1: 지도별 매칭 결과 (매장 지문별) */
const memory = new TtlMemory<MatchResult>(4000);
/** 같은 매장을 동시에 여러 번 찾지 않게 (화면 프리패치 + 버튼 누름) */
const inflight = new Map<string, Promise<ExternalLinks>>();

/** 빠진 서버 환경변수 — 필수는 아니지만 있으면 좋은 것 / 선택(네이버) */
function envReport() {
  const missingEnv: string[] = [];
  if (!process.env.KAKAO_REST_API_KEY) missingEnv.push("KAKAO_REST_API_KEY");
  if (!process.env.SUPABASE_SECRET_KEY && !process.env.SUPABASE_SERVICE_ROLE_KEY) missingEnv.push("SUPABASE_SECRET_KEY");
  const optionalEnv = naverSearch()
    ? []
    : ["NAVER_CLIENT_ID+NAVER_CLIENT_SECRET (또는 NAVER_API_HUB_CLIENT_ID+NAVER_API_HUB_CLIENT_SECRET) — 선택"];
  return { missingEnv, optionalEnv };
}

/** 같은 안내를 요청마다 되풀이하지 않게 (프로세스당 한 번) */
const warned = new Set<string>();
const warnOnce = (key: string, message: string, detail?: unknown) => {
  if (warned.has(key)) return;
  warned.add(key);
  console.warn(message, detail ?? "");
};

export async function GET(request: NextRequest) {
  const id = request.nextUrl.searchParams.get("id") ?? "";
  if (!UUID.test(id)) return NextResponse.json({ error: "잘못된 매장 번호예요." }, { status: 400 });
  const debug = request.nextUrl.searchParams.get("debug") === "1" || process.env.NODE_ENV !== "production";

  const supabase = await createClient();
  const { data: place, error } = await supabase
    .from("places")
    .select("name, road_address, address, lat, lng")
    .eq("id", id)
    .maybeSingle<LinkPlace>();
  if (error) {
    console.error("[external-link] places 조회 실패", error);
    return NextResponse.json({ error: "매장을 불러오지 못했어요." }, { status: 502 });
  }
  if (!place) return NextResponse.json({ error: "매장을 찾을 수 없어요." }, { status: 404 });

  const key = `${id}|${fingerprintOf(place)}`;
  let task = inflight.get(key);
  const shared = task !== undefined;
  if (!task) {
    task = resolveExternalLinks(id, place, request.nextUrl.origin, {
      readStore: async (placeId) => {
        const { data, error } = await supabase
          .from("place_external_links")
          .select(STORE_COLUMNS)
          .eq("place_id", placeId)
          .maybeSingle<StoredExternalLink>();
        if (error) {
          if (isMissingLinkSchema(error)) warnOnce("schema", "[external-link] place_external_links 가 없어요 — supabase/external_links.sql 실행 전이라 DB 캐시 없이 동작해요.");
          else throw error;
          return null;
        }
        return data;
      },
      writeStore: adminWriter(),
      kakao: kakaoDeps(place),
      naver: naverSearch(),
      memory,
      onError: (label, e) => console.error(`[external-link] ${label} 실패`, e),
    }).finally(() => inflight.delete(key));
    inflight.set(key, task);
  }
  const links = await task;

  const body: ExternalLinks = {
    ...links,
    meta: { ...links.meta, cached: shared, ...(debug ? envReport() : {}) },
  };
  return NextResponse.json(body, { headers: { "Cache-Control": "private, max-age=300" } });
}

/** 자동 매칭 결과 DB 저장 — 관리자 키가 있을 때만 (record_place_external_auto 는 service_role 전용) */
function adminWriter(): ((record: AutoRecord) => Promise<void>) | null {
  if (!process.env.SUPABASE_SECRET_KEY && !process.env.SUPABASE_SERVICE_ROLE_KEY) return null;
  return async (record) => {
    const { error } = await createAdminClient().rpc("record_place_external_auto", record);
    if (!error) return;
    if (isMissingLinkSchema(error)) warnOnce("rpc", "[external-link] record_place_external_auto 가 없어요 — supabase/external_links.sql 을 실행해 주세요.");
    else throw error;
  };
}
/** 카카오 REST 검색 묶음 (키가 없으면 null) */
function kakaoDeps(place: LinkPlace): { search: SearchFn; nearby: NearbyFn | null } | null {
  const search = kakaoSearch(place);
  return search ? { search, nearby: kakaoNearby(place) } : null;
}

/** 카카오 로컬 API 키워드 검색 (좌표가 있으면 반경 안에서만, 가까운 순). 키가 없으면 null */
function kakaoSearch(place: LinkPlace): SearchFn | null {
  const key = process.env.KAKAO_REST_API_KEY;
  if (!key) {
    // 이때는 브라우저가 지도 JS 키로 대신 찾는데, 카카오 콘솔에 등록된 도메인에서만 된다
    warnOnce("kakao", "[external-link] KAKAO_REST_API_KEY 가 없어 서버에서 카카오 매장을 찾지 못해요 (브라우저 지도 SDK 로 대신 찾아요).");
    return null;
  }
  return async (keyword, radius) => {
    const params = new URLSearchParams({ query: keyword });
    if (hasCoords(place)) {
      params.set("x", String(place.lng));
      params.set("y", String(place.lat));
      params.set("radius", String(Math.min(radius, 20000)));
      params.set("sort", "distance");
    }
    return kakaoGet(`https://dapi.kakao.com/v2/local/search/keyword.json?${params}`, key);
  };
}

/** 카카오 카테고리 검색: 좌표 반경 안 음식점(FD6, 최대 45곳)·카페(CE7, 15곳)를 거리순으로. 키나 좌표가 없으면 null */
function kakaoNearby(place: LinkPlace): NearbyFn | null {
  const key = process.env.KAKAO_REST_API_KEY;
  if (!key || !hasCoords(place)) return null;
  const page = (code: string, n: number, radius: number) => {
    const params = new URLSearchParams({
      category_group_code: code,
      x: String(place.lng),
      y: String(place.lat),
      radius: String(radius),
      sort: "distance",
      page: String(n),
    });
    return kakaoGet(`https://dapi.kakao.com/v2/local/search/category.json?${params}`, key);
  };
  return async (radius) => {
    // 한 쪽이 실패해도 나머지 결과로 비교한다
    const pages = await Promise.allSettled([1, 2, 3].map((n) => page("FD6", n, radius)).concat(page("CE7", 1, radius)));
    if (pages.every((p) => p.status === "rejected")) throw new Error("카카오 카테고리 검색 실패");
    return pages.flatMap((p) => (p.status === "fulfilled" ? p.value : []));
  };
}

async function kakaoGet(url: string, key: string): Promise<ExternalCandidate[]> {
  const res = await fetch(url, { headers: { Authorization: `KakaoAK ${key}` }, signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const { documents }: { documents: KakaoPlaceDoc[] } = await res.json();
  return documents.map(fromKakaoDoc);
}

type NaverItem = { title: string; category: string; roadAddress: string; mapx: string; mapy: string };

/**
 * 네이버 지역 검색 — 선택 기능(기본 꺼짐): 키를 넣었을 때만 보조 신호로 쓴다 (개발자센터 키 → 없으면 API HUB 키).
 * 매장 id 는 응답에 없고(link 는 가게 홈페이지) 정식 상호명·주소·좌표만 얻는다. 키가 없으면 경고 없이 null
 */
function naverSearch(): SearchFn | null {
  const devId = process.env.NAVER_CLIENT_ID;
  const devSecret = process.env.NAVER_CLIENT_SECRET;
  if (devId && devSecret) {
    return (keyword) =>
      naverGet(`https://openapi.naver.com/v1/search/local.json?${naverParams(keyword)}`, {
        "X-Naver-Client-Id": devId,
        "X-Naver-Client-Secret": devSecret,
      });
  }
  const hubId = process.env.NAVER_API_HUB_CLIENT_ID;
  const hubSecret = process.env.NAVER_API_HUB_CLIENT_SECRET;
  if (hubId && hubSecret) {
    return (keyword) =>
      naverGet(`https://naverapihub.apigw.ntruss.com/search/v1/local?${naverParams(keyword)}&format=json`, {
        "X-NCP-APIGW-API-KEY-ID": hubId,
        "X-NCP-APIGW-API-KEY": hubSecret,
      });
  }
  return null;
}

const naverParams = (keyword: string) => new URLSearchParams({ query: keyword, display: "5" }).toString();

async function naverGet(url: string, headers: Record<string, string>): Promise<ExternalCandidate[]> {
  const res = await fetch(url, { headers, signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const { items }: { items: NaverItem[] } = await res.json();
  // 좌표는 경위도 × 10,000,000 정수로 온다 (소수로 오면 그대로)
  const degree = (v: string) => (Math.abs(Number(v)) > 1000 ? Number(v) / 1e7 : Number(v));
  return items.map((it) => ({
    id: null,
    name: it.title.replace(/<[^>]*>/g, "").replace(/&amp;/g, "&").replace(/&#39;/g, "'").replace(/&quot;/g, '"'),
    roadAddress: it.roadAddress,
    lat: degree(it.mapy),
    lng: degree(it.mapx),
    isFood: /음식|식당|카페|디저트|술집|한식|중식|일식|양식|분식/.test(it.category),
  }));
}
