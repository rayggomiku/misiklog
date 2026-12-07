"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { ChevronRight, MapPin, Store, Wallet } from "lucide-react";
import { kakaoMapUrl, naverMapUrl, type Place } from "@/lib/places";
import { loadKakaoMaps } from "@/lib/kakao";
import { createPinElement } from "@/lib/mapPin";
import { normalizeMenuName, type PlaceMenu, type PriceRange } from "@/lib/placeMenus";
import PlaceReviews from "@/components/PlaceReviews";
import { MenuRow } from "@/components/place/PlaceMenuTab";
import { categoryLabel } from "@/lib/categories";

/** [홈] 탭: 한 줄 정보 · 미니 지도 · 인기 메뉴 3개 · 최신 리뷰 미리보기 */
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
}) {
  const address = place.road_address ?? place.address;

  return (
    <div className="pb-8">
      {/* 한 줄 정보 리스트 */}
      <ul className="divide-y divide-gray-100 px-5">
        <InfoRow icon={<MapPin size={18} />}>
          {address ? (
            <div className="flex items-start gap-2">
              <div className="min-w-0 flex-1">
                <p className="text-gray-900">{address}</p>
                {place.road_address && place.address && (
                  <p className="mt-0.5 text-xs text-gray-400">지번 {place.address}</p>
                )}
              </div>
              <button
                type="button"
                onClick={() => onCopy(address)}
                className="-my-1 h-8 shrink-0 rounded-full border border-gray-200 px-3 text-xs font-medium text-gray-700 active:bg-gray-100"
              >
                복사
              </button>
            </div>
          ) : (
            <p className="text-gray-400">등록된 주소가 없어요</p>
          )}
        </InfoRow>
        <InfoRow icon={<Wallet size={18} />}>
          {priceRange ? (
            <p className="text-gray-900">
              1인 <b>{priceRange}</b>
              <span className="ml-1 text-xs text-gray-400">· 스푼마크 기록 기준</span>
            </p>
          ) : (
            <p className="text-gray-400">아직 가격대 기록이 없어요</p>
          )}
        </InfoRow>
        <InfoRow icon={<Store size={18} />}>
          <p className="text-gray-900">
            {categoryLabel(place.category)}
            {isUserCreated && <span className="ml-1 text-xs text-gray-400">· 스푼마크 유저가 직접 등록한 매장이에요</span>}
          </p>
        </InfoRow>
      </ul>

      {/* 미니 지도 + 길찾기 */}
      <div className="px-5">
        <MiniMap place={place} />
        <div className="mt-2 grid grid-cols-2 gap-2">
          <a
            href={kakaoMapUrl(place)}
            target="_blank"
            rel="noopener noreferrer"
            className="flex h-11 items-center justify-center rounded-xl bg-[#FEE500] text-sm font-semibold text-black/85 active:brightness-95"
          >
            카카오맵 길찾기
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

      <div className="mt-6 h-2 bg-gray-50" />

      {/* 인기 메뉴 3개 */}
      <section className="px-5 pt-5">
        <h3 className="text-base font-bold">메뉴</h3>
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
        <MoreButton onClick={() => onTab("menu")}>{menus.length === 0 ? "메뉴 추가하기" : "메뉴 더보기"}</MoreButton>
      </section>

      <div className="mt-6 h-2 bg-gray-50" />

      {/* 최신 리뷰 미리보기 */}
      <section className="px-5 pt-5">
        <h3 className="text-base font-bold">
          리뷰 <span className="text-sm font-medium text-gray-400">{reviewCount || ""}</span>
        </h3>
        <div className="mt-1">
          <PlaceReviews
            placeId={place.id}
            limit={3}
            preview
            onRequireLogin={onRequireLogin}
            onReviewDeleted={onReviewDeleted}
          />
        </div>
        {reviewCount > 0 && <MoreButton onClick={() => onTab("review")}>리뷰 더보기</MoreButton>}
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

function MoreButton({ onClick, children }: { onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="mx-auto mt-3 flex h-10 items-center gap-0.5 rounded-full border border-gray-300 px-5 text-sm font-medium text-gray-800 active:bg-gray-50"
    >
      {children} <ChevronRight size={16} />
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
      className="relative mt-1 block h-44 overflow-hidden rounded-2xl bg-gray-100"
      aria-label="지도에서 크게 보기"
    >
      <div ref={mapRef} className="pointer-events-none h-full w-full" />
      {mapError && (
        <p className="absolute inset-0 flex items-center justify-center text-sm text-gray-400">지도를 불러오지 못했어요.</p>
      )}
    </Link>
  );
}
