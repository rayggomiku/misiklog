import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { hasCoords } from "@/lib/places";
import {
  buildExternalLinks,
  findSamePlace,
  fromKakaoDoc,
  type ExternalCandidate,
  type ExternalLinks,
  type KakaoPlaceDoc,
  type LinkPlace,
} from "@/lib/externalPlace";

/**
 * GET /api/places/external-link?id={places.id} → ExternalLinks
 * 카카오맵·네이버 지도에 등록된 같은 가게를 찾아 상세 화면 링크를 돌려준다.
 * - 상호명·주소·좌표는 요청 값이 아니라 DB 에서 읽는다 (아무 검색어나 넣어 우리 API 한도를 쓰지 못하게)
 * - 서버 환경변수(없으면 그 지도만 건너뜀, NEXT_PUBLIC_ 금지):
 *   KAKAO_REST_API_KEY / NAVER_API_HUB_CLIENT_ID · NAVER_API_HUB_CLIENT_SECRET
 * - 검색어를 바꿔 가며 찾는다 (lib/externalPlace.ts searchKeywords)
 * - 끝까지 못 찾거나 실패하면 matched 가 false 이고 상호명 + 동네 검색 링크가 들어 있다
 */
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const TIMEOUT_MS = 3000;

export async function GET(request: NextRequest) {
  const id = request.nextUrl.searchParams.get("id") ?? "";
  if (!UUID.test(id)) return NextResponse.json({ error: "잘못된 매장 번호예요." }, { status: 400 });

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

  // 키가 없으면(null) 그 지도는 건너뛴다. 실패해도 멈추지 않고 검색 링크로 넘어간다
  const find = async (
    label: string,
    search: ((keyword: string, radius: number) => Promise<ExternalCandidate[]>) | null,
    nearby?: ((radius: number) => Promise<ExternalCandidate[]>) | null,
  ) => {
    if (!search) return { searched: false, match: null };
    try {
      return { searched: true, match: await findSamePlace(place, search, nearby ?? undefined) };
    } catch (e) {
      console.error(`[external-link] ${label} 검색 실패`, e);
      return { searched: false, match: null };
    }
  };
  const [kakao, naver] = await Promise.all([
    find("카카오", kakaoSearch(place), kakaoNearby(place)),
    find("네이버", naverSearch()),
  ]);
  const links: ExternalLinks = {
    ...buildExternalLinks(place, { kakao: kakao.match, naver: naver.match }, request.nextUrl.origin),
    kakaoSearched: kakao.searched,
  };
  return NextResponse.json(links);
}

/** 카카오 로컬 API 키워드 검색 (좌표가 있으면 반경 안에서만, 가까운 순). 키가 없으면 null */
function kakaoSearch(place: LinkPlace) {
  const key = process.env.KAKAO_REST_API_KEY;
  if (!key) {
    // 이때는 브라우저가 지도 JS 키로 대신 찾는데, 카카오 콘솔에 등록된 도메인에서만 된다
    console.warn("[external-link] KAKAO_REST_API_KEY 가 없어 서버에서 카카오 매장을 찾지 못해요.");
    return null;
  }
  return async (keyword: string, radius: number): Promise<ExternalCandidate[]> => {
    const params = new URLSearchParams({ query: keyword });
    if (hasCoords(place)) {
      params.set("x", String(place.lng));
      params.set("y", String(place.lat));
      params.set("radius", String(radius));
      params.set("sort", "distance");
    }
    const res = await fetch(`https://dapi.kakao.com/v2/local/search/keyword.json?${params}`, {
      headers: { Authorization: `KakaoAK ${key}` },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const { documents }: { documents: KakaoPlaceDoc[] } = await res.json();
    return documents.map(fromKakaoDoc);
  };
}

/** 카카오 카테고리 검색: 좌표 반경 안 음식점(FD6, 최대 45곳)·카페(CE7, 15곳)를 거리순으로. 키나 좌표가 없으면 null */
function kakaoNearby(place: LinkPlace) {
  const key = process.env.KAKAO_REST_API_KEY;
  if (!key || !hasCoords(place)) return null;
  const page = async (code: string, n: number, radius: number): Promise<ExternalCandidate[]> => {
    const params = new URLSearchParams({
      category_group_code: code,
      x: String(place.lng),
      y: String(place.lat),
      radius: String(radius),
      sort: "distance",
      page: String(n),
    });
    const res = await fetch(`https://dapi.kakao.com/v2/local/search/category.json?${params}`, {
      headers: { Authorization: `KakaoAK ${key}` },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const { documents }: { documents: KakaoPlaceDoc[] } = await res.json();
    return documents.map(fromKakaoDoc);
  };
  return async (radius: number) => {
    // 한 쪽이 실패해도 나머지 결과로 비교한다
    const pages = await Promise.allSettled([1, 2, 3].map((n) => page("FD6", n, radius)).concat(page("CE7", 1, radius)));
    return pages.flatMap((p) => (p.status === "fulfilled" ? p.value : []));
  };
}

type NaverItem = { title: string; category: string; roadAddress: string; mapx: string; mapy: string };

/** NAVER API HUB 지역 검색. 매장 id 는 응답에 없고(link 는 가게 홈페이지) 정식 상호명·주소만 얻는다. 키가 없으면 null */
function naverSearch() {
  const clientId = process.env.NAVER_API_HUB_CLIENT_ID;
  const secret = process.env.NAVER_API_HUB_CLIENT_SECRET;
  if (!clientId || !secret) return null;
  return (keyword: string) => searchNaver(keyword, clientId, secret);
}

async function searchNaver(keyword: string, clientId: string, secret: string): Promise<ExternalCandidate[]> {
  const params = new URLSearchParams({ query: keyword, display: "5", format: "json" });
  const res = await fetch(`https://naverapihub.apigw.ntruss.com/search/v1/local?${params}`, {
    headers: { "X-NCP-APIGW-API-KEY-ID": clientId, "X-NCP-APIGW-API-KEY": secret },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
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
