"use client";

import { useRouter } from "next/navigation";
import { currentPath, loginHref } from "@/lib/loginNext";

/** 로그인이 필요한 기능을 비로그인 상태로 눌렀을 때 띄우는 안내. 로그인하면 next(없으면 지금 화면)로 돌아온다 */
export default function LoginRequiredDialog({
  message,
  next,
  onClose,
}: {
  message: string;
  /** 로그인 후 열 주소 — 지금 주소만으로는 보던 화면을 되살릴 수 없을 때만 (예: 지도에서 연 매장) */
  next?: string;
  onClose: () => void;
}) {
  const router = useRouter();

  function goLogin() {
    const href = loginHref(next ?? currentPath());
    onClose(); // 로그인하지 않고 뒤로 왔을 때 이 안내가 그대로 떠 있지 않게
    router.push(href);
  }

  return (
    <div className="absolute inset-0 z-[60] flex items-center justify-center bg-black/40 px-8" role="dialog" aria-modal>
      <div className="w-full max-w-[340px] rounded-2xl bg-white p-6">
        <h2 className="text-lg font-bold">로그인이 필요해요</h2>
        <p className="mt-2 text-sm leading-relaxed text-gray-500">{message}</p>
        <div className="mt-6 flex gap-2">
          <button onClick={onClose} className="h-12 flex-1 rounded-xl border border-gray-300 text-sm font-medium active:bg-gray-50">
            취소
          </button>
          <button
            onClick={goLogin}
            className="h-12 flex-1 rounded-xl bg-orange-500 text-sm font-semibold text-white active:bg-orange-600"
          >
            로그인하기
          </button>
        </div>
      </div>
    </div>
  );
}
