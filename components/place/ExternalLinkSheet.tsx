"use client";

import { useState, type FormEvent } from "react";
import { Check, Search } from "lucide-react";
import { distanceMeters, hasCoords, type Place } from "@/lib/places";
import type { ExternalLinks, KakaoPlaceDoc } from "@/lib/externalPlace";
import { fallbackSearchQuery } from "@/lib/externalMapMatcher";
import { loadKakaoMaps, searchKakaoPlaces } from "@/lib/kakao";
import { saveExternalLink, type LinkEdit } from "@/lib/externalLinksClient";
import { NAVER_QUERY_MAX, NAVER_URL_MAX, normalizeNaverUrl } from "@/lib/externalLinkStore";

const formatDistance = (m: number) => (m < 1000 ? `${Math.round(m / 10) * 10}m` : `${(m / 1000).toFixed(1)}km`);

/**
 * '지도 연결 수정' 바텀시트 — 지도 버튼이 엉뚱한 매장을 열거나 검색 결과로만 열릴 때 유저가 바로잡는다.
 *  - 카카오맵: 이 매장 근처를 검색해 같은 매장을 고르면 상세로 연결 · [검색으로 열기] 로 연결 해제
 *  - 네이버 지도: 네이버 지도 [공유] 로 복사한 링크 또는 검색어 저장 (네이버 공식 API 없이도 상세로 연결)
 * 저장은 set_place_external_link RPC (로그인 필요, 기록은 place_external_link_logs). 저장하면 모든 사람에게 같은 연결.
 */
