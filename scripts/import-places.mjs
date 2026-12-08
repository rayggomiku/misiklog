// 전국 17개 시·도 CSV(소상공인 상가정보 형식 등)를 정제해 Supabase places 테이블에 업로드한다.
// 실행: node scripts/import-places.mjs                          (data/ 폴더의 CSV 전체 업로드)
//       node scripts/import-places.mjs data/부산.csv            (지정한 파일만 업로드, 여러 개 가능)
//       node scripts/import-places.mjs data/부산.csv --dry-run  (정제 결과만 확인, DB 에 쓰지 않음)
//       --include-cafeteria                                     (구내식당도 포함. 기본은 제외)
// 홀덤 · 유흥 · 노래 · 숙박/목욕 등 비음식 매장은 상호명 · 업종 소분류로 자동 제외 (scripts/nonfood-rules.mjs)
// 같은 이름·같은 위치(소수 5자리 ≈ 1m)의 매장이 DB 에 이미 있으면 건너뛰므로 다시 실행해도 안전하다.
import fs from "node:fs";
import path from "node:path";
import { parse } from "csv-parse/sync";
import iconv from "iconv-lite";
import proj4 from "proj4";
import dotenv from "dotenv";
import { createClient } from "@supabase/supabase-js";
import { classifyFranchise } from "./franchise-rules.mjs";
import { classifySeafood } from "./seafood-rules.mjs";
import { classifyGlobal } from "./global-rules.mjs";
import { classifyMeat } from "./meat-rules.mjs";
import { detectNonfood, isNonfoodDetail } from "./nonfood-rules.mjs";

dotenv.config({ path: ".env.local" });

const DATA_DIR = "data";
const BATCH_SIZE = 500;
const ARGS = process.argv.slice(2);
const DRY_RUN = ARGS.includes("--dry-run");
const INCLUDE_CAFETERIA = ARGS.includes("--include-cafeteria");
/** 인자로 넘긴 CSV 경로들 (없으면 data/ 폴더 전체) */
const FILE_ARGS = ARGS.filter((a) => !a.startsWith("--"));

// ---------- 좌표계 정의 ----------
proj4.defs(
  "EPSG:5174",
  "+proj=tmerc +lat_0=38 +lon_0=127.0028902777778 +k=1 +x_0=200000 +y_0=500000 +ellps=bessel +units=m +no_defs +towgs84=-115.80,474.99,674.11,1.16,-2.31,-1.63,6.43"
);
proj4.defs(
  "EPSG:5179",
  "+proj=tmerc +lat_0=38 +lon_0=127.5 +k=0.9996 +x_0=1000000 +y_0=2000000 +ellps=GRS80 +units=m +no_defs"
);
proj4.defs(
  "EPSG:5181",
  "+proj=tmerc +lat_0=38 +lon_0=127 +k=1 +x_0=200000 +y_0=500000 +ellps=GRS80 +units=m +no_defs"
);

// 헤더 없는 소상공인 상가정보 CSV의 표준 컬럼 순서 (39개)
const SBIZ_HEADER = [
  "상가업소번호", "상호명", "지점명", "상권업종대분류코드", "상권업종대분류명",
  "상권업종중분류코드", "상권업종중분류명", "상권업종소분류코드", "상권업종소분류명",
  "표준산업분류코드", "표준산업분류명", "시도코드", "시도명", "시군구코드", "시군구명",
  "행정동코드", "행정동명", "법정동코드", "법정동명", "지번코드", "대지구분코드",
  "대지구분명", "지번본번지", "지번부번지", "지번주소", "도로명코드", "도로명",
  "건물본번지", "건물부번지", "건물관리번호", "건물명", "도로명주소", "구우편번호",
  "신우편번호", "동정보", "층정보", "호정보", "경도", "위도",
];

