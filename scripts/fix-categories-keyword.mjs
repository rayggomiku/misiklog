// 1차 카테고리 보정: 상호명 키워드로 공공데이터 오분류(places.category) 일괄 보정
//
// 실행: node scripts/fix-categories-keyword.mjs            (= --dry-run, DB 에 쓰지 않고 미리보기만)
//       node scripts/fix-categories-keyword.mjs --apply    (실제 반영, 500건 단위 배치)
//       --samples=50                                       (미리보기 샘플 수, 기본 30)
//
// 규칙 (오탐 방지 우선순위)
//  1) 상호명을 소문자 + 공백 제거로 정리한 뒤, '예외 표현'(지명·지점명·비음식 카페·한식 메뉴 등)을 먼저 지운다.
//     예) 해운대'우동점', '중화동', '순대국', '키즈카페', '한우오마카세'
//  2) 키워드는 긴 것부터 찾고, 찾은 자리는 지운다 → '타코야키'가 '타코'(양식)로 다시 잡히지 않는다.
//  3) 한식 메뉴 단어(국밥·비빔밥·수제비·순두부·갈비 …)가 같이 있으면 한식집일 수 있어 건너뛴다.
//  4) 걸린 카테고리가 하나면 그 카테고리. 여러 개면 아래 조합만 정해진 쪽으로, 나머지는 '애매함'으로 건너뛴다.
//       카페 + 양식 → 카페 (브런치카페·케이크 가게)
//       분식 + 일식 / 분식 + 카페 / 분식 + 양식 → 분식 (김밥·우동·커피·피자를 같이 파는 분식집)
//  5) '약한 키워드'(순대·우동·소바·타코)만 걸리면 현재 '기타'인 매장만 바꾼다.
//     (순대국밥집=한식, 김밥·우동 분식집=분식처럼 기존 분류가 맞는 경우가 많아서)
//  6) 현재 category 가 이미 같으면 그대로 둔다.
import { pathToFileURL } from "node:url";
import dotenv from "dotenv";
import { createClient } from "@supabase/supabase-js";

dotenv.config({ path: ".env.local", quiet: true });

const ARGS = process.argv.slice(2);
const APPLY = ARGS.includes("--apply");
const SAMPLE_COUNT = Number(ARGS.find((a) => a.startsWith("--samples="))?.split("=")[1] ?? 30);
const PAGE = 1000;
const BATCH_SIZE = 500;

/** 카테고리별 키워드 (상호명에 들어 있으면 그 업종이 명확한 것) */
const KEYWORDS = {
  중식: ["반점", "짜장", "짬뽕", "중화요리", "마라탕", "마라샹궈", "훠궈", "양꼬치", "딤섬", "탕수육", "깐풍기"],
  일식: ["스시", "초밥", "라멘", "돈카츠", "카츠", "이자카야", "오마카세", "텐동", "야키토리", "우동", "소바", "오코노미야키", "타코야키", "타코야끼", "카이센동"],
  양식: ["파스타", "스테이크", "피자", "버거", "리조또", "브런치", "타코", "멕시칸"],
  카페: ["카페", "커피", "베이커리", "로스터스", "에스프레소", "디저트", "케이크", "도넛", "마카롱"],
  분식: ["떡볶이", "김밥", "분식", "순대", "라볶이", "밥버거"],
};
// ※ '중화'는 단독으로 넣지 않는다 — "봄마중화덕생선구이"(마중+화덕)처럼 다른 단어에 걸림. 중화요리로만 판단.
// ※ '밥버거'(봉구스밥버거 등)는 한국식 주먹밥 분식 → 분식 (긴 키워드라 '버거'보다 먼저 잡힌다)

/** 약한 키워드: 이것만 걸리면 현재 '기타'인 매장만 바꾼다 */
const WEAK = new Set(["순대", "우동", "소바", "타코"]);

/** 한식 메뉴 단어 — 같이 있으면 한식집일 수 있어 건너뛴다 */
const KOREAN_GUARDS = [
  "국밥", "해장국", "비빔밥", "백반", "한정식", "죽집", "본죽", "찌개", "수제비", "칼국수", "순두부", "냉면",
  "갈비", "삼겹", "고기", "보쌈", "족발", "곱창", "막창", "감자탕", "백숙", "쌈밥", "한식", "기사식당", "추어탕", "설렁탕", "곰탕",
];

/**
 * 키워드처럼 보이지만 업종이 아닌 표현 — 매칭 전에 지운다 (정규식, 공백 제거·소문자 기준)
 */
