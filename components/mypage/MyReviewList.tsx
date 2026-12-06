"use client";

import { useEffect, useMemo, useState } from "react";
import { ChevronRight } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import type { VisitPrecision } from "@/lib/visitDate";
import {
  FIVE_STAR_DEMOTE_TO,
  fetchFiveStarSlots,
  fiveStarSlotText,
  needsSwap,
  setMyReviewRating,
  type FiveStarPlace,
  type FiveStarSlots,
} from "@/lib/ratingGuide";
import StarRatingInput from "@/components/StarRatingInput";
import { RatingGuideLine } from "@/components/RatingGuideDialog";
import FiveStarSwapDialog from "@/components/FiveStarSwapDialog";
import MyReviewAllSheet, { ReviewCard, fetchMyLikeCounts, sortReviews } from "@/components/mypage/MyReviewAll";

const PHOTO_BUCKET = "review-photos";
const COMMENT_MAX = 500; // reviews.comment 최대 글자 수 (DB 제약과 같음)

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

/** 공개 URL → 버킷 안 경로. 내 폴더({userId}/...) 의 파일일 때만 돌려준다 */
function photoPathOf(url: string, userId: string) {
  const marker = `/${PHOTO_BUCKET}/`;
  const at = url.indexOf(marker);
  if (at < 0) return null;
  const path = decodeURIComponent(url.slice(at + marker.length).split("?")[0]);
  return path.startsWith(`${userId}/`) ? path : null;
}

const PREVIEW = 3;

/**
 * [나의 기록] > [리뷰]: 최신 작성 3개 미리보기 + [더보기 >] → '내 기록 전체보기' 시트(정렬 5가지).
 * 수정(별점·한 줄 평) · 삭제(사진 정리 포함)는 미리보기와 전체보기 모두에서 가능.
 */
