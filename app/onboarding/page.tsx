"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Check } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { loginHref, nextFromUrl } from "@/lib/loginNext";
import { BLOCKED_NICKNAME_MESSAGE, NICKNAME_RULE, isBlockedNicknameError, validateNickname } from "@/lib/nickname";
import {
  NICKNAME_LOCKED_MESSAGE,
  fetchUserSanctions,
  isNicknameLockedError,
  type ActiveSanction,
} from "@/lib/sanctions";
import SanctionNotice from "@/components/SanctionNotice";
import { PolicySheet } from "@/components/PolicyDocument";
import { PRIVACY_POLICY, TERMS_OF_SERVICE, type PolicyDoc } from "@/lib/terms";

/** 필수 동의 항목 — 요약 한 줄 + [전문 보기] (전문은 lib/terms.ts, /terms · /privacy 와 같은 내용) */
const TERMS: { key: "service" | "privacy"; label: string; summary: string; doc: PolicyDoc }[] = [
  {
    key: "service",
    label: "[필수] 이용약관 동의",
    summary: "직접 경험한 내용만 기록하고, 허위·어뷰징·권리 침해 게시물은 제한될 수 있어요.",
    doc: TERMS_OF_SERVICE,
  },
  {
    key: "privacy",
    label: "[필수] 개인정보 수집·이용 동의",
    summary: "로그인 정보·닉네임·기록을 서비스 제공에 쓰고, 탈퇴하면 바로 파기해요. 현재 위치는 저장하지 않아요.",
    doc: PRIVACY_POLICY,
  },
];

type TermKey = (typeof TERMS)[number]["key"];

/** 동의 기록 칸이 아직 없는 DB (terms_consent.sql 미실행) */
/** 가입을 마친 직후 첫 화면: 빠른 별점 (별점 기준표 → 위치 권한 순으로 안내, components/WriteForm.tsx) */
const FIRST_RUN_PATH = "/write?quick=1";

const isMissingConsentColumns =(error: { code?: string } | null) =>
  !!error && (error.code === "42703" || error.code === "PGRST204");

export default function OnboardingPage() {
  const router = useRouter();
  const [userId, setUserId] = useState<string | null>(null);
  const [nickname, setNickname] = useState("");
  const [agreed, setAgreed] = useState<Record<TermKey, boolean>>({ service: false, privacy: false });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** 운영자가 건 닉네임 변경 제한 — 있으면 지금 닉네임 그대로 약관 동의만 저장 */
  const [nicknameLock, setNicknameLock] = useState<ActiveSanction | null>(null);
  /** [전문 보기] 로 연 문서 */
  const [viewing, setViewing] = useState<PolicyDoc | null>(null);

  useEffect(() => {
    const supabase = createClient();
    (async () => {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return router.replace(loginHref(nextFromUrl()));
      const [{ data }, sanctions] = await Promise.all([
        supabase.from("users").select("nickname, agreed_terms").eq("id", user.id).maybeSingle(),
        fetchUserSanctions(supabase, user.id),
      ]);
      if (data?.agreed_terms) return router.replace(nextFromUrl() ?? "/");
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
    const supabase = createClient();
    const base = nicknameLock ? { agreed_terms: true } : { nickname: trimmed, agreed_terms: true };
    // 동의한 문서 버전도 함께 저장 — 동의 시각은 DB 트리거가 now() 로 기록 (supabase/terms_consent.sql)
    const consent = { terms_version: TERMS_OF_SERVICE.version, privacy_version: PRIVACY_POLICY.version };
    let { error } = await supabase.from("users").update({ ...base, ...consent }).eq("id", userId);
    // 동의 기록 칸이 아직 없는 DB 면 가입은 막지 않고 기존처럼 저장
    if (isMissingConsentColumns(error)) {
      console.warn("[onboarding] 동의 기록 칸 없음 — terms_consent.sql 실행 필요", error);
      ({ error } = await supabase.from("users").update(base).eq("id", userId));
    }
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
    // 로그인 전에 보던 화면이 있으면 그리로, 없으면(홈에서 바로 가입) 홈 대신 첫 빠른 별점으로
    router.replace(nextFromUrl() ?? FIRST_RUN_PATH);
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
            <li key={t.key} className="flex items-start gap-1 py-1">
              <button
                type="button"
                role="checkbox"
                aria-checked={agreed[t.key]}
                onClick={() => setAgreed((a) => ({ ...a, [t.key]: !a[t.key] }))}
                className="flex min-h-12 min-w-0 flex-1 items-start gap-3 rounded-xl px-4 py-2.5 text-left active:bg-gray-50"
              >
                <CheckIcon on={agreed[t.key]} />
                <span className="min-w-0">
                  <span className="block text-sm text-gray-900">{t.label}</span>
                  <span className="mt-0.5 block text-xs leading-relaxed text-gray-400">{t.summary}</span>
                </span>
              </button>
              <button
                type="button"
                onClick={() => setViewing(t.doc)}
                aria-label={`${t.doc.title} 전문 보기`}
                className="mt-1 h-10 shrink-0 rounded-lg px-2 text-xs text-gray-500 underline underline-offset-2 active:bg-gray-100"
              >
                전문 보기
              </button>
            </li>
          ))}
        </ul>
        <p className="mt-2 px-4 text-[11px] leading-relaxed text-gray-400">
          만 14세 이상만 가입할 수 있어요. 동의한 버전과 시각이 기록되며, 약관은 설정 &gt; 안내에서 언제든 다시 볼 수 있어요.
        </p>
      </div>
      {viewing && <PolicySheet doc={viewing} onClose={() => setViewing(null)} />}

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
