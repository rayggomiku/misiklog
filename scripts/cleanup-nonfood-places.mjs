// 비음식 매장(홀덤 · 게임 · 유흥 · 노래 · 비공개 급식 · 숙박/목욕/운동 시설) 정리 (규칙: scripts/nonfood-rules.mjs)
//
// 실행: node scripts/cleanup-nonfood-places.mjs              (= --dry-run, 삭제하지 않고 미리보기만)
//       node scripts/cleanup-nonfood-places.mjs --execute    (실제 DELETE, 200건씩 배치)
//       --samples=20                                         (그룹별 상호명 샘플 수, 기본 20)
//
// 유저 데이터 보호 (절대 자동 삭제하지 않음 — 건수와 상호명만 따로 출력)
//  - is_user_created = true 인 매장
//  - reviews · bookmarks · place_menus · place_menu_photos · place_edit_logs 중 하나라도 연결된 매장
//    (reviews 등은 places 삭제 시 cascade 로 함께 지워지므로 반드시 보호)
//  - 연결 테이블 중 하나라도 읽지 못하면 보호를 보장할 수 없으므로 --execute 는 중단한다
//  - --execute 는 삭제 직전 배치마다 연결을 다시 확인하고, 지울 행 전체를 data/backup/ 에 먼저 저장한다
// 필요한 환경변수 (.env.local): NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SECRET_KEY (서버 전용)
import fs from "node:fs";
import path from "node:path";
import dotenv from "dotenv";
import { createClient } from "@supabase/supabase-js";
import { NONFOOD_GROUPS, detectNonfood } from "./nonfood-rules.mjs";

dotenv.config({ path: ".env.local", quiet: true });

const ARGS = process.argv.slice(2);
const EXECUTE = ARGS.includes("--execute");
/** 유저 데이터 연결 확인을 건너뛴다 (지운 매장의 리뷰 · 북마크 등은 cascade 로 함께 삭제됨 — 직접 지시가 있을 때만) */
const SKIP_PROTECT = ARGS.includes("--skip-protect");
/** 미리보기: 이 키워드로 걸린 삭제 예정 매장을 모두 보여 준다 (--list=단란,안마) */
const LIST = (ARGS.find((a) => a.startsWith("--list="))?.split("=")[1] ?? "").split(",").filter(Boolean);
const SAMPLES = Number(ARGS.find((a) => a.startsWith("--samples="))?.split("=")[1] ?? 20);
const PAGE = 1000;
const BATCH = 200;
/** 매장과 연결된 유저 데이터 (테이블, 매장 id 칸) */
const LINKED = [
  ["reviews", "place_id"],
  ["bookmarks", "place_id"],
  ["place_menus", "place_id"],
  ["place_menu_photos", "place_id"],
  ["place_edit_logs", "place_id"],
];

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.SUPABASE_SECRET_KEY;
if (!url || !key) {
  console.error(".env.local 에 NEXT_PUBLIC_SUPABASE_URL 과 SUPABASE_SECRET_KEY 가 필요해요.");
  process.exit(1);
}
const supabase = createClient(url, key, { auth: { persistSession: false } });

const chunk = (arr, n) => Array.from({ length: Math.ceil(arr.length / n) }, (_, i) => arr.slice(i * n, i * n + n));
const pad = (s, n) => String(s) + " ".repeat(Math.max(0, n - [...String(s)].reduce((w, c) => w + (/[가-힣·]/.test(c) ? 2 : 1), 0)));

/** ids 중 유저 데이터가 연결된 매장 → Map(id → 연결된 테이블 목록). 읽지 못한 테이블은 failed 에 */
async function linkedOf(ids) {
  const linked = new Map();
  const failed = new Set();
  for (const part of chunk(ids, BATCH)) {
    for (const [table, col] of LINKED) {
      const { data, error } = await supabase.from(table).select(col).in(col, part).limit(10000);
      if (error) {
        failed.add(`${table} (${error.message})`);
        continue;
      }
      data.forEach((r) => {
        const list = linked.get(r[col]) ?? [];
        if (!list.includes(table)) list.push(table);
        linked.set(r[col], list);
      });
    }
  }
  return { linked, failed };
}

