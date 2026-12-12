import { createClient } from "@/lib/supabase/client";
import { distanceMeters } from "@/lib/places";
import { loadKakaoMaps } from "@/lib/kakao";

/**
 * '우리 동네' 설정 (홈 지역 탭 [우리 동네] · /explore 동네 리스트).
 *  - 읍·면·동 데이터: public/geo/korea-dong.json (scripts/build-dongs.mjs — 행정동 중심 좌표 + 법정동 이름 묶음)
 *  - 저장: 이 기기 localStorage 항상 + 로그인하면 users.town_* 칸 (supabase/my_town.sql)
 *  - 매장 조회는 동 이름이 아니라 중심 좌표 + 범위 반경(km) → 행정동·법정동 이름 차이로 빠지는 매장이 없다
 */

export type TownStep = 1 | 2 | 3 | 4;
export type MyTown = { sido: string; sigungu: string; dong: string; lat: number; lng: number; step: TownStep };

/** 당근식 4단계 범위 */
export const TOWN_STEPS: { step: TownStep; km: number; label: string }[] = [
  { step: 1, km: 1, label: "내 동네만" },
  { step: 2, km: 2.5, label: "가까운 동네" },
  { step: 3, km: 5, label: "주변 동네까지" },
  { step: 4, km: 9, label: "넓은 동네" },
];
export const DEFAULT_TOWN_STEP: TownStep = 2;
export const stepInfo = (step: TownStep) => TOWN_STEPS[step - 1];

/** 시·도 짧은 이름 (검색 결과 · 동네 전체 이름 표시용) */
const SIDO_SHORT: Record<string, string> = {
  서울특별시: "서울",
  부산광역시: "부산",
  대구광역시: "대구",
  인천광역시: "인천",
  광주광역시: "광주",
  전남광주통합특별시: "전남광주",
  대전광역시: "대전",
  울산광역시: "울산",
  세종특별자치시: "세종",
  경기도: "경기",
  강원특별자치도: "강원",
  충청북도: "충북",
  충청남도: "충남",
  전북특별자치도: "전북",
  전라남도: "전남",
  경상북도: "경북",
  경상남도: "경남",
  제주특별자치도: "제주",
};
export const sidoShort = (sido: string) => SIDO_SHORT[sido] ?? sido;

/** "대구 수성구 고산1동" (세종처럼 시·군·구가 시·도와 같으면 한 번만) */
export function townFullName(t: Pick<MyTown, "sido" | "sigungu" | "dong">) {
  const short = sidoShort(t.sido);
  const parts = t.sigungu && t.sigungu !== t.sido && t.sigungu !== short ? [short, t.sigungu, t.dong] : [short, t.dong];
  return parts.join(" ");
}
/** "고산1동 · 가까운 동네" */
export const townSummary = (t: MyTown) => `${t.dong} · ${stepInfo(t.step).label}`;

// ── 읍·면·동 데이터 ─────────────────────────────────────────────

/** group: '성수1가1동 · 성수2가1동…' 을 묶은 법정동 이름 줄 ('성수동') */
export type DongEntry = { sido: string; sigungu: string; dong: string; lat: number; lng: number; group: boolean };
type DongFile = { version: string | null; sido: string[]; rows: [number, string, string, number, number, 1?][] };

let dongsPromise: Promise<DongEntry[]> | null = null;

/** 전국 읍·면·동 목록 (처음 한 번만 받아 온다, 약 50KB) */
export function loadDongs(): Promise<DongEntry[]> {
  if (!dongsPromise) {
    dongsPromise = fetch("/geo/korea-dong.json")
      .then((res) => {
        if (!res.ok) throw new Error(`동네 데이터를 불러오지 못했어요 (${res.status})`);
        return res.json() as Promise<DongFile>;
      })
      .then((file) =>
        file.rows.map(([si, sigungu, dong, lat, lng, g]) => ({
          sido: file.sido[si],
          sigungu,
          dong,
          lat,
          lng,
          group: g === 1,
        })),
      )
      .catch((e) => {
        dongsPromise = null; // 다음에 다시 시도
        throw e;
      });
  }
  return dongsPromise;
}