export default function MyReviewList({
  userId,
  reviews,
  onUpdated,
  onDeleted,
  writtenOpen = false,
  onWrittenClose,
}: {
  userId: string;
  reviews: MyReview[];
  onUpdated: (review: MyReview) => void;
  onDeleted: (id: string) => void;
  /** [나의 기록] 요약의 '작성한 글'을 눌렀을 때: 글이 있는 리뷰만 전체보기 */
  writtenOpen?: boolean;
  onWrittenClose?: () => void;
}) {
  const writtenReviews = useMemo(() => reviews.filter((r) => (r.comment ?? "").trim().length > 0), [reviews]);
  const [allOpen, setAllOpen] = useState(false);
  const [editing, setEditing] = useState<MyReview | null>(null);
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

  const latest = useMemo(() => sortReviews(reviews, "recent", likes, new Map()).slice(0, PREVIEW), [reviews, likes]);

  return (
    <div>
      {reviews.length === 0 ? (
        <div className="rounded-xl bg-gray-50 py-10 text-center">
          <p className="text-sm text-gray-500">아직 남긴 기록이 없어요</p>
          <p className="mt-0.5 text-xs text-gray-400">기록하기 탭에서 첫 기록을 남겨 보세요</p>
        </div>
      ) : (
        <ul className="divide-y divide-gray-100">
          {latest.map((r) => (
            <li key={r.id}>
              <ReviewCard
                review={r}
                likeCount={likes.get(r.id) ?? 0}
                onEdit={() => setEditing(r)}
                onDelete={() => setDeleting(r)}
              />
            </li>
          ))}
        </ul>
      )}
      {reviews.length > PREVIEW && (
        <button
          type="button"
          onClick={() => setAllOpen(true)}
          className="mt-1 flex h-11 w-full items-center justify-center gap-0.5 rounded-xl bg-gray-50 text-sm font-medium text-gray-600 active:bg-gray-100"
        >
          더보기 <ChevronRight size={16} />
        </button>
      )}

      {allOpen && (
        <MyReviewAllSheet
          reviews={reviews}
          likes={likes}
          onEdit={setEditing}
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
          onEdit={setEditing}
          onDelete={setDeleting}
          onClose={() => onWrittenClose?.()}
        />
      )}
      {editing && (
        <EditSheet
          review={editing}
          userId={userId}
          onClose={() => setEditing(null)}
          onSaved={(r) => {
            onUpdated(r);
            setEditing(null);
          }}
          onDemoted={(id) => {
            // 교체로 4.5점이 된 기존 인생 맛집 리뷰도 목록·차트에 바로 반영
            const demoted = reviews.find((x) => x.id === id);
            if (demoted) onUpdated({ ...demoted, rating: FIVE_STAR_DEMOTE_TO });
          }}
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

export function EditSheet({
  review,
  userId,
  onClose,
  onSaved,
  onDemoted,
}: {
  review: MyReview;
  userId: string;
  onClose: () => void;
  onSaved: (r: MyReview) => void;
  onDemoted: (reviewId: string) => void;
}) {
  const [rating, setRating] = useState(Number(review.rating));
  const [comment, setComment] = useState(review.comment ?? "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const changed = rating !== Number(review.rating) || comment.trim() !== (review.comment ?? "");
  // 5.0점 5곳 한정 슬롯 (기록하기 화면과 같은 규칙)
  const [slots, setSlots] = useState<FiveStarSlots | null>(null);
  const [swapCandidates, setSwapCandidates] = useState<FiveStarPlace[] | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetchFiveStarSlots(createClient(), userId)
      .then((s) => !cancelled && setSlots(s))
      .catch((e) => console.error("[MyReviewList] 5.0점 슬롯 조회 실패", e));
    return () => {
      cancelled = true;
    };
  }, [userId]);

  /** swapReviewId: 교체 모달에서 고른 기존 인생 맛집의 최신 리뷰 (4.5로 내린 뒤 저장) */
  async function save(swapReviewId?: string) {
    if (!changed || saving) return;
    setSaving(true);
    setError(null);
    const supabase = createClient();

    // 5.0점으로 올리는 경우: 저장 직전에 슬롯 재확인 → 다 찼고 새 매장이면 교체 모달
    if (rating === 5 && Number(review.rating) !== 5 && !swapReviewId) {
      try {
        const latest = await fetchFiveStarSlots(supabase, userId);
        setSlots(latest);
        if (needsSwap(latest, review.place_id, review.id)) {
          setSwapCandidates(latest.places);
          setSaving(false);
          return;
        }
      } catch (e) {
        console.error("[MyReviewList] 5.0점 슬롯 조회 실패", e);
        setError("인생 맛집 정보를 확인하지 못했어요. 다시 시도해 주세요.");
        setSaving(false);
        return;
      }
    }
    if (swapReviewId && (await setMyReviewRating(supabase, userId, swapReviewId, FIVE_STAR_DEMOTE_TO))) {
      setError("기존 인생 맛집을 바꾸지 못했어요. 다시 시도해 주세요.");
      setSaving(false);
      return;
    }

    const next = { rating, comment: comment.trim() || null };
    const { error } = await supabase.from("reviews").update(next).eq("id", review.id).eq("user_id", userId);
    if (error) {
      console.error("[MyReviewList] 리뷰 수정 실패", error);
      if (swapReviewId) await setMyReviewRating(supabase, userId, swapReviewId, 5); // 교체 되돌리기
      setSaving(false);
      setError("저장하지 못했어요. 다시 시도해 주세요.");
      return;
    }
    setSaving(false);
    setSwapCandidates(null);
    if (swapReviewId) onDemoted(swapReviewId);
    onSaved({ ...review, ...next });
  }

  return (
    <div className="fixed inset-0 z-[60] mx-auto flex max-w-[430px] flex-col justify-end bg-black/40" role="dialog" aria-modal>
      <button type="button" aria-label="닫기" onClick={onClose} className="flex-1 cursor-default" />
      <div className="animate-[sheet-up_0.22s_ease-out] rounded-t-3xl bg-white px-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] pt-5">
        <h2 className="text-lg font-bold">기록 수정</h2>
        <p className="mt-0.5 truncate text-sm text-gray-500">{review.place?.name}</p>
        <div className="mt-5">
          <StarRatingInput value={rating} onChange={setRating} />
          <RatingGuideLine
            rating={rating}
            slotText={rating === 5 ? fiveStarSlotText(slots, review.place_id, review.id) : null}
          />
        </div>
        <textarea
          value={comment}
          onChange={(e) => setComment(e.target.value)}
          maxLength={COMMENT_MAX}
          rows={3}
          placeholder="한 줄 평을 남겨 주세요"
          className="mt-5 w-full resize-none rounded-xl border border-gray-300 p-3 text-base outline-none focus:border-orange-400"
        />
        <p className="mt-1 text-right text-xs text-gray-400">
          {comment.length}/{COMMENT_MAX}
        </p>
        {error && <p className="mt-1 text-sm text-red-500">{error}</p>}
        <div className="mt-3 flex gap-2">
          <button onClick={onClose} className="h-12 flex-1 rounded-xl border border-gray-300 text-sm font-medium active:bg-gray-50">
            취소
          </button>
          <button
            onClick={() => save()}
            disabled={!changed || saving}
            className="h-12 flex-1 rounded-xl bg-orange-500 text-sm font-semibold text-white active:bg-orange-600 disabled:bg-gray-200 disabled:text-gray-400"
          >
            {saving ? "저장 중…" : "저장"}
          </button>
        </div>
      </div>
      {swapCandidates && (
        <FiveStarSwapDialog
          places={swapCandidates}
          newPlaceName={review.place?.name ?? "이 곳"}
          busy={saving}
          onConfirm={(id) => save(id)}
          onClose={() => setSwapCandidates(null)}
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
    const supabase = createClient();
    const { error } = await supabase.from("reviews").delete().eq("id", review.id).eq("user_id", userId);
    if (error) {
      console.error("[MyReviewList] 리뷰 삭제 실패", error);
      setBusy(false);
      setError("삭제하지 못했어요. 다시 시도해 주세요.");
      return;
    }
    // 리뷰가 지워진 뒤 사진 정리 — 실패해도 리뷰 삭제는 완료된 것으로 본다
    const path = review.photo_url ? photoPathOf(review.photo_url, userId) : null;
    if (path) {
      const { error: storageError } = await supabase.storage.from(PHOTO_BUCKET).remove([path]);
      if (storageError) console.error("[MyReviewList] 사진 정리 실패", storageError);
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