const EXCLUDES = [
  // 지명·역·지점명
  /우동(점|역|지점|\d*동)/g, // 부산 해운대구 우동 (예: ○○ 해운대우동점)
  /중화(동|역|산|중|고|초|읍|리|\d+동)/g, // 서울 중화동, 전주 중화산동, 중화역 …
  /소바(동|역)/g,
  // 음식이 주업이 아닌 '카페'
  /호반(점|지점)/g, // '반점'이 아니라 지점명 (예: ○○비아호반점)
  /(키즈|스터디|보드게임|만화|룸|pc|애견|고양이|북|코인노래|노래|방탈출|사주|타로|헬스|필라테스)카페/g,
  // 한식 메뉴 속 '순대'
  /순대(국밥|국|전골|곱창|볶음|타운)|순댓국|병천순대/g,
  // 한식 오마카세
  /(한우|소고기|고기|한식|우)오마카세/g,
  // 한식·고기집의 '스테이크'
  /(한우|돼지|목살|삼겹)스테이크/g,
];

/** 여러 카테고리가 같이 걸렸을 때 정해진 조합만 (정렬된 키 → 결과) */
const COMBO_RULES = {
  "양식|카페": "카페",
  "분식|일식": "분식",
  "분식|카페": "분식",
  "분식|양식": "분식",
};

// 긴 키워드부터 (짧은 키워드가 긴 키워드 일부를 다시 잡지 않게)
const KEYWORD_LIST = Object.entries(KEYWORDS)
  .flatMap(([category, words]) => words.map((word) => ({ word, category })))
  .sort((a, b) => b.word.length - a.word.length);

const normalize = (name) => name.toLowerCase().replace(/\s+/g, "");

/**
 * 상호명(+현재 카테고리) → { target, hits, ambiguous }
 * target: 보정할 카테고리 (null = 키워드 없음 · 애매함 · 약한 키워드인데 '기타'가 아님)
 */
export function classifyByName(name, current) {
  let s = normalize(name);
  for (const re of EXCLUDES) s = s.replace(re, " ");
  const koreanGuard = KOREAN_GUARDS.find((w) => s.includes(w));
  const hits = new Map(); // category → [word]
  for (const { word, category } of KEYWORD_LIST) {
    if (!s.includes(word)) continue;
    s = s.split(word).join(" "); // 찾은 자리는 지운다
    hits.set(category, [...(hits.get(category) ?? []), word]);
  }
  const cats = [...hits.keys()].sort();
  if (cats.length === 0) return { target: null, hits, ambiguous: false };
  // 한식 메뉴 단어가 같이 있으면 (예: 순두부짬뽕, 본토국밥·우동) → 애매함
  if (koreanGuard) {
    hits.set("한식", [koreanGuard]);
    return { target: null, hits, ambiguous: true };
  }
  const target = cats.length === 1 ? cats[0] : (COMBO_RULES[cats.join("|")] ?? null);
  if (!target) return { target: null, hits, ambiguous: true };
  // 약한 키워드만으로 정해졌으면 '기타'인 매장만
  const onlyWeak = (hits.get(target) ?? []).every((w) => WEAK.has(w)) && cats.length === 1;
  if (onlyWeak && current !== "기타") return { target: null, hits, ambiguous: false };
  return { target, hits, ambiguous: false };
}

function client() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = APPLY ? process.env.SUPABASE_SECRET_KEY : process.env.SUPABASE_SECRET_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key) {
    console.error(APPLY ? ".env.local 에 SUPABASE_SECRET_KEY 가 필요해요 (--apply 는 관리자 키로만 수정 가능)." : ".env.local 의 Supabase 키를 찾지 못했어요.");
    process.exit(1);
  }
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

/**
 * 키워드가 들어간 매장 목록.
 * 80만 건에 '이름 LIKE 키워드 50개' 조건을 DB 에서 걸면 시간 초과가 나서,
 * id·name·category 만 id 순서(인덱스)로 가볍게 받아 여기서 거른다.
 * uuid 첫 글자(0~f) 16구간으로 나눠 동시에 받는다.
 */
async function fetchCandidates(supabase) {
  const quick = new RegExp(KEYWORD_LIST.map((k) => k.word).join("|"));
  const hex = "0123456789abcdef";
  const rows = [];
  let scanned = 0;
  const fetchRange = async (i) => {
    const from = `${hex[i]}0000000-0000-0000-0000-000000000000`;
    const to = i < 15 ? `${hex[i + 1]}0000000-0000-0000-0000-000000000000` : null;
    let lastId = null;
    for (;;) {
      let q = supabase.from("places").select("id, name, category").order("id").limit(PAGE);
      q = lastId ? q.gt("id", lastId) : q.gte("id", from);
      if (to) q = q.lt("id", to);
      let res;
      for (let attempt = 1; ; attempt++) {
        res = await q;
        if (!res.error || attempt >= 3) break;
        await new Promise((r) => setTimeout(r, 1000 * attempt)); // 일시 오류 재시도
      }
      if (res.error) throw new Error(`places 조회 실패: ${res.error.message}`);
      const data = res.data;
      scanned += data.length;
      for (const p of data) if (quick.test(normalize(p.name))) rows.push(p);
      process.stdout.write(`\r  전체 ${scanned.toLocaleString()}건 확인 · 키워드 포함 ${rows.length.toLocaleString()}건`);
      if (data.length < PAGE) break;
      lastId = data[data.length - 1].id;
    }
  };
  const CONCURRENCY = 16;
  let next = 0;
  await Promise.all(
    Array.from({ length: CONCURRENCY }, async () => {
      while (next < 16) await fetchRange(next++);
    }),
  );
  process.stdout.write("\n");
  return rows;
}

