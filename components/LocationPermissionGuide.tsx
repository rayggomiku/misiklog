"use client";

import { MapPinOff } from "lucide-react";

/**
 * 위치 권한을 거절했을 때 다시 켜는 방법 안내 모달.
 * 브라우저는 한 번 거절한 권한을 앱에서 다시 물어볼 수 없어서, 설정에서 직접 켜도록 안내한다.
 */
export default function LocationPermissionGuide({ onClose }: { onClose: () => void }) {
  return (
    <div
      className="fixed inset-0 z-[70] mx-auto flex max-w-[430px] items-end justify-center bg-black/40 sm:items-center"
      role="dialog"
      aria-modal
      aria-label="위치 권한 켜는 방법"
      onClick={onClose}
    >
      <div
        className="w-full rounded-t-3xl bg-white px-6 pb-[calc(1.5rem+env(safe-area-inset-bottom))] pt-6 sm:mx-6 sm:rounded-3xl"
        onClick={(e) => e.stopPropagation()}
      >
        <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-orange-50 text-orange-500">
          <MapPinOff size={24} />
        </span>
        <h2 className="mt-4 text-lg font-bold">위치 권한이 꺼져 있어요</h2>
        <p className="mt-1.5 text-sm leading-relaxed text-gray-500">
          내 주변 식당과 거리를 보려면 브라우저 설정에서 위치를 허용해 주세요.
        </p>
        <ol className="mt-4 space-y-2.5 text-[13px] leading-relaxed text-gray-700">
          <li className="rounded-xl bg-gray-50 px-4 py-3">
            <b className="text-gray-900">iPhone (Safari)</b>
            <br />
            주소창의 <b>ᴀA</b> → 웹사이트 설정 → 위치 → <b>허용</b>
            <br />
            안 되면 설정 앱 → 개인정보 보호 → 위치 서비스 → Safari 웹사이트 → <b>앱을 사용하는 동안</b>
          </li>
          <li className="rounded-xl bg-gray-50 px-4 py-3">
            <b className="text-gray-900">Android (Chrome)</b>
            <br />
            주소창 왼쪽 자물쇠(설정) 아이콘 → 권한 → 위치 → <b>허용</b>
          </li>
          <li className="rounded-xl bg-gray-50 px-4 py-3">
            <b className="text-gray-900">PC</b>
            <br />
            주소창 왼쪽 아이콘 → 위치 → <b>허용</b> 후 새로고침
          </li>
        </ol>
        <button
          type="button"
          onClick={onClose}
          className="mt-5 h-12 w-full rounded-xl bg-gray-900 text-sm font-semibold text-white active:bg-black"
        >
          확인
        </button>
      </div>
    </div>
  );
}
