"use client";

import { useState } from "react";
import { Copy, Smartphone } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { cleanCode, CODE_LENGTH, mfaErrorMessage } from "@/lib/mfa";

/** 인증 앱에 보이는 6자리 입력 → 확인되면 이번 로그인이 2단계 인증 완료(aal2)로 올라간다 */
export function CodeForm({ factorId, submitLabel, onVerified }: { factorId: string; submitLabel: string; onVerified: () => void }) {
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const { error } = await createClient().auth.mfa.challengeAndVerify({ factorId, code });
    if (error) {
      console.error("[mfa] 인증번호 확인 실패", error.code);
      setBusy(false);
      setCode("");
      return setError(mfaErrorMessage(error));
    }
    onVerified();
  }

  return (
    <form onSubmit={submit}>
      <input
        value={code}
        onChange={(e) => setCode(cleanCode(e.target.value))}
        inputMode="numeric"
        autoComplete="one-time-code"
        aria-label="인증번호 6자리"
        placeholder="000000"
        className="h-14 w-full rounded-xl border border-gray-200 bg-white text-center text-2xl font-semibold tracking-[0.35em] outline-none placeholder:text-gray-300 focus:border-orange-400"
      />
      {error && (
        <p role="alert" className="mt-2 text-sm text-red-600">
          {error}
        </p>
      )}
      <button
        type="submit"
        disabled={busy || code.length !== CODE_LENGTH}
        className="mt-3 h-12 w-full rounded-xl bg-orange-500 text-[15px] font-semibold text-white active:bg-orange-600 disabled:bg-gray-300"
      >
        {busy ? "확인 중…" : submitLabel}
      </button>
    </form>
  );
}

/** 인증 앱 새로 등록: [등록 시작] → QR·설정 키 → 6자리 확인 */
export function EnrollForm({ startLabel, onVerified }: { startLabel: string; onVerified: () => void }) {
  const [factor, setFactor] = useState<{ id: string; qr: string; secret: string; uri: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  async function start() {
    setBusy(true);
    setError(null);
    const { mfa } = createClient().auth;
    // 등록하다 그만둔 것(미확인)은 지우고 새로 시작한다
    const { data: list } = await mfa.listFactors();
    for (const f of list?.all ?? []) if (f.status === "unverified") await mfa.unenroll({ factorId: f.id });
    const { data, error } = await mfa.enroll({
      factorType: "totp",
      issuer: "스푼마크 운영",
      friendlyName: `인증 앱 ${new Date().toLocaleString("ko-KR")}`, // 이름은 계정 안에서 겹칠 수 없다
    });
    setBusy(false);
    if (error) {
      console.error("[mfa] 등록 시작 실패", error.code);
      return setError(mfaErrorMessage(error));
    }
    setFactor({ id: data.id, qr: data.totp.qr_code, secret: data.totp.secret, uri: data.totp.uri });
  }

  async function copySecret() {
    if (!factor) return;
    try {
      await navigator.clipboard.writeText(factor.secret);
      setCopied(true);
    } catch {
      setError("복사하지 못했어요. 설정 키를 길게 눌러 복사해 주세요.");
    }
  }

  if (!factor) {
    return (
      <>
        <button
          type="button"
          onClick={start}
          disabled={busy}
          className="h-12 w-full rounded-xl bg-orange-500 text-[15px] font-semibold text-white active:bg-orange-600 disabled:bg-gray-300"
        >
          {busy ? "준비 중…" : startLabel}
        </button>
        {error && (
          <p role="alert" className="mt-2 text-sm text-red-600">
            {error}
          </p>
        )}
      </>
    );
  }

  return (
    <div>
      <p className="text-sm font-bold text-gray-900">1. 인증 앱에 추가하기</p>
      <p className="mt-1 text-[13px] leading-relaxed text-gray-500">다른 기기의 인증 앱으로 QR 을 찍거나, 이 휴대폰에서 바로 열어 주세요.</p>
      {/* eslint-disable-next-line @next/next/no-img-element -- 인증 서버가 준 data: SVG */}
      <img src={factor.qr} alt="인증 앱 등록 QR 코드" width={180} height={180} className="mx-auto mt-3 rounded-xl bg-white" />
      <a
        href={factor.uri}
        className="mt-3 flex h-11 items-center justify-center gap-1.5 rounded-xl border border-gray-200 bg-white text-sm font-semibold text-gray-700 active:bg-gray-50"
      >
        <Smartphone size={16} /> 이 휴대폰의 인증 앱으로 열기
      </a>
      <button
        type="button"
        onClick={copySecret}
        className="mt-2 flex min-h-11 w-full items-center gap-2 rounded-xl bg-gray-50 px-3.5 py-2.5 text-left active:bg-gray-100"
      >
        <span className="min-w-0 flex-1 select-all break-all font-mono text-[13px] text-gray-700">{factor.secret}</span>
        <span className="flex shrink-0 items-center gap-1 text-xs font-semibold text-gray-500">
          <Copy size={14} /> {copied ? "복사됨" : "설정 키 복사"}
        </span>
      </button>
      <p className="mt-1.5 text-[12px] text-red-500">QR 과 설정 키는 비밀번호와 같아요. 캡처하거나 공유하지 마세요.</p>
      {error && (
        <p role="alert" className="mt-2 text-sm text-red-600">
          {error}
        </p>
      )}
      <p className="mb-2 mt-5 text-sm font-bold text-gray-900">2. 앱에 보이는 6자리 입력하기</p>
      <CodeForm factorId={factor.id} submitLabel="등록 마치기" onVerified={onVerified} />
    </div>
  );
}
