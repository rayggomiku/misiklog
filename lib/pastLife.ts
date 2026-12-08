import { GLOBAL_CATEGORY } from "@/lib/categories";
import { pct, type TasteAnalysis } from "@/lib/tasteAnalysis";

/**
 * 입맛 리포트 마지막 챕터 "과거 시대에 태어났다면" — 실제 기록으로 만드는 줄글 인물지.
 *
 * 조합 = 시대(최애 장르) × 신분(평균 별점 온도 × 발길) + 장면·문장 변형(닉네임·기록 수로 고정 선택).
 *  - 시대 5개: 고려 개경 · 조선 전기 한양 · 조선 후기 저잣거리 · 개화기 경성 · 1970~80년대 도시 골목
 *  - 신분: 시대마다 [후한·깐깐·균형] × [탐험·단골] = 6개 → 총 30개
 *  - 문단: ① 시대 풍경과 인물의 하루 ② 실제 기록(장르·편차·동네·두 번째 장르) ③ 인생 맛집·기록 수 → 여운 있는 마무리
 * 항목 나열·콜론 없이 줄글로만. 데이터가 적으면 각 자리에 폴백 문장.
 */

type Era = "goryeo" | "joseonEarly" | "joseonLate" | "gaehwa" | "alley";
type Temper = "warm" | "strict" | "balanced";
type Path = "explore" | "loyal";

/** 마지막 글자 받침 유무 → 조사 고르기 (한글이 아니면 받침 없음으로) */
export function josa(word: string, pair: "이/가" | "을/를" | "은/는" | "과/와" | "으로/로") {
  const code = word.charCodeAt(word.length - 1) - 0xac00;
  const isHangul = code >= 0 && code <= 11171;
  const jong = isHangul ? code % 28 : 0;
  if (pair === "으로/로") return word + (jong === 0 || jong === 8 ? "로" : "으로"); // ㄹ 받침은 '로'
  const [withB, withoutB] = pair.split("/");
  return word + (jong !== 0 ? withB : withoutB);
}

/** "○○였어요/○○이었어요" — 받침에 맞춘 서술격 조사 */
function copula(word: string, ending: "였어요" | "였으니") {
  const code = word.charCodeAt(word.length - 1) - 0xac00;
  const batchim = code >= 0 && code <= 11171 && code % 28 !== 0;
  return word + (batchim ? "이" + ending.replace(/^였/, "었") : ending);
}

/** 같은 사람에게는 늘 같은 변형이 나오도록 문자열로 고정 선택 */
function pick<T>(list: T[], seed: string, salt: number) {
  let h = salt * 31;
  for (let i = 0; i < seed.length; i++) h = (h * 33 + seed.charCodeAt(i)) >>> 0;
  return list[h % list.length];
}

/* ── 시대 ─────────────────────────────────────────────────────── */

