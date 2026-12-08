// 횟집 · 활어 · 회/해산물 전문점 → '해산물·회' 일괄 보정 (규칙: scripts/seafood-rules.mjs)
//
// 실행: node scripts/fix-seafood-categories.mjs --dry-run       (미리보기: 바뀔 건수 + 샘플 최대 20곳, DB 에 쓰지 않음)
//       node scripts/fix-seafood-categories.mjs --apply         (실제 반영, 200건씩 배치)
//       node scripts/fix-seafood-categories.mjs --rollback=data/backup/seafood-categories-XXXX.json  (되돌리기)
//       --show=50  샘플 개수 바꾸기 (기본 20) · --find=참치  상호명에 이 글자가 있는 변경 대상 전부 보기
//   (--apply 가 없으면 항상 미리보기)
//
// 대상: 지금 카테고리가 한식 · 일식 · 기타 인 매장 중 상호명이 회 · 해산물 키워드에 걸리고 제외어(해물탕 · 아구찜 · 백반 …)가 없는 곳
// 안전장치 (scripts/fix-franchise-categories.mjs 와 같음)
//  - 유저가 앱에서 [정보 수정]한 매장(place_edit_logs 에 기록이 있는 place_id) · 유저가 직접 등록한 매장은 건너뛴다
//  - 반영 직전 바뀔 매장 (id, 상호명, 이전 → 이후)을 data/backup/ 에 저장 → --rollback 으로 되돌릴 수 있다
//  - UPDATE 는 '지금도 이전 카테고리 그대로인 행'만 (그사이 누가 고쳤으면 건너뜀)
// 필요한 환경변수 (.env.local): NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SECRET_KEY (서버 전용 — 절대 앱 코드에 쓰지 않음)
import fs from "node:fs";
import path from "node:path";
import dotenv from "dotenv";
import { createClient } from "@supabase/supabase-js";
import { compactName } from "./franchise-rules.mjs";
import { SEAFOOD_CATEGORY, SEAFOOD_SOURCE_CATEGORIES, classifySeafood } from "./seafood-rules.mjs";

dotenv.config({ path: ".env.local", quiet: true });

const ARGS = process.argv.slice(2);
const APPLY = ARGS.includes("--apply") && !ARGS.includes("--dry-run");
const ROLLBACK = ARGS.find((a) => a.startsWith("--rollback="))?.split("=")[1];
const SHOW = Number(ARGS.find((a) => a.startsWith("--show="))?.split("=")[1] ?? 20);
const FIND = ARGS.find((a) => a.startsWith("--find="))?.split("=")[1];
const PAGE = 1000;
const BATCH = 200;

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.SUPABASE_SECRET_KEY;
if (!url || !key) {
  console.error(".env.local 에 NEXT_PUBLIC_SUPABASE_URL 과 SUPABASE_SECRET_KEY 가 필요해요.");
  process.exit(1);
}
const supabase = createClient(url, key, { auth: { persistSession: false } });

const chunk = (arr, n) => Array.from({ length: Math.ceil(arr.length / n) }, (_, i) => arr.slice(i * n, i * n + n));

/** 같은 (이전 → 이후) 끼리 묶어 200건씩 UPDATE. 지금도 이전 카테고리인 행만 바꾼다. 바뀐 건수 반환 */
async function applyChanges(changes, label) {
  const groups = new Map();
  for (const c of changes) {
    const k = `${c.from}→${c.to}`;
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(c);
  }
  let done = 0;
  for (const [k, list] of groups) {
    const [from, to] = k.split("→");
    for (const part of chunk(list, BATCH)) {
      const { data, error } = await supabase
        .from("places")
        .update({ category: to })
        .in("id", part.map((c) => c.id))
        .eq("category", from)
        .select("id");
      if (error) throw new Error(`${label} 실패 (${k}): ${error.message}`);
      done += data.length;
      process.stdout.write(`\r  ${label}: ${done} / ${changes.length}`);
    }
  }
  process.stdout.write("\n");
  return done;
}

async function rollback(file) {
  const saved = JSON.parse(fs.readFileSync(file, "utf8"));
  const back = saved.map((c) => ({ id: c.id, from: c.to, to: c.from }));
  console.log(`되돌릴 매장 ${back.length}곳 (${file})`);
  const n = await applyChanges(back, "되돌리기");
  console.log(`완료: ${n}곳을 이전 카테고리로 되돌렸어요.`);
}