// ---------- 인코딩 판별 ----------
function decodeFile(buf) {
  if (buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf) {
    return { text: buf.subarray(3).toString("utf8"), encoding: "UTF-8(BOM)" };
  }
  try {
    const text = new TextDecoder("utf-8", { fatal: true }).decode(buf);
    return { text, encoding: "UTF-8" };
  } catch {
    return { text: iconv.decode(buf, "cp949"), encoding: "EUC-KR(cp949)" };
  }
}

// ---------- 헤더 판별 ----------
const KNOWN_HEADERS = ["상호명", "사업장명", "업태구분명", "도로명주소", "지번주소", "좌표정보(x)", "위도", "경도"];

function toRecords(rows) {
  const first = rows[0] ?? [];
  const hasHeader = first.some((c) => KNOWN_HEADERS.includes(String(c).trim()));
  if (hasHeader) {
    const header = first.map((c) => String(c).trim());
    return { format: "헤더 있음", header, records: rows.slice(1) };
  }
  if (first.length === SBIZ_HEADER.length) {
    return { format: "소상공인(헤더 없음)", header: SBIZ_HEADER, records: rows };
  }
  throw new Error(`알 수 없는 CSV 형식 (컬럼 ${first.length}개, 헤더 없음)`);
}

function pick(row, header, names) {
  for (const n of names) {
    const i = header.indexOf(n);
    if (i >= 0 && row[i] != null && String(row[i]).trim() !== "") return String(row[i]).trim();
  }
  return "";
}

// ---------- 카테고리 표준화 ----------
// 1) 소상공인 소분류명 → 7개 카테고리 (중분류 '기타 간이' 처럼 섞여 있는 것을 정확히 나눔)
const SUB = {
  "김밥/만두/분식": "분식",
  "빵/도넛": "카페", "떡/한과": "카페", "아이스크림/빙수": "카페", 카페: "카페",
  피자: "피자", 버거: "햄버거", "토스트/샌드위치/샐러드": "양식",
  "파스타/스테이크": "양식", 경양식: "양식", 패밀리레스토랑: "양식",
  "마라탕/훠궈": "중식", 중국집: "중식",
  "일식 카레/돈가스/덮밥": "일식", "일식 면 요리": "일식", "일식 회/초밥": "일식",
  치킨: "치킨", 뷔페: "기타",
};
// 2) 중분류명 → 7개 카테고리
const DIRECT = {
  한식: "한식", 중식: "중식", 일식: "일식", 서양식: "양식", 양식: "양식",
  분식: "분식", 비알코올: "카페", 카페: "카페",
  주점: "기타", 동남아시아: "기타", "구내식당·뷔페": "기타", "기타 외국": "기타",
};
const KEYWORDS = [
  ["분식", /분식|김밥|떡볶이|만두|라면|도시락/],
  ["카페", /카페|까페|커피|비알코올|음료|베이커리|제과|빵|도넛|아이스크림|빙수|떡|한과|찻집|다방|디저트|차 전문/],
  ["중식", /중식|중국|중화/],
  // 횟집 · 활어 · 해산물 전문 (상호명 기준 세부 규칙은 아래 classifySeafood — scripts/seafood-rules.mjs)
  ["해산물·회", /횟집|활어|생선회|해산물|수산물|조개구이/],
  ["일식", /일식|일본|초밥|스시|돈까스|돈가스|라멘|우동|회전/],
  ["양식", /서양식|경양식|양식|피자|버거|패스트푸드|파스타|스테이크|이탈리|프랑스|샌드위치|토스트|샐러드|브런치/],
  ["한식", /한식|한정식|냉면|국밥|탕류|식육|숯불|백반|곱창|족발|보쌈|삼계탕|해장국|국수/],
];

function categorize(major, detail) {
  const m = major.trim();
  const d = detail.trim();
  if (SUB[d]) return SUB[d];
  if (DIRECT[m]) return DIRECT[m];
  const text = `${m} ${d}`;
  for (const [cat, re] of KEYWORDS) if (re.test(text)) return cat;
  return "기타";
}