const ERAS: Record<Era, { label: string; scenes: string[]; closings: string[] }> = {
  goryeo: {
    label: "고려 개경",
    scenes: [
      "예성강 하구 벽란도에 송나라 배가 닻을 내리면, 부두에는 처음 맡아 보는 향신료 냄새가 바닷바람을 타고 번졌어요.",
      "개경 시전 거리에 아침 안개가 걷히면 찻집 화로마다 물 끓는 소리가 먼저 하루를 열었어요.",
    ],
    closings: [
      "그 시절 개경 사람들은 낯선 맛이 들어오면, 먼저 그 사람의 표정부터 살폈다고 해요.",
      "벽란도의 바람은 지금도 새로운 맛을 찾아 떠나는 사람의 등을 떠민다고 하지요.",
    ],
  },
  joseonEarly: {
    label: "조선 전기 한양",
    scenes: [
      "인정 종소리가 그치고 운종가의 등불이 하나둘 켜지면, 한양 골목마다 국밥 솥이 마지막 김을 뿜어 올렸어요.",
      "경복궁 담장 너머로 수라 짓는 연기가 피어오를 무렵이면, 육조거리 관원들의 걸음도 슬며시 국숫집 쪽으로 향했어요.",
    ],
    closings: [
      "한양의 밤은 짧았지만, 맛있는 한 그릇에 대한 이야기는 늘 다음 날 아침까지 이어졌어요.",
      "궁궐 부엌의 비법은 담장을 넘지 못했어도, 그 사람의 입맛 이야기만큼은 장안에 파다했지요.",
    ],
  },
  joseonLate: {
    label: "조선 후기 저잣거리",
    scenes: [
      "닷새마다 서는 장날 새벽, 짚신 끈을 고쳐 맨 장꾼들 사이로 주막 가마솥이 먼저 뚜껑을 열었어요.",
      "포구에 고깃배가 들어오는 소리에 저잣거리가 깨어나면, 좌판 위 생선 비늘이 아침 해를 받아 반짝였어요.",
    ],
    closings: [
      "장이 파하고 사람들이 흩어져도, 그 사람이 다녀간 주막 평상에는 한동안 온기가 남아 있었다고 해요.",
      "다음 장날에도 그 사람은 어김없이 나타났을 거예요. 맛있는 냄새가 나는 쪽으로, 아주 당연하다는 듯이.",
    ],
  },
  gaehwa: {
    label: "개화기 경성",
    scenes: [
      "전차가 종로를 덜컹이며 지나가면, 다방 창가에 앉은 사람들은 낯선 커피 향 너머로 신문을 펼쳐 들었어요.",
      "정동 골목에 서양식 호텔 간판이 처음 걸리던 해, 경성 사람들은 포크와 나이프라는 신문물에 술렁였어요.",
    ],
    closings: [
      "경성의 유행은 계절보다 빨리 바뀌었지만, 그 사람이 좋다고 한 집만큼은 오래도록 문을 닫지 않았대요.",
      "전차가 끊긴 밤에도 그 사람의 수첩에는 내일 가 볼 집 이름이 또박또박 적혀 있었을 거예요.",
    ],
  },
  alley: {
    label: "1970~80년대 도시 골목",
    scenes: [
      "퇴근길 버스가 시장 입구에 사람들을 쏟아 내면, 골목 안 노포의 연탄불이 일제히 붉게 달아올랐어요.",
      "카세트 라디오에서 유행가가 흘러나오는 포장마차 골목, 비닐 천막 위로 꼼장어 굽는 연기가 피어올랐어요.",
    ],
    closings: [
      "간판도 없는 그 골목의 가게들이 오래 버틴 건, 어쩌면 그런 단골 한 사람 덕분이었는지도 몰라요.",
      "가게 주인은 그 사람이 오면 말없이 늘 먹던 메뉴부터 내왔을 거예요. 그게 그 골목의 인사법이었으니까요.",
    ],
  },
};

/** 최애 장르 → 시대 */
const CATEGORY_ERA: Record<string, Era> = {
  한식: "joseonEarly",
  고깃집: "joseonLate",
  "해산물·회": "joseonLate",
  분식: "alley",
  치킨: "alley",
  술집: "alley",
  중식: "gaehwa",
  일식: "gaehwa",
  양식: "gaehwa",
  햄버거: "gaehwa",
  피자: "gaehwa",
  카페: "gaehwa",
  [GLOBAL_CATEGORY]: "goryeo",
};

/* ── 신분 (시대 × 별점 온도 × 발길) ─────────────────────────────── */

