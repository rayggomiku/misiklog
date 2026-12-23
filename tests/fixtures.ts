import type { ExternalCandidate, LinkPlace } from "@/lib/externalMapMatcher";

/** DB(places)에 실제로 저장된 4개 사례 — 이름·주소·좌표 그대로 */
export const CASES = {
  A: {
    name: "이랜드이츠애슐리퀸즈동아쇼핑 대구점",
    road_address: "대구광역시 중구 달구벌대로 2085",
    address: "대구광역시 중구 덕산동 53-3",
    lat: 35.8663276,
    lng: 128.5918418,
  },
  B: {
    name: "하이디라오대구지점 코리아",
    road_address: "대구광역시 중구 동성로1길 15",
    address: "대구광역시 중구 동성로3가 91-9",
    lat: 35.8670113,
    lng: 128.5946454,
  },
  C: {
    name: "성서맛집적동국수강창역점",
    road_address: "대구광역시 달서구 달구벌대로203길 6",
    address: "대구광역시 달서구 호산동 106-1",
    lat: 35.8535493,
    lng: 128.4783036,
  },
  D: {
    name: "팔도국밥알파시티점",
    road_address: "대구광역시 수성구 알파시티2로 23",
    address: "대구광역시 수성구 시지동 579-5",
    lat: 35.8399569,
    lng: 128.6916497,
  },
} satisfies Record<string, LinkPlace>;

/** 위도 1도 ≈ 111km → 미터를 위도 차이로 */
const metersToLat = (m: number) => m / 111_000;

/** 우리 매장에서 북쪽으로 meters 떨어진 외부 지도 후보 */
export function near(
  place: LinkPlace,
  name: string,
  meters: number,
  extra: Partial<ExternalCandidate> = {},
): ExternalCandidate {
  return {
    id: String(Math.abs(hash(name + meters))),
    name,
    roadAddress: "대구광역시 어딘가로 999",
    lat: (place.lat ?? 0) + metersToLat(meters),
    lng: place.lng ?? 0,
    isFood: true,
    ...extra,
  };
}

function hash(s: string) {
  let h = 7;
  for (const ch of s) h = (Math.imul(h, 31) + ch.charCodeAt(0)) | 0;
  return h;
}