/** '성수1가1동' → '성수동', '고산2동' → '고산동' (scripts/build-dongs.mjs 와 같은 규칙) */
const stemOf = (name: string) => {
  const m = /^([^\d·.,]+?)[\d·.,]+(?:가[\d·.,]*)?동$/.exec(name);
  return m ? `${m[1]}동` : null;
};

/** 동 이름 검색. 띄어쓴 단어가 모두 들어 있는 동 (예: "수성 고산", "성수동", "고산1동") */
export function searchDongs(entries: DongEntry[], query: string, limit = 30): DongEntry[] {
  const tokens = query.trim().split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return [];
  const last = tokens[tokens.length - 1];
  const scored: { e: DongEntry; score: number }[] = [];
  for (const e of entries) {
    const hay = `${e.sido} ${sidoShort(e.sido)} ${e.sigungu} ${e.dong}`;
    if (!tokens.every((t) => hay.includes(t))) continue;
    // 동 이름이 똑같음 > 동 이름이 그 글자로 시작 > 그 밖 (시·군·구 이름만 맞은 경우 등)
    const score = e.dong === last ? 0 : e.dong.startsWith(last) ? 1 : e.dong.includes(last) ? 2 : 3;
    scored.push({ e, score });
  }
  return scored.sort((a, b) => a.score - b.score).slice(0, limit).map((s) => s.e);
}

/** 범위 그림 · 근처 동 목록용: 중심에서 maxKm 안의 행정동 (묶음 줄 · 자기 자신 · 묶음의 구성 동 제외), 가까운 순 */
export function dongsAround(entries: DongEntry[], town: MyTown, maxKm: number) {
  const out: (DongEntry & { km: number })[] = [];
  for (const e of entries) {
    if (e.group) continue;
    if (e.sido === town.sido && e.sigungu === town.sigungu && (e.dong === town.dong || stemOf(e.dong) === town.dong)) continue;
    const km = distanceMeters(town, e) / 1000;
    if (km <= maxKm) out.push({ ...e, km });
  }
  return out.sort((a, b) => a.km - b.km);
}

/** 이 좌표가 속한 행정동: 카카오 지오코더(행정동 이름) → 같은 이름 중 가장 가까운 동, 안 되면 중심이 가장 가까운 동 */
export async function dongAtCoord(entries: DongEntry[], lat: number, lng: number): Promise<DongEntry | null> {
  const plain = entries.filter((e) => !e.group);
  const byDistance = (list: DongEntry[]) =>
    list.reduce<DongEntry | null>(
      (best, e) => (!best || distanceMeters({ lat, lng }, e) < distanceMeters({ lat, lng }, best) ? e : best),
      null,
    );
  const kakaoName = await kakaoDongName(lat, lng);
  if (kakaoName) {
    const same = plain.filter((e) => e.dong === kakaoName);
    const hit = byDistance(same);
    if (hit && distanceMeters({ lat, lng }, hit) < 15_000) return hit;
  }
  return byDistance(plain);
}

/** 카카오 지오코더로 좌표의 행정동 이름 (실패·키 없음이면 null, 3초 제한) */
async function kakaoDongName(lat: number, lng: number): Promise<string | null> {
  try {
    const maps = await loadKakaoMaps();
    const services = maps.services;
    if (!services?.Geocoder) return null;
    return await new Promise<string | null>((resolve) => {
      const timer = setTimeout(() => resolve(null), 3000);
      new services.Geocoder().coord2RegionCode(lng, lat, (data, status) => {
        clearTimeout(timer);
        if (status !== services.Status.OK) return resolve(null);
        resolve(data.find((d) => d.region_type === "H")?.region_3depth_name?.trim() || null);
      });
    });
  } catch {
    return null;
  }
}

export const entryToTown = (e: DongEntry, step: TownStep): MyTown => ({
  sido: e.sido,
  sigungu: e.sigungu,
  dong: e.dong,
  lat: e.lat,
  lng: e.lng,
  step,
});

// ── 저장 (localStorage + users.town_*) ───────────────────────────

const STORAGE_KEY = "spoonmark:my-town";
/** 같은 탭의 다른 화면에 바뀐 동네를 알린다 */
export const TOWN_CHANGE_EVENT = "spoonmark:town-change";

