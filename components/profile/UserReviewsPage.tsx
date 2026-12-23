"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, Check, ChevronDown, ChevronRight, Heart, Star, UserRound } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { withOptionalColumns } from "@/lib/optionalColumns";
import { categoryLabel } from "@/lib/categories";
import { formatVisitLabel } from "@/lib/visitDate";
import { reviewPhotosOf } from "@/lib/reviewMedia";
import { ReviewThumb } from "@/components/ReviewPhotos";
import ExpandableText from "@/components/ui/ExpandableText";
import type { MyReview } from "@/components/mypage/MyReviewList";
import { fetchMyLikeCounts, sortReviews } from "@/components/mypage/MyReviewAll";
import { BASE_REVIEW_COLUMNS, OPTIONAL_REVIEW_COLUMNS, REVIEW_LIMIT } from "@/components/profile/UserProfile";

const SORTS = [
  { key: "recent", label: "최신순" },
  { key: "rating_desc", label: "별점 높은 순" },
  { key: "rating_asc", label: "별점 낮은 순" },
  { key: "likes", label: "좋아요 순" },
] as const;
type Sort = (typeof SORTS)[number]["key"];

/**
 * 다른 유저의 기록 전체 페이지: 순백 바탕 · 흑백/회색 타이포그래피.
 * 헤더 [←] "{닉네임} 님의 기록" [최신순 ▾] → 바로 아래 리뷰 목록.
 * 식당명 → 가게 상세(/places/[id]) / 본문 → 그 가게 리뷰 탭(/places/[id]?tab=review).
 */
