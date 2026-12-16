"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { ChevronDown, ChevronRight, Clock, Map as MapIcon, MapPin, Store, TrainFront, Wallet } from "lucide-react";
import { kakaoMapUrl, naverMapUrl, type Place } from "@/lib/places";
import { loadKakaoMaps } from "@/lib/kakao";
import { createPinElement } from "@/lib/mapPin";
import { normalizeMenuName, type PlaceMenu, type PriceRange } from "@/lib/placeMenus";
import PlaceReviews from "@/components/PlaceReviews";
import { MenuRow } from "@/components/place/PlaceMenuTab";
import { categoryLabel } from "@/lib/categories";
import BusinessHours from "@/components/place/BusinessHours";
import { useNearestStation } from "@/lib/nearestStation";

/** [홈] 탭: 정보 목록(영업 · 위치 · 가격대 · 분류) · 지도(접기 가능) · 인기 메뉴 3개 · 최신 리뷰 미리보기 */
export default function PlaceHomeTab({
  place,
  isUserCreated,
  priceRange,
  menus,
  recommendCounts,
  reviewCount,
  onCopy,
  onTab,
  onRequireLogin,
  onReviewDeleted,
  hours,
  onEditHours,
}: {
  place: Place;
  isUserCreated: boolean;
  priceRange: PriceRange | null;
  /** 정렬된 메뉴 (추천 많은 순 → 최신순) */
  menus: PlaceMenu[];
  recommendCounts: Map<string, number>;
  reviewCount: number;
  onCopy: (text: string) => void;
  onTab: (tab: "menu" | "review") => void;
  onRequireLogin: (message: string) => void;
  onReviewDeleted?: () => void;
  /** 영업시간 (undefined = 불러오는 중, null = 정보 없음) */
  hours: string | null | undefined;
  /** [영업시간 추가] · [수정] → 가게 정보 수정 시트 */
  onEditHours: () => void;
}) {
  const address = place.road_address ?? place.address;
  const [mapOpen, setMapOpen] = useState(true);
  const station = useNearestStation(place.lat, place.lng);

  return (
    <div className="pb-8">
      {/* 정보 목록: 얇은 구분선만 */}
      <ul className="divide-y divide-gray-100 px-5">
        {/* 영업시간 — 추가·수정은 가게 정보 수정 시트에서 (없으면 [영업시간 추가]) */}
        <InfoRow icon={<Clock size={17} />}>
          <BusinessHours hours={hours} onEdit={onEditHours} />
        </InfoRow>

        {/* 위치: 가까운 역 + 주소, 지도는 처음부터 펼쳐 두고 [지도]로 접기 */}
        <InfoRow icon={<MapPin size={17} />}>
          <div className="flex items-start gap-2">
            <div className="min-w-0 flex-1">
              {/* 도보 15분 미만일 때만 역 기준 — 아니면 주소만 (lib/nearestStation) */}
              {station && (
                <p className="mb-0.5 flex items-center gap-1 font-medium text-gray-900">
                  <TrainFront size={14} className="shrink-0 text-gray-400" />
                  <span className="truncate">
                    {station.name} 도보 약 {station.walkMin}분
                  </span>
                  <span className="shrink-0 text-xs font-normal text-gray-400">({station.distanceLabel})</span>
                </p>
              )}
              {address ? (
                <button
                  type="button"
                  onClick={() => onCopy(address)}
                  className={`text-left active:opacity-60 ${station ? "text-[13px] text-gray-500" : "text-gray-900"}`}
                  aria-label={`주소 복사: ${address}`}
                >
                  {address}
                  <span className="ml-1.5 text-xs text-gray-400 underline underline-offset-2">복사</span>
                </button>
              ) : (
                <p className="text-gray-400">등록된 주소가 없어요</p>
              )}
            </div>
            <button
              type="button"
              onClick={() => setMapOpen((v) => !v)}
              aria-expanded={mapOpen}
              className={`-my-1 flex h-9 shrink-0 items-center gap-1 rounded-full px-3 text-xs font-semibold transition-colors ${
                mapOpen ? "bg-gray-900 text-white" : "bg-gray-100 text-gray-700 active:bg-gray-200"
              }`}
            >
              <MapIcon size={14} /> 지도
              <ChevronDown size={14} className={`transition-transform ${mapOpen ? "rotate-180" : ""}`} />
            </button>
          </div>
          {mapOpen && (
            <div className="mt-3 animate-[fade-in_0.15s_ease-out]">
              <MiniMap place={place} />
              <div className="mt-2 grid grid-cols-2 gap-2">
                <a
                  href={kakaoMapUrl(place)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex h-11 items-center justify-center rounded-xl bg-[#FEE500] text-sm font-semibold text-black/85 active:brightness-95"
                >
                  카카오맵
                </a>
                <a
                  href={naverMapUrl(place)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex h-11 items-center justify-center rounded-xl bg-[#03C75A] text-sm font-semibold text-white active:brightness-95"
                >
                  네이버 지도
                </a>
              </div>
            </div>
          )}
        </InfoRow>

        <InfoRow icon={<Wallet size={17} />}>
          {priceRange ? (
            <p className="text-gray-900">
              1인 <span className="font-semibold">{priceRange}</span>
              <span className="ml-1.5 text-xs text-gray-400">스푼마크 기록 기준</span>
            </p>
          ) : (
            <p className="text-gray-400">아직 가격대 기록이 없어요</p>
          )}
        </InfoRow>
        <InfoRow icon={<Store size={17} />}>
          <p className="text-gray-900">
            {categoryLabel(place.category)}
            {isUserCreated && <span className="ml-1.5 text-xs text-gray-400">유저가 직접 등록한 매장</span>}
          </p>
        </InfoRow>
      </ul>

      <Divider />

      {/* 인기 메뉴 3개 */}
      <section className="px-5 pt-6">
        <SectionTitle title="메뉴" count={menus.length} onClick={() => onTab("menu")} />
        {menus.length === 0 ? (
          <p className="mt-2 text-sm text-gray-400">아직 등록된 메뉴가 없어요. 첫 메뉴와 가격을 알려주세요!</p>
        ) : (
          <ul className="mt-1 divide-y divide-gray-100">
            {menus.slice(0, 3).map((m) => (
              <li key={m.id} className="flex py-3">
                <MenuRow menu={m} recommendCount={recommendCounts.get(normalizeMenuName(m.name)) ?? 0} />
              </li>
            ))}
          </ul>
        )}
        <MoreButton onClick={() => onTab("menu")}>{menus.length === 0 ? "메뉴 추가하기" : "메뉴 전체 보기"}</MoreButton>
      </section>

      <Divider />

      {/* 최신 리뷰 미리보기 */}
      <section className="px-5 pt-6">
        <SectionTitle title="리뷰" count={reviewCount} onClick={() => onTab("review")} />
        <div className="mt-1">
          <PlaceReviews
            placeId={place.id}
            limit={3}
            preview
            onRequireLogin={onRequireLogin}
            onReviewDeleted={onReviewDeleted}
          />
        </div>
        {reviewCount > 0 && <MoreButton onClick={() => onTab("review")}>리뷰 전체 보기</MoreButton>}
      </section>
    </div>
  );
}

function InfoRow({ icon, children }: { icon: ReactNode; children: ReactNode }) {
  return (
    <li className="flex items-start gap-3 py-3.5 text-sm">
      <span className="mt-0.5 shrink-0 text-gray-400">{icon}</span>
      <div className="min-w-0 flex-1">{children}</div>
    </li>
  );
}

function Divider() {
  return <div className="mx-5 mt-6 border-t border-gray-100" />;
}

function SectionTitle({ title, count, onClick }: { title: string; count: number; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="flex w-full items-center gap-1.5 text-left active:opacity-60">
      <h3 className="text-[17px] font-bold tracking-tight text-gray-900">{title}</h3>
      {count > 0 && <span className="text-sm text-gray-400">{count}</span>}
      <ChevronRight size={16} className="ml-auto text-gray-300" />
    </button>
  );
}

function MoreButton({ onClick, children }: { onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="mt-2 flex h-11 w-full items-center justify-center gap-0.5 rounded-xl bg-gray-50 text-sm font-medium text-gray-700 active:bg-gray-100"
    >
      {children} <ChevronRight size={15} className="text-gray-400" />
    </button>
  );
}

/** 매장 핀이 찍힌 작은 지도 (끌기·확대 꺼짐, 누르면 지도 화면에서 이 매장 열기) */
function MiniMap({ place }: { place: Place }) {
  const mapRef = useRef<HTMLDivElement>(null);
  const [mapError, setMapError] = useState(false);

  useEffect(() => {
    let cancelled = false;
    loadKakaoMaps()
      .then((kakao) => {
        if (cancelled || !mapRef.current) return;
        const position = new kakao.LatLng(place.lat, place.lng);
        // 페이지 스크롤을 방해하지 않도록 끌기·휠 확대는 끈다
        const map = new kakao.Map(mapRef.current, {
          center: position,
          level: 3,
          draggable: false,
          scrollwheel: false,
          disableDoubleClickZoom: true,
        });
        new kakao.CustomOverlay({
          position,
          content: createPinElement("reviewed", true, place.name, () => {}),
          yAnchor: 1,
          zIndex: 10,
        }).setMap(map);
      })
      .catch(() => !cancelled && setMapError(true));
    return () => {
      cancelled = true;
    };
  }, [place.lat, place.lng, place.name]);

  return (
    <Link
      href={`/map?placeId=${place.id}`}
      className="relative block h-44 overflow-hidden rounded-2xl bg-gray-100"
      aria-label="지도에서 크게 보기"
    >
      <div ref={mapRef} className="pointer-events-none h-full w-full" />
      {mapError && (
        <p className="absolute inset-0 flex items-center justify-center text-sm text-gray-400">지도를 불러오지 못했어요.</p>
      )}
    </Link>
  );
}
