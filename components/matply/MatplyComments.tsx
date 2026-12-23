"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";
import { timeAgo } from "@/lib/homeQueries";
import { COMMENT_MAX } from "@/lib/matply";

type Comment = { id: string; body: string; created_at: string; user_id: string; nickname: string | null };

/** 맛플리 댓글 (답글 없음). 삭제: 쓴 사람 · 맛플리 주인, 신고: 남의 댓글 */
export default function MatplyComments({
  matplyId,
  myId,
  isMine,
  onReport,
  onToast,
  onCount,
}: {
  matplyId: string;
  myId: string | null;
  isMine: boolean;
  onReport: (commentId: string) => void;
  onToast: (message: string) => void;
  onCount: (delta: number) => void;
}) {
  const [items, setItems] = useState<Comment[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [body, setBody] = useState("");
  const [busy, setBusy] = useState(false);
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    let cancelled = false;
    createClient()
      .rpc("list_matply_comments", { p_matply: matplyId })
      .then(({ data, error }) => {
        if (cancelled) return;
        if (error) console.error("[matply] 댓글 조회 실패", error);
        setFailed(!!error);
        setItems((data ?? []) as Comment[]);
      });
    return () => {
      cancelled = true;
    };
  }, [matplyId, reload]);

  async function submit() {
    const text = body.trim();
    if (!text || busy || !myId) return;
    setBusy(true);
    const { error } = await createClient().from("matply_comments").insert({ matply_id: matplyId, user_id: myId, body: text });
    setBusy(false);
    if (error) {
      console.error("[matply] 댓글 저장 실패", error);
      return onToast("댓글을 남기지 못했어요. 다시 시도해 주세요.");
    }
    setBody("");
    onCount(1);
    setReload((n) => n + 1);
  }
  async function remove(id: string) {
    if (confirmId !== id) return setConfirmId(id);
    setConfirmId(null);
    // 권한이 없으면 에러 없이 0줄 삭제로 끝난다
    const { data, error } = await createClient().from("matply_comments").delete().eq("id", id).select("id");
    if (error || !data?.length) return onToast("댓글을 지우지 못했어요. 다시 시도해 주세요.");
    setItems((prev) => prev?.filter((c) => c.id !== id) ?? prev);
    onCount(-1);
  }

  return (
    <section id="comments" className="border-t-8 border-gray-50 px-5 py-6">
      <h2 className="text-lg font-extrabold">댓글</h2>
      {myId && (
        <div className="mt-3 flex items-end gap-2">
          <textarea
            value={body}
            onChange={(e) => setBody(e.target.value)}
            maxLength={COMMENT_MAX}
            rows={body.length > 24 ? 3 : 1}
            placeholder="댓글 남기기"
            aria-label="댓글"
            className="min-h-12 flex-1 resize-none rounded-xl border border-gray-300 px-3.5 py-3 text-base leading-snug outline-none focus:border-orange-500"
          />
          <button type="button" onClick={submit} disabled={!body.trim() || busy} className="h-12 shrink-0 rounded-xl bg-gray-900 px-4 text-sm font-bold text-white disabled:bg-gray-200 disabled:text-gray-400">
            등록
          </button>
        </div>
      )}
      {items === null ? (
        <div className="mt-4 h-16 animate-pulse rounded-xl bg-gray-100" />
      ) : failed ? (
        <button type="button" onClick={() => setReload((n) => n + 1)} className="mt-3 text-sm text-gray-500 underline">댓글을 불러오지 못했어요. 다시 시도</button>
      ) : items.length === 0 ? (
        <p className="mt-3 text-sm text-gray-500">아직 댓글이 없어요.</p>
      ) : (
        <ul className="mt-2 divide-y divide-gray-100">
          {items.map((c) => (
            <li key={c.id} className="py-3">
              <div className="flex items-center gap-1.5 text-xs text-gray-500">
                <Link href={`/users/${c.user_id}`} className="truncate font-bold text-gray-900">{c.nickname ?? "스푼마크 회원"}</Link>
                <span className="shrink-0">{timeAgo(c.created_at)}</span>
                <span className="ml-auto flex shrink-0">
                  {(c.user_id === myId || isMine) && (
                    <button type="button" onClick={() => remove(c.id)} className={`min-h-9 px-2 ${confirmId === c.id ? "font-bold text-red-600" : ""}`}>
                      {confirmId === c.id ? "한 번 더 누르면 삭제" : "삭제"}
                    </button>
                  )}
                  {myId && c.user_id !== myId && <button type="button" onClick={() => onReport(c.id)} className="min-h-9 px-2">신고</button>}
                </span>
              </div>
              <p className="whitespace-pre-line break-words text-[15px] leading-relaxed text-gray-800">{c.body}</p>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
