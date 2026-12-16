"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, Check, Search, Send, ShieldAlert, X } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { loginHref } from "@/lib/loginNext";
import { fetchMyAccount } from "@/lib/myAccount";
import {
  NOTIFICATION_BODY_MAX,
  NOTIFICATION_LINK_MAX,
  NOTIFICATION_TITLE_MAX,
  isValidNotificationLink,
} from "@/lib/notifications";

type Target = "all" | "users";
type UserHit = { id: string; nickname: string | null; avatar_url: string | null };

/** 특정 사용자로 한 번에 보낼 수 있는 최대 인원 */
const MAX_RECIPIENTS = 50;

/**
 * 운영자(슈퍼바이저) 전용 알림 발송 화면.
 * 대상(전체 / 닉네임 검색으로 고른 특정 사용자) · 제목 · 내용 · (선택) 이동 경로 → send_notification RPC.
 * DB 도 운영자만 발송 가능 (supabase/notifications.sql). 진입: 설정 > 운영 > 알림 발송, 알림함 [알림 발송]
 */
export default function AdminNotificationsPage() {
  const router = useRouter();
  const [access, setAccess] = useState<"checking" | "denied" | "login" | "ok">("checking");
  const [target, setTarget] = useState<Target>("all");
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<UserHit[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [selected, setSelected] = useState<UserHit[]>([]);
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [link, setLink] = useState("");
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<number | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const supabase = createClient();
      const { data: { session } } = await supabase.auth.getSession();
      if (cancelled) return;
      if (!session) return setAccess("login");
      const { data } = await fetchMyAccount(supabase, session.user.id);
      if (cancelled) return;
      setAccess(data?.role === "supervisor" ? "ok" : "denied");
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  function goBack() {
    if (window.history.length > 1) router.back();
    else router.push("/settings");
  }

  async function search() {
    const q = query.trim();
    if (!q) return;
    setSearching(true);
    // 닉네임 검색용 와일드카드(%, _)는 글자 그대로 찾도록 이스케이프
    const pattern = `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
    const { data, error } = await createClient()
      .from("users")
      .select("id, nickname, avatar_url")
      .ilike("nickname", pattern)
      .order("nickname")
      .limit(20);
    setSearching(false);
    if (error) {
      console.error("[admin/notifications] 사용자 검색 실패", error);
      setHits([]);
      return;
    }
    setHits((data ?? []) as UserHit[]);
  }

  function toggleUser(u: UserHit) {
    setSelected((prev) =>
      prev.some((s) => s.id === u.id)
        ? prev.filter((s) => s.id !== u.id)
        : prev.length >= MAX_RECIPIENTS
          ? prev
          : [...prev, u],
    );
  }

  const linkTrim = link.trim();
  const linkError = linkTrim && !isValidNotificationLink(linkTrim) ? "‘/’로 시작하는 앱 안 경로만 쓸 수 있어요 (예: /mypage)" : null;
  const canSend =
    title.trim().length > 0 &&
    body.trim().length > 0 &&
    !linkError &&
    (target === "all" || selected.length > 0) &&
    !sending;

  async function send() {
    setSending(true);
    setError(null);
    const { data, error } = await createClient().rpc("send_notification", {
      p_title: title.trim(),
      p_body: body.trim(),
      p_link: linkTrim || null,
      p_user_ids: target === "all" ? null : selected.map((u) => u.id),
    });
    setSending(false);
    setConfirmOpen(false);
    if (error) {
      console.error("[admin/notifications] 발송 실패", error);
      setError(
        error.code === "42501"
          ? "운영자만 알림을 보낼 수 있어요."
          : error.code === "PGRST202"
            ? "DB 설정(notifications.sql)을 먼저 실행해 주세요."
            : (error.message ?? "보내지 못했어요. 다시 시도해 주세요."),
      );
      return;
    }
    setDone(typeof data === "number" ? data : 0);
    setTitle("");
    setBody("");
    setLink("");
    setSelected([]);
  }

  const recipientLabel = target === "all" ? "전체 사용자" : `${selected.length}명`;

  return (
    <div className="min-h-full bg-gray-50 pb-10">
      <header className="sticky top-0 z-30 flex h-14 items-center gap-1 border-b border-gray-100 bg-white/90 px-2 backdrop-blur-md">
        <button
          type="button"
          onClick={goBack}
          aria-label="뒤로가기"
          className="flex h-11 w-11 items-center justify-center rounded-full text-gray-700 active:bg-gray-100"
        >
          <ArrowLeft size={22} />
        </button>
        <h1 className="text-base font-bold">알림 발송</h1>
      </header>

      {access === "checking" && (
        <div className="space-y-3 px-4 pt-4">
          {[0, 1].map((i) => (
            <div key={i} className="h-32 animate-pulse rounded-2xl bg-white" />
          ))}
        </div>
      )}

      {(access === "denied" || access === "login") && (
        <div className="flex flex-col items-center px-8 pt-24 text-center">
          <ShieldAlert size={40} className="text-gray-300" />
          <p className="mt-4 text-base font-bold text-gray-900">
            {access === "login" ? "로그인이 필요해요" : "접근 권한이 없어요"}
          </p>
          <p className="mt-1.5 text-sm leading-relaxed text-gray-500">
            {access === "login" ? "운영자 계정으로 로그인해 주세요." : "이 화면은 운영자만 볼 수 있어요."}
          </p>
          <Link
            href={access === "login" ? loginHref("/admin/notifications") : "/"}
            replace
            className="mt-6 flex h-12 w-full max-w-[260px] items-center justify-center rounded-xl bg-orange-500 text-sm font-semibold text-white active:bg-orange-600"
          >
            {access === "login" ? "로그인하기" : "홈으로 돌아가기"}
          </Link>
        </div>
      )}

      {access === "ok" && (
        <div className="space-y-3 px-4 pt-4">
          {done !== null && (
            <div className="flex items-center gap-2 rounded-xl bg-emerald-50 px-4 py-3 text-sm text-emerald-700">
              <Check size={16} className="shrink-0" />
              <span className="flex-1">{done.toLocaleString("ko-KR")}명에게 알림을 보냈어요.</span>
              <button type="button" onClick={() => setDone(null)} aria-label="닫기" className="-mr-1 p-1">
                <X size={16} />
              </button>
            </div>
          )}

          {/* 발송 대상 */}
          <section className="rounded-2xl bg-white px-4 py-4">
            <p className="text-sm font-bold text-gray-900">발송 대상</p>
            <div className="mt-3 grid grid-cols-2 gap-2">
              {(
                [
                  ["all", "전체 사용자"],
                  ["users", "특정 사용자"],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setTarget(key)}
                  aria-pressed={target === key}
                  className={`h-11 rounded-xl border text-sm ${
                    target === key ? "border-orange-500 bg-orange-50 font-semibold text-orange-600" : "border-gray-200 text-gray-700"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            {target === "users" && (
              <div className="mt-4">
                {selected.length > 0 && (
                  <ul className="mb-3 flex flex-wrap gap-1.5">
                    {selected.map((u) => (
                      <li key={u.id}>
                        <button
                          type="button"
                          onClick={() => toggleUser(u)}
                          className="flex h-8 items-center gap-1 rounded-full bg-gray-900 pl-3 pr-2 text-[13px] text-white"
                        >
                          {u.nickname ?? "(이름 없음)"} <X size={14} />
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    search();
                  }}
                  className="flex gap-2"
                >
                  <input
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="닉네임 검색"
                    className="h-11 min-w-0 flex-1 rounded-xl border border-gray-200 px-3.5 text-[15px] outline-none focus:border-orange-400"
                  />
                  <button
                    type="submit"
                    disabled={!query.trim() || searching}
                    aria-label="검색"
                    className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-gray-900 text-white disabled:bg-gray-300"
                  >
                    <Search size={18} />
                  </button>
                </form>
                {hits !== null && (
                  <ul className="mt-2 max-h-64 overflow-y-auto">
                    {hits.length === 0 ? (
                      <li className="py-4 text-center text-sm text-gray-400">검색 결과가 없어요</li>
                    ) : (
                      hits.map((u) => {
                        const on = selected.some((s) => s.id === u.id);
                        return (
                          <li key={u.id}>
                            <button
                              type="button"
                              onClick={() => toggleUser(u)}
                              aria-pressed={on}
                              className="flex min-h-12 w-full items-center gap-3 rounded-xl px-2 text-left active:bg-gray-50"
                            >
                              {u.avatar_url ? (
                                // eslint-disable-next-line @next/next/no-img-element -- 소셜 프로필 외부 이미지
                                <img src={u.avatar_url} alt="" className="h-8 w-8 shrink-0 rounded-full object-cover" />
                              ) : (
                                <span className="h-8 w-8 shrink-0 rounded-full bg-gray-100" />
                              )}
                              <span className="min-w-0 flex-1">
                                <span className="block truncate text-[15px] text-gray-900">{u.nickname ?? "(이름 없음)"}</span>
                                <span className="block truncate text-[11px] text-gray-400">{u.id.slice(0, 8)}</span>
                              </span>
                              <span
                                className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full border ${
                                  on ? "border-orange-500 bg-orange-500 text-white" : "border-gray-300"
                                }`}
                              >
                                {on && <Check size={14} />}
                              </span>
                            </button>
                          </li>
                        );
                      })
                    )}
                  </ul>
                )}
                <p className="mt-2 text-[11px] text-gray-400">
                  닉네임은 중복될 수 있어요. 아이디 앞자리로 구분해 주세요. (최대 {MAX_RECIPIENTS}명)
                </p>
              </div>
            )}
          </section>

          {/* 내용 */}
          <section className="space-y-4 rounded-2xl bg-white px-4 py-4">
            <label className="block">
              <span className="flex justify-between text-sm font-bold text-gray-900">
                제목 <span className="text-xs font-normal text-gray-400">{title.length}/{NOTIFICATION_TITLE_MAX}</span>
              </span>
              <input
                value={title}
                onChange={(e) => setTitle(e.target.value.slice(0, NOTIFICATION_TITLE_MAX))}
                placeholder="예: 스푼마크 업데이트 안내"
                className="mt-2 h-11 w-full rounded-xl border border-gray-200 px-3.5 text-[15px] outline-none focus:border-orange-400"
              />
            </label>
            <label className="block">
              <span className="flex justify-between text-sm font-bold text-gray-900">
                내용 <span className="text-xs font-normal text-gray-400">{body.length}/{NOTIFICATION_BODY_MAX}</span>
              </span>
              <textarea
                value={body}
                onChange={(e) => setBody(e.target.value.slice(0, NOTIFICATION_BODY_MAX))}
                rows={5}
                placeholder="알림 내용을 입력해 주세요"
                className="mt-2 w-full resize-none rounded-xl border border-gray-200 px-3.5 py-3 text-[15px] leading-relaxed outline-none focus:border-orange-400"
              />
            </label>
            <label className="block">
              <span className="text-sm font-bold text-gray-900">
                이동 경로 <span className="text-xs font-normal text-gray-400">(선택)</span>
              </span>
              <input
                value={link}
                onChange={(e) => setLink(e.target.value.slice(0, NOTIFICATION_LINK_MAX))}
                placeholder="예: /mypage, /places/…"
                autoCapitalize="off"
                autoCorrect="off"
                className={`mt-2 h-11 w-full rounded-xl border px-3.5 text-[15px] outline-none ${
                  linkError ? "border-red-300 focus:border-red-400" : "border-gray-200 focus:border-orange-400"
                }`}
              />
              <span className={`mt-1 block text-[11px] ${linkError ? "text-red-500" : "text-gray-400"}`}>
                {linkError ?? "알림을 누르면 이 화면으로 이동해요"}
              </span>
            </label>
          </section>

          {error && <p className="rounded-xl bg-red-50 px-4 py-3 text-sm text-red-600">{error}</p>}

          {/* 보내기: 폼이 길어져도 하단 탭바 바로 위에 붙어 항상 보이게 (탭바 높이 = --nav-space, 홈 바 영역 포함) */}
          <div className="sticky bottom-[var(--nav-space)] z-20 -mx-4 bg-gradient-to-t from-gray-50 from-70% to-transparent px-4 pb-2 pt-4">
            <button
              type="button"
              disabled={!canSend}
              onClick={() => setConfirmOpen(true)}
              className="flex h-12 w-full items-center justify-center gap-1.5 rounded-xl bg-orange-500 text-[15px] font-semibold text-white shadow-[0_4px_14px_rgba(249,115,22,0.25)] active:bg-orange-600 disabled:bg-gray-300 disabled:shadow-none"
            >
              <Send size={17} /> {recipientLabel}에게 보내기
            </button>
          </div>
        </div>
      )}

      {/* 발송 확인 — 하단 탭바(z-50)보다 위 레이어. 내용이 길면 미리보기만 스크롤되고 버튼은 아래에 고정 */}
      {confirmOpen && (
        <div
          className="fixed inset-0 z-[70] flex items-end justify-center bg-black/40"
          role="dialog"
          aria-modal
          aria-label="알림 발송 확인"
          onClick={() => !sending && setConfirmOpen(false)}
        >
          <div
            className="flex max-h-[85dvh] w-full max-w-[430px] flex-col rounded-t-3xl bg-white px-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] pt-6"
            onClick={(e) => e.stopPropagation()}
          >
            <p className="shrink-0 text-base font-bold text-gray-900">{recipientLabel}에게 알림을 보낼까요?</p>
            <p className="mt-1 shrink-0 text-sm text-gray-500">보낸 알림은 되돌릴 수 없어요.</p>
            <div className="mt-4 min-h-0 flex-1 overflow-y-auto rounded-xl bg-gray-50 px-4 py-3">
              <p className="break-words text-[15px] font-bold text-gray-900">{title.trim()}</p>
              <p className="mt-1 whitespace-pre-line break-words text-sm text-gray-600">{body.trim()}</p>
              {linkTrim && <p className="mt-1.5 break-all text-xs text-gray-400">→ {linkTrim}</p>}
            </div>
            <div className="mt-5 grid shrink-0 grid-cols-2 gap-2">
              <button
                type="button"
                disabled={sending}
                onClick={() => setConfirmOpen(false)}
                className="h-12 rounded-xl bg-gray-100 text-sm font-semibold text-gray-700 active:bg-gray-200"
              >
                취소
              </button>
              <button
                type="button"
                disabled={sending}
                onClick={send}
                className="h-12 rounded-xl bg-orange-500 text-sm font-semibold text-white active:bg-orange-600 disabled:bg-orange-300"
              >
                {sending ? "보내는 중…" : "보내기"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
