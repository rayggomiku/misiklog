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
  const pad = Math.max(x1 - x0, y1 - y0) * 0.035;
  let w = x1 - x0 + pad * 2;
  let h = y1 - y0 + pad * 2;
  if (w / h > aspect) h = w / aspect;
  else w = h * aspect;
  return [(x0 + x1) / 2 - w / 2, (y0 + y1) / 2 - h / 2, w, h];
}

const ASPECT = 1; // 지도 칸은 정사각형

/** 지역 경계선 — 밝은 대리석 배경에서도 보이는 웜그레이(샌드) 톤 */
const MAP_STROKE = "#CFC7BD";
/** 시·군·구 상세에서 흐리게 깔리는 다른 시·도 */
const DIMMED_FILL = "#e7e5e4";

/** 전국 지도 범위 (독도 · 라벨까지 들어가게 오른쪽을 조금 넓힌다) */
function nationBox(sido: SidoGeo): ViewBox {
  const dokdoX = sido.dokdo ? Math.max(sido.dokdo.east[0], sido.dokdo.west[0]) + 160 : 0;
  return [0, 0, Math.max(sido.width, dokdoX), sido.height];
}

/**
 * 독도 (동도 · 서도). 실제 크기로는 점보다 작아 지금 보이는 지도 폭(viewW)에 맞춰 키워 그린다.
 * 서도(서쪽, 높고 큼) · 동도(동쪽, 낮고 작음) 두 섬 + 작은 '독도' 라벨.
 */
