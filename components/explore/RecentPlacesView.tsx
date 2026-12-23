"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, Search } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { CATEGORIES, categoryLabel, toCategory } from "@/lib/categories";
import { ratingTier } from "@/lib/ratingTier";
import { shortAddress } from "@/lib/placeSearch";
import { fetchRecentPlacePage, recordedAgo, type RecentPlaceItem } from "@/lib/recentPlaces";
import RatingBadge from "@/components/RatingBadge";
import ExpandableText from "@/components/ui/ExpandableText";

const TABS = ["전체", ...CATEGORIES];

type ListState = {
  key: string;
  items: RecentPlaceItem[];
  nextBefore: string | null;
  error: boolean;
  loadingMore: boolean;
  /** "2시간 전" 같은 기록 시점 문구의 기준 시각 (목록을 받은 때) */
  fetchedAt: number;
};

/**
 * 최근 기록이 올라온 매장 전체 목록 (/explore?mode=recent&value=카테고리) — 홈 [더 많은 매장 보기]에서 들어온다.
 * 내 위치·거리 정렬 없이, 리뷰가 올라온 순서(매장마다 가장 최근 기록)대로 보여준다.
 */
export default function RecentPlacesView({ value: valueParam }: { value: string | null }) {
  const router = useRouter();
  // 옛 주소(value=기타)도 '글로벌·아시안' 탭으로
  const valid = (v: string | null) => toCategory(v) ?? "전체";
  const [tab, setTab] = useState(() => valid(valueParam));
  // Cache Components 는 화면을 떠나도 상태를 보관하므로, 주소의 카테고리가 바뀌면 다시 맞춘다
  const [seenParam, setSeenParam] = useState(valueParam);
  if (seenParam !== valueParam) {
    setSeenParam(valueParam);
    setTab(valid(valueParam));
  }

  const [list, setList] = useState<ListState | null>(null);
  const activeTabRef = useRef<HTMLButtonElement>(null);
  const category = tab === "전체" ? null : tab;

  // 선택한 탭이 보이도록 + 주소 맞추기 (뒤로가기 시 같은 탭으로)
  useEffect(() => {
    activeTabRef.current?.scrollIntoView({ inline: "center", block: "nearest" });
    const params = new URLSearchParams({ mode: "recent", value: tab });
    window.history.replaceState(window.history.state, "", `/explore?${params}`);
  }, [tab]);

  // 첫 페이지
  useEffect(() => {
    let cancelled = false;
    fetchRecentPlacePage(createClient(), { category, before: null, seen: new Set() })
      .then(
        (page) => !cancelled && setList({ key: tab, ...page, error: false, loadingMore: false, fetchedAt: Date.now() }),
      )
      .catch((e) => {
        console.error("[RecentPlacesView] 최근 기록 매장 조회 실패", e);
        if (!cancelled)
          setList({ key: tab, items: [], nextBefore: null, error: true, loadingMore: false, fetchedAt: Date.now() });
      });
    return () => {
      cancelled = true;
    };
  }, [tab, category]);

  async function loadMore() {
    if (!list || list.loadingMore || !list.nextBefore) return;
    const key = list.key;
    setList({ ...list, loadingMore: true });
    try {
      const page = await fetchRecentPlacePage(createClient(), {
        category,
        before: list.nextBefore,
        seen: new Set(list.items.map((p) => p.id)),
      });
      setList((cur) =>
        cur && cur.key === key
          ? { ...cur, items: [...cur.items, ...page.items], nextBefore: page.nextBefore, loadingMore: false }
          : cur,
      );
    } catch (e) {
      console.error("[RecentPlacesView] 더 불러오기 실패", e);
      setList((cur) => (cur && cur.key === key ? { ...cur, loadingMore: false } : cur));
    }
  }

  function goBack() {
    if (window.history.length > 1) router.back();
    else router.push("/");
  }

  const ready = list?.key === tab;

  return (
    <div className="min-h-full bg-white pb-8">
      {/* 고정 상단: 헤더 · 카테고리 탭 */}
      <div className="sticky top-0 z-30 bg-white">
        <header className="flex h-14 items-center gap-1 px-2">
          <button
            type="button"
            onClick={goBack}
            aria-label="뒤로가기"
            className="flex h-11 w-11 items-center justify-center rounded-full text-gray-800 active:bg-gray-100"
          >
            <ArrowLeft size={22} />
          </button>
          <h1 className="min-w-0 flex-1 truncate text-[17px] font-bold">최근 기록이 올라온 매장</h1>
          <Link
            href="/search"
            aria-label="검색"
            className="flex h-11 w-11 items-center justify-center rounded-full text-gray-800 active:bg-gray-100"
          >
            <Search size={21} />
          </Link>
        </header>

        <nav className="border-b border-gray-200" aria-label="업종">
          <div className="flex overflow-x-auto px-2 [scrollbar-width:none]" role="tablist">
            {TABS.map((t) => {
              const active = t === tab;
              return (
                <button
                  key={t}
                  ref={active ? activeTabRef : undefined}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => {
                    setTab(t);
                    window.scrollTo({ top: 0 });
                  }}
                  className={`-mb-px h-11 shrink-0 whitespace-nowrap border-b-2 px-3 text-[15px] transition-colors ${
                    active ? "border-neutral-900 font-bold text-neutral-900" : "border-transparent text-gray-400"
                  }`}
                >
                  {t}
                </button>
              );
            })}
          </div>
        </nav>
      </div>

      {!ready ? (
        <ul className="divide-y divide-gray-100 px-4" aria-hidden>
          {Array.from({ length: 6 }, (_, i) => (
            <li key={i} className="flex items-center gap-3 py-4">
              <div className="flex-1">
                <div className="h-4 w-40 animate-pulse rounded bg-gray-100" />
                <div className="mt-2 h-3 w-56 animate-pulse rounded bg-gray-100" />
              </div>
              <div className="h-16 w-16 animate-pulse rounded-xl bg-gray-100" />
            </li>
          ))}
        </ul>
      ) : list.error ? (
        <p className="px-6 py-16 text-center text-sm text-gray-400">매장을 불러오지 못했어요.</p>
      ) : list.items.length === 0 ? (
        <p className="px-6 py-16 text-center text-sm text-gray-400">
          {category ? `아직 기록이 올라온 ${category} 매장이 없어요.` : "아직 올라온 기록이 없어요."}
        </p>
      ) : (
        <>
          <ul className="divide-y divide-gray-100 px-4">
            {list.items.map((p) => (
              <li key={p.id}>
                <RecentCard item={p} ago={recordedAgo(p.latest.created_at, list.fetchedAt)} />
              </li>
            ))}
          </ul>
          {list.nextBefore && (
            <div className="px-4 pt-2">
              <button
                type="button"
                onClick={loadMore}
                disabled={list.loadingMore}
                className="h-11 w-full rounded-xl border border-gray-200 text-sm font-medium text-gray-600 active:bg-gray-50 disabled:text-gray-400"
              >
                {list.loadingMore ? "불러오는 중…" : "더 불러오기"}
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
}

/** 바 카드: 상호명 · 별점(공식/참고/평가 중) / 평가 인원 · 리뷰 수 / 카테고리 · 동네 · 기록 시점 / 최근 한 줄 평 + 사진 */
function RecentCard({ item: p, ago }: { item: RecentPlaceItem; ago: string }) {
  const tier = ratingTier(p);
  const area = shortAddress(p);
  const comment = p.latest.comment?.replace(/\s+/g, " ").trim();
  return (
    <Link href={`/places/${p.id}`} className="flex items-center gap-3 py-3.5 active:opacity-70">
      <div className="min-w-0 flex-1">
        <p className="flex items-center gap-2">
          <span className="truncate text-[15px] font-semibold text-gray-900">{p.name}</span>
          <RatingBadge stats={p} size="sm" />
        </p>
        <p className="mt-0.5 truncate text-xs text-gray-400">
          {tier !== "none" && `${tier === "reference" ? "참고 · " : ""}${p.reviewer_count}명 평가 · `}
          리뷰 {p.review_count}
          <span className="text-orange-500"> · {ago} 기록</span>
        </p>
        <p className="mt-0.5 truncate text-xs text-gray-400">
          {categoryLabel(p.category)}
          {area && ` · ${area}`}
        </p>
        {comment && (
          <ExpandableText maxLines={1} wrapperClassName="mt-1" className="text-[13px] text-gray-600">
            “{comment}”
          </ExpandableText>
        )}
      </div>
      {p.latest.photo_url && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={p.latest.photo_url} alt="" loading="lazy" className="h-16 w-16 shrink-0 rounded-xl bg-gray-100 object-cover" />
      )}
    </Link>
  );
}