export default function UserReviewsPage({ id, focusReviewId }: { id: string; focusReviewId: string | null }) {
  const router = useRouter();
  const [status, setStatus] = useState<"loading" | "ok" | "missing" | "error">("loading");
  const [nickname, setNickname] = useState<string | null>(null);
  const [reviews, setReviews] = useState<MyReview[]>([]);
  const [total, setTotal] = useState(0);
  const [likes, setLikes] = useState<Map<string, number>>(new Map());
  const [sort, setSort] = useState<Sort>("recent");
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLUListElement>(null);

  useEffect(() => {
    let cancelled = false;
    const supabase = createClient();
    (async () => {
      const [userRes, reviewRes] = await Promise.all([
        supabase.from("users").select("nickname").eq("id", id).maybeSingle<{ nickname: string | null }>(),
        withOptionalColumns(OPTIONAL_REVIEW_COLUMNS, (enabled) =>
          supabase
            .from("reviews")
            .select([BASE_REVIEW_COLUMNS, ...enabled].join(", "), { count: "exact" })
            .eq("user_id", id)
            .order("visited_at", { ascending: false })
            .order("created_at", { ascending: false })
            .limit(REVIEW_LIMIT)
            .overrideTypes<MyReview[], { merge: false }>(),
        ),
      ]);
      if (cancelled) return;
      if (userRes.error || reviewRes.error) {
        console.error("[UserReviewsPage] 조회 실패", userRes.error ?? reviewRes.error);
        return setStatus("error");
      }
      if (!userRes.data) return setStatus("missing");
      const list = reviewRes.data ?? [];
      setNickname(userRes.data.nickname);
      setReviews(list);
      setTotal(reviewRes.count ?? list.length);
      setStatus("ok");
      // 좋아요 수 (좋아요 순 정렬 · 카드 표시) — 목록은 먼저 보여 주고 뒤이어 채운다
      fetchMyLikeCounts(
        supabase,
        list.map((r) => r.id),
      )
        .then((m) => !cancelled && setLikes(m))
        .catch((e) => console.error("[UserReviewsPage] 좋아요 수 조회 실패", e));
    })();
    return () => {
      cancelled = true;
    };
  }, [id]);

  // 프로필에서 특정 리뷰를 눌러 들어왔으면 그 리뷰가 보이도록
  useEffect(() => {
    if (status !== "ok" || !focusReviewId) return;
    listRef.current
      ?.querySelector(`[data-review-id="${CSS.escape(focusReviewId)}"]`)
      ?.scrollIntoView({ block: "center" });
  }, [status, focusReviewId]);

  // 정렬 메뉴: 바깥을 누르거나 Esc 면 닫기
  useEffect(() => {
    if (!menuOpen) return;
    const onDown = (e: PointerEvent) => {
      if (!menuRef.current?.contains(e.target as Node)) setMenuOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setMenuOpen(false);
    document.addEventListener("pointerdown", onDown);
    window.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [menuOpen]);

  const sorted = useMemo(() => sortReviews(reviews, sort, likes, new Map()), [reviews, sort, likes]);
  const sortLabel = SORTS.find((s) => s.key === sort)?.label ?? "최신순";

  function goBack() {
    if (window.history.length > 1) router.back();
    else router.push(`/users/${id}`);
  }

  return (
    <div className="min-h-full bg-white pb-8">
      <header className="sticky top-0 z-30 flex h-14 items-center gap-1 border-b border-gray-100 bg-white px-2">
        <button
          type="button"
          onClick={goBack}
          aria-label="뒤로가기"
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-gray-800 active:bg-gray-100"
        >
          <ArrowLeft size={22} />
        </button>
        <h1 className="min-w-0 flex-1 truncate text-base font-bold text-gray-900">
          {status === "ok" ? `${nickname ?? "알 수 없음"} 님의 기록` : "기록"}
        </h1>

        {/* 정렬: 버튼 하나 → 작은 선택 메뉴 */}
        {status === "ok" && reviews.length > 1 && (
          <div ref={menuRef} className="relative shrink-0 pr-2">
            <button
              type="button"
              onClick={() => setMenuOpen((v) => !v)}
              aria-haspopup="menu"
              aria-expanded={menuOpen}
              className="flex h-10 items-center gap-0.5 rounded-full px-3 text-[13px] font-medium text-gray-700 active:bg-gray-100"
            >
              {sortLabel}
              <ChevronDown size={15} className={`transition-transform ${menuOpen ? "rotate-180" : ""}`} />
            </button>
            {menuOpen && (
              <ul
                role="menu"
                className="absolute right-2 top-11 z-40 w-40 overflow-hidden rounded-xl border border-gray-200 bg-white py-1 shadow-[0_8px_24px_rgba(0,0,0,0.08)]"
              >
                {SORTS.map((s) => (
                  <li key={s.key} role="none">
                    <button
                      type="button"
                      role="menuitemradio"
                      aria-checked={sort === s.key}
                      onClick={() => {
                        setSort(s.key);
                        setMenuOpen(false);
                        window.scrollTo({ top: 0 });
                      }}
                      className={`flex h-11 w-full items-center justify-between px-4 text-left text-sm active:bg-gray-50 ${
                        sort === s.key ? "font-semibold text-gray-900" : "text-gray-600"
                      }`}
                    >
                      {s.label}
                      {sort === s.key && <Check size={15} className="text-gray-900" />}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </header>

      {status === "loading" && (
        <div className="space-y-3 px-5 pt-4" aria-hidden>
          {Array.from({ length: 4 }, (_, i) => (
            <div key={i} className="h-24 animate-pulse rounded-2xl bg-gray-100" />
          ))}
        </div>
      )}

      {(status === "missing" || status === "error") && (
        <div className="flex flex-col items-center px-6 pt-24 text-center">
          <UserRound size={44} className="text-gray-300" />
          <p className="mt-4 text-sm text-gray-500">
            {status === "missing" ? "탈퇴했거나 없는 회원이에요." : "기록을 불러오지 못했어요."}
          </p>
        </div>
      )}

      {status === "ok" &&
        (sorted.length === 0 ? (
          <p className="px-6 pt-24 text-center text-sm text-gray-400">아직 남긴 기록이 없어요.</p>
        ) : (
          <>
            <ul ref={listRef} className="divide-y divide-gray-100 px-5">
              {sorted.map((r) => (
                <li key={r.id} data-review-id={r.id}>
                  <ReviewItem r={r} likeCount={likes.get(r.id) ?? 0} focused={r.id === focusReviewId} />
                </li>
              ))}
            </ul>
            {total > reviews.length && (
              <p className="mt-4 text-center text-xs text-gray-400">최근 {REVIEW_LIMIT}개까지 보여드려요.</p>
            )}
          </>
        ))}
    </div>
  );
}

/** 리뷰 한 개: 식당명 → 가게 상세 / 본문 → 그 가게 리뷰 탭 */
function ReviewItem({ r, likeCount, focused }: { r: MyReview; likeCount: number; focused: boolean }) {
  const meta = (
    <p className="mt-0.5 text-xs text-gray-400">
      {r.place?.category && `${categoryLabel(r.place.category)} · `}
      {formatVisitLabel(r.visited_at, r.visited_precision)}
      {r.visit_count > 1 && ` · ${r.visit_count}번째 방문`}
    </p>
  );
  const body = (
    <>
      <div className="flex gap-3">
        <div className="min-w-0 flex-1">
          {r.comment ? (
            <ExpandableText maxLines={4} className="whitespace-pre-line text-sm leading-relaxed text-gray-700">
              {r.comment}
            </ExpandableText>
          ) : (
            <p className="text-sm text-gray-400">별점만 남긴 기록</p>
          )}
        </div>
        <ReviewThumb photos={reviewPhotosOf(r)} className="h-16 w-16" />
      </div>
      <div className="mt-2 flex items-center text-xs text-gray-400">
        <span className="flex items-center gap-1">
          <Heart size={13} className={likeCount > 0 ? "fill-gray-700 text-gray-700" : "text-gray-300"} />
          {likeCount}
        </span>
        {r.place && (
          <span className="ml-auto flex items-center gap-0.5 font-medium text-gray-500">
            리뷰 보기 <ChevronRight size={14} />
          </span>
        )}
      </div>
    </>
  );

  return (
    <article className={`-mx-5 px-5 py-4 ${focused ? "bg-gray-50" : ""}`}>
      <div className="flex min-w-0 items-center gap-2">
        {r.place ? (
          <Link
            href={`/places/${r.place_id}`}
            className="flex min-w-0 items-center gap-0.5 text-[15px] font-bold text-gray-900 active:text-gray-500"
          >
            <span className="truncate">{r.place.name}</span>
            <ChevronRight size={15} className="shrink-0 text-gray-300" />
          </Link>
        ) : (
          <span className="truncate text-[15px] font-bold text-gray-400">삭제된 식당</span>
        )}
        <span className="flex shrink-0 items-center gap-0.5 text-[13px] font-semibold tabular-nums text-gray-900">
          <Star size={12} className="fill-gray-900 text-gray-900" />
          {Number(r.rating).toFixed(1)}
        </span>
      </div>
      {meta}
      {r.place ? (
        <Link href={`/places/${r.place_id}?tab=review`} className="-mx-2 mt-2 block rounded-xl px-2 py-1 active:bg-gray-50">
          {body}
        </Link>
      ) : (
        <div className="mt-2">{body}</div>
      )}
    </article>
  );
}