function DokdoMark({
  dokdo,
  viewW,
  fill,
  selected,
  onClick,
  label,
}: {
  dokdo: NonNullable<SidoGeo["dokdo"]>;
  viewW: number;
  fill: string;
  selected: boolean;
  onClick: () => void;
  label: string;
}) {
  const r = viewW * 0.011;
  const cx = (dokdo.east[0] + dokdo.west[0]) / 2;
  const cy = (dokdo.east[1] + dokdo.west[1]) / 2;
  const stroke = selected ? "#1f2937" : MAP_STROKE;
  const strokeWidth = selected ? 2 : 1;
  return (
    <g className="cursor-pointer" onClick={onClick}>
      <title>{label}</title>
      {/* 누르기 쉽게 투명한 넓은 영역 */}
      <circle cx={cx} cy={cy} r={r * 3} fill="transparent" />
      {/* 서도 */}
      <path
        d={`M${cx - r * 2.1} ${cy + r * 0.9} Q${cx - r * 2.3} ${cy - r * 0.6} ${cx - r * 1.2} ${cy - r * 1.3} Q${cx - r * 0.2} ${cy - r * 0.7} ${cx - r * 0.3} ${cy + r * 0.9} Z`}
        fill={fill}
        stroke={stroke}
        strokeWidth={strokeWidth}
        vectorEffect="non-scaling-stroke"
      />
      {/* 동도 */}
      <path
        d={`M${cx + r * 0.4} ${cy + r * 1.0} Q${cx + r * 0.5} ${cy - r * 0.3} ${cx + r * 1.3} ${cy - r * 0.6} Q${cx + r * 2.2} ${cy - r * 0.1} ${cx + r * 2.0} ${cy + r * 1.0} Z`}
        fill={fill}
        stroke={stroke}
        strokeWidth={strokeWidth}
        vectorEffect="non-scaling-stroke"
      />
      <text
        x={cx}
        y={cy + r * 3.4}
        textAnchor="middle"
        fontSize={viewW * 0.026}
        fontWeight={600}
        fill="#57534e"
        stroke="#faf8f5"
        strokeWidth={viewW * 0.006}
        paintOrder="stroke"
        className="pointer-events-none select-none"
      >
        독도
      </text>
    </g>
  );
}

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
        const full = fitBox(nationBox(g.sido), ASPECT);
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

  function openSido(code: string, sub: string | null = null) {
    if (!geo) return;
    const subs = geo.sigungu.regions.filter((r) => r.sido === code);
    let box = subs.reduce<ViewBox>(
      (b, r) => [Math.min(b[0], r.bbox[0]), Math.min(b[1], r.bbox[1]), Math.max(b[2], r.bbox[2]), Math.max(b[3], r.bbox[3])],
      [Infinity, Infinity, -Infinity, -Infinity],
    );
    // 경상북도 상세 지도에는 독도까지 (라벨 자리 포함)
    const dokdo = geo.sido.dokdo;
    if (dokdo && dokdo.sido === code) {
      const w = box[2] - box[0];
      box = [box[0], box[1], Math.max(box[2], dokdo.east[0] + w * 0.04), Math.max(box[3], dokdo.east[1] + w * 0.08)];
    }
    setSelected(code);
    setSelectedSub(sub);
    animateTo(fitBox(box, ASPECT));
  }

  /** 독도를 누르면 소속 시·군·구(울릉군) 정보 — 전국 지도에서는 경상북도로 확대하며 울릉군 선택 */
  function openDokdo() {
    const dokdo = geo?.sido.dokdo;
    if (!dokdo) return;
    if (selected === dokdo.sido) setSelectedSub((cur) => (cur === dokdo.sigungu ? null : dokdo.sigungu));
    else openSido(dokdo.sido, dokdo.sigungu);
  }

  function backToNation() {
    if (!geo) return;
    setSelected(null);
    setSelectedSub(null);
    animateTo(fitBox(nationBox(geo.sido), ASPECT));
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
    // 테두리 없이 화면 좌우 끝까지 (대리석 배경은 마이페이지 홈 탭 컨테이너가 깔고, 이 섹션은 투명)
    <section className="pb-7 pt-8">
      <div className="flex items-end justify-between gap-3 px-6">
        <div className="min-w-0">
          <h2 className="text-[13px] font-medium tracking-wide text-stone-500">
            {selectedSido ? `${selectedSido.name} 정복 지도` : "미식 정복 지도"}
          </h2>
          <p className="mt-1.5 flex items-baseline gap-1.5">
            <span className="text-[34px] font-semibold leading-none tracking-tight tabular-nums text-stone-900">{conquered}</span>
            <span className="text-base font-medium tabular-nums text-stone-400">/ {total}</span>
            <span className="ml-1 text-sm text-stone-500">{selected ? "시·군·구" : "지역"} 정복</span>
          </p>
        </div>
        {selected && (
          <button
            type="button"
            onClick={backToNation}
            className="-mr-2 flex h-10 shrink-0 items-center gap-1 rounded-full px-3 text-[13px] font-medium text-stone-600 active:bg-white/70"
          >
            <ArrowLeft size={15} /> 전국
          </button>
        )}
      </div>

      {/* 지도 — 박스·배경 없이 대리석 위에 바로 */}
      <div className="mt-2 aspect-square w-full">
        {geoError ? (
          <p className="flex h-full items-center justify-center text-sm text-stone-400">지도를 불러오지 못했어요.</p>
        ) : !geo || !view ? (
          <p className="flex h-full items-center justify-center text-sm text-stone-400">지도를 불러오는 중…</p>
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
                  fillRule="evenodd"
                  fill={dimmed ? DIMMED_FILL : conquestFill(count, "sido")}
                  stroke={MAP_STROKE}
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
                  fillRule="evenodd"
                  fill={conquestFill(count, "sigungu")}
                  stroke={r.code === selectedSub ? "#1f2937" : MAP_STROKE}
                  strokeWidth={r.code === selectedSub ? 2 : 1}
                  vectorEffect="non-scaling-stroke"
                  className="cursor-pointer animate-[fade-in_0.3s_ease-out]"
                  onClick={() => setSelectedSub((cur) => (cur === r.code ? null : r.code))}
                >
                  <title>{`${r.name} ${count}곳`}</title>
                </path>
              );
            })}
            {/* 독도: 울릉군 소속 — 전국 지도는 경상북도 색, 경상북도 상세는 울릉군 색과 같이 칠한다 */}
            {geo.sido.dokdo &&
              (() => {
                const dokdo = geo.sido.dokdo;
                const inSido = selected === dokdo.sido;
                const ulleungCount = dokdo.sigungu ? tally.bySigungu.get(dokdo.sigungu) ?? 0 : 0;
                const fill = inSido
                  ? conquestFill(ulleungCount, "sigungu")
                  : selected !== null
                    ? DIMMED_FILL
                    : conquestFill(tally.bySido.get(dokdo.sido) ?? 0, "sido");
                return (
                  <DokdoMark
                    dokdo={dokdo}
                    viewW={view[2]}
                    fill={fill}
                    selected={inSido && selectedSub === dokdo.sigungu}
                    onClick={openDokdo}
                    label={`독도 (경상북도 울릉군) ${ulleungCount}곳`}
                  />
                );
              })()}
          </svg>
        )}
      </div>

      <div className="px-6">
        {/* 범례 — 테두리 없는 작은 색 칩 */}
        <ul
          className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-[11px] tabular-nums text-stone-500"
          aria-label={selected ? "시·군·구 방문 식당 수 범례" : "시·도 방문 식당 수 범례"}
        >
          {legend.map((b) => (
            <li key={b.label} className="flex items-center gap-1">
              <span className="h-2.5 w-2.5 rounded-[3px] ring-1 ring-inset ring-stone-300/80" style={{ background: b.fill }} />
              {b.label}
            </li>
          ))}
          <li className="text-stone-400">(곳)</li>
        </ul>

        {/* 탭한 지역 정보: 방문 식당 수 + 다음 단계 안내 (박스 없이 위아래 얇은 선) */}
        {info ? (
          <div className="mt-5 flex items-center gap-3 border-y border-stone-300/50 py-3.5" aria-live="polite">
            <span
              className="h-9 w-1 shrink-0 rounded-full"
              style={{ background: conquestFill(info.count, info.scale) }}
              aria-hidden
            />
            <div className="min-w-0 flex-1">
              <p className="truncate text-[15px] font-semibold text-stone-900">{info.name}</p>
              <p className="mt-0.5 text-xs text-stone-500">
                {infoLevel}단계 ·{" "}
                {infoRemaining === null ? "완전 정복" : `다음 단계까지 ${infoRemaining}곳`}
              </p>
            </div>
            <p className="shrink-0 text-right">
              <span className="text-2xl font-semibold tabular-nums text-stone-900">{info.count}</span>
              <span className="ml-0.5 text-sm text-stone-500">곳</span>
            </p>
          </div>
        ) : (
          <p className="mt-4 text-center text-xs text-stone-400">지역을 누르면 시·군·구까지 볼 수 있어요</p>
        )}

        {/* 랭킹 */}
        <h3 className="mt-7 text-[13px] font-medium tracking-wide text-stone-500">
          {selected ? "많이 간 시·군·구" : "많이 간 지역"}
        </h3>
        {ranking.length === 0 ? (
          <p className="mt-3 text-sm text-stone-400">
            {selected ? "이 지역에는 아직 기록이 없어요." : "기록을 남기면 지도가 채워져요."}
          </p>
        ) : (
          <ol className="mt-2 divide-y divide-stone-300/40">
            {ranking.slice(0, 5).map(([code, count], i) => (
              <li key={code}>
                <button
                  type="button"
                  disabled={selected !== null}
                  onClick={() => openSido(code)}
                  className="flex h-12 w-full items-center gap-4 text-left active:bg-white/60 disabled:active:bg-transparent"
                >
                  <span
                    className={`w-5 shrink-0 text-sm tabular-nums ${i === 0 ? "font-semibold text-orange-600" : "text-stone-400"}`}
                  >
                    {i + 1}
                  </span>
                  <span className="flex-1 truncate text-[15px] text-stone-800">{nameOf(code)}</span>
                  <span className="shrink-0 text-[15px] font-semibold tabular-nums text-stone-900">
                    {count}
                    <span className="ml-0.5 text-xs font-normal text-stone-500">곳</span>
                  </span>
                </button>
              </li>
            ))}
          </ol>
        )}
        {(selected ? unassignedInSido : tally.unknown) > 0 && (
          <p className="mt-3 text-[11px] text-stone-400">
            주소로 지역을 확인하지 못한 식당 {selected ? unassignedInSido : tally.unknown}곳은 지도에서 빠졌어요.
          </p>
        )}
      </div>
    </section>
  );
}