const ROLES: Record<Era, Record<Temper, Record<Path, { role: string; day: string }>>> = {
  goryeo: {
    warm: {
      explore: { role: "벽란도 객주를 오가던 향신료 상인", day: "배가 들어올 때마다 가장 먼저 부두로 달려가 처음 보는 음식을 덥석 맛보곤 했어요" },
      loyal: { role: "개경 시전 국숫집의 큰손 단골", day: "같은 국숫집 같은 자리에 앉아 주인장의 안부부터 묻고 그릇을 받았어요" },
    },
    strict: {
      explore: { role: "고려 조정의 연회 음식 감찰관", day: "사신을 맞는 잔칫상마다 젓가락 한 번으로 간이 맞는지부터 가려냈어요" },
      loyal: { role: "개경 관아의 깐깐한 서리", day: "관아 앞 밥집 한 곳만 다니면서도 반찬 하나 달라진 걸 귀신같이 알아챘어요" },
    },
    balanced: {
      explore: { role: "팔관회 장터를 누비던 유람객", day: "축제 장터의 좌판을 하나씩 들러 보며 맛과 사연을 함께 모았어요" },
      loyal: { role: "개경 찻집의 이름난 차 감별사", day: "매일 같은 찻집에서 찻잎의 오늘 상태를 조용히 살피는 게 하루의 시작이었어요" },
    },
  },
  joseonEarly: {
    warm: {
      explore: { role: "팔도 맛 기행문을 쓰던 선비", day: "고을을 지날 때마다 그 고장 음식을 맛보고 붓을 들어 칭찬부터 적었어요" },
      loyal: { role: "운종가 국밥집의 인심 좋은 단골 양반", day: "늘 앉던 자리에서 국밥을 비우고는 옆자리 손님 몫까지 값을 치르곤 했어요" },
    },
    strict: {
      explore: { role: "사옹원의 깐깐한 맛 감찰관", day: "궁궐로 들어오는 식재료를 하나하나 맛보며 조금의 흠도 그냥 넘기지 않았어요" },
      loyal: { role: "한성부 관아의 입 짧은 서리", day: "점심때마다 같은 국숫집에 들러 국물 맛이 어제와 같은지부터 확인했어요" },
    },
    balanced: {
      explore: { role: "팔도를 누비던 보부상", day: "봇짐을 지고 고개를 넘을 때마다 그 마을 사람들이 즐겨 먹는 음식을 먼저 물었어요" },
      loyal: { role: "수라간을 드나들던 숙수", day: "새벽마다 같은 부엌에 불을 지피며 오늘의 간을 손끝으로 맞춰 나갔어요" },
    },
  },
  joseonLate: {
    warm: {
      explore: { role: "오일장을 따라 걷던 보부상", day: "장이 서는 곳이면 어디든 찾아가 좌판마다 한 입씩 맛보고 덕담을 남겼어요" },
      loyal: { role: "주막 평상의 터줏대감", day: "늘 같은 주막 평상에 걸터앉아 주모가 내온 국밥에 엄지부터 치켜세웠어요" },
    },
    strict: {
      explore: { role: "맛집을 몰래 살피던 암행어사", day: "허름한 차림으로 고을마다 주막을 돌며 소문난 집이 정말 소문만큼인지 가려냈어요" },
      loyal: { role: "포도청의 입 짧은 포졸", day: "순찰 길에 들르는 단골 주막에서도 간이 조금만 달라지면 바로 한마디를 보탰어요" },
    },
    balanced: {
      explore: { role: "팔도를 유람하던 나그네", day: "발길 닿는 대로 걷다가 연기가 오르는 굴뚝을 보면 망설임 없이 문을 두드렸어요" },
      loyal: { role: "객주의 노련한 거간꾼", day: "물건 흥정이 끝나면 늘 같은 밥집에서 장꾼들과 하루 장사를 되짚었어요" },
    },
  },
  gaehwa: {
    warm: {
      explore: { role: "신문물 요릿집을 취재하던 신문기자", day: "새로 문을 연 요릿집이 있다는 소문이 돌면 취재 수첩부터 챙겨 달려갔어요" },
      loyal: { role: "다방 창가 자리의 단골 문인", day: "매일 같은 다방 창가에 앉아 커피 한 잔으로 원고지를 채우며 오후를 보냈어요" },
    },
    strict: {
      explore: { role: "잡지에 맛 품평을 연재하던 칼럼니스트", day: "경성의 새 식당을 돌며 한 줄 한 줄 날 선 품평을 써 내려갔어요" },
      loyal: { role: "호텔 양식당의 까다로운 단골 손님", day: "늘 같은 테이블에 앉아 수프의 온도가 어제와 같은지부터 확인했어요" },
    },
    balanced: {
      explore: { role: "전차를 타고 경성을 누비던 모던 산책자", day: "종점까지 전차를 타고 가서 처음 보는 골목의 식당 문을 열어 보곤 했어요" },
      loyal: { role: "종로 골목 국숫집의 단골 하숙생", day: "하숙집으로 돌아가는 길이면 어김없이 같은 국숫집 간판 아래 멈춰 섰어요" },
    },
  },
  alley: {
    warm: {
      explore: { role: "시장 골목마다 단골을 만든 외판원", day: "가방을 들고 동네를 돌 때마다 새 밥집을 찾아내 주인과 금세 친구가 되었어요" },
      loyal: { role: "노포 주인과 형님 동생 하는 단골", day: "문을 열고 들어서면 주문하기도 전에 늘 먹던 메뉴가 먼저 나왔어요" },
    },
    strict: {
      explore: { role: "신문 생활면의 맛집 기자", day: "동네마다 소문난 집을 찾아가 진짜 맛집만 골라 짧고 날카로운 기사를 썼어요" },
      loyal: { role: "국물 맛이 변하면 제일 먼저 아는 노포의 터줏대감", day: "같은 자리 같은 메뉴를 고집하며 오늘의 국물 맛을 조용히 채점했어요" },
    },
    balanced: {
      explore: { role: "버스 종점마다 내려 보던 호기심 많은 회사원", day: "퇴근 버스를 일부러 종점까지 타고 가서 낯선 동네의 밥집을 하나씩 찾아냈어요" },
      loyal: { role: "포장마차 골목의 숨은 단골", day: "늦은 밤 늘 같은 천막 아래에서 주인장과 하루 이야기를 나누며 잔을 기울였어요" },
    },
  },
};

