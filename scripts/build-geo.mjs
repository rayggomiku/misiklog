/**
 * 미식 정복 지도용 행정구역 경계 데이터 생성 스크립트 (개발 중 행정구역이 바뀔 때만 실행).
 *
 * 원본: vuski/admdongkor 저장소의 최신 행정동 경계 GeoJSON (예: ver20261001/HangJeongDong_ver20261001.geojson).
 *   행정동마다 sido(시·도 코드) · sidonm · sgg(시·군·구 코드) · sggnm 이 들어 있고, 행정구역 개편이 이미 반영돼 있다.
 *   (2026.12 기준: 16개 시·도 — 전남광주통합특별시 출범, 인천 제물포구·영종구·서해구·검단구,
 *    화성시 만세·효행·병점·동탄구, 부천시 원미·소사·오정구, 대구 군위군, 강원·전북특별자치도)
 * 행정동을 시·군·구 / 시·도 단위로 합치고(겹치는 경계선 제거) → 평면 투영 → 선 단순화 → 정수 SVG path 로 바꿔
 * public/geo/korea-sido.json, public/geo/korea-sigungu.json 을 만든다. 앱은 이 정적 파일만 읽는다.
 *
 *   node scripts/build-geo.mjs <행정동 GeoJSON 파일>
 *
 * 독도: 실제 크기로는 지도에서 보이지 않아 화면에서 따로 그린다 — 동도·서도 위치(투영 좌표)와
 * 소속 시·군·구(경상북도 울릉군) 코드를 korea-sido.json 의 dokdo 에 넣어 둔다.
 */
import fs from "node:fs";
import path from "node:path";

const srcFile = process.argv[2];
if (!srcFile) {
  console.error("사용법: node scripts/build-geo.mjs <행정동 GeoJSON 파일>");
  process.exit(1);
}
const outDir = path.join(process.cwd(), "public", "geo");
fs.mkdirSync(outDir, { recursive: true });

const dongs = JSON.parse(fs.readFileSync(srcFile, "utf8")).features;

function rings(geometry) {
  if (geometry.type === "Polygon") return geometry.coordinates;
  if (geometry.type === "MultiPolygon") return geometry.coordinates.flat();
  return [];
}

// ── 투영: 위도 36° 기준 등장방형(가로를 cos 로 줄여 모양 보정). 전국 가로 ≈ WIDTH 단위 ──
const WIDTH = 10000;
const COS = Math.cos((36 * Math.PI) / 180);
let lonMin = Infinity, lonMax = -Infinity, latMin = Infinity, latMax = -Infinity;
for (const f of dongs)
  for (const ring of rings(f.geometry))
    for (const [lon, lat] of ring) {
      lonMin = Math.min(lonMin, lon); lonMax = Math.max(lonMax, lon);
      latMin = Math.min(latMin, lat); latMax = Math.max(latMax, lat);
    }
const K = WIDTH / ((lonMax - lonMin) * COS);
const project = ([lon, lat]) => [(lon - lonMin) * COS * K, (latMax - lat) * K];
const HEIGHT = Math.ceil((latMax - latMin) * K);

// ── 합치기(dissolve): 이웃 행정동이 함께 쓰는 경계선(두 번 나오는 변)을 지우고 남은 변을 고리로 잇는다 ──
const keyOf = (p) => `${p[0].toFixed(7)},${p[1].toFixed(7)}`;
function dissolve(features) {
  const edges = new Map(); // 방향 없는 변 키 → { a, b, count }
  for (const f of features)
    for (const ring of rings(f.geometry))
      for (let i = 0; i + 1 < ring.length; i++) {
        const a = keyOf(ring[i]), b = keyOf(ring[i + 1]);
        if (a === b) continue;
        const k = a < b ? `${a}|${b}` : `${b}|${a}`;
        const e = edges.get(k);
        if (e) e.count++;
        else edges.set(k, { a, b, pa: ring[i], pb: ring[i + 1], count: 1 });
      }
  // 한 번만 나온 변 = 바깥 경계. 꼭짓점 → 나가는 변 목록
  const out = new Map();
  for (const e of edges.values()) {
    if (e.count % 2 === 0) continue;
    for (const [from, to, pf, pt] of [[e.a, e.b, e.pa, e.pb], [e.b, e.a, e.pb, e.pa]]) {
      if (!out.has(from)) out.set(from, []);
      out.get(from).push({ e, to, pf, pt });
    }
  }
  const used = new Set();
  const result = [];
  for (const e of edges.values()) {
    if (e.count % 2 === 0 || used.has(e)) continue;
    used.add(e);
    const ring = [e.pa, e.pb];
    const start = e.a;
    let cur = e.b;
    while (cur !== start) {
      const next = (out.get(cur) ?? []).find((n) => !used.has(n.e));
      if (!next) break;
      used.add(next.e);
      ring.push(next.pt);
      cur = next.to;
    }
    if (ring.length >= 4) result.push(ring);
  }
  return { type: "Polygon", coordinates: result };
}

