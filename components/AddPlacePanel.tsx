"use client";

import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent } from "react";
import { Camera, ExternalLink, Search, X } from "lucide-react";
import { CATEGORIES, type Category } from "@/lib/categories";
import { compressImage } from "@/lib/imageCompress";
import { HOURS_MAX, hoursSearchQuery, hoursSearchUrl } from "@/components/place/BusinessHours";
import type { CoordAddress } from "@/lib/kakao";

const ADDRESS_MAX = 200;

export type NewPlaceInput = {
  name: string;
  category: Category;
  /** 지번주소 (핀 위치로 자동 입력 · 수정 가능, 비우면 "") */
  address: string;
  /** 도로명주소 (핀 위치로 자동 입력 · 수정 가능, 비우면 "") */
  roadAddress: string;
  /** 매장 대표 사진 (선택, 이미 압축된 JPEG) */
  photo: Blob | null;
  /** 영업시간 (선택, 앞뒤 공백 제거 · 비우면 null) */
  businessHours: string | null;
};

/** 패널 높이 단계: 최소(제목 줄만 — 지도 거의 전체) · 축소(상호명·카테고리·등록 버튼) · 펼침(모든 입력 항목) */
export type AddPanelMode = "min" | "compact" | "expanded";
const MODES: AddPanelMode[] = ["min", "compact", "expanded"];

type Props = {
  initialName: string;
  /** 가운데 핀이 있는 동네 (예: "성동구 성수동2가", 모르면 null) — 영업시간 확인 검색어용 */
  pinRegion?: string | null;
  /** 가운데 핀 좌표의 지번·도로명 주소 (undefined = 조회 중, 못 찾은 칸은 null) — 주소 칸 자동 입력 */
  pinAddress?: CoordAddress;
  /** 높이 단계 — MapView 가 관리 (처음엔 펼침, 지도를 끌면 최소) */
  mode: AddPanelMode;
  onModeChange: (mode: AddPanelMode) => void;
  onCancel: () => void;
  /** 저장 실패 시 에러 문구를 돌려준다 */
  onSubmit: (input: NewPlaceInput) => Promise<string | null>;
};

/** 확장 상태 최대 높이 = 지도 영역의 72% */
const EXPANDED_RATIO = 0.72;
/** 이만큼(px) 넘게 끌면 끈 방향으로 스냅, 덜 끌었으면 가까운 쪽으로 */
const SNAP_DISTANCE = 24;
/** 이만큼(px) 안 움직였으면 드래그가 아니라 탭 */
const TAP_SLOP = 5;

/**
 * 장소 직접 등록 패널. 지도 가운데 고정 핀(MapView 가 그림)이 등록 위치가 된다.
 * 높이 3단계: 최소(제목 줄만 — 지도를 거의 전부 보며 핀 맞추기) ↔ 축소(상호명·카테고리·등록 버튼) ↔ 펼침(모든 입력 항목, 내부 스크롤).
 * 처음엔 펼침. 상단(손잡이·제목)을 위아래로 끌어 가까운 단계로, 탭하면 펼침 ↔ 최소. 입력 칸에 포커스하면 펼침,
 * 지도를 끌기 시작하면 최소(MapView). 등록 버튼 줄은 최소가 아닐 때 항상 아래 고정.
 * 패널은 자기 높이만큼만 지도를 덮으므로 그 위 지도는 그대로 끌어서 움직일 수 있다.
 */
