"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { ShieldCheck } from "lucide-react";
import type { Factor } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/client";
import { mfaErrorMessage } from "@/lib/mfa";
import { CodeForm, EnrollForm } from "@/components/admin/MfaForms";

/** 운영자 화면 앞 2단계 인증: 등록한 인증 앱이 있으면 6자리 확인, 없으면 등록. 끝나면 서버가 권한을 다시 확인한다 */
export default function MfaGate() {
  const router = useRouter();
  const [factors, setFactors] = useState<Factor[] | null>(null);
  const [factorId, setFactorId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    createClient()
      .auth.mfa.listFactors()
      .then(({ data, error }) => {
        if (cancelled) return;
        if (error) return setError(mfaErrorMessage(error));
        setFactors(data.totp);
        setFactorId(data.totp[0]?.id ?? null);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const done = () => router.refresh();

  return (
    <div className="px-5 pt-10">
      <ShieldCheck size={36} className="mx-auto text-orange-500" />
      <h2 className="mt-3 text-center text-lg font-bold text-gray-900">
        {factors?.length === 0 ? "2단계 인증을 등록해 주세요" : "2단계 인증이 필요해요"}
      </h2>
      <p className="mb-6 mt-1.5 break-keep text-center text-sm leading-relaxed text-gray-500">
        {factors?.length === 0
          ? "운영자 화면은 인증 앱을 등록한 계정만 쓸 수 있어요. 1분이면 끝나요."
          : "인증 앱에 보이는 6자리 숫자를 입력해 주세요."}
      </p>
      {error ? (
        <p role="alert" className="rounded-xl bg-red-50 px-4 py-3 text-sm text-red-600">
          {error}
        </p>
      ) : factors === null ? (
        <div className="h-28 animate-pulse rounded-2xl bg-white" />
      ) : factorId ? (
        <>
          {factors.length > 1 && (
            <select
              value={factorId}
              onChange={(e) => setFactorId(e.target.value)}
              aria-label="인증 앱 고르기"
              className="mb-3 h-11 w-full rounded-xl border border-gray-200 bg-white px-3 text-sm"
            >
              {factors.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.friendly_name ?? "인증 앱"}
                </option>
              ))}
            </select>
          )}
          <CodeForm key={factorId} factorId={factorId} submitLabel="확인" onVerified={done} />
        </>
      ) : (
        <EnrollForm startLabel="인증 앱 등록 시작" onVerified={done} />
      )}
    </div>
  );
}
