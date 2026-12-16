/**
 * 닉네임 금지어·도배 필터 (온보딩 · 마이페이지 프로필 수정 공용).
 *
 * - 욕설·비속어 / 성적 표현 / 혐오 표현 / 운영자 사칭 단어가 들어 있으면 막는다.
 * - "시1발", "s_h_i_t", "ADMIN" 처럼 숫자·밑줄을 끼우거나 대소문자를 바꿔도 잡도록
 *   소문자로 바꾸고, 자주 쓰는 숫자 치환(1→i 등)을 되돌린 뒤, 글자(한글·영문)만 남겨 비교한다.
 * - 같은 글자 반복·밑줄 도배도 막는다. (허용 글자 자체는 lib/nickname.ts 의 형식 규칙이 검사)
 *
 * ⚠️ DB 도 같은 규칙으로 검사한다. 단어를 추가할 때는 supabase/input_guards.sql 의 is_valid_nickname 도 함께 고친다.
 */

export const BANNED_WORD_MESSAGE = "사용할 수 없는 단어가 포함되어 있어요.";
export const SPAM_MESSAGE = "같은 글자나 밑줄(_)을 반복해서 쓸 수 없어요.";

/** 욕설·비속어 (흔한 변형 포함) */
const PROFANITY = [
  "시발", "씨발", "씨빨", "시빨", "씨팔", "시팔", "씨벌", "씨부랄", "십새", "십쌔", "씹새", "씹년", "씹할", "씹창",
  "좆", "존나", "졸라게", "병신", "븅신", "빙신", "등신", "개새끼", "개새", "개색", "개쌔", "개놈", "개년",
  "썅", "쌍놈", "쌍년", "미친놈", "미친년", "미친새", "또라이", "돌아이", "지랄", "염병", "엠창", "느금",
  "니애미", "니애비", "느금마", "호로새", "호로자식", "후레자식", "닥쳐", "꺼져", "엿먹",
  "fuck", "fuk", "fck", "shit", "bitch", "bastard", "asshole", "motherf", "dickhead", "cunt", "wtf",
];

/** 성적 표현 */
const SEXUAL = ["섹스", "섹1스", "보지", "자지", "야동", "창녀", "걸레년", "강간", "sex", "porn", "pussy", "penis", "boobs"];

/** 혐오·비하 표현 */
const HATE = [
  "한남충", "한녀", "김치녀", "된장녀", "맘충", "틀딱", "급식충", "짱깨", "쪽바리", "조센징",
  "흑형", "깜둥", "장애새", "nigger", "nigga", "faggot", "retard", "nazi", "hitler",
];

/** 운영자·서비스 사칭 */
const IMPERSONATION = [
  "관리자", "운영자", "운영진", "운영팀", "스푼마크", "고객센터", "공식계정",
  "admin", "spoonmark", "official", "moderator",
];

const BANNED = [...PROFANITY, ...SEXUAL, ...HATE, ...IMPERSONATION].map((w) => w.toLowerCase());

/** 숫자·기호로 글자를 흉내 내는 흔한 치환 되돌리기 (영문 비교용) */
const LEET: Record<string, string> = { "0": "o", "1": "i", "3": "e", "4": "a", "5": "s", "7": "t", "8": "b", "@": "a", $: "s" };

/** 비교용 문자열들: ① 숫자·밑줄 제거 ② 숫자를 영문으로 되돌린 뒤 비글자 제거 */
function normalizedForms(nickname: string) {
  const lower = nickname.toLowerCase();
  const lettersOnly = lower.replace(/[^가-힣a-z]/g, "");
  const leet = lower.replace(/[0134578@$]/g, (c) => LEET[c] ?? c).replace(/[^가-힣a-z]/g, "");
  return [lettersOnly, leet];
}

/** 금지어가 들어 있으면 그 단어, 없으면 null */
export function findBannedWord(nickname: string): string | null {
  const forms = normalizedForms(nickname);
  return BANNED.find((word) => forms.some((f) => f.includes(word))) ?? null;
}

/** 밑줄 도배·같은 글자 반복·글자 없이 숫자/밑줄만 → true */
export function isSpammyNickname(nickname: string): boolean {
  if (/_{2,}/.test(nickname)) return true; // 밑줄 연속
  if (/^_|_$/.test(nickname)) return true; // 밑줄로 시작·끝
  if (/(.)\1{3,}/.test(nickname)) return true; // 같은 글자 4번 이상 연속 (예: aaaa, 하하하하)
  if (!/[가-힣a-zA-Z]/.test(nickname)) return true; // 숫자·밑줄만
  return false;
}

/** 금지어·도배 검사. 문제가 있으면 안내 문구, 없으면 null */
export function checkNicknameContent(nickname: string): string | null {
  if (findBannedWord(nickname)) return BANNED_WORD_MESSAGE;
  if (isSpammyNickname(nickname)) return SPAM_MESSAGE;
  return null;
}
