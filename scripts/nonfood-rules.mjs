// 비음식 매장(홀덤 · 게임 · 유흥 · 노래 · 비공개 급식 · 숙박/목욕/운동 시설) 판별 규칙
// - 쓰는 곳: scripts/cleanup-nonfood-places.mjs (기존 DB 정리), scripts/import-places.mjs (새 CSV 업로드 때 제외)
//
// 비교 기준: 상호명에서 공백을 모두 지우고 소문자로 ("PC 방" → "pc방")
// 오탐 방지
//  - '다방' · '바' · '클럽' · '호텔' 같은 짧은 단어는 키워드로 쓰지 않는다 (빽다방 · 와인바 · 스시바 · 호텔 뷔페 보호)
//  - 키워드마다 unless(이 표현이 있으면 무시)를 둔다: 모던바베큐(≠모던바) · 단란불고기(≠단란) · 워크룸바이(≠룸바) …
//  - '안마' 단독은 아시안마트 · 진안마이산 · 안마을처럼 오탐이 대부분이라 안마방 · 안마원 · 안마시술소 · 스포츠안마만
//  - '여관' · '여인숙' 은 전포여관 · 등갈비여관 같은 음식점 이름과 'OO식당，OO여관' 겸업 표기가 대부분이라 제외
//  - 시설 그룹(숙박 · 목욕 · 예식 · 장례 · 운동)은 guards 의 음식 단어가 같이 있으면 음식점으로 보고 남긴다
//    (족발사우나 · 사우나떡볶이 · 에이스모텔노랑통닭 · 고향횟집;고향모텔 · 현정이네해물예식장 …)

/** '바'로 끝나는 키워드가 바베큐 · 바게트 · 바스크처럼 음식 단어의 앞부분일 때 */
const BAR_FOOD = ["바베", "바비큐", "바게", "바스크", "바나나", "바지락"];
const barWord = (word) => ({ word, unless: BAR_FOOD.map((f) => word.slice(0, -1) + f) });

export const NONFOOD_GROUPS = [
  {
    group: "홀덤·게임·오락",
    keywords: [
      { word: "홀덤" },
      { word: "홀덤펍" },
      barWord("홀덤바"),
      { word: "카지노펍" },
      { word: "포커펍" },
      { word: "보드게임" },
      { word: "pc방" },
      { word: "피시방" },
      { word: "당구장" },
      { word: "볼링장" },
      { word: "스크린골프" },
      { word: "스크린야구" },
      { word: "방탈출" },
      { word: "만화방" },
    ],
  },
  {
    group: "유흥·단란·노래",
    keywords: [
      { word: "유흥주점" },
      { word: "유흥", unless: ["유흥부자"] },
      { word: "단란주점" },
      { word: "단란", unless: ["단란한", "불고기"] },
      { word: "룸살롱" },
      { word: "룸싸롱" },
      { ...barWord("룸바"), unless: [...barWord("룸바").unless, "룸바이"] },
      { word: "노래주점" },
      { word: "노래연습장" },
      { word: "노래방" },
      { word: "코인노래" },
      { word: "노래타운" },
      { word: "노래홀" },
      { word: "가요주점" },
      { word: "가요방" },
      { word: "가라오케" },
      { word: "호스트바" },
      { word: "호빠" },
      { word: "텐프로" },
      { word: "셔츠룸" },
      { word: "레깅스룸" },
      { word: "하이퍼블릭" },
      barWord("착석바"),
      barWord("토킹바"),
      barWord("모던바"),
      { word: "카바레" },
      { word: "콜라텍" },
      { word: "나이트클럽" },
      { word: "성인나이트" },
      { word: "관광나이트" },
      { word: "키스방" },
      { word: "안마방" },
      { word: "안마원" },
      { word: "안마시술소" },
      { word: "스포츠안마" },
      { word: "마사지" },
    ],
  },
  {
    group: "비공개 급식·시설",
    // 이 단어가 상호명에 같이 있으면 시설 안 음식점이 아니라 일반 음식점으로 보고 남긴다
    guards: [
      "찜닭", "족발", "떡볶이", "통닭", "치킨", "포차", "술집", "해물", "횟집", "생선구이", "등갈비", "한돼지",
      "오리", "경양식", "곰탕", "옹심이", "가든", "탐앤탐스", "사우나미",
    ],
    keywords: [
      { word: "구내식당" },
      { word: "직원식당" },
      { word: "사내식당" },
      { word: "학생식당" },
      { word: "교직원식당" },
      { word: "장례식장" },
      { word: "예식장" },
      { word: "웨딩홀" },
      { word: "결혼식장" },
      { word: "모텔" },
      { word: "사우나" },
      { word: "찜질방" },
      { word: "목욕탕" },
      { word: "헬스장" },
      { word: "필라테스" },
    ],
  },
];

/** CSV 업종 소분류(상권업종소분류명 · 표준산업분류명 등) 중 비음식 업종 — 공백 제거 후 비교 */
export const NONFOOD_DETAILS = [
  "구내식당", "일반유흥주점", "무도유흥주점", "유흥주점", "단란주점", "노래연습장", "노래방",
  "무도장", "콜라텍", "pc방", "피시방", "당구장", "볼링장", "모텔", "여관", "목욕탕", "사우나", "찜질방",
];

export const compactName = (s) => String(s ?? "").replace(/\s+/g, "").toLowerCase();

/** 상호명이 비음식 매장이면 { group, word }, 아니면 null (가장 긴 키워드 우선) */
export function detectNonfood(name) {
  const n = compactName(name);
  if (!n) return null;
  let best = null;
  for (const g of NONFOOD_GROUPS) {
    if (g.guards?.some((w) => n.includes(w))) continue;
    for (const k of g.keywords) {
      if (!n.includes(k.word)) continue;
      if (k.unless?.some((u) => n.includes(u))) continue;
      if (!best || k.word.length > best.word.length) best = { group: g.group, word: k.word };
    }
  }
  return best;
}

/** CSV 업종 분류 문자열(소분류 · 중분류 등)이 비음식 업종인지. ignore 에 넣은 업종은 통과 (예: --include-cafeteria 면 ["구내식당"]) */
export function isNonfoodDetail(texts, ignore = []) {
  const t = compactName(texts.join(" "));
  return NONFOOD_DETAILS.some((d) => !ignore.includes(d) && t.includes(d));
}
