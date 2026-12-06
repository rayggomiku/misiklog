"use client";

import { useState } from "react";
import { ExternalLink, Pencil, Plus, Trash2, UtensilsCrossed } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { kakaoMapUrl, naverMapUrl, type Place } from "@/lib/places";
import { formatPrice, normalizeMenuName, type PlaceMenu } from "@/lib/placeMenus";
import MenuFormSheet from "@/components/place/MenuFormSheet";
import MenuPhotoStrip from "@/components/place/MenuPhotoStrip";

/** 메뉴 한 줄 (홈 탭 미리보기와 공용) */
export function MenuRow({ menu, recommendCount }: { menu: PlaceMenu; recommendCount: number }) {
  return (
    <div className="min-w-0 flex-1">
      <p className="flex items-center gap-1.5">
        <span className="truncate text-[15px] font-semibold">{menu.name}</span>
        {recommendCount > 0 && (
          <span className="shrink-0 rounded-full bg-orange-500 px-1.5 py-0.5 text-[10px] font-bold leading-none text-white">
            추천 {recommendCount}
          </span>
        )}
      </p>
      {menu.note && <p className="mt-0.5 truncate text-xs text-gray-500">{menu.note}</p>}
      <p className={`mt-1 text-sm ${menu.price === null ? "text-gray-400" : "font-bold text-gray-900"}`}>
        {formatPrice(menu.price)}
      </p>
    </div>
  );
}

