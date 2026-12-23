import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { hasCoords } from "@/lib/places";
import { buildExternalLinks, fromKakaoDoc, type ExternalLinks, type KakaoPlaceDoc } from "@/lib/externalPlace";
import {
  matchExternalPlace,
  type ExternalCandidate,
  type LinkPlace,
  type MatchMeta,
  type MatchResult,
  type NearbyFn,
  type SearchFn,
} from "@/lib/externalMapMatcher";

/**
 * GET /api/places/external-link?id={places.id}[&v=버전][&debug=1] → ExternalLinks
 * 카카오맵·네이버 지도에 등록된 같은 가게를 찾아 상세 화면 링크를 돌려준다 (매칭 엔진: lib/externalMapMatcher.ts).
 *
 * - 상호명·주소·좌표는 요청 값이 아니라 DB 에서 읽는다 (아무 검색어나 넣어 우리 API 한도를 쓰지 못하게)
 * - 서버 환경변수 (없으면 그 지도만 건너뛰고 정제한 검색 링크를 준다, NEXT_PUBLIC_ 금지):
 *     KAKAO_REST_API_KEY                                  — 카카오 로컬 키워드·카테고리 검색 (없으면 브라우저가 지도 SDK 로 대신 찾는다)
 *     NAVER_CLIENT_ID · NAVER_CLIENT_SECRET               — 네이버 개발자센터 지역 검색 (openapi.naver.com)
 *     NAVER_API_HUB_CLIENT_ID · NAVER_API_HUB_CLIENT_SECRET — 또는 NAVER API HUB 지역 검색 (둘 다 있으면 개발자센터 키 먼저)
 * - 결과는 이 서버 인스턴스 메모리에 24시간(실패·키 없음은 10분) 보관 — 같은 매장을 다시 누르면 바로 응답, API 할당량 보호.
 *   매장 이름·주소·좌표가 바뀌면 키가 달라져 다시 찾는다. 브라우저에도 1시간 보관(private).
 * - 응답 meta: 지도별 matchedBy · confidence · candidatesTried · fallbackReason, 개발 환경(또는 debug=1)에서는 missingEnv 도.
 */
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const TIMEOUT_MS = 3000;
const DAY_MS = 24 * 60 * 60 * 1000;
const SHORT_MS = 10 * 60 * 1000;
const MAX_ENTRIES = 2000;

type Cached = { expires: number; value: ExternalLinks };
const cache = new Map<string, Cached>();
const inflight = new Map<string, Promise<Cached>>();

/** 매장 내용이 같으면 같은 키 (이름·주소·좌표가 바뀌면 다시 찾는다) */
const cacheKey = (id: string, p: LinkPlace) => [id, p.name, p.road_address, p.address, p.lat, p.lng].join("|");

function remember(key: string, entry: Cached) {
  if (cache.size >= MAX_ENTRIES) {
    // 가장 오래 넣은 것부터 지운다 (Map 은 넣은 순서를 기억한다)
    for (const k of cache.keys()) {
      cache.delete(k);
      if (cache.size < MAX_ENTRIES * 0.9) break;
    }
  }
  cache.set(key, entry);
}

/** 빠진 서버 환경변수 이름 */
function missingEnv() {
  const missing: string[] = [];
  if (!process.env.KAKAO_REST_API_KEY) missing.push("KAKAO_REST_API_KEY");
  const naverDev = process.env.NAVER_CLIENT_ID && process.env.NAVER_CLIENT_SECRET;
  const naverHub = process.env.NAVER_API_HUB_CLIENT_ID && process.env.NAVER_API_HUB_CLIENT_SECRET;
  if (!naverDev && !naverHub) missing.push("NAVER_CLIENT_ID+NAVER_CLIENT_SECRET (또는 NAVER_API_HUB_CLIENT_ID+NAVER_API_HUB_CLIENT_SECRET)");
  return missing;
}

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

  const key = cacheKey(id, place);
  const hit = cache.get(key);
  let entry: Cached;
  let cached = false;
  if (hit && hit.expires > Date.now()) {
    entry = hit;
    cached = true;
  } else {
    // 같은 매장을 동시에 여러 번 찾지 않게 (화면 프리패치 + 버튼 누름)
    let task = inflight.get(key);
    if (!task) {
      task = resolveLinks(place, request.nextUrl.origin).finally(() => inflight.delete(key));
      inflight.set(key, task);
    }
    entry = await task;
    remember(key, entry);
  }

  const body: ExternalLinks = {
    ...entry.value,
    meta: { ...entry.value.meta, cached, ...(debug ? { missingEnv: missingEnv() } : {}) },
  };
  return NextResponse.json(body, { headers: { "Cache-Control": "private, max-age=3600" } });
}

/** 두 지도에서 찾고 링크 만들기. 실패해도 멈추지 않고 정제한 검색 링크를 돌려준다 */
async function resolveLinks(place: LinkPlace, origin: string): Promise<Cached> {
  const run = async (label: string, search: SearchFn | null, mode: "kakao" | "naver", nearby?: NearbyFn | null) => {
    if (!search) return { searched: false, result: null as MatchResult | null };
    try {
      const result = await matchExternalPlace(place, { search, nearby, mode });
      if (result.meta.fallbackReason === "api-error") console.error(`[external-link] ${label} 검색이 모두 실패했어요.`);
      return { searched: result.meta.fallbackReason !== "api-error", result };
    } catch (e) {
      console.error(`[external-link] ${label} 매칭 실패`, e);
      return { searched: false, result: null };
    }
  };
  const [kakao, naver] = await Promise.all([
    run("카카오", kakaoSearch(place), "kakao", kakaoNearby(place)),
    run("네이버", naverSearch(), "naver"),
  ]);
  const notConfigured = (searched: boolean, r: MatchResult | null): MatchMeta | null =>
    r?.meta ??
    (searched
      ? null
      : { matchedBy: null, query: null, confidence: 0, rule: null, distanceM: null, candidatesTried: 0, candidatesSeen: 0, fallbackReason: "not-configured" });
  const value: ExternalLinks = {
    ...buildExternalLinks(place, { kakao: kakao.result?.match ?? null, naver: naver.result?.match ?? null }, origin),
    kakaoSearched: kakao.searched,
    meta: { kakao: notConfigured(kakao.searched, kakao.result), naver: notConfigured(naver.searched, naver.result) },
  };
  // 두 지도를 모두 끝까지 찾아본 결과만 하루 보관 (키 없음·오류는 10분 뒤 다시)
  const complete = kakao.searched && naver.searched;
  return { expires: Date.now() + (complete ? DAY_MS : SHORT_MS), value };
}

/** 카카오 로컬 API 키워드 검색 (좌표가 있으면 반경 안에서만, 가까운 순). 키가 없으면 null */
function kakaoSearch(place: LinkPlace): SearchFn | null {
  const key = process.env.KAKAO_REST_API_KEY;
  if (!key) {
    // 이때는 브라우저가 지도 JS 키로 대신 찾는데, 카카오 콘솔에 등록된 도메인에서만 된다
    console.warn("[external-link] KAKAO_REST_API_KEY 가 없어 서버에서 카카오 매장을 찾지 못해요.");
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
 * 네이버 지역 검색 (개발자센터 키 → 없으면 API HUB 키). 매장 id 는 응답에 없고(link 는 가게 홈페이지) 정식 상호명·주소·좌표만 얻는다.
 * 키가 없으면 null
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