// ---------- 좌표 처리 ----------
const inKorea = (lat, lng) => lat >= 33 && lat <= 39 && lng >= 124 && lng <= 132;

function toLatLng(xRaw, yRaw) {
  const x = parseFloat(xRaw);
  const y = parseFloat(yRaw);
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
  // 이미 경위도
  if (inKorea(y, x)) return { lat: y, lng: x };
  if (inKorea(x, y)) return { lat: x, lng: y };
  // 투영 좌표: y가 100만 이상이면 EPSG:5179, 아니면 LOCALDATA 기본값 EPSG:5174
  if (x > 1000 && y > 1000) {
    const src = y > 1_000_000 ? "EPSG:5179" : "EPSG:5174";
    const [lng, lat] = proj4(src, "EPSG:4326", [x, y]);
    if (inKorea(lat, lng)) return { lat, lng };
  }
  return null;
}

// ---------- 파일 처리 ----------
/** "상호명 지점명" — 지점명이 비었거나 상호명에 이미 들어 있으면 상호명만 */
function joinName(baseName, branch) {
  const squash = (s) => s.replace(/\s+/g, "");
  const name = branch && !squash(baseName).includes(squash(branch)) ? `${baseName} ${branch}` : baseName;
  return name.replace(/\s+/g, " ").trim();
}

function processFile(filePath) {
  const file = path.basename(filePath);
  const buf = fs.readFileSync(filePath);
  const { text, encoding } = decodeFile(buf);
  const rows = parse(text, { relax_column_count: true, relax_quotes: true, skip_empty_lines: true });
  const { format, header, records } = toRecords(rows);

  const stats = { file, encoding, format, read: records.length, noName: 0, cafeteria: 0, nonfood: 0, closed: 0, badCoord: 0, kept: 0, sido: {} };
  const places = [];

  for (const row of records) {
    const baseName = pick(row, header, ["상호명", "사업장명"]);
    const branch = pick(row, header, ["지점명"]);
    if (!baseName) { stats.noName++; continue; }
    const name = joinName(baseName, branch);

    const address = pick(row, header, ["지번주소", "소재지전체주소"]);
    const road = pick(row, header, ["도로명주소", "도로명전체주소"]);

    // 구내식당은 일반 손님이 방문하기 어려워 기본 제외 (--include-cafeteria 로 포함)
    const detail = pick(row, header, ["상권업종소분류명", "표준산업분류명"]);
    if (!INCLUDE_CAFETERIA && detail.includes("구내식당")) { stats.cafeteria++; continue; }

    // 비음식 매장: 업종(일반·무도 유흥 주점 · 노래 연습장 · 구내식당 …) 또는 상호명(홀덤펍 · 노래방 · 모텔 …)
    const major = pick(row, header, ["상권업종중분류명", "업태구분명", "위생업태명"]);
    const nonfoodName = detectNonfood(name);
    const cafeteriaName = INCLUDE_CAFETERIA && nonfoodName?.word.endsWith("식당");
    if (isNonfoodDetail([detail, major], INCLUDE_CAFETERIA ? ["구내식당"] : []) || (nonfoodName && !cafeteriaName)) {
      stats.nonfood++;
      continue;
    }

    const status = pick(row, header, ["영업상태명", "상세영업상태명", "영업상태구분코드명"]);
    if (status && (status.includes("폐업") || !status.includes("영업"))) { stats.closed++; continue; }

    const coord = toLatLng(
      pick(row, header, ["경도", "좌표정보(x)", "좌표정보(X)", "x", "X"]),
      pick(row, header, ["위도", "좌표정보(y)", "좌표정보(Y)", "y", "Y"])
    );
    if (!coord) { stats.badCoord++; continue; }

    // 업종 분류 → 상호명 브랜드·키워드로 한 번 더 보정 (치킨 · 피자 · 햄버거 · 기타에 섞인 프랜차이즈, scripts/franchise-rules.mjs)
    // → 한식 · 기타 중 삼겹살 · 소고기 · 갈비 · 구이 · 곱창 전문점(또는 소분류 '돼지고기 구이/찜' 등)은 '고깃집'
    //   단 갈비탕 · 국밥 · 곰탕 · 설렁탕 · 삼계탕 · 갈비찜 · 육개장 · 추어탕 등 탕/국밥/찜 위주는 제외 (scripts/meat-rules.mjs)
    // → 한식 · 일식 · 기타 중 횟집 · 활어 · 회/해산물 전문점은 '해산물·회' (scripts/seafood-rules.mjs)
    // → 한식 · 일식 · 양식 · 분식 중 쌀국수 · 베트남 · 팟타이 전문점은 '기타'(= 글로벌·아시안) (scripts/global-rules.mjs)
    const baseCategory = categorize(major, detail);
    const menuCategory = classifyFranchise(name, baseCategory) ?? baseCategory;
    const meatCategory = classifyMeat(name, menuCategory, detail) ?? menuCategory;
    const seafoodCategory = classifySeafood(name, meatCategory) ?? meatCategory;
    const category = classifyGlobal(name, seafoodCategory) ?? seafoodCategory;
    const sido = pick(row, header, ["시도명"]) || (road || address).split(" ")[0] || "알 수 없음";
    stats.sido[sido] = (stats.sido[sido] ?? 0) + 1;

    places.push({
      name,
      category,
      address: address || null,
      road_address: road || null,
      lat: Number(coord.lat.toFixed(7)),
      lng: Number(coord.lng.toFixed(7)),
      is_user_created: false,
    });
    stats.kept++;
  }
  return { stats, places };
}

