"use client";

import { useEffect, useState } from "react";
import { loadKakaoMaps } from "@/lib/kakao";
import { distanceMeters } from "@/lib/places";

/** 도보 속도: 분당 67m (약 4km/h) */
export const WALK_METERS_PER_MIN = 67;
/** 도보 이 시간(분) 이상이면 역 대신 주소만 보여준다 */
export const STATION_WALK_LIMIT_MIN = 15;
/** 카카오 검색 반경 — 15분(약 1km)보다 넉넉히 찾고 거리로 다시 거른다 */
const SEARCH_RADIUS_M = 1500;

export type NearestStation = {
  /** "강남역" (호선 표기는 뺌) */
  name: string;
  /** 매장 → 역 직선 거리(m, Haversine) */
  meters: number;
  /** 예상 도보 시간(분, 올림) */
  walkMin: number;
  /** "약 260m" / "약 1.2km" */
  distanceLabel: string;
};

export const walkMinutes = (meters: number) => Math.max(1, Math.ceil(meters / WALK_METERS_PER_MIN));

function distanceLabel(meters: number) {
  return meters >= 1000 ? `약 ${(meters / 1000).toFixed(1)}km` : `약 ${Math.max(10, Math.round(meters / 10) * 10)}m`;
}

/**
 * 매장에서 가장 가까운 지하철역 (카카오 장소 검색 SW8 — 수도권·광역시 등 전국 도시철도역).
 * 역 좌표로 Haversine 거리를 다시 계산하고, 도보 15분 이상이면 null → 화면은 주소로 fallback.
 * 좌표가 없거나 SDK·검색이 실패해도 null.
 */
export function useNearestStation(lat: number | null | undefined, lng: number | null | undefined) {
  const [station, setStation] = useState<NearestStation | null>(null);

  useEffect(() => {
    if (lat == null || lng == null || !Number.isFinite(lat) || !Number.isFinite(lng)) return;
    let cancelled = false;
    loadKakaoMaps()
      .then((kakao) => {
        const services = kakao.services;
        if (cancelled || !services) return;
        new services.Places().categorySearch(
          "SW8",
          (data, status) => {
            if (cancelled || status !== services.Status.OK) return;
            // 결과마다 직선 거리를 직접 계산해 가장 가까운 역
            let best: { name: string; meters: number } | null = null;
            for (const d of data) {
              const sLat = Number(d.y);
              const sLng = Number(d.x);
              if (!Number.isFinite(sLat) || !Number.isFinite(sLng)) continue;
              const meters = Math.round(distanceMeters({ lat, lng }, { lat: sLat, lng: sLng }));
              if (!best || meters < best.meters) best = { name: d.place_name.split(" ")[0], meters };
            }
            if (!best) return;
            const walkMin = walkMinutes(best.meters);
            if (walkMin >= STATION_WALK_LIMIT_MIN) return; // 15분 이상 → 주소로
            setStation({ name: best.name, meters: best.meters, walkMin, distanceLabel: distanceLabel(best.meters) });
          },
          { location: new kakao.LatLng(lat, lng), radius: SEARCH_RADIUS_M, sort: services.SortBy.DISTANCE },
        );
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [lat, lng]);

  return station;
}