async function main() {
  console.log(EXECUTE ? "▶ 실제 삭제 모드 (--execute)" : "▶ 미리보기 모드 (--dry-run, 삭제하지 않음)");

  // 1) 전체 매장을 id 순으로 1000건씩 훑으며 상호명 판별
  const hits = [];
  let scanned = 0;
  let last = null;
  for (;;) {
    let q = supabase.from("places").select("id, name, category, address, is_user_created").order("id").limit(PAGE);
    if (last) q = q.gt("id", last);
    const { data, error } = await q;
    if (error) throw new Error(`places 조회 실패: ${error.message}`);
    if (data.length === 0) break;
    for (const p of data) {
      const m = detectNonfood(p.name);
      if (m) hits.push({ ...p, ...m });
    }
    scanned += data.length;
    last = data[data.length - 1].id;
    process.stdout.write(`\r  훑은 매장: ${scanned}  비음식 후보: ${hits.length}`);
    if (data.length < PAGE) break;
  }
  process.stdout.write("\n");

  // 2) 유저 데이터 보호
  const { linked, failed } = SKIP_PROTECT ? { linked: new Map(), failed: new Set() } : await linkedOf(hits.map((h) => h.id));
  if (SKIP_PROTECT) console.warn("⚠ --skip-protect: 유저 데이터 연결 확인 없이 진행해요 (직접 등록 · 리뷰 연결 매장도 삭제 대상)");
  if (failed.size > 0) {
    const msg = `연결 테이블을 읽지 못했어요: ${[...failed].join(", ")}`;
    if (EXECUTE) throw new Error(`${msg} → 보호를 보장할 수 없어 삭제를 중단합니다.`);
    console.warn(`⚠ ${msg} — 미리보기의 보호 목록이 불완전할 수 있어요.`);
  }
  const protectedList = [];
  const targets = [];
  for (const h of hits) {
    const reasons = SKIP_PROTECT ? [] : [...(h.is_user_created ? ["직접 등록"] : []), ...(linked.get(h.id) ?? [])];
    if (reasons.length > 0) protectedList.push({ ...h, reasons });
    else targets.push(h);
  }

  // 3) 그룹 / 키워드별 삭제 예정 건수
  console.log(`\n훑은 매장 ${scanned}곳 · 비음식 후보 ${hits.length}곳 · 삭제 예정 ${targets.length}곳 · 보호(제외) ${protectedList.length}곳`);
  console.log("\n[① 그룹 / 키워드별 삭제 예정 건수]");
  for (const g of NONFOOD_GROUPS) {
    const inGroup = targets.filter((t) => t.group === g.group);
    console.log(`  ■ ${g.group}: ${inGroup.length}곳`);
    const byWord = {};
    inGroup.forEach((t) => (byWord[t.word] = (byWord[t.word] ?? 0) + 1));
    Object.entries(byWord)
      .sort((a, b) => b[1] - a[1])
      .forEach(([w, n]) => console.log(`      ${pad(w, 14)} ${n}`));
  }

  // 4) 그룹별 상호명 샘플 (고르게 간격을 두고)
  console.log(`\n[② 그룹별 상호명 샘플 (최대 ${SAMPLES}개)]`);
  for (const g of NONFOOD_GROUPS) {
    const inGroup = targets.filter((t) => t.group === g.group);
    const step = Math.max(1, Math.floor(inGroup.length / SAMPLES));
    console.log(`  ■ ${g.group}`);
    inGroup
      .filter((_, i) => i % step === 0)
      .slice(0, SAMPLES)
      .forEach((t) => console.log(`      [${t.word}] ${t.name} (${t.category})`));
  }

  if (LIST.length > 0) {
    console.log("\n[키워드별 전체 목록 (--list)]");
    for (const w of LIST) {
      const list = targets.filter((t) => t.word === w);
      console.log(`  ■ ${w} ${list.length}곳: ` + list.map((t) => `${t.name}(${t.category})`).join(" / "));
    }
  }

  // 5) 보호되어 제외된 매장
  console.log(`\n[③ 유저 데이터로 보호되어 제외된 매장 ${protectedList.length}곳]`);
  protectedList.forEach((p) => console.log(`  - ${p.name} (${p.category}) · ${p.group}/${p.word} · 보호 사유: ${p.reasons.join(", ")}`));

  if (!EXECUTE) {
    console.log("\n미리보기만 했어요. 실제로 지우려면 --execute 를 붙여 다시 실행하세요.");
    return;
  }

  // 6) 실제 삭제: 백업 → 배치마다 연결 재확인 → 지금도 직접 등록이 아닌 행만 DELETE
  fs.mkdirSync("data/backup", { recursive: true });
  const file = path.join("data/backup", `nonfood-places-${new Date().toISOString().replace(/[:.]/g, "-")}.json`);
  const backup = [];
  for (const part of chunk(targets.map((t) => t.id), BATCH)) {
    const { data, error } = await supabase.from("places").select("*").in("id", part);
    if (error) throw new Error(`백업용 조회 실패: ${error.message}`);
    backup.push(...data);
  }
  fs.writeFileSync(file, JSON.stringify(backup));
  console.log(`\n백업 저장: ${file} (${backup.length}곳)`);

  let deleted = 0;
  let skipped = 0;
  for (const part of chunk(targets.map((t) => t.id), BATCH)) {
    const again = SKIP_PROTECT ? { linked: new Map(), failed: new Set() } : await linkedOf(part);
    if (again.failed.size > 0) throw new Error(`연결 재확인 실패: ${[...again.failed].join(", ")} → 중단 (지금까지 ${deleted}곳 삭제)`);
    const safe = part.filter((id) => !again.linked.has(id));
    skipped += part.length - safe.length;
    if (safe.length === 0) continue;
    let del = supabase.from("places").delete().in("id", safe);
    if (!SKIP_PROTECT) del = del.eq("is_user_created", false);
    const { data, error } = await del.select("id");
    if (error) throw new Error(`삭제 실패: ${error.message} (지금까지 ${deleted}곳 삭제)`);
    deleted += data.length;
    process.stdout.write(`\r  삭제: ${deleted} / ${targets.length}`);
  }
  process.stdout.write("\n");
  console.log(`삭제 완료: ${deleted}곳 (그사이 유저 데이터가 생겨 건너뛴 ${skipped}곳)`);
}

main().catch((e) => {
  console.error("\n오류:", e.message);
  process.exit(1);
});
