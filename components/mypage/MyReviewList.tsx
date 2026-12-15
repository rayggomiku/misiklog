"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import type { VisitPrecision } from "@/lib/visitDate";
import { deleteMyReview } from "@/lib/reviews";
import MyReviewAllSheet, { fetchMyLikeCounts } from "@/components/mypage/MyReviewAll";
import RecordCalendar from "@/components/mypage/RecordCalendar";

export type MyReview = {
  id: string;
  place_id: string;
  rating: number;
  comment: string | null;
  photo_url: string | null;
  visited_at: string;
  visited_precision: VisitPrecision;
  visit_count: number;
  created_at: string;
  /** 명예의 전당 전용 한 줄 평 (hall_of_fame.sql 실행 전 DB 에는 없음 → undefined) */
  hall_of_fame_note?: string | null;
  /** 명예의 전당에 보여줄 사진 (직접 고른 것) */
  hall_of_fame_photo_url?: string | null;
  /** 입맛 분석용 (menus.sql 실행 전 DB 에는 없음) */
  recommended_menu?: string | null;
  /** 사진 여러 장 · 두 번째 추천 메뉴 (review_multi.sql 실행 전 DB 에는 없음) */
  recommended_menu_2?: string | null;
  photo_urls?: string[] | null;
  price_range?: string | null;
  place: {
    id: string;
    name: string;
    category: string;
    address: string | null;
    road_address: string | null;
    lat: number;
    lng: number;
    image_url?: string | null;
  } | null;
};

const MORE_BUTTON =
  "h-12 flex-1 rounded-2xl bg-neutral-100 text-sm font-semibold tabular-nums text-neutral-800 transition-transform duration-[160ms] ease-[cubic-bezier(0.23,1,0.32,1)] active:scale-[0.98] motion-reduce:transition-none";

/**
 * [나의 기록] > [리뷰]: 먹은 날 달력 + [기록 모두 보기] → '내 기록 전체보기' 시트(정렬 5가지) · [글 남긴 기록].
 * 수정은 기록하기 전체 화면(/write?edit=리뷰id)으로 이동, 삭제(사진 정리 포함)는 이 자리에서. 달력·전체보기 모두 가능.
 */
export default function MyReviewList({
  userId,
  reviews,
  onDeleted,
  allOpen,
  onAllOpenChange: setAllOpen,
}: {
  userId: string;
  reviews: MyReview[];
  onDeleted: (id: string) => void;
  allOpen: boolean;
  onAllOpenChange: (open: boolean) => void;
}) {
  const writtenReviews = useMemo(() => reviews.filter((r) => (r.comment ?? "").trim().length > 0), [reviews]);
  const router = useRouter();
  /** 글이 있는 리뷰만 전체보기 */
  const [writtenOpen, setWrittenOpen] = useState(false);
  /** 수정: 기록하기 화면에서 기존 내용을 불러와 전체 항목 수정 */
  const edit = (r: MyReview) => router.push(`/write?edit=${r.id}`);
  const [deleting, setDeleting] = useState<MyReview | null>(null);
  const [likes, setLikes] = useState<Map<string, number>>(new Map());

  // 좋아요 수: 리뷰 목록(id)이 바뀔 때만 다시 센다
  const idsKey = useMemo(() => reviews.map((r) => r.id).sort().join(","), [reviews]);
  useEffect(() => {
    let cancelled = false;
    fetchMyLikeCounts(createClient(), idsKey ? idsKey.split(",") : [])
      .then((m) => !cancelled && setLikes(m))
      .catch((e) => console.error("[MyReviewList] 좋아요 수 조회 실패", e));
    return () => {
      cancelled = true;
    };
  }, [idsKey]);

  return (
    <div>
      {reviews.length === 0 ? (
        <div className="rounded-xl bg-gray-50 py-10 text-center">
          <p className="text-sm text-gray-500">아직 남긴 기록이 없어요</p>
          <p className="mt-0.5 text-xs text-gray-400">기록하기 탭에서 첫 기록을 남겨 보세요</p>
        </div>
      ) : (
        <>
          <RecordCalendar reviews={reviews} likes={likes} onEdit={edit} onDelete={setDeleting} />
          <div className="mt-4 flex gap-2">
            <button type="button" onClick={() => setAllOpen(true)} className={MORE_BUTTON}>
              기록 {reviews.length}개 모두 보기
            </button>
            {writtenReviews.length > 0 && (
              <button type="button" onClick={() => setWrittenOpen(true)} className={MORE_BUTTON}>
                글 남긴 기록 {writtenReviews.length}개
              </button>
            )}
          </div>
        </>
      )}

      {allOpen && (
        <MyReviewAllSheet
          reviews={reviews}
          likes={likes}
          onEdit={edit}
          onDelete={setDeleting}
          onClose={() => setAllOpen(false)}
        />
      )}
      {writtenOpen && (
        <MyReviewAllSheet
          title="작성한 글"
          emptyText="아직 글을 남긴 기록이 없어요. 별점과 함께 한 줄 평을 남겨 보세요."
          reviews={writtenReviews}
          likes={likes}
          onEdit={edit}
          onDelete={setDeleting}
          onClose={() => setWrittenOpen(false)}
        />
      )}
      {deleting && (
        <DeleteDialog
          review={deleting}
          userId={userId}
          onClose={() => setDeleting(null)}
          onDeleted={(id) => {
            onDeleted(id);
            setDeleting(null);
          }}
        />
      )}
    </div>
  );
}

export function DeleteDialog({
  review,
  userId,
  onClose,
  onDeleted,
}: {
  review: MyReview;
  userId: string;
  onClose: () => void;
  onDeleted: (id: string) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function remove() {
    setBusy(true);
    setError(null);
    // 리뷰 삭제 → 사진 정리 (사진 정리 실패는 삭제 완료로 본다)
    if (await deleteMyReview(createClient(), userId, review)) {
      setBusy(false);
      setError("삭제하지 못했어요. 다시 시도해 주세요.");
      return;
    }
    onDeleted(review.id);
  }

  return (
    <div className="fixed inset-0 z-[60] mx-auto flex max-w-[430px] items-center justify-center bg-black/40 px-8" role="dialog" aria-modal>
      <div className="w-full max-w-[340px] rounded-2xl bg-white p-6">
        <h2 className="text-lg font-bold">기록을 삭제할까요?</h2>
        <p className="mt-2 text-sm leading-relaxed text-gray-500">
          {review.place?.name ?? "이 식당"}에 남긴 기록{review.photo_url ? "과 사진이" : "이"} 삭제되며 되돌릴 수 없어요.
        </p>
        {error && <p className="mt-2 text-sm text-red-500">{error}</p>}
        <div className="mt-6 flex gap-2">
          <button
            onClick={onClose}
            disabled={busy}
            className="h-12 flex-1 rounded-xl border border-gray-300 text-sm font-medium active:bg-gray-50"
          >
            취소
          </button>
          <button
            onClick={remove}
            disabled={busy}
            className="h-12 flex-1 rounded-xl bg-red-500 text-sm font-semibold text-white active:bg-red-600 disabled:opacity-60"
          >
            {busy ? "삭제 중…" : "삭제하기"}
          </button>
        </div>
      </div>
    </div>
  );
}
