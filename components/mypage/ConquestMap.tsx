"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft } from "lucide-react";
import {
  buildSigunguIndex,
  conquestFill,
  conquestLegend,
  conquestLevel,
  rankCounts,
  remainingToNext,
  resolveRegion,
  SIDO_COUNT,
  type ConquestScale,
  type PlaceLocation,
  type SidoGeo,
  type SigunguGeo,
} from "@/lib/regions";

type ViewBox = [number, number, number, number];
type Geo = { sido: SidoGeo; sigungu: SigunguGeo };

/** 경계 데이터는 앱 안의 정적 파일 — 한 번 받으면 다시 받지 않는다 */
let geoPromise: Promise<Geo> | null = null;
function loadGeo() {
  geoPromise ??= Promise.all([
    fetch("/geo/korea-sido.json").then((r) => r.json() as Promise<SidoGeo>),
    fetch("/geo/korea-sigungu.json").then((r) => r.json() as Promise<SigunguGeo>),
  ])
    .then(([sido, sigungu]) => ({ sido, sigungu }))
    .catch((e) => {
      geoPromise = null; // 실패하면 다음에 다시 시도
      throw e;
    });
  return geoPromise;
}

/** bbox 에 여백을 주고 지도 칸 비율(가로:세로)에 맞춘 viewBox */
function fitBox([x0, y0, x1, y1]: ViewBox, aspect: number): ViewBox {
  const pad = Math.max(x1 - x0, y1 - y0) * 0.06;
  let w = x1 - x0 + pad * 2;
  let h = y1 - y0 + pad * 2;
  if (w / h > aspect) h = w / aspect;
  else w = h * aspect;
  return [(x0 + x1) / 2 - w / 2, (y0 + y1) / 2 - h / 2, w, h];
}

const ASPECT = 1; // 지도 칸은 정사각형

/**
 * 미식 정복 지도: 내가 기록한 서로 다른 식당 수를 시/도 → 시/군/구 단위로 색칠한다.
 * 색 단계 기준은 전국(시·도)은 고난도, 시·군·구는 생활권 기준 (lib/regions.ts CONQUEST_THRESHOLDS).
 * 시/도를 누르면 그 지역으로 확대되며 시/군/구 경계로 바뀐다.
 */