/** 중복 판정 키: 공백 제거·소문자 이름 + 좌표 소수 5자리(약 1m) */
const keyOf = (p) => `${p.name.replace(/\s+/g, "").toLowerCase()}|${Number(p.lat).toFixed(5)}|${Number(p.lng).toFixed(5)}`;

/** 이 파일의 매장들이 놓인 위경도 범위 안의 기존 places 만 불러와 키로 만든다 (전국 데이터를 다 받지 않도록) */
async function loadExistingKeys(supabase, places) {
  const keys = new Set();
  if (places.length === 0) return keys;
  let [minLat, maxLat, minLng, maxLng] = [90, -90, 180, -180];
  for (const p of places) {
    minLat = Math.min(minLat, p.lat); maxLat = Math.max(maxLat, p.lat);
    minLng = Math.min(minLng, p.lng); maxLng = Math.max(maxLng, p.lng);
  }
  const pad = 0.0001;
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabase
      .from("places")
      .select("id,name,lat,lng")
      .gte("lat", minLat - pad).lte("lat", maxLat + pad)
      .gte("lng", minLng - pad).lte("lng", maxLng + pad)
      .order("id")
      .range(from, from + 999);
    if (error) throw error;
    data.forEach((p) => keys.add(keyOf(p)));
    if (data.length < 1000) break;
  }
  return keys;
}

/** 처리할 CSV 목록: 인자로 받은 파일, 없으면 data/ 폴더 전체 */
function resolveFiles() {
  if (FILE_ARGS.length > 0) {
    for (const f of FILE_ARGS) if (!fs.existsSync(f)) throw new Error(`파일을 찾을 수 없습니다: ${f}`);
    return FILE_ARGS;
  }
  return fs
    .readdirSync(DATA_DIR)
    .filter((f) => f.toLowerCase().endsWith(".csv"))
    .map((f) => path.join(DATA_DIR, f));
}

