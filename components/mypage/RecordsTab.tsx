"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Bookmark, ChevronRight, UtensilsCrossed } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { currentActivityTitle, nextActivityTitle } from "@/lib/activityTitles";
import { regionTextOf } from "@/lib/regions";
import MyReviewList, { type MyReview } from "@/components/mypage/MyReviewList";
import MyPhotoGrid from "@/components/mypage/MyPhotoGrid";
import { categoryLabel } from "@/lib/categories";

export type RecordsSub = "reviews" | "bookmarks" | "photos";

type Props = {
  userId: string;
  reviews: MyReview[];
  bookmarkCount: number;
  /** 서브 탭 (프로필 지표를 누르면 부모가 바꾼다) */
  sub: RecordsSub;
  onSubChange: (sub: RecordsSub) => void;
  onDeleted: (id: string) => void;
};

/** [나의 기록] 탭: 별점·글 수 박스 + 자동 활동 칭호 + [리뷰]/[북마크]/[사진] */
export default function RecordsTab({ userId, reviews, bookmarkCount, sub, onSubChange: setSub, onDeleted }: Props) {
  /** '작성한 글' 전체보기 시트 */
  const [writtenOpen, setWrittenOpen] = useState(false);

  const total = reviews.length;
  const written = reviews.filter((r) => r.comment?.trim()).length;
  const photoCount = reviews.filter((r) => r.photo_url).length;
  // 활동 칭호는 누적 기록 수에 따라 자동으로 바뀐다
  const title = currentActivityTitle(total);
  const next = nextActivityTitle(total);

  // 내 기록 수 상위 % (record_percentile.sql 실행 전이거나 실패하면 표시 안 함) — 기록 수가 바뀌면 다시 계산
  const [percentile, setPercentile] = useState<number | null>(null);
  useEffect(() => {
    let cancelled = false;
    createClient()
      .rpc("get_my_record_percentile")
      .then(({ data, error }) => {
        if (cancelled) return;
        if (error) {
          if (error.code !== "PGRST202") console.error("[RecordsTab] 상위 % 조회 실패", error);
          setPercentile(null);
        } else setPercentile(typeof data === "number" ? data : null);
      });
    return () => {
      cancelled = true;
    };
  }, [userId, total]);

  return (
    <div className="flex flex-col">
      {/* 요약: 프로필 '내 평가 | 방문식당 | 북마크' 박스와 같은 디자인 */}
      <ul className="flex items-center rounded-2xl bg-stone-100/80 py-1.5 text-center">
        <li className="flex-1">
          <div className="py-2">
            <p className="text-lg font-bold tabular-nums text-gray-900">{total}</p>
            <p className="mt-0.5 text-xs text-gray-500">통산 매긴 별점</p>
          </div>
        </li>
        {/* '작성한 글' → 글이 있는 리뷰만 전체보기 */}
        <li className="flex-1 border-l border-stone-300/70 px-1.5">
          <button
            type="button"
            onClick={() => {
              setSub("reviews");
              setWrittenOpen(true);
            }}
            className="w-full rounded-xl py-2 active:bg-stone-200/70"
          >
            <p className="text-lg font-bold tabular-nums text-gray-900">{written}</p>
            <p className="mt-0.5 flex items-center justify-center gap-0.5 text-xs text-gray-500">
              작성한 글 <ChevronRight size={12} className="text-gray-400" />
            </p>
          </button>
        </li>
      </ul>

      {/* 활동 칭호: 박스 없이 포인트 컬러 텍스트 */}
      <div className="mt-5 px-1 text-center">
        <p className="text-xs text-gray-400">나의 활동 칭호</p>
        <p className="mt-1 text-xl font-extrabold text-orange-500">{title.label}</p>
        <p className="mt-1 text-xs text-gray-400">
          {next ? (
            <>
              기록 <b className="font-semibold text-gray-600">{next.remaining}개</b> 더 남기면 &lsquo;{next.title.label}&rsquo;
            </>
          ) : (
            "최고 활동 칭호 달성"
          )}
          {percentile !== null && (
            <>
              {" · "}
              <b className="font-semibold text-orange-500">상위 {percentile}%</b>
            </>
          )}
        </p>
      </div>

      {/* [리뷰] / [북마크] / [사진] */}
      <div className="mt-6 flex rounded-full bg-gray-100 p-1" role="tablist" aria-label="기록 종류">
        {(
          [
            ["reviews", `리뷰 ${total}`],
            ["bookmarks", `북마크 ${bookmarkCount}`],
            ["photos", `사진 ${photoCount}`],
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={sub === key}
            onClick={() => setSub(key)}
            className={`h-9 flex-1 rounded-full text-sm transition-colors ${
              sub === key ? "bg-white font-semibold text-gray-900 shadow-sm" : "text-gray-500"
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      <div className="mt-3">
        {sub === "reviews" && (
          <MyReviewList
            userId={userId}
            reviews={reviews}
            onDeleted={onDeleted}
            writtenOpen={writtenOpen}
            onWrittenClose={() => setWrittenOpen(false)}
          />
        )}
        {sub === "bookmarks" && <BookmarkList userId={userId} />}
        {sub === "photos" && <MyPhotoGrid reviews={reviews} />}
      </div>
    </div>
  );
}

type BookmarkRow = {
  id: string;
  place: {
    id: string;
    name: string;
    category: string;
    address: string | null;
    road_address: string | null;
    image_url: string | null;
  } | null;
};

/** 내 북마크(가고 싶은 곳) 목록 — 누르면 가게 상세 */
function BookmarkList({ userId }: { userId: string }) {
  const [rows, setRows] = useState<BookmarkRow[] | null>(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    let cancelled = false;
    createClient()
      .from("bookmarks")
      .select("id, place:places(id, name, category, address, road_address, image_url)")
      .eq("user_id", userId)
      .order("created_at", { ascending: false })
      .limit(300)
      .overrideTypes<BookmarkRow[], { merge: false }>()
      .then(({ data, error }) => {
        if (cancelled) return;
        if (error) {
          console.error("[RecordsTab] 북마크 조회 실패", error);
          setError(true);
        }
        setRows(data ?? []);
      });
    return () => {
      cancelled = true;
    };
  }, [userId]);

  return (
    <div className="rounded-2xl border border-gray-200 p-4">
      <h2 className="text-base font-bold">
        가고 싶은 곳 <span className="text-sm font-medium text-gray-400">{rows?.length || ""}</span>
      </h2>
      {error && <p className="mt-2 text-sm text-red-500">북마크를 불러오지 못했어요.</p>}
      {rows === null ? (
        <p className="mt-3 text-sm text-gray-400">불러오는 중…</p>
      ) : rows.length === 0 ? (
        <div className="mt-3 flex flex-col items-center rounded-xl bg-gray-50 py-8 text-center">
          <Bookmark size={24} className="text-gray-300" />
          <p className="mt-2 text-sm text-gray-500">아직 저장한 곳이 없어요</p>
          <p className="mt-0.5 text-xs text-gray-400">가게 상세에서 북마크를 눌러 저장해 보세요</p>
        </div>
      ) : (
        <ul className="mt-1 divide-y divide-gray-100">
          {rows.map((b) =>
            b.place ? (
              <li key={b.id}>
                <Link href={`/places/${b.place.id}`} className="flex items-center gap-3 py-3 active:opacity-70">
                  {b.place.image_url ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={b.place.image_url} alt="" className="h-12 w-12 shrink-0 rounded-xl object-cover" />
                  ) : (
                    <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-orange-50 text-orange-300">
                      <UtensilsCrossed size={18} />
                    </span>
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold">{b.place.name}</p>
                    <p className="truncate text-xs text-gray-400">
                      {[categoryLabel(b.place.category), regionTextOf(b.place)?.label].filter(Boolean).join(" · ")}
                    </p>
                  </div>
                  <ChevronRight size={18} className="shrink-0 text-gray-300" />
                </Link>
              </li>
            ) : null,
          )}
        </ul>
      )}
    </div>
  );
}
