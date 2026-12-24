"use client";

import { useCallback, useEffect, useState } from "react";
import { KeyRound, ShieldCheck } from "lucide-react";
import type { Factor } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/client";
import { mfaErrorMessage } from "@/lib/mfa";
import { EnrollForm } from "@/components/admin/MfaForms";

/** 운영자 보안: 등록한 인증 앱 확인 · 예비 추가 · 삭제 (마지막 하나는 삭제 불가) */
export default function SecurityAdmin() {
  const [factors, setFactors] = useState<Factor[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  /** 등록을 마치면 폼을 처음 상태로 되돌리기 위한 key */
  const [round, setRound] = useState(0);

  const load = useCallback(async () => {
    const { data, error } = await createClient().auth.mfa.listFactors();
    if (error) return setError(mfaErrorMessage(error));
    setFactors(data.totp);
  }, []);

  useEffect(() => {
    load(); // eslint-disable-line react-hooks/set-state-in-effect -- 처음 한 번 목록 불러오기
  }, [load]);

  async function remove(factorId: string) {
    setBusy(true);
    setError(null);
    const { error } = await createClient().auth.mfa.unenroll({ factorId });
    setBusy(false);
    setConfirmId(null);
    if (error) return setError(mfaErrorMessage(error));
    await load();
  }

  return (
    <div className="space-y-3 px-4 pt-4">
      <p className="flex items-center gap-2 rounded-xl bg-emerald-50 px-4 py-3 text-sm text-emerald-700">
        <ShieldCheck size={16} className="shrink-0" /> 2단계 인증을 마친 상태예요.
      </p>
      {error && (
        <p role="alert" className="rounded-xl bg-red-50 px-4 py-3 text-sm text-red-600">
          {error}
        </p>
      )}

      <section className="rounded-2xl bg-white px-4 py-4">
        <h2 className="text-sm font-bold text-gray-900">등록한 인증 앱</h2>
        {factors === null ? (
          !error && <div className="mt-3 h-12 animate-pulse rounded-xl bg-gray-100" />
        ) : (
          <ul className="mt-2 divide-y divide-gray-100">
            {factors.map((f) => (
              <li key={f.id} className="flex min-h-14 items-center gap-3">
                <KeyRound size={18} className="shrink-0 text-gray-400" />
                <span className="min-w-0 flex-1 truncate text-sm text-gray-900">{f.friendly_name ?? "인증 앱"}</span>
                {factors.length > 1 && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => (confirmId === f.id ? remove(f.id) : setConfirmId(f.id))}
                    className={`h-11 shrink-0 rounded-lg px-3 text-sm ${confirmId === f.id ? "bg-red-500 font-semibold text-white" : "text-gray-500 active:bg-gray-100"}`}
                  >
                    {confirmId === f.id ? "정말 삭제" : "삭제"}
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="rounded-2xl bg-white px-4 py-4">
        <h2 className="text-sm font-bold text-gray-900">예비 인증 앱 추가</h2>
        <p className="mb-3 mt-1 break-keep text-[13px] leading-relaxed text-gray-500">
          휴대폰을 잃어버려도 들어올 수 있도록 다른 기기에 하나 더 등록해 두세요.
        </p>
        <EnrollForm
          key={round}
          startLabel="예비 인증 앱 등록"
          onVerified={() => {
            setRound((n) => n + 1);
            load();
          }}
        />
      </section>
    </div>
  );
}