async function main() {
  if (ROLLBACK) return rollback(ROLLBACK);
  console.log(APPLY ? "▶ 실제 반영 모드 (--apply)" : "▶ 미리보기 모드 (--dry-run, DB 에 쓰지 않음 — 반영하려면 --apply)");

  // 1) 유저가 [정보 수정]한 매장
  const edited = new Set();
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await supabase.from("place_edit_logs").select("place_id").range(from, from + PAGE - 1);
    if (error) {
      const fix = "SQL Editor 에서 한 번 실행: grant select on public.place_edit_logs to service_role;";
      if (APPLY) throw new Error(`place_edit_logs 조회 실패(${error.message}) → 반영 중단. ${fix}`);
      console.warn(`⚠ place_edit_logs 조회 실패(${error.message}) — 미리보기에는 정보 수정 매장이 섞여 있을 수 있어요. ${fix}`);
      break;
    }
    data.forEach((r) => edited.add(r.place_id));
    if (data.length < PAGE) break;
  }
  console.log(`정보 수정 기록이 있는 매장: ${edited.size}곳 (건너뜀)`);

  // 2) 한식 · 일식 · 기타 매장을 id 순으로 1000건씩 훑으며 규칙 적용
  const changes = [];
  const skipped = { edited: 0, userCreated: 0 };
  let scanned = 0;
  let last = null;
  for (;;) {
    let q = supabase
      .from("places")
      .select("id, name, category, is_user_created")
      .in("category", SEAFOOD_SOURCE_CATEGORIES)
      .order("id")
      .limit(PAGE);
    if (last) q = q.gt("id", last);
    const { data, error } = await q;
    if (error) throw new Error(`places 조회 실패: ${error.message}`);
    if (data.length === 0) break;
    for (const p of data) {
      const to = classifySeafood(p.name, p.category);
      if (!to) continue;
      if (edited.has(p.id)) skipped.edited++;
      else if (p.is_user_created) skipped.userCreated++;
      else changes.push({ id: p.id, name: p.name, from: p.category, to });
    }
    scanned += data.length;
    last = data[data.length - 1].id;
    process.stdout.write(`\r  훑은 매장(${SEAFOOD_SOURCE_CATEGORIES.join("·")}): ${scanned}  바꿀 매장: ${changes.length}`);
    if (data.length < PAGE) break;
  }
  process.stdout.write("\n");
  console.log(`건너뜀: 정보 수정 ${skipped.edited}곳 · 직접 등록 ${skipped.userCreated}곳`);

  // 3) 요약: 이전 카테고리별 건수
  const byFrom = {};
  changes.forEach((c) => (byFrom[c.from] = (byFrom[c.from] ?? 0) + 1));
  console.log(`\n[변경 예정: ${SEAFOOD_CATEGORY} 로 ${changes.length}곳]`);
  Object.entries(byFrom)
    .sort((a, b) => b[1] - a[1])
    .forEach(([k, v]) => console.log(`  ${k} → ${SEAFOOD_CATEGORY}: ${v}곳`));

  // 4) 샘플 (최대 SHOW 곳, 고르게 간격을 두고)
  const step = Math.max(1, Math.floor(changes.length / Math.max(1, SHOW)));
  const samples = changes.filter((_, i) => i % step === 0).slice(0, SHOW);
  console.log(`\n[샘플 ${samples.length}곳]`);
  samples.forEach((c) => console.log(`  ${c.from} → ${c.to} | ${c.name}`));

  if (FIND) {
    const hit = changes.filter((c) => compactName(c.name).includes(FIND.toLowerCase()));
    console.log(`\n["${FIND}" 포함 변경 대상 ${hit.length}곳]`);
    hit.forEach((c) => console.log(`  ${c.from} → ${c.to} | ${c.name}`));
  }

  if (!APPLY) {
    console.log("\n미리보기만 했어요. 실제로 반영하려면: node scripts/fix-seafood-categories.mjs --apply");
    return;
  }
  if (changes.length === 0) {
    console.log("\n바꿀 매장이 없어요.");
    return;
  }
  fs.mkdirSync("data/backup", { recursive: true });
  const file = path.join("data/backup", `seafood-categories-${new Date().toISOString().replace(/[:.]/g, "-")}.json`);
  fs.writeFileSync(file, JSON.stringify(changes.map(({ id, name, from, to }) => ({ id, name, from, to }))));
  console.log(`\n백업 저장: ${file} (되돌리기: --rollback=${file.replace(/\\/g, "/")})`);
  const n = await applyChanges(changes, "반영");
  console.log(`반영 완료: ${n}곳 (그사이 다른 카테고리로 바뀐 ${changes.length - n}곳은 건너뜀)`);
}

main().catch((e) => {
  console.error("\n오류:", e.message);
  process.exit(1);
});
