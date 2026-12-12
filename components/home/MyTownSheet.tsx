"use client";

import { useEffect, useMemo, useState } from "react";
import { ChevronLeft, LocateFixed, MapPin, Search, X } from "lucide-react";
import {
  DEFAULT_TOWN_STEP,
  TOWN_STEPS,
  dongAtCoord,
  dongsAround,
  entryToTown,
  loadDongs,
  saveMyTown,
  searchDongs,
  stepInfo,
  townFullName,
  type DongEntry,
  type MyTown,
  type TownStep,
} from "@/lib/myTown";

/** 범위 그림에 담는 거리 (가장 넓은 9km + 여유) */
const VIEW_KM = 10.5;
const VIEW_R = 92;
/** 근처 동 이름 칩 최대 개수 */
const MAX_CHIPS = 12;

type GeoState = "idle" | "locating" | "denied" | "error";

/**
 * '우리 동네' 설정 시트 (당근식).
 *  ① 동 고르기: 읍·면·동 이름 검색 또는 [현재 위치로 찾기] (GPS + 카카오 지오코더)
 *  ② 범위 고르기: 4단계 슬라이더 — 움직일 때마다 범위 안 근처 동 이름 · 그림이 바로 바뀐다
 * [이 동네로 설정] 을 누르면 이 기기 + (로그인했으면) 계정에 저장하고 onSaved 로 알린다.
 */
