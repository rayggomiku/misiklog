"use client";

import { useEffect, useMemo, useState } from "react";
import { Check, Loader2, Plus, Sparkles, X } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { MENU_COLUMNS, MENU_NAME_MAX, normalizeMenuName, type PlaceMenu } from "@/lib/placeMenus";
import { requestMenuExtraction } from "@/lib/menuPhotos";

type Row = { key: number; checked: boolean; name: string; price: string };

const MAX_PRICE = 10_000_000;
const digits = (s: string) => s.replace(/[^\d]/g, "").slice(0, 8);
const toPrice = (s: string) => {
  const n = Number(digits(s));
  return s && Number.isFinite(n) && n > 0 && n <= MAX_PRICE ? n : null;
};
const showPrice = (s: string) => (digits(s) ? Number(digits(s)).toLocaleString("ko-KR") : "");

/**
 * 메뉴판 사진을 올린 뒤: AI 가 읽은 메뉴 목록을 유저가 검토·수정해서 place_menus 에 일괄 등록.
 * 사진은 이미 올라간 상태 — [메뉴판 사진만 올리기]는 이 창만 닫는다.
 */
export default function MenuExtractReviewModal({
  placeId,
  image,
  existingMenus,
  onClose,
  onSaved,
}: {
  placeId: string;
  /** 방금 올린 메뉴판 사진 (압축된 JPEG) */
  image: Blob;
  /** 이미 등록된 메뉴 (같은 이름은 자동으로 건너뜀) */
  existingMenus: PlaceMenu[];
  onClose: () => void;
  /** 새로 등록된 메뉴들 */
  onSaved: (added: PlaceMenu[], skipped: number) => void;
}) {
  const [phase, setPhase] = useState<"loading" | "ready">("loading");
  const [rows, setRows] = useState<Row[]>([]);
  const [notice, setNotice] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [nextKey, setNextKey] = useState(1000);

  const taken = useMemo(() => new Set(existingMenus.map((m) => normalizeMenuName(m.name))), [existingMenus]);
  const previewUrl = useMemo(() => URL.createObjectURL(image), [image]);
  useEffect(() => () => URL.revokeObjectURL(previewUrl), [previewUrl]);

  useEffect(() => {
    let cancelled = false;
    requestMenuExtraction(image).then(({ menus, error: err }) => {
      if (cancelled) return;
      setRows(
        menus.map((m, i) => ({
          key: i,
          // 이미 있는 메뉴는 기본 해제
          checked: !taken.has(normalizeMenuName(m.name)),
          name: m.name,
          price: m.price === null ? "" : String(m.price),
        })),
      );
      setNotice(err ?? (menus.length === 0 ? "메뉴를 찾지 못했어요. 직접 추가해 주세요." : null));
      setPhase("ready");
    });
    return () => {
      cancelled = true;
    };
    // 이미지 한 장당 한 번만 읽는다
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [image]);

  const update = (key: number, patch: Partial<Row>) =>
    setRows((list) => list.map((r) => (r.key === key ? { ...r, ...patch } : r)));

  function addRow() {
    setRows((list) => [...list, { key: nextKey, checked: true, name: "", price: "" }]);
    setNextKey((k) => k + 1);
  }

  const selected = rows.filter((r) => r.checked && r.name.trim());

  async function save() {
    setSaving(true);
    setError(null);
    // 이미 있는 이름 · 목록 안에서 겹치는 이름은 건너뛴다
    const seen = new Set(taken);
    const toInsert: { place_id: string; name: string; price: number | null }[] = [];
    let skipped = 0;
    for (const r of selected) {
      const name = r.name.replace(/\s+/g, " ").trim().slice(0, MENU_NAME_MAX);
      const key = normalizeMenuName(name);
      if (seen.has(key)) {
        skipped++;
        continue;
      }
      seen.add(key);
      toInsert.push({ place_id: placeId, name, price: toPrice(r.price) });
    }
    if (toInsert.length === 0) {
      setSaving(false);
      onSaved([], skipped);
      return;
    }

    const supabase = createClient();
    const bulk = await supabase.from("place_menus").insert(toInsert).select(MENU_COLUMNS).overrideTypes<PlaceMenu[], { merge: false }>();
    let added: PlaceMenu[] = bulk.data ?? [];
    if (bulk.error) {
      if (bulk.error.code !== "23505") {
        console.error("[MenuExtract] 메뉴 일괄 등록 실패", bulk.error);
        setError("메뉴를 등록하지 못했어요. 다시 시도해 주세요.");
        setSaving(false);
        return;
      }
      // 그 사이 누가 같은 메뉴를 등록함 → 한 개씩 넣으며 중복만 건너뛴다
      added = [];
      for (const row of toInsert) {
        const { data, error: e } = await supabase.from("place_menus").insert(row).select(MENU_COLUMNS).single().overrideTypes<PlaceMenu, { merge: false }>();
        if (data) added.push(data);
        else if (e?.code === "23505") skipped++;
        else console.error("[MenuExtract] 메뉴 등록 실패", e);
      }
    }
    setSaving(false);
    onSaved(added, skipped);
  }

  return (
    <div className="fixed inset-0 z-[70] mx-auto flex max-w-[430px] flex-col justify-end bg-black/40" role="dialog" aria-modal aria-label="메뉴판에서 메뉴 등록">
      <div className="flex max-h-[88dvh] flex-col rounded-t-3xl bg-white pb-[env(safe-area-inset-bottom)]">
        <header className="flex shrink-0 items-center gap-3 px-5 pb-3 pt-5">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={previewUrl} alt="올린 메뉴판" className="h-12 w-12 shrink-0 rounded-lg object-cover" />
          <div className="min-w-0 flex-1">
            <h2 className="flex items-center gap-1 text-base font-bold">
              <Sparkles size={16} className="text-orange-500" /> 메뉴판에서 메뉴 등록
            </h2>
            <p className="text-xs text-gray-500">AI가 읽은 내용이에요. 틀린 글자·가격은 고쳐 주세요.</p>
          </div>
          <button type="button" onClick={onClose} aria-label="닫기" className="-mr-2 flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-gray-500 active:bg-gray-100">
            <X size={20} />
          </button>
        </header>

        <div className="min-h-[160px] flex-1 overflow-y-auto px-5">
          {phase === "loading" ? (
            <div className="flex flex-col items-center justify-center py-14 text-sm text-gray-500">
              <Loader2 size={28} className="animate-spin text-orange-500" />
              <p className="mt-3">AI가 메뉴판을 읽고 있어요...</p>
              <p className="mt-1 text-xs text-gray-400">사진은 이미 올라갔어요</p>
            </div>
          ) : (
            <>
              {notice && <p className="mb-2 rounded-xl bg-gray-50 px-3 py-2.5 text-sm text-gray-600">{notice}</p>}
              <ul className="divide-y divide-gray-100">
                {rows.map((r) => {
                  const dupe = taken.has(normalizeMenuName(r.name));
                  return (
                    <li key={r.key} className="flex items-center gap-2 py-2">
                      <button
                        type="button"
                        role="checkbox"
                        aria-checked={r.checked}
                        aria-label={`${r.name || "새 메뉴"} 선택`}
                        onClick={() => update(r.key, { checked: !r.checked })}
                        className="flex h-10 w-8 shrink-0 items-center justify-center"
                      >
                        <span className={`flex h-5 w-5 items-center justify-center rounded-md border ${r.checked ? "border-orange-500 bg-orange-500 text-white" : "border-gray-300 bg-white"}`}>
                          {r.checked && <Check size={14} strokeWidth={3} />}
                        </span>
                      </button>
                      <div className="min-w-0 flex-1">
                        <input
                          value={r.name}
                          onChange={(e) => update(r.key, { name: e.target.value })}
                          maxLength={MENU_NAME_MAX}
                          placeholder="메뉴 이름"
                          className={`h-10 w-full rounded-lg border px-2.5 text-[15px] outline-none focus:border-orange-500 ${r.checked ? "border-gray-200" : "border-gray-100 text-gray-400"}`}
                        />
                        {dupe && r.name.trim() && <p className="mt-0.5 text-[11px] text-gray-400">이미 등록된 메뉴예요 (건너뛰어요)</p>}
                      </div>
                      <div className="relative w-[96px] shrink-0">
                        <input
                          value={showPrice(r.price)}
                          onChange={(e) => update(r.key, { price: digits(e.target.value) })}
                          inputMode="numeric"
                          placeholder="가격"
                          aria-label="가격(원)"
                          className={`h-10 w-full rounded-lg border pl-2.5 pr-6 text-right text-[15px] tabular-nums outline-none focus:border-orange-500 ${r.checked ? "border-gray-200" : "border-gray-100 text-gray-400"}`}
                        />
                        <span className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-xs text-gray-400">원</span>
                      </div>
                    </li>
                  );
                })}
              </ul>
              <button
                type="button"
                onClick={addRow}
                className="mb-2 mt-1 flex h-11 w-full items-center justify-center gap-1 rounded-xl border border-dashed border-gray-300 text-sm text-gray-600 active:bg-gray-50"
              >
                <Plus size={16} /> 메뉴 직접 추가
              </button>
            </>
          )}
        </div>

        <footer className="shrink-0 border-t border-gray-100 px-5 pb-3 pt-3">
          {error && <p className="mb-2 text-sm text-red-500">{error}</p>}
          <button
            type="button"
            onClick={save}
            disabled={phase === "loading" || saving || selected.length === 0}
            className="h-12 w-full rounded-xl bg-orange-500 text-base font-semibold text-white active:bg-orange-600 disabled:bg-gray-200 disabled:text-gray-400"
          >
            {saving ? "등록하는 중…" : `선택한 메뉴 등록하기${selected.length ? ` (${selected.length})` : ""}`}
          </button>
          <button type="button" onClick={onClose} disabled={saving} className="mt-1 h-11 w-full rounded-xl text-sm text-gray-500 active:bg-gray-50">
            메뉴판 사진만 올리기
          </button>
        </footer>
      </div>
    </div>
  );
}
