"use client";

import { useState } from "react";
import { Check } from "lucide-react";
import type { Place } from "@/lib/places";
import { saveExternalLink, useExternalLinks } from "@/lib/externalLinksClient";
import ExternalLinkSheet from "@/components/place/ExternalLinkSheet";

const CHIP = "h-8 shrink-0 rounded-full px-3 text-xs font-semibold disabled:opacity-50";

/**
 * 지도 버튼 아래 한 줄 — "카카오맵 '애슐리퀸즈 동아쇼핑점'으로 연결돼요. 맞나요? [맞아요] [수정]".
 * [맞아요] 는 그 연결을 DB 에 확정(다음부터 모든 사람이 바로 상세로, 외부 API 재호출 없음), [수정] 은 지도 연결 수정 시트.
 * 아직 찾는 중이면 아무것도 보이지 않는다. 로그인이 필요하면 onRequireLogin 으로 안내.
 */
export default function ExternalLinkCheck({
  place,
  onRequireLogin,
}: {
  place: Place;
  onRequireLogin?: (message: string) => void;
}) {
  const { links, ready } = useExternalLinks(place);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const info = links.info;
  if (!ready || !info) return null;

  async function confirm() {
    if (busy) return;
    setBusy(true);
    setNotice(null);
    const result = await saveExternalLink(place, { provider: "kakao", action: "confirm" }, links);
    setBusy(false);
    if (result.ok) setNotice("고마워요! 이제 바로 이 매장으로 열려요.");
    else if (result.needLogin && onRequireLogin) onRequireLogin(result.message);
    else setNotice(result.message);
  }

  return (
    <>
      <div className="mt-2 flex min-h-8 items-center gap-1.5 text-xs text-gray-500">
        {info.kakaoVerified ? (
          <p className="flex min-w-0 flex-1 items-center gap-1">
            <Check size={13} className="shrink-0 text-gray-400" />
            <span className="truncate">{notice ?? "확인된 지도 연결이에요"}</span>
          </p>
        ) : info.kakaoId ? (
          <p className="min-w-0 flex-1 truncate">
            {notice ?? (
              <>
                카카오맵 <span className="font-medium text-gray-700">‘{info.kakaoName ?? place.name}’</span>(으)로 연결돼요. 맞나요?
              </>
            )}
          </p>
        ) : (
          <p className="min-w-0 flex-1 truncate">{notice ?? "지도 앱에서 검색 결과로 열려요"}</p>
        )}
        {info.kakaoId && !info.kakaoVerified && (
          <button type="button" onClick={confirm} disabled={busy} className={`${CHIP} bg-gray-900 text-white active:bg-gray-700`}>
            맞아요
          </button>
        )}
        <button
          type="button"
          onClick={() => setSheetOpen(true)}
          className={`${CHIP} bg-gray-100 text-gray-700 active:bg-gray-200`}
        >
          {info.kakaoId || info.naverVerified ? "수정" : "매장 연결"}
        </button>
      </div>

      {sheetOpen && (
        <ExternalLinkSheet
          place={place}
          links={links}
          onClose={() => setSheetOpen(false)}
          onRequireLogin={onRequireLogin}
          onSaved={(message) => {
            setSheetOpen(false);
            setNotice(message);
          }}
        />
      )}
    </>
  );
}
