"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Check } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { BLOCKED_NICKNAME_MESSAGE, NICKNAME_RULE, isBlockedNicknameError, validateNickname } from "@/lib/nickname";
import {
  NICKNAME_LOCKED_MESSAGE,
  fetchUserSanctions,
  isNicknameLockedError,
  type ActiveSanction,
} from "@/lib/sanctions";
import SanctionNotice from "@/components/SanctionNotice";

const TERMS = [
  {
    key: "service",
    label: "[필수] 이용약관 동의",
    body: "스푼마크 서비스 이용에 관한 기본 약관입니다. 회원은 타인의 권리를 침해하거나 허위 리뷰를 작성해서는 안 되며, 위반 시 이용이 제한될 수 있습니다.",
  },
  {
    key: "privacy",
    label: "[필수] 개인정보처리방침 동의",
    body: "소셜 로그인 식별자, 프로필 이미지, 닉네임, 작성한 리뷰를 서비스 제공 목적으로 수집·이용하며, 회원탈퇴 시 즉시 파기합니다.",
  },
] as const;

type TermKey = (typeof TERMS)[number]["key"];

export default function OnboardingPage() {
  const router = useRouter();
  const [userId, setUserId] = useState<string | null>(null);
  const [nickname, setNickname] = useState("");
  const [agreed, setAgreed] = useState<Record<TermKey, boolean>>({ service: false, privacy: false });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** 운영자가 건 닉네임 변경 제한 — 있으면 지금 닉네임 그대로 약관 동의만 저장 */
  const [nicknameLock, setNicknameLock] = useState<ActiveSanction | null>(null);

  useEffect(() => {
    const supabase = createClient();
    (async () => {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return router.replace("/login");
      const [{ data }, sanctions] = await Promise.all([
        supabase.from("users").select("nickname, agreed_terms").eq("id", user.id).maybeSingle(),
        fetchUserSanctions(supabase, user.id),
      ]);
      if (data?.agreed_terms) return router.replace("/");
      // 닉네임이 아직 없으면 바꾸는 게 아니라 처음 정하는 것 (DB 도 허용)
      setNicknameLock(data?.nickname ? sanctions.nickname : null);
      setUserId(user.id);
      setNickname(data?.nickname ?? "");
    })();
  }, [router]);

  const allAgreed = agreed.service && agreed.privacy;
  const trimmed = nickname.trim();
  // 닉네임은 중복 허용 → 형식(2~12자 등) + 금지어·도배만 실시간 확인 (변경 제한 중이면 검사하지 않음)
  const nicknameError = nicknameLock || trimmed === "" ? null : validateNickname(trimmed);
  const nicknameOk = !!nicknameLock || (trimmed !== "" && nicknameError === null);
  const canSubmit = allAgreed && nicknameOk && !saving;

  async function submit() {
    if (!userId || !canSubmit) return;
    const invalid = nicknameLock ? null : validateNickname(trimmed);
    if (invalid) return setError(invalid);
    setSaving(true);
    setError(null);
    const { error } = await createClient()
      .from("users")
      .update(nicknameLock ? { agreed_terms: true } : { nickname: trimmed, agreed_terms: true })
      .eq("id", userId);
    if (error) {
      setError(
        isNicknameLockedError(error)
          ? NICKNAME_LOCKED_MESSAGE
          : isBlockedNicknameError(error)
            ? BLOCKED_NICKNAME_MESSAGE
            : "저장하지 못했어요. 다시 시도해 주세요.",
      );
      setSaving(false);
      return;
    }
    router.replace("/");
    router.refresh();
  }

  if (!userId) {
    return <p className="p-5 text-sm text-gray-400">불러오는 중…</p>;
  }

  return (
    <section className="flex min-h-[calc(100dvh-4rem)] flex-col px-5 pb-8 pt-10">
      <h1 className="text-2xl font-bold leading-snug">
        환영해요!
        <br />
        시작하기 전에 확인해 주세요
      </h1>

      <div className="mt-8">
        <h2 className="mb-2 text-sm font-semibold text-gray-700">닉네임</h2>
        <input
          value={nickname}
          onChange={(e) => setNickname(e.target.value)}
          maxLength={12}
          placeholder="닉네임"
          disabled={!!nicknameLock}
          className="h-12 w-full rounded-xl border border-gray-300 px-4 text-base outline-none focus:border-orange-500 disabled:bg-gray-50 disabled:text-gray-500"
        />
        {nicknameLock ? (
          <SanctionNotice type="nickname" sanction={nicknameLock} className="mt-2" />
        ) : (
          <p className={`mt-2 text-xs ${nicknameError ? "text-red-500" : "text-gray-400"}`}>
            {nicknameError ?? `자동으로 정해진 닉네임이에요. 원하면 바꿀 수 있어요. (${NICKNAME_RULE})`}
          </p>
        )}
      </div>

      <div className="mt-8">
        <h2 className="mb-2 text-sm font-semibold text-gray-700">약관 동의</h2>
        <button
          type="button"
          onClick={() => setAgreed({ service: !allAgreed, privacy: !allAgreed })}
          className="flex w-full items-center gap-3 rounded-xl bg-gray-50 px-4 py-4 text-left text-base font-semibold active:bg-gray-100"
        >
          <CheckIcon on={allAgreed} />
          전체 동의
        </button>
        <ul className="mt-2">
          {TERMS.map((t) => (
            <li key={t.key}>
              <details className="group">
                <summary className="flex cursor-pointer list-none items-center gap-3 px-4 py-3">
                  <span
                    role="checkbox"
                    aria-checked={agreed[t.key]}
                    onClick={(e) => {
                      e.preventDefault();
                      setAgreed((a) => ({ ...a, [t.key]: !a[t.key] }));
                    }}
                    className="flex flex-1 items-center gap-3 text-sm"
                  >
                    <CheckIcon on={agreed[t.key]} />
                    {t.label}
                  </span>
                  <span className="text-xs text-gray-400 underline">보기</span>
                </summary>
                <p className="mx-4 mb-3 rounded-lg bg-gray-50 p-3 text-xs leading-relaxed text-gray-500">{t.body}</p>
              </details>
            </li>
          ))}
        </ul>
      </div>

      <div className="mt-auto pt-8">
        {error && <p className="mb-3 text-sm text-red-500">{error}</p>}
        <button
          onClick={submit}
          disabled={!canSubmit}
          className="h-14 w-full rounded-xl bg-orange-500 text-base font-semibold text-white active:bg-orange-600 disabled:bg-gray-200 disabled:text-gray-400"
        >
          {saving ? "저장 중…" : "시작하기"}
        </button>
      </div>
    </section>
  );
}

function CheckIcon({ on }: { on: boolean }) {
  return (
    <span
      className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full border ${
        on ? "border-orange-500 bg-orange-500 text-white" : "border-gray-300 text-transparent"
      }`}
    >
      <Check size={14} strokeWidth={3} />
    </span>
  );
}
