// 치킨 · 피자 · 햄버거 + 유명 프랜차이즈 오분류 일괄 보정 (규칙: scripts/franchise-rules.mjs)
//
// 실행: node scripts/fix-franchise-categories.mjs                 (= 미리보기, DB 에 쓰지 않음)
//       node scripts/fix-franchise-categories.mjs --apply         (실제 반영, 200건씩 배치)
//       node scripts/fix-franchise-categories.mjs --rollback=data/backup/franchise-categories-XXXX.json  (되돌리기)
//
// 안전장치
//  - 유저가 앱에서 [정보 수정]한 매장(place_edit_logs 에 기록이 있는 place_id) · 유저가 직접 등록한 매장은 건너뛴다
//  - 이미 목표 카테고리와 같은 행은 건드리지 않는다
//  - 반영 직전 바뀔 매장 (id, 상호명, 이전 → 이후)을 data/backup/ 에 저장 → --rollback 으로 되돌릴 수 있다
//  - UPDATE 는 '지금도 이전 카테고리 그대로인 행'만 (그사이 누가 고쳤으면 건너뜀)
// 필요한 환경변수 (.env.local): NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SECRET_KEY (서버 전용 — 절대 앱 코드에 쓰지 않음)
import fs from "node:fs";
import path from "node:path";
import dotenv from "dotenv";
import { createClient } from "@supabase/supabase-js";
import { MENU_SOURCE_CATEGORIES, classifyFranchise, compactName } from "./franchise-rules.mjs";

dotenv.config({ path: ".env.local", quiet: true });

const ARGS = process.argv.slice(2);
const APPLY = ARGS.includes("--apply");
const ROLLBACK = ARGS.find((a) => a.startsWith("--rollback="))?.split("=")[1];
/** 미리보기에서 (이전 → 이후) 묶음마다 보여 줄 상호명 수 (--show=20) */
const SHOW = Number(ARGS.find((a) => a.startsWith("--show="))?.split("=")[1] ?? 0);
/** 미리보기: 상호명에 이 글자가 있는 변경 대상을 모두 보여 준다 (--find=호프) */
const FIND = ARGS.find((a) => a.startsWith("--find="))?.split("=")[1];
const PAGE = 1000;
const BATCH = 200;
const ALL_CATEGORIES = ["한식", "고깃집", "중식", "일식", "해산물·회", "양식", "치킨", "햄버거", "피자", "분식", "카페", "술집", "기타"];
const SAMPLE_WORDS = ["갓튀긴", "맥도날드", "도미노", "교촌", "맘스터치", "bhc", "kfc", "스타벅스", "김밥천국", "투다리"];

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.SUPABASE_SECRET_KEY;
if (!url || !key) {
  console.error(".env.local 에 NEXT_PUBLIC_SUPABASE_URL 과 SUPABASE_SECRET_KEY 가 필요해요.");
  process.exit(1);
}
const supabase = createClient(url, key, { auth: { persistSession: false } });

const chunk = (arr, n) => Array.from({ length: Math.ceil(arr.length / n) }, (_, i) => arr.slice(i * n, i * n + n));
const pad = (s, n) => String(s) + " ".repeat(Math.max(0, n - [...String(s)].length * (/[가-힣]/.test(String(s)) ? 2 : 1)));

/** 같은 (이전 → 이후) 끼리 묶어 200건씩 UPDATE. 지금도 이전 카테고리인 행만 바꾼다. 바뀐 건수 반환 */
async function applyChanges(changes, label, appliedIds) {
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
      data.forEach((r) => appliedIds?.add(r.id));
      process.stdout.write(`\r  ${label}: ${done} / ${changes.length}`);
    }
  }
  process.stdout.write("\n");
  return done;
}

async function rollback(file) {
  const saved = JSON.parse(fs.readFileSync(file, "utf8"));
  // 되돌리기: 이후 → 이전 (지금도 '이후' 카테고리인 행만)
  const back = saved.map((c) => ({ id: c.id, from: c.to, to: c.from }));
  console.log(`되돌릴 매장 ${back.length}곳 (${file})`);
  const n = await applyChanges(back, "되돌리기");
  console.log(`완료: ${n}곳을 이전 카테고리로 되돌렸어요.`);
}

