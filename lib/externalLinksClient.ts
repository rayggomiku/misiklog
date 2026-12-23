"use client";

import { useEffect, useMemo, useSyncExternalStore } from "react";
import type { Place } from "@/lib/places";
import { createClient } from "@/lib/supabase/client";
import { buildExternalLinks, fromKakaoDoc, type ExternalLinks } from "@/lib/externalPlace";
import { matchExternalPlace } from "@/lib/externalMapMatcher";
import { loadKakaoMaps, nearbyKakaoFoodPlaces, searchKakaoPlaces } from "@/lib/kakao";
import { isMissingLinkSchema, normalizeNaverQuery, normalizeNaverUrl } from "@/lib/externalLinkStore";

/**
 * 브라우저 쪽 외부 지도 링크 저장소 — 지도 버튼(MapAppLinks)과 [이 연결이 맞나요?] 줄(ExternalLinkCheck)이
 * 같은 결과를 함께 본다 (한 번 찾으면 새로고침 전까지 다시 찾지 않음, 유저가 고치면 모두 함께 바뀜).
 *
 * 찾는 순서: 서버 /api/places/external-link (메모리 → DB → 카카오 REST) →
 * 서버가 카카오를 검색하지 못했으면(서버 키 없음 등) 브라우저 카카오 지도 SDK 로 같은 매칭 파이프라인 (키워드 + 주변 전수 비교).
 */

const cache = new Map<string, ExternalLinks>();
/** 일시적인 실패일 수 있어 다음에 화면이 열리면 다시 찾을 매장 */
const retry = new Set<string>();
const pending = new Map<string, Promise<ExternalLinks>>();
const listeners = new Set<() => void>();
const NO_MATCH = { kakao: null, naver: null };

export const linkKeyOf = (p: Place) => [p.id, p.name, p.road_address, p.address, p.lat, p.lng].join("|");

/** 서버 응답 캐시를 매장 정보가 바뀔 때만 새로 받기 위한 짧은 버전 값 */
const versionOf = (p: Place) => {
  let h = 0;
  for (const ch of linkKeyOf(p)) h = (Math.imul(h, 31) + ch.charCodeAt(0)) | 0;
  return (h >>> 0).toString(36);
};

/** 유저가 연결을 고친 매장의 수정 번호 — 주소에 붙여 브라우저에 보관된 예전 응답을 피한다 (이 탭 동안) */
const REV_KEY = "spoonmark:map-link-rev";
function revisionOf(placeId: string): number {
  try {
    return Number(JSON.parse(sessionStorage.getItem(REV_KEY) ?? "{}")[placeId] ?? 0);
  } catch {
    return 0;
  }
}
function bumpRevision(placeId: string) {
  try {
    const all = JSON.parse(sessionStorage.getItem(REV_KEY) ?? "{}");
    all[placeId] = Date.now();
    sessionStorage.setItem(REV_KEY, JSON.stringify(all));
  } catch {}
}

function publish(key: string, links: ExternalLinks) {
  cache.set(key, links);
  listeners.forEach((l) => l());
}

export function lookupLinks(place: Place, force = false): Promise<ExternalLinks> {
  const key = linkKeyOf(place);
  const running = pending.get(key);
  if (running && !force) return running;
  const task = findLinks(place)
    .then((links) => {
      // 카카오 매장을 못 찾았고 끝까지 검색하지도 못한 결과(지도 SDK·네트워크 실패)는 다음에 다시
      if (links.matched.kakao || links.kakaoSearched) retry.delete(key);
      else retry.add(key);
      publish(key, links);
      return links;
    })
    .finally(() => {
      if (pending.get(key) === task) pending.delete(key);
    });
  pending.set(key, task);
  return task;
}

