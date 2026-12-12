"use client";

import { useEffect, useMemo, useState } from "react";
import { MapPin, Search, X } from "lucide-react";
import { loadDongs, type DongEntry } from "@/lib/myTown";
import {
  AREA_REGIONS,
  otherFullName,
  regionTree,
  searchOtherRegions,
  type OtherRegion,
} from "@/lib/otherRegion";

/**
 * '다른 지역' 선택 시트 — 여행 · 약속 장소를 잠깐 둘러볼 때.
 *  - 검색: 시·도 · 시·군·구 · 인기 상권 이름
 *  - 인기 상권 칩
 *  - 왼쪽 시·도 16개 → 오른쪽 '{시·도} 전체' + 시·군·구
 * 고르면 onSelect 로 알린다 (저장은 부르는 쪽 — 이 탭 세션에만, 우리동네 설정은 건드리지 않음).
 */
export default function OtherRegionSheet({
  current,
  onClose,
  onSelect,
}: {
  current: OtherRegion | null;
  onClose: () => void;
  onSelect: (r: OtherRegion) => void;
}) {
  const [entries, setEntries] = useState<DongEntry[] | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [query, setQuery] = useState("");
  const [sidoPick, setSidoPick] = useState<string | null>(current?.sido || null);

  useEffect(() => {
    let cancelled = false;
    loadDongs()
      .then((list) => !cancelled && setEntries(list))
      .catch((e) => {
        console.error("[OtherRegionSheet] 지역 데이터 불러오기 실패", e);
        if (!cancelled) setLoadError(true);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // 시트가 열린 동안 뒤 화면 스크롤 막기
  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, []);

  const tree = useMemo(() => (entries ? regionTree(entries) : []), [entries]);
  const results = useMemo(() => (tree.length ? searchOtherRegions(tree, query) : []), [tree, query]);
  const sido = tree.find((s) => s.region.sido === sidoPick) ?? tree[0];
  const isCurrent = (r: OtherRegion) =>
    !!current && current.kind === r.kind && current.sido === r.sido && current.sigungu === r.sigungu && current.name === r.name;

  return (
    <div
      className="fixed inset-0 z-[70] mx-auto flex max-w-[430px] items-end bg-black/40"
      role="dialog"
      aria-modal
      aria-label="다른 지역 고르기"
      onClick={onClose}
    >
      <div
        className="flex h-[85dvh] w-full flex-col rounded-t-3xl bg-white pb-[env(safe-area-inset-bottom)]"
        onClick={(e) => e.stopPropagation()}
      >
        <header className="flex h-14 shrink-0 items-center gap-1 pl-5 pr-2">
          <h2 className="flex-1 text-[17px] font-bold">다른 지역 둘러보기</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="닫기"
            className="flex h-11 w-11 items-center justify-center rounded-full text-gray-500 active:bg-gray-100"
          >
            <X size={22} />
          </button>
        </header>

        <div className="shrink-0 px-5">
          <label className="flex h-12 items-center gap-2 rounded-xl bg-gray-100 px-3.5">
            <Search size={18} className="shrink-0 text-gray-400" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="지역 이름 (예: 해운대, 수성구, 제주)"
              className="min-w-0 flex-1 bg-transparent text-[15px] outline-none placeholder:text-gray-400"
              enterKeyHint="search"
            />
            {query && (
              <button type="button" onClick={() => setQuery("")} aria-label="지우기" className="text-gray-400">
                <X size={16} />
              </button>
            )}
          </label>
          <p className="mt-2 text-[12px] text-gray-400">여행 · 약속용으로 잠깐 둘러봐요. 우리동네 설정은 그대로예요.</p>
        </div>

        {loadError ? (
          <p className="px-5 py-10 text-center text-sm text-gray-400">지역 목록을 불러오지 못했어요.</p>
        ) : !entries ? (
          <p className="px-5 py-10 text-center text-sm text-gray-400">불러오는 중…</p>
        ) : query.trim() ? (
          // 빠른 검색 결과
          <div className="mt-2 min-h-0 flex-1 overflow-y-auto">
            {results.length === 0 ? (
              <p className="px-5 py-10 text-center text-sm text-gray-400">&lsquo;{query.trim()}&rsquo; 지역을 찾지 못했어요.</p>
            ) : (
              <ul className="divide-y divide-gray-100">
                {results.map((r) => (
                  <li key={`${r.kind}|${r.sido}|${r.sigungu}|${r.name}`}>
                    <button
                      type="button"
                      onClick={() => onSelect(r)}
                      className="flex min-h-[52px] w-full items-center gap-3 px-5 py-2.5 text-left active:bg-gray-50"
                    >
                      <MapPin size={16} className="shrink-0 text-gray-300" />
                      <span className="min-w-0 flex-1 truncate text-[15px] font-medium text-gray-900">{otherFullName(r)}</span>
                      <span className="shrink-0 rounded-full bg-gray-100 px-2 py-0.5 text-[11px] text-gray-500">
                        {r.kind === "sido" ? "시·도" : r.kind === "sigungu" ? "시·군·구" : "상권"}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        ) : (
          <>
            {/* 인기 상권 */}
            <div className="mt-3 shrink-0">
              <p className="px-5 text-[13px] font-semibold text-gray-700">인기 상권</p>
              <ul className="mt-2 flex gap-1.5 overflow-x-auto px-5 pb-1 [scrollbar-width:none]">
                {AREA_REGIONS.map((a) => (
                  <li key={a.name} className="shrink-0">
                    <button
                      type="button"
                      onClick={() => onSelect(a)}
                      className={`h-8 rounded-full border px-3 text-[13px] ${
                        isCurrent(a)
                          ? "border-orange-500 bg-orange-50 font-semibold text-orange-600"
                          : "border-gray-200 text-gray-700 active:bg-gray-50"
                      }`}
                    >
                      {a.name}
                    </button>
                  </li>
                ))}
              </ul>
            </div>

            {/* 시·도 → 시·군·구 */}
            <div className="mt-3 flex min-h-0 flex-1 border-t border-gray-100">
              <ul className="w-[34%] shrink-0 overflow-y-auto bg-gray-50" aria-label="시·도">
                {tree.map(({ region }) => {
                  const active = region.sido === sido?.region.sido;
                  return (
                    <li key={region.sido}>
                      <button
                        type="button"
                        onClick={() => setSidoPick(region.sido)}
                        aria-pressed={active}
                        className={`flex h-12 w-full items-center px-4 text-left text-[14px] ${
                          active ? "bg-white font-bold text-gray-900" : "text-gray-500"
                        }`}
                      >
                        <span className="truncate">{region.name}</span>
                      </button>
                    </li>
                  );
                })}
              </ul>
              {sido && (
                <ul className="min-w-0 flex-1 overflow-y-auto" aria-label={`${sido.region.name} 시·군·구`}>
                  {[sido.region, ...sido.sigungus].map((r) => (
                    <li key={`${r.kind}|${r.sigungu ?? ""}`}>
                      <button
                        type="button"
                        onClick={() => onSelect(r)}
                        className={`flex h-12 w-full items-center px-4 text-left text-[14px] active:bg-gray-50 ${
                          isCurrent(r) ? "font-bold text-orange-600" : r.kind === "sido" ? "font-semibold text-gray-900" : "text-gray-700"
                        }`}
                      >
                        <span className="truncate">{r.kind === "sido" ? `${r.name} 전체` : r.sigungu}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