/** 샘플: 카테고리(변경 후)별로 고르게 */
function pickSamples(changes, n) {
  const byTarget = new Map();
  for (const c of changes) byTarget.set(c.to, [...(byTarget.get(c.to) ?? []), c]);
  const groups = [...byTarget.values()];
  const per = Math.ceil(n / Math.max(1, groups.length));
  // 각 그룹에서 앞쪽에 몰리지 않게 고른 간격으로
  return groups.flatMap((g) => {
    const k = Math.min(per, g.length);
    return Array.from({ length: k }, (_, i) => g[Math.floor((i * g.length) / k)]);
  }).slice(0, n);
}

async function main() {
  console.log(`\n[1차 카테고리 보정 — 상호명 키워드] ${APPLY ? "⚠️  실제 반영 (--apply)" : "미리보기 (--dry-run)"}\n`);
  const supabase = client();
  const rows = await fetchCandidates(supabase);

  const changes = [];
  const ambiguous = [];
  for (const p of rows) {
    const { target, hits, ambiguous: amb } = classifyByName(p.name, p.category);
    if (amb) ambiguous.push({ ...p, hits });
    if (target && target !== p.category) changes.push({ id: p.id, name: p.name, from: p.category, to: target, words: [...hits.get(target)] });
  }

  // 집계
  const byTo = {};
  const byPair = {};
  for (const c of changes) {
    byTo[c.to] = (byTo[c.to] ?? 0) + 1;
    const key = `${c.from} → ${c.to}`;
    byPair[key] = (byPair[key] ?? 0) + 1;
  }
  console.log(`키워드 포함 매장 ${rows.length.toLocaleString()}건 중 변경 예정 ${changes.length.toLocaleString()}건 (애매해서 건너뜀 ${ambiguous.length.toLocaleString()}건)\n`);
  console.log("■ 바뀔 카테고리별 건수");
  for (const [cat, n] of Object.entries(byTo).sort((a, b) => b[1] - a[1])) console.log(`  ${cat.padEnd(3, "　")} ${n.toLocaleString().padStart(7)}건`);
  console.log("\n■ 변경 전 → 후");
  for (const [pair, n] of Object.entries(byPair).sort((a, b) => b[1] - a[1])) console.log(`  ${pair.padEnd(9, "　")} ${n.toLocaleString().padStart(7)}건`);

  console.log(`\n■ 샘플 ${Math.min(SAMPLE_COUNT, changes.length)}건 (변경 전 → 후 · 걸린 키워드)`);
  for (const c of pickSamples(changes, SAMPLE_COUNT)) console.log(`  [${c.from} → ${c.to}] ${c.name}  (${c.words.join(", ")})`);

  if (ambiguous.length) {
    console.log("\n■ 애매해서 건너뛴 예 (최대 10건)");
    for (const a of ambiguous.slice(0, 10)) {
      const desc = [...a.hits].map(([cat, w]) => `${cat}:${w.join("/")}`).join(" + ");
      console.log(`  [${a.category}] ${a.name}  (${desc})`);
    }
  }

  if (!APPLY) {
    console.log("\n→ 미리보기만 했어요. 실제로 반영하려면 --apply 를 붙여 다시 실행하세요.\n");
    return;
  }

  // 반영: 바뀔 카테고리별로 500건씩 묶어 update
  console.log("\n반영 중…");
  let done = 0;
  for (const [cat] of Object.entries(byTo)) {
    const ids = changes.filter((c) => c.to === cat).map((c) => c.id);
    for (let i = 0; i < ids.length; i += BATCH_SIZE) {
      const chunk = ids.slice(i, i + BATCH_SIZE);
      const { error } = await supabase.from("places").update({ category: cat }).in("id", chunk);
      if (error) throw new Error(`업데이트 실패 (${cat}, ${i}번째부터): ${error.message}`);
      done += chunk.length;
      process.stdout.write(`\r  ${done.toLocaleString()} / ${changes.length.toLocaleString()}건`);
    }
  }
  process.stdout.write("\n");
  console.log(`✓ ${done.toLocaleString()}건 반영 완료\n`);
}

// 직접 실행할 때만 main() (점검용 스크립트에서 규칙만 불러 쓸 수 있게)
if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((e) => {
    console.error("\n실패:", e.message);
    process.exit(1);
  });
}

export { fetchCandidates, client };
