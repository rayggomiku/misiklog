import Link from "next/link";
import { ChevronRight } from "lucide-react";
import RatingBadge from "@/components/RatingBadge";
import { shortAddress } from "@/lib/placeSearch";
import type { HomeSnapshot } from "@/lib/homeData";
import { categoryLabel } from "@/lib/categories";

/** [더 많은 매장 보기]: 최근 기록이 올라온 매장 전체 목록 */
const MORE_HREF = "/explore?mode=recent";

/**
 * 홈 '최근 기록이 올라온 매장' (최대 3곳 + 아래 [더 많은 매장 보기]) — 서버가 1분 캐시로 넣어 준 목록을 그대로 그린다 (브라우저 조회 없음).
 * 한 줄: 상호명 · 별점(공식 / 참고 / 평가 중) / 카테고리 · 동네 · 기록 시점 / 최근 한 줄 평 발췌 + (있으면) 사진 썸네일
 */
export default function HomeRecentPlaces({ recent }: { recent: HomeSnapshot["recent"] }) {
  if (!recent) return null;
  return (
    <section className="px-5 pt-4" aria-label="최근 기록이 올라온 매장">
      <h2 className="flex h-9 items-center text-[17px] font-bold text-gray-900">최근 기록이 올라온 매장</h2>

      {recent.places.length === 0 ? (
        <p className="mt-3 rounded-2xl bg-gray-50 px-4 py-6 text-center text-sm text-gray-400">아직 올라온 기록이 없어요.</p>
      ) : (
        <ul className="mt-1 divide-y divide-gray-100">
          {recent.places.slice(0, 3).map((p) => {
            const area = shortAddress(p);
            const comment = p.latest.comment?.replace(/\s+/g, " ").trim();
            return (
              <li key={p.id}>
                <Link href={`/places/${p.id}`} className="flex items-center gap-3 py-3.5 active:opacity-70">
                  <div className="min-w-0 flex-1">
                    <p className="flex items-center gap-2">
                      <span className="truncate text-[15px] font-semibold text-gray-900">{p.name}</span>
                      <RatingBadge stats={recent.stats[p.id]} size="sm" />
                    </p>
                    <p className="mt-0.5 truncate text-xs text-gray-400">
                      {categoryLabel(p.category)}
                      {area && ` · ${area}`}
                      {recent.agoById[p.id] && <span className="text-orange-500"> · {recent.agoById[p.id]} 기록</span>}
                    </p>
                    {comment && <p className="mt-1 truncate text-[13px] text-gray-600">“{comment}”</p>}
                  </div>
                  {p.latest.photo_url && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={p.latest.photo_url}
                      alt=""
                      loading="lazy"
                      className="h-16 w-16 shrink-0 rounded-xl bg-gray-100 object-cover"
                    />
                  )}
                </Link>
              </li>
            );
          })}
        </ul>
      )}
      {/* 최근 기록이 올라온 매장 전체 목록으로 (매장이 3곳 이하여도 항상) */}
      <Link
        href={MORE_HREF}
        className="mt-1 flex h-11 w-full items-center justify-center gap-0.5 rounded-xl border border-gray-200 text-[13px] font-medium text-gray-600 active:bg-gray-50"
      >
        더 많은 매장 보기 <ChevronRight size={15} />
      </Link>
    </section>
  );
}
