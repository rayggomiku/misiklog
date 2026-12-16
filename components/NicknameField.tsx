"use client";

import { NICKNAME_RULE, validateNickname } from "@/lib/nickname";

type Props = {
  value: string;
  onChange: (value: string) => void;
  /** 현재 저장된 닉네임 */
  original: string;
};

/**
 * 닉네임 입력. 형식·금지어는 입력하는 동안 바로 검사한다.
 * 다른 사람과 같은 닉네임도 쓸 수 있다 (SCHEMA.md users.nickname 중복 허용 — 계정 구분은 id).
 */
export default function NicknameField({ value, onChange, original }: Props) {
  const trimmed = value.trim();
  /** 실시간 검사: 형식·금지어·도배 (지금 쓰는 닉네임이면 생략) */
  const liveError = trimmed && trimmed !== original ? validateNickname(trimmed) : null;

  return (
    <div>
      <input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        maxLength={12}
        placeholder="닉네임"
        aria-label="닉네임"
        className="h-12 w-full rounded-xl border border-gray-300 px-4 text-base outline-none focus:border-orange-500"
      />
      <p className={`mt-2 text-xs ${liveError ? "text-red-500" : "text-gray-400"}`}>
        {liveError ?? (trimmed === original ? "지금 쓰는 닉네임이에요. 원하면 바꿀 수 있어요." : NICKNAME_RULE)}
      </p>
    </div>
  );
}
