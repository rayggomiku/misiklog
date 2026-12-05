/**
 * 9-2단계 미식 정복 지도용 행정구역 경계 데이터 생성 스크립트 (개발 중 한 번만 실행).
 *
 * 원본: 통계청(KOSTAT) 2018 행정구역 경계 — southkorea/southkorea-maps 저장소의
 *   kostat/2018/json/skorea-provinces-2018-geo.json      (시/도 17개)
 *   kostat/2018/json/skorea-municipalities-2018-geo.json (시/군/구 250개)
 * 두 파일을 받아 둔 폴더를 인자로 주면, 좌표를 평면으로 투영 → 선 단순화 → 정수 SVG path 로 바꿔
 * public/geo/korea-sido.json, public/geo/korea-sigungu.json 을 만든다. 앱은 이 정적 파일만 읽는다.
 *
 *   node scripts/build-geo.mjs <원본 폴더>
 *
 * 2018 이후 변경 반영: 군위군(경북 → 대구, 2023.7) 은 대구 상세 지도에 들어가도록 sido 를 22 로 바꾼다.
 */
import fs from "node:fs";
import path from "node:path";

const srcDir = process.argv[2];
if (!srcDir) {
  console.error("사용법: node scripts/build-geo.mjs <원본 GeoJSON 폴더>");
  process.exit(1);
}
const outDir = path.join(process.cwd(), "public", "geo");
fs.mkdirSync(outDir, { recursive: true });

const read = (f) => JSON.parse(fs.readFileSync(path.join(srcDir, f), "utf8"));
const provinces = read("skorea-provinces-2018-geo.json");
const municipalities = read("skorea-municipalities-2018-geo.json");

// ── 투영: 위도 36° 기준 등장방형(가로를 cos 로 줄여 모양 보정). 전국 가로 ≈ WIDTH 단위 ──
const WIDTH = 10000;
const COS = Math.cos((36 * Math.PI) / 180);
let lonMin = Infinity, lonMax = -Infinity, latMin = Infinity, latMax = -Infinity;
for (const f of provinces.features)
  for (const ring of rings(f.geometry))
    for (const [lon, lat] of ring) {
      lonMin = Math.min(lonMin, lon); lonMax = Math.max(lonMax, lon);
      latMin = Math.min(latMin, lat); latMax = Math.max(latMax, lat);
    }
const K = WIDTH / ((lonMax - lonMin) * COS);
const project = ([lon, lat]) => [(lon - lonMin) * COS * K, (latMax - lat) * K];
const HEIGHT = Math.ceil((latMax - latMin) * K);

function rings(geometry) {
  if (geometry.type === "Polygon") return geometry.coordinates;
  if (geometry.type === "MultiPolygon") return geometry.coordinates.flat();
  return [];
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

const SHORT = {
  11: "서울", 21: "부산", 22: "대구", 23: "인천", 24: "광주", 25: "대전", 26: "울산", 29: "세종",
  31: "경기", 32: "강원", 33: "충북", 34: "충남", 35: "전북", 36: "전남", 37: "경북", 38: "경남", 39: "제주",
};

const sido = {
  width: WIDTH,
  height: HEIGHT,
  projection: { lonMin, latMax, cos: COS, k: K },
  regions: provinces.features.map((f) => ({
    code: String(f.properties.code),
    name: f.properties.name,
    short: SHORT[f.properties.code],
    ...toPath(f.geometry, 12, 400),
  })),
};

const sigungu = {
  regions: municipalities.features.map((f) => {
    const code = String(f.properties.code);
    let sidoCode = code.slice(0, 2);
    if (sidoCode === "37" && f.properties.name === "군위군") sidoCode = "22"; // 2023.7 대구 편입
    return { code, sido: sidoCode, name: f.properties.name, ...toPath(f.geometry, 3, 40) };
  }),
};

const write = (name, data) => {
  const file = path.join(outDir, name);
  fs.writeFileSync(file, JSON.stringify(data));
  console.log(`${name}: ${data.regions.length}개 지역, ${(fs.statSync(file).size / 1024).toFixed(0)}KB`);
};
write("korea-sido.json", sido);
write("korea-sigungu.json", sigungu);