async function main() {
  if (ROLLBACK) return rollback(ROLLBACK);
  console.log(APPLY ? "▶ 실제 반영 모드 (--apply)" : "▶ 미리보기 모드 (DB 에 쓰지 않음, 반영하려면 --apply)");

  // 1) 유저가 [정보 수정]한 매장
  const edited = new Set();
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await supabase.from("place_edit_logs").select("place_id").range(from, from + PAGE - 1);
    if (error) {
      // 수정 기록을 못 읽으면 '유저가 고친 매장 건너뛰기'를 보장할 수 없으므로 실제 반영은 멈춘다
      const fix = "SQL Editor 에서 한 번 실행: grant select on public.place_edit_logs to service_role;";
      if (APPLY) throw new Error(`place_edit_logs 조회 실패(${error.message}) → 반영 중단. ${fix}`);
      console.warn(`⚠ place_edit_logs 조회 실패(${error.message}) — 미리보기에는 정보 수정 매장이 섞여 있을 수 있어요. ${fix}`);
      break;
    }
    data.forEach((r) => edited.add(r.place_id));
    if (data.length < PAGE) break;
  }
  console.log(`정보 수정 기록이 있는 매장: ${edited.size}곳 (건너뜀)`);

  // 2) 대상 카테고리 매장을 id 순으로 훑으며 규칙 적용 (기본키 순서 + 1000건씩 → 시간 초과 없음)
  const changes = [];
  const skipped = { edited: 0, userCreated: 0 };
  const before = {};
  let scanned = 0;
  let last = null;
  for (;;) {
    let q = supabase
      .from("places")
      .select("id, name, category, is_user_created")
      .order("id")
      .limit(PAGE);
    if (last) q = q.gt("id", last);
    const { data, error } = await q;
    if (error) throw new Error(`places 조회 실패: ${error.message}`);
    if (data.length === 0) break;
    for (const p of data) {
      before[p.category] = (before[p.category] ?? 0) + 1;
      if (!MENU_SOURCE_CATEGORIES.includes(p.category)) continue;
      const to = classifyFranchise(p.name, p.category);
      if (!to) continue;
      if (edited.has(p.id)) skipped.edited++;
      else if (p.is_user_created) skipped.userCreated++;
      else changes.push({ id: p.id, name: p.name, from: p.category, to });
    }
    scanned += data.length;
    last = data[data.length - 1].id;
    process.stdout.write(`\r  훑은 매장: ${scanned}  바꿀 매장: ${changes.length}`);
    if (data.length < PAGE) break;
  }
  process.stdout.write("\n");
  console.log(`건너뜀: 정보 수정 ${skipped.edited}곳 · 직접 등록 ${skipped.userCreated}곳`);

  // 3) 요약표: 이후 카테고리별 / (이전 → 이후)별
  const byTo = {};
  const byPair = {};
  changes.forEach((c) => {
    byTo[c.to] = (byTo[c.to] ?? 0) + 1;
    byPair[`${c.from} → ${c.to}`] = (byPair[`${c.from} → ${c.to}`] ?? 0) + 1;
  });
  console.log("\n[카테고리별 변경 매장 수]");
  Object.entries(byTo).sort((a, b) => b[1] - a[1]).forEach(([k, v]) => console.log(`  ${pad(k, 10)} ${v}`));
  console.log("\n[이전 → 이후]");
  Object.entries(byPair)
    .sort((a, b) => b[1] - a[1])
    .forEach(([k, v]) => {
      console.log(`  ${pad(k, 22)} ${v}`);
      if (SHOW > 0) {
        const list = changes.filter((c) => `${c.from} → ${c.to}` === k);
        // 고르게 보이도록 간격을 두고 뽑는다
        const step = Math.max(1, Math.floor(list.length / SHOW));
        console.log("      " + list.filter((_, i) => i % step === 0).slice(0, SHOW).map((c) => c.name).join(" / "));
      }
    });

  if (FIND) {
    const hit = changes.filter((c) => compactName(c.name).includes(FIND.toLowerCase()));
    console.log(`
[\"${FIND}\" 포함 변경 대상 ${hit.length}곳]`);
    hit.forEach((c) => console.log(`  ${c.from} → ${c.to} | ${c.name}`));
  }

  // 4) 대표 샘플 (변경 대상 중 키워드당 2곳)
  const samples = [];
  for (const w of SAMPLE_WORDS) {
    const hit = changes.filter((c) => compactName(c.name).includes(w)).slice(0, 2);
    if (hit.length > 0) samples.push(...hit.map((c) => ({ word: w, ...c })));
    else {
      // 바뀔 게 없으면 지금 상태만 보여 준다 (이미 맞게 분류됨)
      const { data } = await supabase.from("places").select("id, name, category").ilike("name", `%${w}%`).limit(1);
      (data ?? []).forEach((p) => samples.push({ word: w, id: p.id, name: p.name, from: p.category, to: null }));
    }
  }

  const applied = new Set();
  if (APPLY && changes.length > 0) {
    fs.mkdirSync("data/backup", { recursive: true });
    const file = path.join("data/backup", `franchise-categories-${new Date().toISOString().replace(/[:.]/g, "-")}.json`);
    fs.writeFileSync(file, JSON.stringify(changes.map(({ id, name, from, to }) => ({ id, name, from, to }))));
    console.log(`\n백업 저장: ${file} (되돌리기: --rollback=${file.replace(/\\/g, "/")})`);
    const n = await applyChanges(changes, "반영", applied);
    console.log(`반영 완료: ${n}곳 (그사이 다른 카테고리로 바뀐 ${changes.length - n}곳은 건너뜀)`);
  }

  // 샘플 이후 상태: 반영했으면 DB 에서 다시 읽는다
  const now = new Map();
  if (APPLY && samples.length > 0) {
    const { data } = await supabase.from("places").select("id, category").in("id", samples.map((s) => s.id));
    (data ?? []).forEach((p) => now.set(p.id, p.category));
  }
  console.log(`\n[대표 샘플 — 변경 전 → ${APPLY ? "변경 후(DB)" : "변경 예정"}]`);
  samples.forEach((s) => {
    const after = APPLY ? now.get(s.id) ?? s.to ?? s.from : s.to ?? `${s.from} (변경 없음)`;
    console.log(`  ${pad(s.word, 10)} | ${pad(s.name, 34)} | ${pad(s.from, 8)} → ${after}`);
  });

  // 분포: 훑으면서 센 값 → 반영했으면 실제 반영분, 미리보기면 예정분을 더한다 (카테고리별 count 는 큰 칸에서 시간 초과)
  const shown = { ...before };
  changes.forEach((c) => {
    if (APPLY && !applied.has(c.id)) return;
    shown[c.from] -= 1;
    shown[c.to] = (shown[c.to] ?? 0) + 1;
  });
  console.log(`\n[전체 places 카테고리 분포 — 변경 전 → ${APPLY ? "변경 후" : "변경 예정"}] (총 ${scanned}곳)`);
  ALL_CATEGORIES.filter((c) => before[c] || shown[c]).forEach((c) =>
    console.log(`  ${pad(c, 10)} ${before[c] ?? 0} → ${shown[c] ?? 0}`)
  );
}

main().catch((e) => {
  console.error("\n오류:", e.message);
  process.exit(1);
});