async function findLinks(place: Place): Promise<ExternalLinks> {
  const origin = window.location.origin;
  let links = buildExternalLinks(place, NO_MATCH, origin);
  try {
    const rev = revisionOf(place.id);
    const res = await fetch(`/api/places/external-link?id=${place.id}&v=${versionOf(place)}${rev ? `&r=${rev}` : ""}`);
    if (res.ok) links = await res.json();
  } catch {}
  if (links.matched.kakao || links.kakaoSearched) return links;

  const maps = await loadKakaoMaps().catch(() => null);
  if (!maps) return links;
  const { match: kakao, meta } = await matchExternalPlace(place, {
    mode: "kakao",
    search: async (keyword, radius) => (await searchKakaoPlaces(maps, keyword, place.lat, place.lng, radius)).map(fromKakaoDoc),
    nearby: async (radius) => (await nearbyKakaoFoodPlaces(maps, place.lat, place.lng, radius)).map(fromKakaoDoc),
  });
  if (process.env.NODE_ENV !== "production") console.debug("[external-link] 브라우저 카카오 매칭", place.name, meta);
  if (!kakao) return links;
  const viaSdk = buildExternalLinks(place, { kakao, naver: null }, origin);
  // 네이버는 서버 결과(유저가 정한 링크·검색어 포함)를 그대로 둔다
  return {
    ...viaSdk,
    naver: links.naver,
    matched: { kakao: true, naver: links.matched.naver },
    info: { ...(links.info ?? viaSdk.info!), kakaoId: viaSdk.info!.kakaoId, kakaoName: viaSdk.info!.kakaoName, kakaoVerified: false },
    meta: { ...links.meta, kakao: meta, source: { kakao: "sdk", naver: links.meta?.source?.naver ?? "none" } },
  };
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

/** 이 매장의 외부 지도 링크. ready=false 면 아직 찾는 중 (그동안은 정제한 검색 링크) */
export function useExternalLinks(place: Place): { links: ExternalLinks; ready: boolean } {
  const key = linkKeyOf(place);
  const found = useSyncExternalStore(
    subscribe,
    () => cache.get(key) ?? null,
    () => null,
  );

  useEffect(() => {
    if (cache.has(key) && !retry.has(key)) return;
    lookupLinks(place).catch(() => {});
    // place 객체가 새로 만들어져도 내용(key)이 같으면 다시 찾지 않는다
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  const fallback = useMemo(
    () => buildExternalLinks(place, NO_MATCH, typeof window === "undefined" ? "" : window.location.origin),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [key],
  );
  return { links: found ?? fallback, ready: found !== null };
}

export type LinkEdit =
  | { provider: "kakao"; action: "confirm" }
  | { provider: "kakao"; action: "set"; kakaoId: string; kakaoName: string }
  | { provider: "kakao"; action: "clear" }
  | { provider: "naver"; action: "set"; naverUrl: string | null; naverQuery: string | null }
  | { provider: "naver"; action: "clear" };

export type SaveResult = { ok: true } | { ok: false; needLogin: boolean; message: string };

/**
 * 유저 확인·수정 저장 (set_place_external_link RPC, supabase/external_links.sql) → 서버에서 새 링크를 받아 화면 모두에 반영.
 * 카카오 [맞아요]: DB 에 아직 없는 연결(브라우저가 찾은 것)이면 그 매장으로 'set' 해서 저장한다.
 */
export async function saveExternalLink(place: Place, edit: LinkEdit, current?: ExternalLinks): Promise<SaveResult> {
  let args: Record<string, string | null> = { p_place_id: place.id, p_provider: edit.provider, p_action: edit.action };
  if (edit.provider === "kakao" && edit.action === "confirm") {
    const info = current?.info;
    if (!info?.kakaoId) return { ok: false, needLogin: false, message: "확인할 카카오맵 연결이 없어요." };
    // 서버가 DB 에서 준 연결이 아니면(브라우저 검색 결과) 그 매장으로 저장
    if (current?.meta?.source?.kakao !== "db" && current?.meta?.source?.kakao !== "user") {
      args = { ...args, p_action: "set", p_kakao_place_id: info.kakaoId, p_kakao_place_name: info.kakaoName ?? place.name };
    }
  } else if (edit.provider === "kakao" && edit.action === "set") {
    args = { ...args, p_kakao_place_id: edit.kakaoId, p_kakao_place_name: edit.kakaoName };
  } else if (edit.provider === "naver" && edit.action === "set") {
    const url = edit.naverUrl ? normalizeNaverUrl(edit.naverUrl) : null;
    if (edit.naverUrl && !url) return { ok: false, needLogin: false, message: "네이버 지도 링크만 붙여 넣을 수 있어요." };
    const query = normalizeNaverQuery(edit.naverQuery);
    if (!url && !query) return { ok: false, needLogin: false, message: "네이버 지도 링크나 검색어를 입력해 주세요." };
    args = { ...args, p_naver_url: url, p_naver_query: query };
  }

  const { error } = await createClient().rpc("set_place_external_link", args);
  if (error) {
    if (error.code === "42501") return { ok: false, needLogin: true, message: "로그인하면 지도 연결을 확인·수정할 수 있어요." };
    if (error.code === "22023") return { ok: false, needLogin: false, message: error.message || "입력값을 확인해 주세요." };
    if (isMissingLinkSchema(error)) return { ok: false, needLogin: false, message: "지도 연결 수정 기능이 아직 준비 중이에요. (DB 업데이트 필요)" };
    return { ok: false, needLogin: false, message: "저장하지 못했어요. 잠시 후 다시 시도해 주세요." };
  }
  bumpRevision(place.id);
  await lookupLinks(place, true).catch(() => {});
  return { ok: true };
}
