"use client";

import type { ReactNode } from "react";
import { useRouter } from "next/navigation";
import { ArrowLeft, X } from "lucide-react";
import type { PolicyDoc } from "@/lib/terms";

/** 약관 · 방침 본문 (페이지 · 온보딩 전문 보기 시트 공용) */
export function PolicyBody({ doc }: { doc: PolicyDoc }) {
  return (
    <article>
      <p className="text-xs text-gray-400">
        시행일 {doc.effective} · 버전 {doc.version}
      </p>
      {doc.intro && <p className="mt-3 text-sm leading-relaxed text-gray-600">{doc.intro}</p>}
      {doc.sections.map((s) => (
        <section key={s.heading} className="mt-6">
          <h2 className="text-[15px] font-bold text-gray-900">{s.heading}</h2>
          <p className="mt-2 whitespace-pre-line break-keep text-sm leading-relaxed text-gray-600">{s.body}</p>
        </section>
      ))}
    </article>
  );
}

/** 안내 페이지 공통 틀 (/terms · /privacy · /licenses): 뒤로가기 헤더 + 본문 */
export function InfoPageShell({ title, children }: { title: string; children: ReactNode }) {
  const router = useRouter();
  function goBack() {
    if (window.history.length > 1) router.back();
    else router.push("/settings");
  }
  return (
    <div className="min-h-full bg-white pb-10">
      <header className="sticky top-0 z-30 flex h-14 items-center gap-1 border-b border-gray-100 bg-white/90 px-2 backdrop-blur-md">
        <button
          type="button"
          onClick={goBack}
          aria-label="뒤로가기"
          className="flex h-11 w-11 items-center justify-center rounded-full text-gray-700 active:bg-gray-100"
        >
          <ArrowLeft size={22} />
        </button>
        <h1 className="text-base font-bold">{title}</h1>
      </header>
      <div className="px-5 pt-5">{children}</div>
    </div>
  );
}

/** 전체 화면 시트로 문서 보기 (온보딩 [전문 보기] — 입력 중인 닉네임·체크 상태를 잃지 않게 페이지 이동 대신) */
export function PolicySheet({ doc, onClose }: { doc: PolicyDoc; onClose: () => void }) {
  return (
    <div
      className="fixed inset-0 z-[70] mx-auto flex max-w-[430px] animate-[sheet-up_0.22s_ease-out] flex-col bg-white"
      role="dialog"
      aria-modal
      aria-label={doc.title}
    >
      <header className="flex h-14 shrink-0 items-center justify-between border-b border-gray-100 pl-5 pr-2 pt-[env(safe-area-inset-top)]">
        <h2 className="text-base font-bold">{doc.title}</h2>
        <button
          type="button"
          onClick={onClose}
          aria-label="닫기"
          className="flex h-11 w-11 items-center justify-center rounded-full text-gray-500 active:bg-gray-100"
        >
          <X size={22} />
        </button>
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto px-5 pb-[calc(2rem+env(safe-area-inset-bottom))] pt-5">
        <PolicyBody doc={doc} />
      </div>
    </div>
  );
}
