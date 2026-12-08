"use client";

import { useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { BLOCKED_NICKNAME_MESSAGE, NICKNAME_RULE, isNicknameBlocked, isNicknameTaken, validateNickname } from "@/lib/nickname";

type Props = {
  userId: string;
  value: string;
  onChange: (value: string) => void;
  /** 현재 저장된 닉네임 (그대로 두면 중복 확인 없이 통과) */
  original: string;
  /** 중복 확인을 통과한 닉네임 */
  verified: string | null;
  onVerified: (nickname: string | null) => void;
};

/** 닉네임 입력 + [중복 확인] 버튼. 형식·금지어는 입력하는 동안 바로 검사한다 */
export default function NicknameField({ userId, value, onChange, original, verified, onVerified }: Props) {
  const [checking, setChecking] = useState(false);
  const [message, setMessage] = useState<{ text: string; ok: boolean } | null>(null);

  const trimmed = value.trim();
  const isOk = trimmed === original || trimmed === verified;
  /** 실시간 검사: 형식·금지어·도배 (지금 쓰는 닉네임이면 생략) */
  const liveError = trimmed && trimmed !== original ? validateNickname(trimmed) : null;

  async function check() {
    const invalid = validateNickname(trimmed);
    if (invalid) {
      setMessage({ text: invalid, ok: false });
      return;
    }
    setChecking(true);
    try {
      const supabase = createClient();
      const [taken, blocked] = await Promise.all([
        isNicknameTaken(supabase, trimmed, userId),
        isNicknameBlocked(supabase, trimmed),
      ]);
      setMessage(
        blocked
          ? { text: BLOCKED_NICKNAME_MESSAGE, ok: false }
          : taken
            ? { text: "이미 사용 중인 닉네임이에요.", ok: false }
            : { text: "사용할 수 있는 닉네임이에요.", ok: true },
      );
      onVerified(taken || blocked ? null : trimmed);
    } catch {
      setMessage({ text: "확인 중 문제가 생겼어요. 다시 시도해 주세요.", ok: false });
    } finally {
      setChecking(false);
    }
  }

  return (
    <div>
      <div className="flex gap-2">
        <input
          value={value}
          onChange={(e) => {
            onChange(e.target.value);
            setMessage(null);
          }}
          maxLength={12}
          placeholder="닉네임"
          className="h-12 min-w-0 flex-1 rounded-xl border border-gray-300 px-4 text-base outline-none focus:border-orange-500"
        />
        <button
          type="button"
          onClick={check}
          disabled={checking || isOk || !trimmed || !!liveError}
          className="h-12 shrink-0 rounded-xl border border-gray-300 px-4 text-sm font-medium text-gray-700 active:bg-gray-50 disabled:text-gray-300"
        >
          {checking ? "확인 중…" : "중복 확인"}
        </button>
      </div>
      <p
        className={`mt-2 text-xs ${
          liveError ? "text-red-500" : message ? (message.ok ? "text-green-600" : "text-red-500") : "text-gray-400"
        }`}
      >
        {liveError ??
          message?.text ??
          (trimmed === original ? "지금 쓰는 닉네임이에요. 원하면 바꿀 수 있어요." : NICKNAME_RULE)}
      </p>
    </div>
  );
}
