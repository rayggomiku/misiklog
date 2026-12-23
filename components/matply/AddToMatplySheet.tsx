"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Check, Plus } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { fetchMatplies, MATPLY_MAX, matplyErrorMessage, type MatplyCard } from "@/lib/matply";
import { PRIMARY, Sheet } from "@/components/matply/ui";

/** 가게 상세 [맛플리에 담기]: 내 맛플리 여러 개에 한 번에 */
export default function AddToMatplySheet({ placeId, placeName, onClose, onDone }: {
  placeId: string;
  placeName: string;
  onClose: () => void;
  onDone: (message: string) => void;
}) {
  const [items, setItems] = useState<MatplyCard[] | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    const supabase = createClient();
    Promise.all([fetchMatplies(supabase, "draft", { limit: 50 }), fetchMatplies(supabase, "mine", { limit: 50 })])
      .then(([draft, mine]) => !cancelled && setItems([...draft, ...mine]))
      .catch((e) => {
        console.error("[matply] 내 맛플리 조회 실패", e);
        if (cancelled) return;
        setItems([]);
        setError(matplyErrorMessage(e, "내 맛플리를 불러오지 못했어요."));
      });
    return () => {
      cancelled = true;
    };
  }, []);

  async function submit() {
    if (busy || picked.size === 0) return;
    setBusy(true);
    const { data, error } = await createClient().rpc("add_place_to_matplies", { p_place_id: placeId, p_matply_ids: [...picked], p_is_sponsored: false });
    setBusy(false);
    if (error) {
      console.error("[matply] 가게 담기 실패", error);
      return setError(matplyErrorMessage(error, "담지 못했어요. 다시 시도해 주세요."));
    }
    onDone(data ? `맛플리 ${data}개에 담았어요` : "이미 담겨 있어요");
  }

  return (
    <Sheet title="맛플리에 담기" onClose={onClose}>
      <p className="mt-0.5 truncate text-sm text-gray-500">{placeName}</p>
      <Link href={`/matply/new?placeId=${placeId}`} className="mt-4 flex h-12 items-center gap-2 rounded-xl bg-orange-50 px-4 text-[15px] font-bold text-orange-700 active:bg-orange-100">
        <Plus size={18} /> 새 맛플리 만들기
      </Link>
      {items === null ? (
        <div className="mt-2 h-24 animate-pulse rounded-xl bg-gray-100" />
      ) : (
        <ul className="mt-2 max-h-[34dvh] overflow-y-auto">
          {items.map((m) => {
            const already = m.place_ids?.includes(placeId) ?? false;
            const full = m.place_count >= MATPLY_MAX;
            const on = picked.has(m.id);
            return (
              <li key={m.id}>
                <button
                  type="button"
                  role="checkbox"
                  aria-checked={on || already}
                  disabled={already || full}
                  onClick={() => setPicked((prev) => { const next = new Set(prev); if (!next.delete(m.id)) next.add(m.id); return next; })}
                  className="flex min-h-13 w-full items-center gap-3 py-2 text-left disabled:opacity-50"
                >
                  <span className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-md border ${on || already ? "border-orange-500 bg-orange-500 text-white" : "border-gray-300 text-transparent"}`}><Check size={15} strokeWidth={3} /></span>
                  <span className="min-w-0 flex-1 truncate text-[15px] font-semibold">{m.title || "제목 없는 임시저장"}</span>
                  <span className="shrink-0 text-xs text-gray-500">{already ? "담겨 있어요" : full ? "50곳이 찼어요" : `${m.place_count}곳`}</span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {items && items.length > 0 && (
        <>
          <button type="button" onClick={submit} disabled={busy || picked.size === 0} className={`mt-4 w-full ${PRIMARY}`}>
            {busy ? "담는 중…" : "담기"}
          </button>
        </>
      )}
      {error && <p role="alert" className="mt-3 text-sm text-red-600">{error}</p>}
    </Sheet>
  );
}
