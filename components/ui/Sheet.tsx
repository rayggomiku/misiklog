"use client";

import { useEffect, type ReactNode } from "react";

/**
 * 공용 바텀시트 (맛플리 Sheet 를 기준으로 통합). 새 시트는 이것을 쓴다.
 *  - 430px 프레임 안에서 아래에서 올라오고, 바깥(어두운 영역) 탭 · Esc 로 닫힌다
 *  - 높이는 화면의 85% 까지, 넘치면 시트 안에서 스크롤
 *
 * 화면 위에 뜨는 것들의 z-index 순서 (겹칠 때 기준):
 *   z-20~40  화면 안 고정 요소(상단 탭 · 지도 시트)  <  z-50 하단 탭바
 *   < z-[60]~[70] 예전 개별 시트 · 팝업  <  z-[80] 공용 시트(Sheet)  <  z-[85] 로그인 안내  <  z-[90] 토스트
 */
export const SHEET_Z = "z-[80]";

export default function Sheet({
  title,
  onClose,
  children,
  /** 제목 오른쪽에 붙일 것 (예: 닫기 버튼) */
  headerAction,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
  headerAction?: ReactNode;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div
      className={`fixed inset-0 ${SHEET_Z} mx-auto flex max-w-[430px] flex-col justify-end bg-black/40`}
      role="dialog"
      aria-modal
      aria-label={title}
    >
      <button type="button" aria-label="닫기" onClick={onClose} className="flex-1 cursor-default" />
      <div className="max-h-[85dvh] animate-[sheet-up_0.22s_ease-out] overflow-y-auto rounded-t-3xl bg-white px-5 pb-[calc(1rem+env(safe-area-inset-bottom))] pt-5">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-lg font-bold text-gray-900">{title}</h2>
          {headerAction}
        </div>
        {children}
      </div>
    </div>
  );
}