/** 장르별 음식 풍경 (문단 2) */
const CATEGORY_FOOD: Record<string, string> = {
  한식: "뚝배기에서 보글보글 끓어오르는 한 그릇",
  고깃집: "숯불 위에서 지글지글 익어 가는 고기",
  "해산물·회": "갓 잡아 올린 바다의 맛",
  중식: "센 불에 웍을 돌려 낸 불맛",
  일식: "섬세하게 손질한 한 점",
  양식: "소스 향이 진한 서양 요리",
  치킨: "바삭하게 튀겨 낸 닭 한 마리",
  햄버거: "두툼한 패티를 끼운 빵 한 덩이",
  피자: "치즈가 길게 늘어나는 한 조각",
  카페: "갓 내린 커피 한 잔",
  분식: "떡볶이 국물에 찍어 먹는 튀김",
  술집: "좋은 안주와 곁들인 한 잔",
  [GLOBAL_CATEGORY]: "먼 나라의 향신료가 밴 요리",
};

const TEMPER_LINE: Record<Temper, string[]> = {
  warm: [
    "인심이 후해서, 평균 별점 {avg}점이라는 기록처럼 마음에 들면 아낌없이 칭찬했어요.",
    "좋은 점부터 찾아내는 사람이라 평균 별점은 {avg}점, 다녀간 집 주인들은 늘 그 사람을 반겼어요.",
  ],
  strict: [
    "입이 짧고 기준이 높아서, 평균 별점 {avg}점이라는 숫자만 봐도 그 깐깐함이 드러났어요.",
    "아무 집에나 후한 점수를 주지 않는 사람이라 평균 별점은 {avg}점, 그래서 그 사람의 칭찬은 더 귀했어요.",
  ],
  balanced: [
    "맛있으면 맛있다, 아니면 아니다 말하는 공정한 입맛이라 평균 별점도 {avg}점에 딱 머물렀어요.",
    "치우침 없는 잣대를 가진 사람이라 평균 별점 {avg}점, 장터 사람들은 그 사람의 말을 믿고 따랐어요.",
  ],
};

export type PastLifeInput = {
  /** 문장 속 호칭 ("○○님" 또는 "당신") */
  who: string;
  /** 변형 고정용 (닉네임 등) */
  seed: string;
  a: TasteAnalysis;
  spotlight: { name: string; rating: number; note: string | null; visits: number } | null;
};

