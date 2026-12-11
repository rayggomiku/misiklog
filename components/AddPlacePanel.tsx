"use client";

import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent } from "react";
import { Camera, Crosshair, ExternalLink, Search, X } from "lucide-react";
import { CATEGORIES, type Category } from "@/lib/categories";
import { compressImage } from "@/lib/imageCompress";
import { HOURS_MAX } from "@/components/place/BusinessHours";

const ADDRESS_MAX = 200;

/** 주소 확인용 검색 (새 탭): 입력한 상호명만 그대로 검색어로 */
const nameSearchUrl = (name: string) => `https://search.naver.com/search.naver?query=${encodeURIComponent(name)}`;

export type NewPlaceInput = {
  name: string;
  category: Category;
  /** 주소 칸 한 줄 (핀 위치로 채우거나 붙여넣기, 비우면 ""). 지번·도로명 나누기는 MapView 가 저장 직전에 */
  address: string;
  /** 매장 대표 사진 (선택, 이미 압축된 JPEG) */
  photo: Blob | null;
  /** 영업시간 (선택, 앞뒤 공백 제거 · 비우면 null) */
  businessHours: string | null;
};

/** 패널 높이 단계: 최소(제목 줄만 — 지도 거의 전체) · 축소(상호명·카테고리·등록 버튼) · 펼침(모든 입력 항목) */
export type AddPanelMode = "min" | "compact" | "expanded";

/** 핀 위치로 찾은 주소를 주소 칸에 넣으라는 신호 (seq 가 바뀔 때만 반영). text = 도로명, 없으면 지번 */
export type PinAddressFill = { seq: number; loading: boolean; text: string | null };

/** 입력을 멈춘 뒤 이만큼(ms) 지나면 주소로 핀 이동 (붙여넣기는 바로) */
const LOCATE_DEBOUNCE_MS = 700;
/** 이 글자 수보다 짧은 주소는 찾지 않는다 */
const LOCATE_MIN_LENGTH = 4;
const MODES: AddPanelMode[] = ["min", "compact", "expanded"];

