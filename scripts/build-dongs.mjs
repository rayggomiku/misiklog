/**
 * '우리 동네' 설정용 전국 읍·면·동 중심 좌표 데이터 생성 스크립트 (행정구역이 바뀔 때만 실행).
 *
 * 원본: vuski/admdongkor 저장소의 최신 행정동 경계 GeoJSON (scripts/build-geo.mjs 와 같은 파일).
 *   예: ver20261001/HangJeongDong_ver20261001.geojson
 * 행정동마다 가장 큰 땅덩이(폴리곤)의 무게중심을 '동 중심 좌표'로 쓴다 (섬이 딸린 읍·면도 본섬 기준).
 *
 * 법정동 이름 묶음: '성수1가1동 · 성수2가1동 …', '고산1동 · 고산2동 …' 처럼 번호로 나뉜 행정동은
 *   같은 시·군·구 안에서 '성수동' · '고산동' 이름으로 한 줄 더 만든다 (중심 = 묶인 동 중심의 평균).
 *   → "성수동" 으로 검색해도 찾을 수 있다. 이미 같은 이름의 행정동이 있으면 만들지 않는다.
 *
 * 결과: public/geo/korea-dong.json
 *   { version, sido: [시·도 이름…], rows: [[시·도 번호, 시·군·구, 읍·면·동, lat, lng, 묶음이면 1]…] }
 *
 *   node scripts/build-dongs.mjs <행정동 GeoJSON 파일>
 */
import fs from "node:fs";
import path from "node:path";

const srcFile = process.argv[2];
if (!srcFile) {
  console.error("사용법: node scripts/build-dongs.mjs <행정동 GeoJSON 파일>");
  process.exit(1);
}
const outFile = path.join(process.cwd(), "public", "geo", "korea-dong.json");
const geo = JSON.parse(fs.readFileSync(srcFile, "utf8"));
const features = geo.features;

/** 고리(외곽선) 하나의 넓이 · 무게중심 (경도는 cos 로 줄여 계산) */
function ringCentroid(ring) {
  const cos = Math.cos((ring[0][1] * Math.PI) / 180);
  let a = 0, cx = 0, cy = 0;
  for (let i = 0; i + 1 < ring.length; i++) {
    const x0 = ring[i][0] * cos, y0 = ring[i][1];
    const x1 = ring[i + 1][0] * cos, y1 = ring[i + 1][1];
    const c = x0 * y1 - x1 * y0;
    a += c; cx += (x0 + x1) * c; cy += (y0 + y1) * c;
  }
  if (Math.abs(a) < 1e-14) {
    const n = ring.length;
    return { area: 0, lng: ring.reduce((s, p) => s + p[0], 0) / n, lat: ring.reduce((s, p) => s + p[1], 0) / n };
  }
  return { area: Math.abs(a / 2), lng: cx / (3 * a) / cos, lat: cy / (3 * a) };
}

function mainCentroid(geometry) {
  const polygons = geometry.type === "Polygon" ? [geometry.coordinates] : geometry.type === "MultiPolygon" ? geometry.coordinates : [];
  let best = null;
  for (const poly of polygons) {
    const c = ringCentroid(poly[0]);
    if (!best || c.area > best.area) best = c;
  }
  return best;
}

/** '수원시장안구' → '수원시 장안구' (일반구가 딸린 시) */
const sggLabel = (s) => s.replace(/^(.{2,}?시)(.+구)$/, "$1 $2");
const round = (v) => Math.round(v * 1e5) / 1e5;

const sidoNames = [];
const sidoIdx = (name) => {
  let i = sidoNames.indexOf(name);
  if (i < 0) i = sidoNames.push(name) - 1;
  return i;
};

const rows = [];
for (const f of features) {
  const p = f.properties;
  const c = mainCentroid(f.geometry);
  if (!c) continue;
  const dong = String(p.adm_nm).split(" ").pop();
  rows.push([sidoIdx(p.sidonm), sggLabel(p.sggnm), dong, round(c.lat), round(c.lng)]);
}

// ── 법정동 이름 묶음 ('성수1가1동' → '성수동', '고산2동' → '고산동') ──
const stemOf = (name) => {
  const m = /^([^\d·.,]+?)[\d·.,]+(?:가[\d·.,]*)?동$/.exec(name);
  return m ? `${m[1]}동` : null;
};
const groups = new Map();
for (const r of rows) {
  const stem = stemOf(r[2]);
  if (!stem) continue;
  const key = `${r[0]}|${r[1]}|${stem}`;
  const g = groups.get(key) ?? [];
  g.push(r);
  groups.set(key, g);
}
const existing = new Set(rows.map((r) => `${r[0]}|${r[1]}|${r[2]}`));
let groupCount = 0;
for (const [key, members] of groups) {
  if (existing.has(key)) continue;
  const [si, sgg, stem] = key.split("|");
  const lat = members.reduce((s, r) => s + r[3], 0) / members.length;
  const lng = members.reduce((s, r) => s + r[4], 0) / members.length;
  rows.push([Number(si), sgg, stem, round(lat), round(lng), 1]);
  groupCount++;
}

rows.sort((a, b) => a[0] - b[0] || a[1].localeCompare(b[1], "ko") || a[2].localeCompare(b[2], "ko"));
const version = (geo.name ?? "").replace(/^\D+/, "") || null;
fs.writeFileSync(outFile, JSON.stringify({ version, sido: sidoNames, rows }));
console.log(`행정동 ${rows.length - groupCount}개 + 법정동 이름 묶음 ${groupCount}개 → ${outFile} (${fs.statSync(outFile).size} bytes)`);