/** [메뉴] 탭: 로그인한 유저라면 누구나 메뉴·가격을 추가·수정·삭제 (함께 고치는 메뉴판, menus_open_edit.sql) */
export default function PlaceMenuTab({
  place,
  menus,
  recommendCounts,
  myId,
  onChange,
  onRequireLogin,
  onToast,
}: {
  place: Place;
  /** 이미 정렬된 목록 (추천 많은 순 → 최신순) */
  menus: PlaceMenu[];
  recommendCounts: Map<string, number>;
  myId: string | null | undefined;
  onChange: (menus: PlaceMenu[]) => void;
  onRequireLogin: (message: string) => void;
  onToast: (message: string) => void;
}) {
  /** null = 닫힘, "new" = 추가, PlaceMenu = 수정 */
  const [editing, setEditing] = useState<PlaceMenu | "new" | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);

  function openAdd() {
    if (myId === undefined) return;
    if (myId === null) return onRequireLogin("메뉴를 추가하려면 로그인해 주세요.");
    setEditing("new");
  }

  function openEdit(menu: PlaceMenu) {
    if (myId === undefined) return;
    if (myId === null) return onRequireLogin("메뉴를 고치려면 로그인해 주세요.");
    setEditing(menu);
  }

  function askDelete(menu: PlaceMenu) {
    if (myId === undefined) return;
    if (myId === null) return onRequireLogin("메뉴를 지우려면 로그인해 주세요.");
    setConfirmDelete(menu.id);
  }

  async function remove(menu: PlaceMenu) {
    if (!myId) return;
    setDeleting(true);
    // 지워진 행을 돌려받아 확인 (권한 정책에 막히면 에러 없이 0행이 된다)
    const { data, error } = await createClient().from("place_menus").delete().eq("id", menu.id).select("id");
    setDeleting(false);
    setConfirmDelete(null);
    if (error || !data?.length) {
      console.error("[PlaceMenuTab] 메뉴 삭제 실패", error ?? "권한 정책에 막힘 (menus_open_edit.sql 실행 필요)");
      return onToast(error ? "삭제하지 못했어요. 다시 시도해 주세요." : "이 메뉴를 지울 권한이 없어요. (DB 업데이트 필요)");
    }
    onChange(menus.filter((m) => m.id !== menu.id));
    onToast("메뉴를 삭제했어요");
  }

  const takenNames = (except?: PlaceMenu) =>
    new Set(menus.filter((m) => m.id !== except?.id).map((m) => normalizeMenuName(m.name)));

  return (
    <div className="px-5 pb-8 pt-5">
      {/* 메뉴판 사진 제보 (+ AI 메뉴 읽기) */}
      <MenuPhotoStrip
        placeId={place.id}
        myId={myId}
        menus={menus}
        onMenusAdded={(added) => onChange([...added, ...menus])}
        onRequireLogin={onRequireLogin}
        onToast={onToast}
      />

      <div className="flex items-center justify-between">
        <h3 className="text-base font-bold">
          메뉴 <span className="text-sm font-medium text-gray-400">{menus.length || ""}</span>
        </h3>
        {menus.length > 0 && (
          <button
            type="button"
            onClick={openAdd}
            className="flex h-9 items-center gap-1 rounded-full border border-gray-300 px-3 text-sm font-medium text-gray-800 active:bg-gray-50"
          >
            <Plus size={16} /> 메뉴 추가
          </button>
        )}
      </div>

      {menus.length === 0 ? (
        <div className="mt-3 rounded-2xl bg-gray-50 px-4 py-8 text-center">
          <UtensilsCrossed size={26} className="mx-auto text-gray-300" />
          <p className="mt-3 text-sm leading-relaxed text-gray-600">
            아직 등록된 메뉴가 없어요.
            <br />첫 메뉴와 가격을 알려주세요!
          </p>
          <button
            type="button"
            onClick={openAdd}
            className="mx-auto mt-4 flex h-11 items-center gap-1 rounded-full bg-orange-500 px-5 text-sm font-semibold text-white active:bg-orange-600"
          >
            <Plus size={16} /> 메뉴 추가하기
          </button>
          <div className="mt-4 flex justify-center gap-2">
            <ExternalMenuLink href={naverMapUrl(place)} label="네이버에서 메뉴 보기" />
            <ExternalMenuLink href={kakaoMapUrl(place)} label="카카오에서 보기" />
          </div>
        </div>
      ) : (
        <ul className="mt-2 divide-y divide-gray-100">
          {menus.map((m) => {
            return (
              <li key={m.id} className="flex items-start gap-2 py-4">
                <MenuRow menu={m} recommendCount={recommendCounts.get(normalizeMenuName(m.name)) ?? 0} />
                {/* 수정·삭제: 누구나 (비로그인은 눌렀을 때 로그인 안내) */}
                {confirmDelete === m.id ? (
                    <div className="flex shrink-0 gap-1">
                      <button
                        type="button"
                        onClick={() => setConfirmDelete(null)}
                        className="h-9 rounded-full border border-gray-300 px-3 text-xs font-medium active:bg-gray-50"
                      >
                        취소
                      </button>
                      <button
                        type="button"
                        onClick={() => remove(m)}
                        disabled={deleting}
                        className="h-9 rounded-full bg-red-500 px-3 text-xs font-semibold text-white disabled:opacity-60"
                      >
                        삭제
                      </button>
                    </div>
                  ) : (
                    <div className="-mr-2 flex shrink-0">
                      <button
                        type="button"
                        onClick={() => openEdit(m)}
                        aria-label={`${m.name} 수정`}
                        className="flex h-10 w-10 items-center justify-center rounded-full text-gray-500 active:bg-gray-100"
                      >
                        <Pencil size={16} />
                      </button>
                      <button
                        type="button"
                        onClick={() => askDelete(m)}
                        aria-label={`${m.name} 삭제`}
                        className="flex h-10 w-10 items-center justify-center rounded-full text-gray-400 active:bg-gray-100"
                      >
                        <Trash2 size={16} />
                      </button>
                    </div>
                  )}
              </li>
            );
          })}
        </ul>
      )}
      {menus.length > 0 && (
        <p className="mt-2 text-xs leading-relaxed text-gray-400">
          메뉴와 가격은 스푼마크 유저들이 함께 등록·수정하는 정보예요. 틀린 곳이 있으면 직접 고쳐 주세요.
        </p>
      )}

      {editing && (
        <MenuFormSheet
          placeId={place.id}
          menu={editing === "new" ? undefined : editing}
          takenNames={takenNames(editing === "new" ? undefined : editing)}
          onClose={() => setEditing(null)}
          onSaved={(saved) => {
            onChange(editing === "new" ? [saved, ...menus] : menus.map((m) => (m.id === saved.id ? saved : m)));
            onToast(editing === "new" ? "메뉴를 추가했어요" : "메뉴를 수정했어요");
            setEditing(null);
          }}
        />
      )}
    </div>
  );
}

export function ExternalMenuLink({ href, label }: { href: string; label: string }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className="flex h-9 items-center gap-1 rounded-full border border-gray-200 bg-white px-3 text-xs font-medium text-gray-700 active:bg-gray-100"
    >
      {label} <ExternalLink size={12} />
    </a>
  );
}