type Props = {
  initialName: string;
  /** 사용자가 핀을 옮겼거나 [현재 핀 위치 적용]을 눌렀을 때 찾은 주소 (처음 열 때는 null — 빈칸으로 시작) */
  pinFill: PinAddressFill | null;
  /** [현재 핀 위치 적용]: 지금 핀 좌표로 주소 찾기 → pinFill 로 돌아온다 */
  onUsePin: () => void;
  /** 입력·붙여넣은 주소로 지도 중심(= 등록 핀) 이동. 찾으면 true */
  onLocateAddress: (query: string) => Promise<boolean>;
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
  pinFill,
  onUsePin,
  onLocateAddress,
  mode,
  onModeChange,
  onCancel,
  onSubmit,
}: Props) {
  const [name, setName] = useState(initialName);
  const [category, setCategory] = useState<Category | null>(null);
  // 주소 한 칸: 빈칸으로 시작 → 핀을 옮기면 그 위치 주소로 채움 / 입력·붙여넣으면 그 주소로 핀 이동
  const [address, setAddress] = useState("");
  /** 주소 → 핀 이동 상태 (locating 찾는 중 · moved 옮김 · notfound 못 찾음) */
  const [locate, setLocate] = useState<"idle" | "locating" | "moved" | "notfound">("idle");
  const addressRef = useRef("");
  const locateTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const addressLoading = pinFill?.loading === true;
  const pinNotFound = pinFill !== null && !pinFill.loading && !pinFill.text;

  // 핀 위치 주소가 새로 도착하면(seq 변경) 주소 칸을 덮어쓴다 — 렌더 중 상태 맞추기
  const fillKey = pinFill ? `${pinFill.seq}:${pinFill.loading}` : "";
  const [seenFillKey, setSeenFillKey] = useState(fillKey);
  if (fillKey !== seenFillKey) {
    setSeenFillKey(fillKey);
    if (pinFill && !pinFill.loading && pinFill.text) {
      setAddress(pinFill.text);
      setLocate("idle");
    }
  }
  useEffect(() => {
    addressRef.current = address;
  }, [address]);
  useEffect(
    () => () => {
      if (locateTimerRef.current) clearTimeout(locateTimerRef.current);
    },
    [],
  );

  /** 주소 → 핀 이동 (그사이 칸 내용이 바뀌었으면 결과 무시) */
  async function locateAddress(query: string) {
    const q = query.trim();
    if (q.length < LOCATE_MIN_LENGTH || q !== addressRef.current.trim()) return;
    setLocate("locating");
    const ok = await onLocateAddress(q);
    if (q !== addressRef.current.trim()) return;
    setLocate(ok ? "moved" : "notfound");
  }

  function onAddressChange(value: string, pasted: boolean) {
    setAddress(value);
    addressRef.current = value;
    setLocate("idle");
    if (locateTimerRef.current) clearTimeout(locateTimerRef.current);
    if (value.trim().length < LOCATE_MIN_LENGTH) return;
    locateTimerRef.current = setTimeout(() => locateAddress(value), pasted ? 0 : LOCATE_DEBOUNCE_MS);
  }
  const [hours, setHours] = useState("");
  const [photo, setPhoto] = useState<{ blob: Blob; previewUrl: string } | null>(null);
  const [photoBusy, setPhotoBusy] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** 검색 버튼을 상호명 없이 눌렀을 때 잠깐 보이는 안내 */
  const [nameHint, setNameHint] = useState(false);
  const hintTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => () => {
    if (hintTimerRef.current) clearTimeout(hintTimerRef.current);
  }, []);

  function showNameHint() {
    setNameHint(true);
    if (hintTimerRef.current) clearTimeout(hintTimerRef.current);
    hintTimerRef.current = setTimeout(() => setNameHint(false), 2200);
  }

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
  const trimmedAddress = address.trim();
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

          {/* 주소 한 칸: 핀을 옮기면 그 위치 주소로 채우고, 입력·붙여넣은 주소로는 핀을 옮긴다 (비워 두면 핀 좌표로만 등록) */}
          <div className="mt-3 flex items-center justify-between gap-2">
            <label htmlFor="add-place-address" className="min-w-0 text-sm font-semibold text-gray-800">
              주소 <span className="font-normal text-gray-400">· 검색이나 핀 위치로 입력</span>
            </label>
            {/* 주소 확인용 검색 (새 탭): 상호명만 */}
            {trimmed ? (
              <a
                href={nameSearchUrl(trimmed)}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={`새 창에서 주소 확인: ${trimmed}`}
                className="flex h-8 shrink-0 items-center gap-1 rounded-full border border-gray-200 bg-gray-50 px-2.5 text-xs font-medium text-gray-700 active:bg-gray-100"
              >
                <Search size={12} className="text-gray-500" />
                주소 확인하기
                <ExternalLink size={11} className="text-gray-400" />
              </a>
            ) : (
              <button
                type="button"
                onClick={showNameHint}
                className="flex h-8 shrink-0 items-center gap-1 rounded-full border border-gray-200 bg-gray-50 px-2.5 text-xs font-medium text-gray-400 active:bg-gray-100"
              >
                <Search size={12} />
                주소 확인하기
                <ExternalLink size={11} />
              </button>
            )}
          </div>
          {nameHint && !trimmed && (
            <p role="status" className="mt-1 text-xs font-medium text-orange-600">
              먼저 상호명을 입력해 주세요
            </p>
          )}

          {/* 대표 사진(선택) + 주소 한 칸 */}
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
              id="add-place-address"
              value={address}
              onChange={(e) =>
                onAddressChange(e.target.value, (e.nativeEvent as InputEvent).inputType === "insertFromPaste")
              }
              maxLength={ADDRESS_MAX}
              placeholder={addressLoading ? "핀 위치 주소 찾는 중…" : "지도로 핀을 맞추거나 주소를 붙여넣어 주세요"}
              className="h-12 min-w-0 flex-1 rounded-xl border border-gray-300 px-4 text-base outline-none focus:border-orange-500"
            />
          </div>
          <div className="mt-1 flex min-h-8 items-center justify-between gap-2">
            <p role="status" className="min-w-0 text-xs text-gray-500">
              {locate === "locating"
                ? "주소 위치로 핀을 옮기는 중…"
                : locate === "moved"
                  ? "입력한 주소 위치로 핀을 옮겼어요"
                  : locate === "notfound"
                    ? "주소 위치를 찾지 못했어요. 지도로 핀을 맞춰 주세요."
                    : addressLoading
                      ? "핀 위치 주소를 찾는 중…"
                      : pinNotFound
                        ? "이 위치의 주소를 찾지 못했어요. 비워 두어도 핀 위치로 등록돼요."
                        : ""}
            </p>
            <button
              type="button"
              onClick={onUsePin}
              className="flex h-8 shrink-0 items-center gap-1 rounded-full px-2 text-xs font-medium text-orange-600 active:bg-orange-50"
            >
              <Crosshair size={13} />
              현재 핀 위치 적용
            </button>
          </div>

          {/* 영업시간(선택) */}
          <label htmlFor="add-place-hours" className="mt-2 block text-sm font-semibold text-gray-800">
            영업시간 <span className="font-normal text-gray-400">(선택)</span>
          </label>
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