export function pastLife({ who, seed, a, spotlight }: PastLifeInput) {
  const cat1 = a.categories[0]?.[0] ?? null;
  const cat2 = a.categories[1]?.[0] ?? null;
  const region = a.regions[0]?.[0] ?? null;
  const avg = a.average;
  const s = `${seed}:${a.total}`;

  // 시대: 최애 장르 → 없으면 기록 수로 (적으면 조선 후기 나그네, 많으면 골목 단골)
  const era: Era = (cat1 && CATEGORY_ERA[cat1]) || (a.total >= 30 ? "alley" : "joseonLate");
  const temper: Temper = avg === null ? "balanced" : avg >= 3.8 ? "warm" : avg < 3.2 ? "strict" : "balanced";
  const path: Path = a.revisitRate >= 35 ? "loyal" : "explore";
  const E = ERAS[era];
  const R = ROLES[era][temper][path];
  // 기록 축적도 → 명성 수식어
  const fame = a.total >= 100 ? "전설로 남은 " : a.total >= 40 ? "이름난 " : "";
  const role = fame + R.role;

  // ① 시대 풍경 → 인물의 하루
  const p1 = `${pick(E.scenes, s, 1)} ${josa(who, "은/는")} 그 시절 ${josa(role, "이/가")} 되어, ${R.day}.`;

  // ② 실제 기록이 녹아드는 문단
  const avgText = avg !== null ? avg.toFixed(2) : "";
  const temperLine = avg !== null ? pick(TEMPER_LINE[temper], s, 2).replace("{avg}", avgText) : "아직 입맛을 다 드러내지 않은 손님이라, 주인들은 늘 그 사람의 표정부터 살폈어요.";
  const spreadLine =
    a.total >= 5
      ? a.spread >= 0.8
        ? " 그날그날의 감동에 솔직해서 별점이 크게 오르내리기도 했어요."
        : " 잣대가 한결같아 별점이 좀처럼 흔들리지 않았어요."
      : "";
  const foodLine = cat1
    ? ` 무엇보다 ${josa(CATEGORY_FOOD[cat1] ?? `${cat1} 한 상`, "을/를")} 앞에 두면 눈빛이 달라졌다는데, 남긴 기록의 ${pct(a.categories[0][1], a.total)}%가 ${copula(cat1, "였으니")} 그럴 만도 하지요.`
    : " 무엇을 먹든 그날의 한 그릇에 진심이었다고 전해져요.";
  // 두 번째 장르는 지역 문장에 짧게 덧붙인다 (문단 길이 조절)
  const secondLine = cat2 ? ` 가끔은 ${josa(cat2, "으로/로")} 입맛을 바꾸기도 했고요.` : "";
  const regionLine = region
    ? ` 주 무대는 ${region} 일대, 그 골목을 손바닥 보듯 꿰며 ${a.placeCount}곳의 문턱을 넘나들었어요.`
    : ` 발길 닿는 고을마다 들러 ${a.placeCount}곳의 문턱을 넘나들었어요.`;
  const p2 = `${temperLine}${spreadLine}${foodLine}${secondLine}${regionLine}`;

  // ③ 인생 맛집 · 기록 축적 → 여운
  let p3: string;
  if (spotlight && spotlight.rating === 5) {
    const note = spotlight.note ? (spotlight.note.length > 36 ? `${spotlight.note.slice(0, 36)}…` : spotlight.note) : null;
    p3 =
      `그런 ${who === "나" ? "내가" : josa(who, "이/가")} 끝내 만점을 내준 곳은 ${copula(spotlight.name, "였어요")}` +
      (note ? ` 훗날 문집에는 "${note}"라는 한 줄이 남았고,` : " 그 집 이야기를 할 때면 말끝이 유난히 길어졌고,") +
      (spotlight.visits >= 2 ? ` ${spotlight.visits}번이나 다시 찾아간 발자국이 그 진심을 증명해요.` : " 단 한 번의 방문으로 마음을 빼앗겼다고 하지요.") +
      ` ${pick(E.closings, s, 3)}`;
  } else if (spotlight) {
    p3 = `아직 만점을 내준 집은 없지만, 가장 마음이 기운 곳은 ${copula(spotlight.name, "였어요")} ${a.total}개의 기록을 쌓으면서도 ${josa(who, "은/는")} 언젠가 문집에 남길 단 하나의 집을 찾아 오늘도 길을 나섰을 거예요. ${pick(E.closings, s, 3)}`;
  } else {
    p3 = `${who}의 맛 기행록은 이제 막 첫 장을 넘긴 참이에요. 남은 페이지가 많다는 건, 앞으로 만날 맛있는 집도 그만큼 많다는 뜻이겠지요. ${pick(E.closings, s, 3)}`;
  }

  const temperTag = temper === "warm" ? "#후한 인심" : temper === "strict" ? "#깐깐한 혀" : "#공정한 입맛";
  const keywords = [`#${E.label}`, temperTag, path === "loyal" ? "#의리의 단골" : "#발 빠른 탐험가", ...(cat1 ? [`#${cat1}`] : []), `#${a.total}개의 기록`];

  return { era: E.label, role, paragraphs: [p1, p2, p3], keywords };
}