// ── 선 단순화 (Douglas–Peucker) ──
function simplify(points, tol) {
  if (points.length < 4) return points;
  const keep = new Uint8Array(points.length);
  keep[0] = keep[points.length - 1] = 1;
  const stack = [[0, points.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop();
    const [ax, ay] = points[a], [bx, by] = points[b];
    const dx = bx - ax, dy = by - ay, len = Math.hypot(dx, dy) || 1;
    let maxD = 0, idx = -1;
    for (let i = a + 1; i < b; i++) {
      const d = Math.abs(dy * points[i][0] - dx * points[i][1] + bx * ay - by * ax) / len;
      if (d > maxD) { maxD = d; idx = i; }
    }
    if (maxD > tol && idx > 0) { keep[idx] = 1; stack.push([a, idx], [idx, b]); }
  }
  return points.filter((_, i) => keep[i]);
}

const area = (pts) => {
  let s = 0;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) s += (pts[j][0] + pts[i][0]) * (pts[j][1] - pts[i][1]);
  return Math.abs(s / 2);
};

/** 한 지역 → { d(SVG path), bbox } . 너무 작은 섬은 빼되 가장 큰 고리는 항상 남긴다 */
function toPath(geometry, tol, minArea) {
  const projected = rings(geometry).map((r) => r.map(project));
  const biggest = Math.max(...projected.map(area));
  let d = "";
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const ring of projected) {
    const a = area(ring);
    if (a < minArea && a < biggest) continue;
    // 닫힌 고리는 시작=끝이라 그대로 단순화하면 다 지워지므로 반으로 나눠 처리한다
    const mid = Math.floor(ring.length / 2);
    const simplified = [...simplify(ring.slice(0, mid + 1), tol).slice(0, -1), ...simplify(ring.slice(mid), tol)];
    const pts = simplified.map(([x, y]) => [Math.round(x), Math.round(y)]);
    const dedup = pts.filter((p, i) => i === 0 || p[0] !== pts[i - 1][0] || p[1] !== pts[i - 1][1]);
    if (dedup.length < 3) continue;
    d += "M" + dedup.map((p) => p.join(" ")).join(" ") + "Z";
    for (const [x, y] of dedup) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
  }
  return { d, bbox: [x0, y0, x1, y1] };
}

/** 시·도 코드(행정안전부 기준) → 짧은 이름 */
const SHORT = {
  11: "서울", 26: "부산", 27: "대구", 28: "인천", 12: "전남광주", 30: "대전", 31: "울산", 36: "세종",
  41: "경기", 51: "강원", 43: "충북", 44: "충남", 52: "전북", 47: "경북", 48: "경남", 50: "제주",
};

const group = (keyFn) => {
  const m = new Map();
  for (const f of dongs) {
    const k = keyFn(f.properties);
    if (!m.has(k)) m.set(k, []);
    m.get(k).push(f);
  }
  return m;
};

const sidoGroups = group((p) => p.sido);
const sggGroups = group((p) => p.sgg);

const unknownSido = [...sidoGroups.keys()].filter((c) => !SHORT[c]);
if (unknownSido.length) {
  console.error("SHORT 에 없는 시·도 코드:", unknownSido);
  process.exit(1);
}

const sigunguRegions = [...sggGroups.entries()].map(([code, fs_]) => ({
  code,
  sido: fs_[0].properties.sido,
  name: fs_[0].properties.sggnm,
  ...toPath(dissolve(fs_), 3, 40),
}));

const ulleung = sigunguRegions.find((r) => r.sido === "47" && r.name === "울릉군");
const round = ([x, y]) => [Math.round(x), Math.round(y)];

const sido = {
  width: WIDTH,
  height: HEIGHT,
  projection: { lonMin, latMax, cos: COS, k: K },
  regions: [...sidoGroups.entries()].map(([code, fs_]) => ({
    code,
    name: fs_[0].properties.sidonm,
    short: SHORT[code],
    ...toPath(dissolve(fs_), 12, 400),
  })),
  // 독도 (경상북도 울릉군 울릉읍 독도리): 동도 · 서도 중심 좌표
  dokdo: {
    sido: "47",
    sigungu: ulleung?.code ?? null,
    east: round(project([131.8697, 37.241])),
    west: round(project([131.8648, 37.2423])),
  },
};

const write = (name, data) => {
  const file = path.join(outDir, name);
  fs.writeFileSync(file, JSON.stringify(data));
  console.log(`${name}: ${data.regions.length}개 지역, ${(fs.statSync(file).size / 1024).toFixed(0)}KB`);
};
write("korea-sido.json", sido);
write("korea-sigungu.json", { regions: sigunguRegions });