export default function ExternalLinkSheet({
  place,
  links,
  onClose,
  onSaved,
  onRequireLogin,
}: {
  place: Place;
  links: ExternalLinks;
  onClose: () => void;
  onSaved: (message: string) => void;
  onRequireLogin?: (message: string) => void;
}) {
  const info = links.info;
  const [query, setQuery] = useState(() => fallbackSearchQuery(place));
  const [results, setResults] = useState<KakaoPlaceDoc[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [naverUrl, setNaverUrl] = useState(info?.naverUrl ?? "");
  const [naverQuery, setNaverQuery] = useState(info?.naverQuery ?? "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const canSearch = hasCoords(place);

  async function search(e?: FormEvent) {
    e?.preventDefault();
    const q = query.trim();
    if (!q || searching || !canSearch) return;
    setSearching(true);
    setError(null);
    const maps = await loadKakaoMaps().catch(() => null);
    // 가까운 곳부터 2km → 없으면 20km
    let docs = await searchKakaoPlaces(maps, q, place.lat, place.lng, 2000);
    if (docs.length === 0) docs = await searchKakaoPlaces(maps, q, place.lat, place.lng, 20000);
    setResults(docs.slice(0, 10));
    setSearching(false);
    if (!maps) setError("지도를 불러오지 못했어요. 잠시 후 다시 시도해 주세요.");
  }

  async function save(edit: LinkEdit, message: string) {
    if (saving) return;
    setSaving(true);
    setError(null);
    const result = await saveExternalLink(place, edit, links);
    setSaving(false);
    if (result.ok) onSaved(message);
    else if (result.needLogin && onRequireLogin) onRequireLogin(result.message);
    else setError(result.message);
  }

  const naverUrlInvalid = naverUrl.trim() !== "" && normalizeNaverUrl(naverUrl) === null;

  return (
    <div
      className="fixed inset-0 z-[70] mx-auto flex max-w-[430px] flex-col justify-end bg-black/40"
      role="dialog"
      aria-modal
      aria-label="지도 연결 수정"
    >
      <button type="button" aria-label="닫기" onClick={onClose} className="flex-1 cursor-default" />
      <div className="max-h-[90dvh] animate-[sheet-up_0.22s_ease-out] overflow-y-auto rounded-t-3xl bg-white px-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] pt-5">
        <h2 className="text-lg font-bold">지도 연결 수정</h2>
        <p className="mt-1 text-[13px] text-gray-500">저장하면 다른 분들도 같은 매장으로 바로 열려요.</p>

        {/* 카카오맵 */}
        <section className="mt-5">
          <h3 className="text-sm font-semibold text-gray-800">카카오맵</h3>
          <p className="mt-1 text-[13px] text-gray-500">
            지금 연결:{" "}
            {info?.kakaoId ? (
              <span className="font-medium text-gray-800">{info.kakaoName ?? place.name}</span>
            ) : (
              "검색 결과로 열려요"
            )}
            {info?.kakaoVerified && <span className="ml-1 text-gray-400">(확인됨)</span>}
          </p>

          <form onSubmit={search} className="mt-2 flex gap-2">
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              maxLength={40}
              enterKeyHint="search"
              placeholder="매장 이름으로 찾기"
              aria-label="카카오맵에서 매장 찾기"
              className="h-11 min-w-0 flex-1 rounded-xl border border-gray-200 px-3 text-[15px] outline-none focus:border-gray-400"
            />
            <button
              type="submit"
              disabled={!canSearch || searching || !query.trim()}
              className="flex h-11 shrink-0 items-center gap-1 rounded-xl bg-gray-900 px-4 text-sm font-semibold text-white disabled:opacity-40"
            >
              <Search size={15} /> {searching ? "찾는 중" : "찾기"}
            </button>
          </form>
          {!canSearch && <p className="mt-1.5 text-xs text-gray-400">매장 위치 정보가 없어 근처 검색을 할 수 없어요.</p>}

          {results && (
            <ul className="mt-2 divide-y divide-gray-100 rounded-xl border border-gray-100">
              {results.length === 0 && <li className="px-3 py-3 text-[13px] text-gray-400">찾은 매장이 없어요. 검색어를 줄여 보세요.</li>}
              {results.map((d) => {
                const current = d.id === info?.kakaoId;
                const meters = distanceMeters(place, { lat: Number(d.y), lng: Number(d.x) });
                return (
                  <li key={d.id}>
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() =>
                        save({ provider: "kakao", action: "set", kakaoId: d.id, kakaoName: d.place_name }, "지도 연결을 저장했어요.")
                      }
                      className="flex w-full items-center gap-2 px-3 py-2.5 text-left active:bg-gray-50 disabled:opacity-50"
                    >
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-medium text-gray-900">{d.place_name}</span>
                        <span className="block truncate text-xs text-gray-500">
                          {d.road_address_name || "주소 정보 없음"} · {formatDistance(meters)}
                        </span>
                      </span>
                      {current ? (
                        <Check size={16} className="shrink-0 text-gray-900" aria-label="지금 연결된 매장" />
                      ) : (
                        <span className="shrink-0 text-xs font-semibold text-gray-700">이 매장</span>
                      )}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}

          {info?.kakaoId && (
            <button
              type="button"
              disabled={saving}
              onClick={() => save({ provider: "kakao", action: "clear" }, "카카오맵은 검색 결과로 열게 했어요.")}
              className="mt-2 h-9 text-[13px] font-medium text-gray-500 underline underline-offset-2 disabled:opacity-50"
            >
              연결된 매장이 아니에요 — 검색 결과로 열기
            </button>
          )}
        </section>

        {/* 네이버 지도 */}
        <section className="mt-6">
          <h3 className="text-sm font-semibold text-gray-800">네이버 지도</h3>
          <p className="mt-1 text-[13px] leading-relaxed text-gray-500">
            네이버 지도에서 매장을 찾아 [공유] → 링크 복사 후 붙여 넣으면 바로 상세로 열려요. 링크가 없으면 검색어만 고쳐도 돼요.
          </p>
          <label className="mt-2 block text-xs font-medium text-gray-600" htmlFor="naver-link">
            링크 (선택)
          </label>
          <input
            id="naver-link"
            value={naverUrl}
            onChange={(e) => setNaverUrl(e.target.value)}
            maxLength={NAVER_URL_MAX + 200}
            inputMode="url"
            placeholder="https://naver.me/…"
            className={`mt-1 h-11 w-full rounded-xl border px-3 text-[15px] outline-none ${
              naverUrlInvalid ? "border-red-300 focus:border-red-400" : "border-gray-200 focus:border-gray-400"
            }`}
          />
          {naverUrlInvalid && <p className="mt-1 text-xs text-red-500">네이버 지도 링크만 붙여 넣을 수 있어요.</p>}
          <label className="mt-3 block text-xs font-medium text-gray-600" htmlFor="naver-query">
            검색어
          </label>
          <input
            id="naver-query"
            value={naverQuery}
            onChange={(e) => setNaverQuery(e.target.value)}
            maxLength={NAVER_QUERY_MAX}
            placeholder="예: 애슐리퀸즈 동아쇼핑점"
            className="mt-1 h-11 w-full rounded-xl border border-gray-200 px-3 text-[15px] outline-none focus:border-gray-400"
          />
          <div className="mt-3 flex gap-2">
            {info?.naverVerified && (
              <button
                type="button"
                disabled={saving}
                onClick={() => save({ provider: "naver", action: "clear" }, "네이버 지도 연결을 기본값으로 되돌렸어요.")}
                className="h-11 shrink-0 rounded-xl border border-gray-200 px-4 text-sm font-medium text-gray-600 active:bg-gray-50 disabled:opacity-50"
              >
                되돌리기
              </button>
            )}
            <button
              type="button"
              disabled={saving || naverUrlInvalid || (!naverUrl.trim() && !naverQuery.trim())}
              onClick={() =>
                save(
                  { provider: "naver", action: "set", naverUrl: naverUrl.trim() || null, naverQuery: naverQuery.trim() || null },
                  "네이버 지도 연결을 저장했어요.",
                )
              }
              className="h-11 flex-1 rounded-xl bg-gray-900 text-sm font-semibold text-white active:bg-gray-700 disabled:opacity-40"
            >
              네이버 지도 연결 저장
            </button>
          </div>
        </section>

        {error && <p className="mt-4 text-sm text-red-500">{error}</p>}

        <button
          type="button"
          onClick={onClose}
          className="mt-5 h-12 w-full rounded-xl bg-gray-100 text-[15px] font-semibold text-gray-700 active:bg-gray-200"
        >
          닫기
        </button>
      </div>
    </div>
  );
}