export default function ConquestMap({ visits }: { visits: PlaceLocation[] }) {
  const [geo, setGeo] = useState<Geo | null>(null);
  const [geoError, setGeoError] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  const [selectedSub, setSelectedSub] = useState<string | null>(null);
  const [view, setView] = useState<ViewBox | null>(null);
  const animRef = useRef<number | null>(null);
  const viewRef = useRef<ViewBox | null>(null);

  useEffect(() => {
    let cancelled = false;
    loadGeo()
      .then((g) => {
        if (cancelled) return;
        setGeo(g);
        const full = fitBox([0, 0, g.sido.width, g.sido.height], ASPECT);
        viewRef.current = full;
        setView(full);
      })
      .catch((e) => {
        console.error("[ConquestMap] 경계 데이터를 불러오지 못했어요", e);
        if (!cancelled) setGeoError(true);
      });
    return () => {
      cancelled = true;
      if (animRef.current) cancelAnimationFrame(animRef.current);
    };
  }, []);

  /** 방문 → 지역별 건수 */
  const tally = useMemo(() => {
    const bySido = new Map<string, number>();
    const bySigungu = new Map<string, number>();
    let unknown = 0;
    if (!geo) return { bySido, bySigungu, unknown };
    const index = buildSigunguIndex(geo.sigungu);
    for (const v of visits) {
      const region = resolveRegion(v, index, geo.sido, geo.sigungu);
      if (!region) {
        unknown++;
        continue;
      }
      bySido.set(region.sido, (bySido.get(region.sido) ?? 0) + 1);
      if (region.sigungu) bySigungu.set(region.sigungu, (bySigungu.get(region.sigungu) ?? 0) + 1);
    }
    return { bySido, bySigungu, unknown };
  }, [geo, visits]);

  /** viewBox 를 부드럽게 이동 (확대/축소 애니메이션) */
  function animateTo(target: ViewBox) {
    const from = viewRef.current ?? target;
    if (animRef.current) cancelAnimationFrame(animRef.current);
    let start: number | null = null; // 첫 프레임 시각부터 잰다
    const duration = 420;
    const step = (now: number) => {
      start ??= now;
      const t = Math.min(1, (now - start) / duration);
      const e = 1 - Math.pow(1 - t, 3); // ease-out
      const next = from.map((v, i) => v + (target[i] - v) * e) as ViewBox;
      viewRef.current = next;
      setView(next);
      if (t < 1) animRef.current = requestAnimationFrame(step);
    };
    animRef.current = requestAnimationFrame(step);
  }

  const sidoRegions = geo?.sido.regions ?? [];
  const selectedSido = sidoRegions.find((r) => r.code === selected) ?? null;
  const subRegions = useMemo(
    () => (geo && selected ? geo.sigungu.regions.filter((r) => r.sido === selected) : []),
    [geo, selected],
  );

  function openSido(code: string) {
    if (!geo) return;
    const subs = geo.sigungu.regions.filter((r) => r.sido === code);
    const box = subs.reduce<ViewBox>(
      (b, r) => [Math.min(b[0], r.bbox[0]), Math.min(b[1], r.bbox[1]), Math.max(b[2], r.bbox[2]), Math.max(b[3], r.bbox[3])],
      [Infinity, Infinity, -Infinity, -Infinity],
    );
    setSelected(code);
    setSelectedSub(null);
    animateTo(fitBox(box, ASPECT));
  }

  function backToNation() {
    if (!geo) return;
    setSelected(null);
    setSelectedSub(null);
    animateTo(fitBox([0, 0, geo.sido.width, geo.sido.height], ASPECT));
  }

  // 상단 정복 현황 + 하단 랭킹 (전국 / 선택한 시·도)
  const conquered = selected
    ? subRegions.filter((r) => (tally.bySigungu.get(r.code) ?? 0) > 0).length
    : sidoRegions.filter((r) => (tally.bySido.get(r.code) ?? 0) > 0).length;
  const total = selected ? subRegions.length : SIDO_COUNT;
  const ranking = selected
    ? rankCounts(new Map(subRegions.map((r) => [r.code, tally.bySigungu.get(r.code) ?? 0])))
    : rankCounts(tally.bySido);
  const nameOf = (code: string) =>
    selected ? subRegions.find((r) => r.code === code)?.name ?? code : sidoRegions.find((r) => r.code === code)?.short ?? code;
  const scale: ConquestScale = selected ? "sigungu" : "sido";
  const legend = conquestLegend(scale);

  // 탭한 지역 안내: 시·군·구를 누르면 그곳, 아니면 지금 보고 있는 시·도
  const selectedSubRegion = subRegions.find((r) => r.code === selectedSub) ?? null;
  const info = selectedSubRegion
    ? { name: selectedSubRegion.name, count: tally.bySigungu.get(selectedSubRegion.code) ?? 0, scale: "sigungu" as const }
    : selectedSido
      ? { name: selectedSido.name, count: tally.bySido.get(selectedSido.code) ?? 0, scale: "sido" as const }
      : null;
  const infoLevel = info ? conquestLevel(info.count, info.scale) : 0;
  const infoRemaining = info ? remainingToNext(info.count, info.scale) : null;

  const unassignedInSido = selected
    ? (tally.bySido.get(selected) ?? 0) - subRegions.reduce((s, r) => s + (tally.bySigungu.get(r.code) ?? 0), 0)
    : 0;

  return (
    <div className="rounded-2xl border border-gray-200 p-4">
      <div className="flex items-start justify-between gap-2">
        <div>
          <h2 className="text-base font-bold">{selectedSido ? `${selectedSido.name} 정복 지도` : "미식 정복 지도"}</h2>
          <p className="mt-0.5 text-sm text-gray-500">
            <span className="text-lg font-bold text-orange-500">{conquered}</span> / {total}{" "}
            {selected ? "시·군·구" : "지역"} 정복
          </p>
        </div>
        {selected && (
          <button
            type="button"
            onClick={backToNation}
            className="flex h-10 shrink-0 items-center gap-1 rounded-full border border-gray-300 px-3 text-sm font-medium text-gray-700 active:bg-gray-50"
          >
            <ArrowLeft size={16} /> 전국 지도
          </button>
        )}
      </div>

      {/* 범례 */}
      <ul
        className="mt-3 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11px] text-gray-500"
        aria-label={selected ? "시·군·구 방문 식당 수 범례" : "시·도 방문 식당 수 범례"}
      >
        {legend.map((b) => (
          <li key={b.label} className="flex items-center gap-1">
            <span className="h-3 w-3 rounded-sm border border-black/5" style={{ background: b.fill }} />
            {b.label}
          </li>
        ))}
        <li className="text-gray-400">(곳)</li>
      </ul>

      {/* 지도 */}
      <div className="mt-3 aspect-square w-full overflow-hidden rounded-xl bg-sky-50/60">
        {geoError ? (
          <p className="flex h-full items-center justify-center text-sm text-gray-400">지도를 불러오지 못했어요.</p>
        ) : !geo || !view ? (
          <p className="flex h-full items-center justify-center text-sm text-gray-400">지도를 불러오는 중…</p>
        ) : (
          <svg viewBox={view.join(" ")} className="h-full w-full touch-manipulation" role="img" aria-label="방문 지역 지도">
            {/* 전국 시/도 — 드릴다운 중에는 회색 배경으로만 */}
            {sidoRegions.map((r) => {
              const count = tally.bySido.get(r.code) ?? 0;
              const dimmed = selected !== null;
              return (
                <path
                  key={r.code}
                  d={r.d}
                  fill={dimmed ? "#e5e7eb" : conquestFill(count, "sido")}
                  stroke="#fff"
                  strokeWidth={1}
                  vectorEffect="non-scaling-stroke"
                  className={dimmed ? "transition-colors" : "cursor-pointer transition-colors hover:brightness-95"}
                  onClick={() => (dimmed ? r.code !== selected && openSido(r.code) : openSido(r.code))}
                >
                  <title>{`${r.name} ${count}곳`}</title>
                </path>
              );
            })}
            {/* 선택한 시/도의 시/군/구 */}
            {subRegions.map((r) => {
              const count = tally.bySigungu.get(r.code) ?? 0;
              return (
                <path
                  key={r.code}
                  d={r.d}
                  fill={conquestFill(count, "sigungu")}
                  stroke={r.code === selectedSub ? "#1f2937" : "#fff"}
                  strokeWidth={r.code === selectedSub ? 2 : 1}
                  vectorEffect="non-scaling-stroke"
                  className="cursor-pointer animate-[fade-in_0.3s_ease-out]"
                  onClick={() => setSelectedSub((cur) => (cur === r.code ? null : r.code))}
                >
                  <title>{`${r.name} ${count}곳`}</title>
                </path>
              );
            })}
          </svg>
        )}
      </div>

      {/* 탭한 지역 정보: 방문 식당 수 + 다음 단계 안내 */}
      {info && (
        <div className="mt-3 flex items-center gap-3 rounded-xl bg-gray-50 px-3 py-2.5" aria-live="polite">
          <span
            className="h-8 w-8 shrink-0 rounded-lg border border-black/5"
            style={{ background: conquestFill(info.count, info.scale) }}
            aria-hidden
          />
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-semibold text-gray-800">
              {info.name} <span className="font-bold text-orange-500">{info.count}곳</span>
              <span className="ml-1.5 text-xs font-medium text-gray-400">{infoLevel}단계</span>
            </p>
            <p className="mt-0.5 text-xs text-gray-500">
              {infoRemaining === null ? (
                <span className="font-semibold text-orange-600">완전 정복 달성!</span>
              ) : (
                <>
                  다음 단계까지 <span className="font-semibold text-gray-700">{infoRemaining}곳</span> 남음
                </>
              )}
            </p>
          </div>
        </div>
      )}
      <p className="mt-2 text-center text-xs text-gray-400">
        {selected ? "시·군·구를 누르면 정복 단계를 볼 수 있어요" : "지역을 누르면 시·군·구까지 볼 수 있어요"}
      </p>

      {/* 랭킹 */}
      <h3 className="mt-4 text-sm font-semibold text-gray-700">{selected ? "많이 간 시·군·구" : "많이 간 지역"}</h3>
      {ranking.length === 0 ? (
        <p className="mt-2 text-sm text-gray-400">
          {selected ? "이 지역에는 아직 기록이 없어요." : "기록을 남기면 지도가 채워져요."}
        </p>
      ) : (
        <ol className="mt-1 divide-y divide-gray-100">
          {ranking.slice(0, 5).map(([code, count], i) => (
            <li key={code}>
              <button
                type="button"
                disabled={selected !== null}
                onClick={() => openSido(code)}
                className="flex h-11 w-full items-center gap-3 text-left text-sm active:bg-gray-50 disabled:active:bg-transparent"
              >
                <span className={`w-7 shrink-0 font-bold ${i === 0 ? "text-orange-500" : "text-gray-400"}`}>{i + 1}위</span>
                <span className="flex-1 truncate font-medium">{nameOf(code)}</span>
                <span className="shrink-0 rounded-full bg-orange-50 px-2 py-0.5 text-xs font-semibold text-orange-600">
                  {count}곳
                </span>
              </button>
            </li>
          ))}
        </ol>
      )}
      {(selected ? unassignedInSido : tally.unknown) > 0 && (
        <p className="mt-2 text-xs text-gray-400">
          주소로 지역을 확인하지 못한 식당 {selected ? unassignedInSido : tally.unknown}곳은 지도에서 빠졌어요.
        </p>
      )}
    </div>
  );
}
