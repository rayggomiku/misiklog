"use client";

import type { ReactNode } from "react";
import { useRouter } from "next/navigation";
import { ArrowLeft } from "lucide-react";

/** 운영자 화면 공통 틀: 뒤로가기 헤더 + 본문 */
export default function AdminShell({ title, children }: { title: string; children: ReactNode }) {
  const router = useRouter();
  function goBack() {
    if (window.history.length > 1) router.back();
    else router.push("/settings");
  }
  return (
    <div className="min-h-full bg-gray-50 pb-10">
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
      {children}
    </div>
  );
}