export default function AddPlacePanel({
  initialName,
  pinRegion = null,
  pinAddress,
  mode,
  onModeChange,
  onCancel,
  onSubmit,
}: Props) {
  const [name, setName] = useState(initialName);
  const [category, setCategory] = useState<Category | null>(null);
  // 주소: 직접 고치기 전(null)엔 핀 위치 주소를 그대로 따라가고, 고친 칸은 핀을 옮겨도 유지
  const [addressEdit, setAddressEdit] = useState<string | null>(null);
  const [roadEdit, setRoadEdit] = useState<string | null>(null);
  const address = addressEdit ?? pinAddress?.address ?? "";
  const roadAddress = roadEdit ?? pinAddress?.roadAddress ?? "";
  const addressLoading = pinAddress === undefined;
  const [hours, setHours] = useState("");
  const [photo, setPhoto] = useState<{ blob: Blob; previewUrl: string } | null>(null);
  const [photoBusy, setPhotoBusy] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // ── 높이 조절 (축소 ↔ 확장) ──
  /** 끄는 중인 높이(px). null 이면 스냅 상태 높이 사용 */
  const [dragHeight, setDragHeight] = useState<number | null>(null);
  const [heights, setHeights] = useState<Record<AddPanelMode, number> | null>(null);
  const expanded = mode === "expanded";
  const sectionRef = useRef<HTMLElement>(null);
  const handleRef = useRef<HTMLDivElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const compactRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const footerRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<{ startY: number; startHeight: number; moved: boolean } | null>(null);

  // 최소 = 손잡이·제목 줄 / 축소 = + 상호명·카테고리 + 버튼 줄 / 펼침 = 전체 내용 (지도 영역 72% 이내)
  useLayoutEffect(() => {
    const section = sectionRef.current;
    const parent = section?.parentElement;
    if (!section || !parent) return;
    const measure = () => {
      const handle = handleRef.current?.offsetHeight ?? 0;
      const footer = footerRef.current?.offsetHeight ?? 0;
      const compact = handle + (compactRef.current?.offsetHeight ?? 0) + footer;
      const full = handle + (contentRef.current?.offsetHeight ?? 0) + footer;
      const expandedHeight = Math.max(compact, Math.min(full, Math.round(parent.clientHeight * EXPANDED_RATIO)));
      setHeights((prev) =>
        prev && prev.min === handle && prev.compact === compact && prev.expanded === expandedHeight
          ? prev
          : { min: handle, compact, expanded: expandedHeight },
      );
    };
    measure();
    const observer = new ResizeObserver(measure);
    [parent, handleRef.current, compactRef.current, contentRef.current, footerRef.current].forEach(
      (el) => el && observer.observe(el),
    );
    return () => observer.disconnect();
  }, []);

  const snapHeight = heights?.[mode];
  const panelHeight = dragHeight ?? snapHeight;
  const clampHeight = (h: number) => (heights ? Math.min(heights.expanded, Math.max(heights.min, h)) : h);

  // 접히면(손잡이·지도 드래그 모두) 맨 위로 — 상호명·카테고리가 보이게
  useEffect(() => {
    if (!expanded && bodyRef.current) bodyRef.current.scrollTop = 0;
  }, [expanded]);

  function onHandlePointerDown(e: PointerEvent<HTMLDivElement>) {
    if (!heights || snapHeight === undefined) return;
    dragRef.current = { startY: e.clientY, startHeight: snapHeight, moved: false };
    e.currentTarget.setPointerCapture(e.pointerId);
  }

  function onHandlePointerMove(e: PointerEvent<HTMLDivElement>) {
    const drag = dragRef.current;
    if (!drag || !heights) return;
    const dy = e.clientY - drag.startY;
    if (!drag.moved && Math.abs(dy) < TAP_SLOP) return;
    drag.moved = true;
    setDragHeight(clampHeight(drag.startHeight - dy));
  }

  function onHandlePointerUp(e: PointerEvent<HTMLDivElement>) {
    const drag = dragRef.current;
    dragRef.current = null;
    if (!drag || !heights) return;
    if (!drag.moved) {
      onModeChange(expanded ? "min" : "expanded"); // 탭 → 펼침 ↔ 최소
      return;
    }
    const dy = e.clientY - drag.startY;
    const height = clampHeight(drag.startHeight - dy);
    // 놓은 높이에서 가장 가까운 단계. 단, 충분히 끌었는데 제자리면 끈 방향으로 한 단계
    const from = MODES.indexOf(mode);
    let to = MODES.reduce(
      (best, m, i) => (Math.abs(heights[m] - height) < Math.abs(heights[MODES[best]] - height) ? i : best),
      0,
    );
    if (dy < -SNAP_DISTANCE && to <= from) to = Math.min(from + 1, MODES.length - 1);
    if (dy > SNAP_DISTANCE && to >= from) to = Math.max(from - 1, 0);
    onModeChange(MODES[to]);
    setDragHeight(null);
  }

  function onHandlePointerCancel() {
    dragRef.current = null;
    setDragHeight(null);
  }

  const trimmed = name.trim();
  // 영업시간 확인 검색어 재료: 주소를 입력했으면 그 주소의 동네, 아니면 가운데 핀 위치 동네
  const trimmedAddress = address.trim();
  const trimmedRoad = roadAddress.trim();
  const searchTarget = {
    name: trimmed,
    address: trimmedAddress || (trimmedRoad ? null : pinRegion),
    road_address: trimmedRoad || null,
  };
  const canSubmit = trimmed.length > 0 && category !== null && !saving && !photoBusy;

  async function onPickPhoto(file: File | undefined) {
    if (!file) return;
    setPhotoBusy(true);
    setError(null);
    try {
      const blob = await compressImage(file);
      if (photo) URL.revokeObjectURL(photo.previewUrl);
      setPhoto({ blob, previewUrl: URL.createObjectURL(blob) });
    } catch {
      setError("이 사진은 사용할 수 없어요. 다른 사진을 골라 주세요.");
    } finally {
      setPhotoBusy(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  }

  function removePhoto() {
    if (photo) URL.revokeObjectURL(photo.previewUrl);
    setPhoto(null);
  }

  async function submit() {
    if (!canSubmit) return;
    setSaving(true);
    setError(null);
    const message = await onSubmit({
      name: trimmed,
      category: category!,
      address: trimmedAddress,
      roadAddress: trimmedRoad,
      photo: photo?.blob ?? null,
      businessHours: hours.trim() || null,
    });
    if (message) {
      setError(message);
      setSaving(false);
    }
  }

  return (
    <section
      ref={sectionRef}
      aria-label="장소 직접 등록"
      className="absolute inset-x-0 bottom-0 z-40 flex animate-[sheet-up_0.22s_ease-out] flex-col overflow-hidden rounded-t-3xl bg-white shadow-[0_-4px_20px_rgba(0,0,0,0.12)]"
      style={{
        height: panelHeight,
        transition: dragHeight === null ? "height 0.25s ease-out" : "none",
      }}
    >
      {/* 드래그 영역(손잡이 + 제목 전체): 위아래로 끌거나 탭해서 축소 ↔ 확장 */}
      <div
        ref={handleRef}
        onPointerDown={onHandlePointerDown}
        onPointerMove={onHandlePointerMove}
        onPointerUp={onHandlePointerUp}
        onPointerCancel={onHandlePointerCancel}
        className="shrink-0 cursor-grab touch-none select-none px-5 pb-1 active:cursor-grabbing"
      >
        {/* 키보드용 (마우스·터치 탭은 위 pointer 처리에서 전환) */}
        <button
          type="button"
          aria-expanded={expanded}
          aria-label={expanded ? "등록 패널 접기" : "등록 패널 펼치기"}
          onClick={(e) => e.detail === 0 && onModeChange(expanded ? "min" : "expanded")}
          className="mx-auto flex h-6 w-16 items-center justify-center rounded-full"
        >
          <span className="h-1.5 w-10 rounded-full bg-gray-300" />
        </button>
        <h2 className="text-base font-bold">장소 직접 등록</h2>
        <p className="mt-0.5 text-xs text-gray-500">
          지도를 움직여 가운데 핀을 가게 위치에 맞춰 주세요.
          <span className="text-gray-400"> · {mode === "min" ? "위로 올려 정보 입력" : "아래로 내려 지도 보기"}</span>
        </p>
      </div>

      <div
        ref={bodyRef}
        onFocusCapture={(e) => {
          // 글자 입력 칸에 포커스하면 펼친다 (카테고리 칩 탭으로는 펼치지 않음)
          const tag = (e.target as HTMLElement).tagName;
          if (!expanded && (tag === "INPUT" || tag === "TEXTAREA")) onModeChange("expanded");
        }}
        className={`min-h-0 flex-1 overscroll-contain ${expanded ? "overflow-y-auto" : "overflow-hidden"}`}
      >
        <div ref={contentRef} className="px-5 pb-3">
          {/* 축소 상태에서도 보이는 부분 */}
          <div ref={compactRef} className="pb-1">
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={50}
              placeholder="상호명 (필수)"
              className="mt-2 h-12 w-full rounded-xl border border-gray-300 px-4 text-base outline-none focus:border-orange-500"
            />

            <div className="-mx-5 mt-2 flex gap-2 overflow-x-auto px-5 pb-1 [scrollbar-width:none]">
              {CATEGORIES.map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setCategory(c)}
                  aria-pressed={category === c}
                  className={`h-9 shrink-0 rounded-full border px-4 text-sm ${
                    category === c ? "border-orange-500 bg-orange-500 font-semibold text-white" : "border-gray-200 bg-white text-gray-700"
                  }`}
                >
                  {c}
                </button>
              ))}
            </div>
          </div>

          {/* 주소: 핀 위치로 자동 입력, 직접 고칠 수 있음 (비어 있어도 좌표만으로 등록 가능) */}
          <div className="mt-3 flex items-center justify-between">
            <p className="text-sm font-semibold text-gray-800">
              주소{" "}
              <span className="font-normal text-gray-400">
                {addressLoading ? "· 핀 위치 주소 찾는 중…" : "· 핀 위치로 자동 입력"}
              </span>
            </p>
            {(addressEdit !== null || roadEdit !== null) && (
              <button
                type="button"
                onClick={() => {
                  setAddressEdit(null);
                  setRoadEdit(null);
                }}
                className="h-8 shrink-0 rounded-full px-2 text-xs font-medium text-orange-600 active:bg-orange-50"
              >
                핀 주소로 되돌리기
              </button>
            )}
          </div>
          {!addressLoading && !pinAddress?.address && !pinAddress?.roadAddress && addressEdit === null && roadEdit === null && (
            <p className="mt-0.5 text-xs text-gray-500">이 위치의 주소를 찾지 못했어요. 비워 두어도 핀 위치로 등록돼요.</p>
          )}

          {/* 대표 사진(선택) + 도로명주소 / 지번주소 */}
          <div className="mt-2 flex gap-2">
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => onPickPhoto(e.target.files?.[0])}
            />
            {photo ? (
              <div className="relative h-12 w-12 shrink-0">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={photo.previewUrl} alt="대표 사진" className="h-12 w-12 rounded-xl object-cover" />
                <button
                  type="button"
                  aria-label="대표 사진 빼기"
                  onClick={removePhoto}
                  className="absolute -right-1.5 -top-1.5 flex h-6 w-6 items-center justify-center rounded-full bg-black/70 text-white"
                >
                  <X size={14} />
                </button>
              </div>
            ) : (
              <button
                type="button"
                aria-label="대표 사진 추가 (선택)"
                onClick={() => fileInputRef.current?.click()}
                disabled={photoBusy}
                className="flex h-12 w-12 shrink-0 flex-col items-center justify-center rounded-xl border border-dashed border-gray-300 text-gray-500 active:bg-gray-50"
              >
                <Camera size={18} />
                <span className="text-[10px] leading-none">{photoBusy ? "처리 중" : "사진"}</span>
              </button>
            )}
            <input
              value={roadAddress}
              onChange={(e) => setRoadEdit(e.target.value)}
              maxLength={ADDRESS_MAX}
              aria-label="도로명주소"
              placeholder={addressLoading && roadEdit === null ? "주소 찾는 중…" : "도로명주소 (선택)"}
              className="h-12 min-w-0 flex-1 rounded-xl border border-gray-300 px-4 text-base outline-none focus:border-orange-500"
            />
          </div>
          <input
            value={address}
            onChange={(e) => setAddressEdit(e.target.value)}
            maxLength={ADDRESS_MAX}
            aria-label="지번주소"
            placeholder={addressLoading && addressEdit === null ? "주소 찾는 중…" : "지번주소 (선택)"}
            className="mt-2 h-12 w-full rounded-xl border border-gray-300 px-4 text-base outline-none focus:border-orange-500"
          />

          {/* 영업시간(선택) */}
          <label htmlFor="add-place-hours" className="mt-3 block text-sm font-semibold text-gray-800">
            영업시간 <span className="font-normal text-gray-400">(선택)</span>
          </label>
          <p className="mt-0.5 text-xs text-gray-500">매장 안내문이나 검색 결과에서 영업시간을 확인한 뒤 입력해 주세요.</p>
          {/* 확인용 검색 (새 탭): "{상호명} {동네} 영업시간" — 동네는 입력한 주소, 없으면 가운데 핀 위치 */}
          <a
            href={trimmed ? hoursSearchUrl(searchTarget) : undefined}
            target="_blank"
            rel="noopener noreferrer"
            aria-disabled={!trimmed}
            className={`mt-2 flex h-11 w-full items-center gap-2 rounded-xl border border-gray-200 bg-gray-50 px-3.5 ${
              trimmed ? "active:bg-gray-100" : "pointer-events-none opacity-50"
            }`}
          >
            <Search size={15} className="shrink-0 text-gray-500" />
            <span className="shrink-0 text-sm font-semibold text-gray-800">검색해서 영업시간 확인</span>
            <span className="min-w-0 flex-1 truncate text-right text-xs text-gray-400">
              {trimmed ? hoursSearchQuery(searchTarget) : "상호명을 먼저 입력해 주세요"}
            </span>
            <ExternalLink size={13} className="shrink-0 text-gray-400" />
          </a>
          <textarea
            id="add-place-hours"
            value={hours}
            onChange={(e) => setHours(e.target.value)}
            maxLength={HOURS_MAX}
            rows={2}
            placeholder="예: 매일 11:30 - 22:00 / 브레이크타임 15:00 - 17:00 / 월요일 휴무"
            className="mt-2 w-full resize-none rounded-xl border border-gray-300 px-4 py-3 text-base leading-snug outline-none focus:border-orange-500"
          />
        </div>
      </div>

      {/* 버튼 줄: 높이와 상관없이 항상 아래에 */}
      <div ref={footerRef} className="shrink-0 border-t border-gray-100 px-5 pb-4 pt-3">
        {error && <p className="mb-2 text-sm text-red-500">{error}</p>}

        <div className="flex gap-2">
          <button
            type="button"
            onClick={onCancel}
            className="h-12 flex-1 rounded-xl border border-gray-300 text-sm font-medium active:bg-gray-50"
          >
            취소
          </button>
          <button
            type="button"
            onClick={submit}
            disabled={!canSubmit}
            className="h-12 flex-[2] rounded-xl bg-orange-500 text-sm font-semibold text-white active:bg-orange-600 disabled:bg-gray-200 disabled:text-gray-400"
          >
            {saving ? "등록 중…" : "이 위치로 등록"}
          </button>
        </div>
      </div>
    </section>
  );
}