export default function MyTownSheet({
  initial,
  onClose,
  onSaved,
}: {
  initial: MyTown | null;
  onClose: () => void;
  onSaved: (town: MyTown) => void;
}) {
  const [entries, setEntries] = useState<DongEntry[] | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [town, setTown] = useState<MyTown | null>(initial);
  const [picking, setPicking] = useState(initial === null);
  const [query, setQuery] = useState("");
  const [geo, setGeo] = useState<GeoState>("idle");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let cancelled = false;
    loadDongs()
      .then((list) => !cancelled && setEntries(list))
      .catch((e) => {
        console.error("[MyTownSheet] 동네 데이터 불러오기 실패", e);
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

  const results = useMemo(() => (entries ? searchDongs(entries, query) : []), [entries, query]);

  function choose(e: DongEntry) {
    setTown(entryToTown(e, town?.step ?? DEFAULT_TOWN_STEP));
    setPicking(false);
    setQuery("");
  }

  function findByLocation() {
    if (!("geolocation" in navigator)) return setGeo("error");
    setGeo("locating");
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        try {
          const list = entries ?? (await loadDongs());
          const hit = await dongAtCoord(list, pos.coords.latitude, pos.coords.longitude);
          if (!hit) return setGeo("error");
          setGeo("idle");
          choose(hit);
        } catch {
          setGeo("error");
        }
      },
      (err) => setGeo(err.code === err.PERMISSION_DENIED ? "denied" : "error"),
      { enableHighAccuracy: false, timeout: 10_000, maximumAge: 60_000 },
    );
  }

  async function save() {
    if (!town || saving) return;
    setSaving(true);
    await saveMyTown(town);
    setSaving(false);
    onSaved(town);
  }

  return (
    <div
      className="fixed inset-0 z-[70] mx-auto flex max-w-[430px] items-end bg-black/40"
      role="dialog"
      aria-modal
      aria-label="우리 동네 설정"
      onClick={onClose}
    >
      <div
        className="flex max-h-[88dvh] w-full flex-col rounded-t-3xl bg-white pb-[env(safe-area-inset-bottom)]"
        onClick={(e) => e.stopPropagation()}
      >
        <header className="flex h-14 shrink-0 items-center gap-1 px-2">
          {picking && town ? (
            <button
              type="button"
              onClick={() => setPicking(false)}
              aria-label="범위 설정으로 돌아가기"
              className="flex h-11 w-11 items-center justify-center rounded-full text-gray-700 active:bg-gray-100"
            >
              <ChevronLeft size={22} />
            </button>
          ) : (
            <span className="w-3" />
          )}
          <h2 className="flex-1 text-[17px] font-bold">{picking ? "우리 동네 찾기" : "우리 동네 범위"}</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="닫기"
            className="flex h-11 w-11 items-center justify-center rounded-full text-gray-500 active:bg-gray-100"
          >
            <X size={22} />
          </button>
        </header>

        {picking ? (
          <div className="flex min-h-0 flex-1 flex-col px-5 pb-5">
            <label className="flex h-12 shrink-0 items-center gap-2 rounded-xl bg-gray-100 px-3.5">
              <Search size={18} className="shrink-0 text-gray-400" />
              <input
                autoFocus
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="동 · 읍 · 면 이름 (예: 고산1동, 성수동)"
                className="min-w-0 flex-1 bg-transparent text-[15px] outline-none placeholder:text-gray-400"
                enterKeyHint="search"
              />
              {query && (
                <button type="button" onClick={() => setQuery("")} aria-label="지우기" className="text-gray-400">
                  <X size={16} />
                </button>
              )}
            </label>
            <button
              type="button"
              onClick={findByLocation}
              disabled={geo === "locating"}
              className="mt-2.5 flex h-11 shrink-0 items-center justify-center gap-1.5 rounded-xl bg-orange-500 text-[14px] font-semibold text-white active:bg-orange-600 disabled:opacity-60"
            >
              <LocateFixed size={16} />
              {geo === "locating" ? "현재 위치의 동네를 찾는 중…" : "현재 위치로 찾기"}
            </button>
            {geo === "denied" && (
              <p className="mt-2 text-[12px] leading-relaxed text-gray-500">
                위치 권한이 꺼져 있어요. 동 이름으로 검색해 주세요.
              </p>
            )}
            {geo === "error" && (
              <p className="mt-2 text-[12px] text-gray-500">현재 위치를 찾지 못했어요. 동 이름으로 검색해 주세요.</p>
            )}

            <div className="-mx-5 mt-3 min-h-[200px] flex-1 overflow-y-auto">
              {loadError ? (
                <p className="px-5 py-10 text-center text-sm text-gray-400">동네 목록을 불러오지 못했어요.</p>
              ) : !query.trim() ? (
                <p className="px-5 py-8 text-center text-[13px] leading-relaxed text-gray-400">
                  전국 읍·면·동 이름으로 찾을 수 있어요.
                  <br />
                  예: 대구 수성구 고산1동 · 서울 성동구 성수동
                </p>
              ) : !entries ? (
                <p className="px-5 py-10 text-center text-sm text-gray-400">불러오는 중…</p>
              ) : results.length === 0 ? (
                <p className="px-5 py-10 text-center text-sm text-gray-400">&lsquo;{query.trim()}&rsquo; 동네를 찾지 못했어요.</p>
              ) : (
                <ul className="divide-y divide-gray-100">
                  {results.map((e) => (
                    <li key={`${e.sido}|${e.sigungu}|${e.dong}`}>
                      <button
                        type="button"
                        onClick={() => choose(e)}
                        className="flex min-h-[52px] w-full items-center gap-3 px-5 py-2.5 text-left active:bg-gray-50"
                      >
                        <MapPin size={16} className="shrink-0 text-gray-300" />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-[15px] font-semibold text-gray-900">{e.dong}</span>
                          <span className="block truncate text-[12px] text-gray-500">{townFullName(e)}</span>
                        </span>
                        {e.group && (
                          <span className="shrink-0 rounded-full bg-gray-100 px-2 py-0.5 text-[11px] text-gray-500">
                            동 전체
                          </span>
                        )}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        ) : (
          town && (
            <RangeStep
              town={town}
              entries={entries}
              onStep={(step) => setTown({ ...town, step })}
              onChangeTown={() => setPicking(true)}
              onSave={save}
              saving={saving}
            />
          )
        )}
      </div>
    </div>
  );
}

/** ② 범위 고르기: 그림 · 근처 동 이름 · 4단계 슬라이더 */
function RangeStep({
  town,
  entries,
  onStep,
  onChangeTown,
  onSave,
  saving,
}: {
  town: MyTown;
  entries: DongEntry[] | null;
  onStep: (step: TownStep) => void;
  onChangeTown: () => void;
  onSave: () => void;
  saving: boolean;
}) {
  const { km, label } = stepInfo(town.step);
  const around = useMemo(() => (entries ? dongsAround(entries, town, VIEW_KM) : []), [entries, town]);
  const inside = around.filter((d) => d.km <= km);
  const cosLat = Math.cos((town.lat * Math.PI) / 180);
  // 거리는 제곱근 눈금 — 1km 도 잘 보이고 9km 도 그림 안에
  const scale = (d: number) => Math.sqrt(Math.min(d, VIEW_KM) / VIEW_KM) * VIEW_R;

  return (
    <div className="min-h-0 flex-1 overflow-y-auto px-5 pb-5">
      <div className="flex items-center gap-3">
        <div className="min-w-0 flex-1">
          <p className="truncate text-[20px] font-bold text-gray-900">{town.dong}</p>
          <p className="truncate text-[12px] text-gray-500">{townFullName(town)}</p>
        </div>
        <button
          type="button"
          onClick={onChangeTown}
          className="h-9 shrink-0 rounded-full border border-gray-200 px-3.5 text-[13px] font-medium text-gray-700 active:bg-gray-50"
        >
          동네 바꾸기
        </button>
      </div>

      {/* 범위 그림: 가운데 = 우리 동네, 점 = 근처 동 (범위 안은 주황) */}
      <svg viewBox="-100 -100 200 200" className="mx-auto mt-3 block h-[200px] w-[200px]" aria-hidden>
        <circle r={VIEW_R} className="fill-gray-50" />
        <circle
          r={scale(km)}
          className="fill-orange-500/15 stroke-orange-400"
          strokeWidth={1.5}
          style={{ transition: "r 200ms ease-out" }}
        />
        {around.map((d) => {
          const dx = (d.lng - town.lng) * 111 * cosLat;
          const dy = (town.lat - d.lat) * 111;
          const len = Math.hypot(dx, dy) || 1;
          const s = scale(d.km);
          const on = d.km <= km;
          return (
            <circle
              key={`${d.sigungu}|${d.dong}`}
              cx={(dx / len) * s}
              cy={(dy / len) * s}
              r={on ? 2.6 : 1.8}
              className={on ? "fill-orange-500" : "fill-gray-300"}
            />
          );
        })}
        <circle r={5.5} className="fill-white stroke-orange-600" strokeWidth={3} />
      </svg>

      <p className="mt-2 text-center text-[15px] text-gray-800" aria-live="polite">
        {inside.length === 0 ? (
          <>
            <b>{town.dong}</b> 근처만
          </>
        ) : (
          <>
            <b>{town.dong}</b> 및 근처 <b className="text-orange-600">{inside.length}개</b> 동
          </>
        )}
      </p>
      {!entries ? (
        <p className="mt-2 text-center text-[12px] text-gray-400">근처 동네를 찾는 중…</p>
      ) : (
        inside.length > 0 && (
          <ul className="mt-2 flex flex-wrap justify-center gap-1.5">
            {inside.slice(0, MAX_CHIPS).map((d) => (
              <li key={`${d.sigungu}|${d.dong}`} className="rounded-full bg-orange-50 px-2.5 py-1 text-[12px] text-orange-700">
                {d.dong}
              </li>
            ))}
            {inside.length > MAX_CHIPS && (
              <li className="rounded-full bg-gray-100 px-2.5 py-1 text-[12px] text-gray-500">
                외 {inside.length - MAX_CHIPS}개
              </li>
            )}
          </ul>
        )
      )}

      {/* 4단계 슬라이더 */}
      <div className="mt-5">
        <div className="flex items-baseline justify-between">
          <p className="text-[15px] font-bold text-gray-900">{label}</p>
          <p className="text-[12px] tabular-nums text-gray-500">반경 약 {km}km</p>
        </div>
        <input
          type="range"
          min={1}
          max={4}
          step={1}
          value={town.step}
          onChange={(e) => onStep(Number(e.target.value) as TownStep)}
          aria-label="우리 동네 범위"
          aria-valuetext={`${label} (약 ${km}km)`}
          className="mt-2 h-8 w-full cursor-pointer accent-orange-500"
        />
        <div className="mt-0.5 flex justify-between text-[11px]">
          {TOWN_STEPS.map((s) => (
            <button
              key={s.step}
              type="button"
              onClick={() => onStep(s.step)}
              className={`py-1 ${
                s.step === town.step ? "font-bold text-orange-600" : "text-gray-400"
              }`}
            >
              {s.label}
            </button>
          ))}
        </div>
      </div>

      <button
        type="button"
        onClick={onSave}
        disabled={saving}
        className="mt-5 h-12 w-full rounded-xl bg-gray-900 text-[15px] font-bold text-white active:bg-black disabled:opacity-60"
      >
        {saving ? "저장하는 중…" : "이 동네로 설정"}
      </button>
    </div>
  );
}