async function main() {
  // URL 끝에 /rest/v1/ 이 붙어 있어도 프로젝트 주소만 사용
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim().replace(/\/rest\/v1\/?$/, "").replace(/\/$/, "");
  const secret = process.env.SUPABASE_SECRET_KEY;
  if (!DRY_RUN && (!url || !secret)) throw new Error(".env.local 에 NEXT_PUBLIC_SUPABASE_URL / SUPABASE_SECRET_KEY 가 필요합니다.");
  // dry-run 은 읽기만 하므로 공개 키로도 중복 확인 가능 (키가 없으면 DB 중복 확인 생략)
  const readKey = secret ?? process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  const supabase = url && readKey ? createClient(url, readKey, { auth: { persistSession: false } }) : null;
  if (DRY_RUN && !supabase) console.log("※ Supabase 키가 없어 DB 중복 확인은 건너뜁니다.\n");

  const files = resolveFiles();
  const summary = [];
  const seen = new Set(); // 이번 실행에서 이미 처리한 매장 (파일 안·파일 간 중복)

  for (const filePath of files) {
    console.log(`▶ ${filePath} 처리 중...`);
    const { stats, places } = processFile(filePath);

    const existing = supabase ? await loadExistingKeys(supabase, places) : new Set();
    stats.existing = existing.size;
    stats.dbDuplicate = 0;
    stats.fileDuplicate = 0;
    const fresh = [];
    for (const p of places) {
      const k = keyOf(p);
      if (existing.has(k)) { stats.dbDuplicate++; continue; }
      if (seen.has(k)) { stats.fileDuplicate++; continue; }
      seen.add(k);
      fresh.push(p);
    }
    stats.fresh = fresh.length;
    stats.uploaded = 0;
    stats.failed = 0;
    stats.categories = fresh.reduce((acc, p) => ((acc[p.category] = (acc[p.category] ?? 0) + 1), acc), {});
    stats.samples = fresh.filter((_, i) => i % Math.max(1, Math.floor(fresh.length / 8)) === 0).slice(0, 8);

    if (!DRY_RUN) {
      for (let i = 0; i < fresh.length; i += BATCH_SIZE) {
        const batch = fresh.slice(i, i + BATCH_SIZE);
        const { error } = await supabase.from("places").insert(batch);
        if (error) {
          stats.failed += batch.length;
          console.error(`\n  배치 ${i / BATCH_SIZE + 1} 실패: ${error.message}`);
        } else {
          stats.uploaded += batch.length;
        }
        process.stdout.write(`\r  업로드 ${stats.uploaded}/${fresh.length}`);
      }
      process.stdout.write("\n");
    }
    summary.push(stats);
  }

  console.log("\n========== 요약 ==========");
  let total = 0;
  for (const s of summary) {
    const excluded = s.noName + s.cafeteria + s.nonfood + s.closed + s.badCoord + s.dbDuplicate + s.fileDuplicate;
    total += DRY_RUN ? s.fresh : s.uploaded;
    console.log(`\n[${s.file}] ${s.encoding} / ${s.format}`);
    console.log(`  읽은 건수: ${s.read}`);
    console.log(`  시·도: ${JSON.stringify(s.sido)}`);
    console.log(
      `  제외 건수: ${excluded} (이름없음 ${s.noName}, 구내식당 ${s.cafeteria}, 비음식 ${s.nonfood}, 폐업 ${s.closed}, 좌표오류 ${s.badCoord}, ` +
        `DB에 이미 있음 ${s.dbDuplicate}, 파일 안 중복 ${s.fileDuplicate})`
    );
    console.log(`  범위 안 기존 places: ${s.existing}건`);
    console.log(DRY_RUN ? `  업로드 예정: ${s.fresh}` : `  업로드 성공: ${s.uploaded}${s.failed ? ` (실패 ${s.failed})` : ""}`);
    console.log(`  카테고리: ${JSON.stringify(s.categories)}`);
    if (DRY_RUN) {
      console.log("  샘플:");
      for (const p of s.samples) console.log(`    - [${p.category}] ${p.name} | ${p.road_address ?? p.address} | ${p.lat}, ${p.lng}`);
    }
  }
  console.log(`\n총 ${DRY_RUN ? "업로드 예정" : "업로드 성공"}: ${total}건${DRY_RUN ? " (dry-run: 실제 업로드 안 함)" : ""}`);
}

main().catch((e) => {
  console.error("오류:", e.message ?? e);
  process.exit(1);
});