function isTown(v: unknown): v is MyTown {
  const t = v as MyTown;
  return (
    !!t &&
    typeof t.sido === "string" &&
    typeof t.sigungu === "string" &&
    typeof t.dong === "string" &&
    t.dong.length > 0 &&
    Number.isFinite(t.lat) &&
    Number.isFinite(t.lng) &&
    [1, 2, 3, 4].includes(t.step)
  );
}

export function readLocalTown(): MyTown | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : null;
    return isTown(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function writeLocalTown(town: MyTown) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(town));
  } catch {
    // 저장 불가(사생활 보호 모드 등) → 이번 화면에서만 사용
  }
  window.dispatchEvent(new CustomEvent(TOWN_CHANGE_EVENT, { detail: town }));
}

const TOWN_COLUMNS = "town_sido, town_sigungu, town_dong, town_lat, town_lng, town_step";
type TownRow = {
  town_sido: string | null;
  town_sigungu: string | null;
  town_dong: string | null;
  town_lat: number | null;
  town_lng: number | null;
  town_step: number | null;
};
const toRow = (t: MyTown): TownRow => ({
  town_sido: t.sido,
  town_sigungu: t.sigungu,
  town_dong: t.dong,
  town_lat: t.lat,
  town_lng: t.lng,
  town_step: t.step,
});

async function currentUserId() {
  const { data } = await createClient().auth.getSession();
  return data.session?.user.id ?? null;
}

/** 동네 저장: 이 기기 + (로그인했으면) 계정. DB 칸이 아직 없거나 실패해도 기기 저장은 유지 */
export async function saveMyTown(town: MyTown) {
  writeLocalTown(town);
  try {
    const userId = await currentUserId();
    if (!userId) return;
    const { error } = await createClient().from("users").update(toRow(town)).eq("id", userId);
    if (error) console.warn("[myTown] 계정에 동네 저장 실패 (supabase/my_town.sql 실행 여부 확인)", error.message);
  } catch (e) {
    console.warn("[myTown] 계정에 동네 저장 실패", e);
  }
}

/**
 * 접속 시 동네 맞추기: 로그인했으면 계정 값이 우선(기기에 덮어씀),
 * 계정에 없고 기기에만 있으면 계정으로 올린다. 비로그인 · DB 칸 없음이면 기기 값 그대로.
 */
export async function syncMyTown(): Promise<MyTown | null> {
  const local = readLocalTown();
  try {
    const userId = await currentUserId();
    if (!userId) return local;
    const supabase = createClient();
    const { data, error } = await supabase.from("users").select(TOWN_COLUMNS).eq("id", userId).maybeSingle<TownRow>();
    if (error || !data) return local;
    const remote = data.town_dong
      ? {
          sido: data.town_sido ?? "",
          sigungu: data.town_sigungu ?? "",
          dong: data.town_dong,
          lat: Number(data.town_lat),
          lng: Number(data.town_lng),
          step: Number(data.town_step) as TownStep,
        }
      : null;
    if (isTown(remote)) {
      if (JSON.stringify(remote) !== JSON.stringify(local)) writeLocalTown(remote);
      return remote;
    }
    if (local) await supabase.from("users").update(toRow(local)).eq("id", userId);
    return local;
  } catch {
    return local;
  }
}

// ── /explore 주소 ────────────────────────────────────────────

/** /explore 주소에 붙이는 동네 값 (동 이름 · 중심 좌표 · 범위 단계) */
export function townParams(t: MyTown): Record<string, string> {
  return {
    town: t.dong,
    sido: t.sido,
    sgg: t.sigungu,
    lat: t.lat.toFixed(5),
    lng: t.lng.toFixed(5),
    step: String(t.step),
  };
}

/** /explore 주소에서 동네 값 읽기 (없거나 잘못되면 null) */
export function townFromParams(get: (key: string) => string | null): MyTown | null {
  if (!get("lat") || !get("lng")) return null;
  const t = {
    sido: get("sido") ?? "",
    sigungu: get("sgg") ?? "",
    dong: get("town") ?? "",
    lat: Number(get("lat")),
    lng: Number(get("lng")),
    step: Number(get("step")) as TownStep,
  };
  return isTown(t) ? t : null;
}
