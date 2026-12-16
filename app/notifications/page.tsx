"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, Ban, Bell, ChevronRight, Megaphone, Send, Siren } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { loginHref } from "@/lib/loginNext";
import { fetchMyAccount } from "@/lib/myAccount";
import {
  NOTIFICATION_COLUMNS,
  formatReceivedAt,
  isNotificationsMissing,
  isValidNotificationLink,
  type AppNotification,
} from "@/lib/notifications";

/** 한 번에 보여주는 알림 수 (최근 순) */
const LIST_LIMIT = 100;

/**
 * 알림함 (홈 상단 🔔). 열면 안 읽은 알림을 모두 읽음 처리한다 — 이번에 새로 온 알림은 연한 오렌지 배경 + 점으로 표시.
 * 운영자(users.role = 'supervisor')에게만 오른쪽 위 [알림 발송] (→ /admin/notifications).
 */
export default function NotificationsPage() {
  const router = useRouter();
  /** checking = 확인 중 / login = 비로그인 / setup = SQL 미실행 / error / ok */
  const [state, setState] = useState<"checking" | "login" | "setup" | "error" | "ok">("checking");
  const [items, setItems] = useState<AppNotification[]>([]);
  /** 이 화면을 열 때 안 읽은 상태였던 알림 id (강조 표시용) */
  const [fresh, setFresh] = useState<Set<string>>(new Set());
  const [isSupervisor, setIsSupervisor] = useState(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const supabase = createClient();
      const { data: { session } } = await supabase.auth.getSession();
      if (cancelled) return;
      if (!session) return setState("login");
      const userId = session.user.id;

      const [listRes, meRes] = await Promise.all([
        supabase
          .from("notifications")
          .select(NOTIFICATION_COLUMNS)
          .eq("user_id", userId)
          .order("created_at", { ascending: false })
          .limit(LIST_LIMIT),
        fetchMyAccount(supabase, userId),
      ]);
      if (cancelled) return;
      // role 칸이 없는 DB 면 에러 → 발송 버튼만 숨김
      setIsSupervisor(meRes.data?.role === "supervisor");
      if (listRes.error) {
        if (isNotificationsMissing(listRes.error)) return setState("setup");
        console.error("[notifications] 알림 조회 실패", listRes.error);
        return setState("error");
      }
      const list = (listRes.data ?? []) as AppNotification[];
      setItems(list);
      setFresh(new Set(list.filter((n) => !n.is_read).map((n) => n.id)));
      setState("ok");

      // 열람 = 읽음 처리 (목록에 안 보이는 오래된 안 읽은 알림까지 한 번에)
      if (list.some((n) => !n.is_read)) {
        const { error } = await supabase
          .from("notifications")
          .update({ is_read: true, read_at: new Date().toISOString() })
          .eq("user_id", userId)
          .eq("is_read", false);
        if (error) console.error("[notifications] 읽음 처리 실패", error);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  function goBack() {
    if (window.history.length > 1) router.back();
    else router.push("/");
  }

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
        <h1 className="flex-1 text-base font-bold">알림</h1>
        {isSupervisor && (
          <Link
            href="/admin/notifications"
            className="mr-2 flex h-9 items-center gap-1 rounded-full bg-gray-900 px-3.5 text-[13px] font-semibold text-white active:bg-gray-700"
          >
            <Send size={14} /> 알림 발송
          </Link>
        )}
      </header>

      {state === "checking" && (
        <div className="space-y-2 px-4 pt-4">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="h-20 animate-pulse rounded-2xl bg-white" />
          ))}
        </div>
      )}

      {state !== "checking" && state !== "ok" && (
        <div className="flex flex-col items-center px-8 pt-24 text-center">
          <Bell size={40} className="text-gray-300" />
          <p className="mt-4 text-base font-bold text-gray-900">
            {state === "login" ? "로그인이 필요해요" : state === "setup" ? "아직 준비 중이에요" : "알림을 불러오지 못했어요"}
          </p>
          <p className="mt-1.5 text-sm leading-relaxed text-gray-500">
            {state === "login"
              ? "로그인하면 신고 처리 결과와 공지를 알림으로 받아요."
              : state === "setup"
                ? "DB 설정(notifications.sql)을 먼저 실행해 주세요."
                : "잠시 후 다시 시도해 주세요."}
          </p>
          {state === "login" && (
            <Link
              href={loginHref("/notifications")}
              className="mt-6 flex h-12 w-full max-w-[260px] items-center justify-center rounded-xl bg-orange-500 text-sm font-semibold text-white active:bg-orange-600"
            >
              로그인하기
            </Link>
          )}
        </div>
      )}

      {state === "ok" &&
        (items.length === 0 ? (
          <div className="flex flex-col items-center px-8 pt-24 text-center">
            <Bell size={40} className="text-gray-300" />
            <p className="mt-4 text-sm font-medium text-gray-600">아직 받은 알림이 없어요</p>
          </div>
        ) : (
          <ul className="space-y-2 px-4 pt-4">
            {items.map((n) => (
              <NotificationItem key={n.id} n={n} isNew={fresh.has(n.id)} />
            ))}
          </ul>
        ))}
      {state === "ok" && items.length >= LIST_LIMIT && (
        <p className="px-5 pt-4 text-center text-xs text-gray-400">최근 {LIST_LIMIT}개까지 보여요.</p>
      )}
    </div>
  );
}

function NotificationItem({ n, isNew }: { n: AppNotification; isNew: boolean }) {
  const Icon = n.kind === "report_result" ? Siren : n.kind === "sanction" ? Ban : Megaphone;
  const content = (
    <>
      <span
        className={`mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full ${
          n.kind === "report_result"
            ? "bg-emerald-50 text-emerald-600"
            : n.kind === "sanction"
              ? "bg-red-50 text-red-500"
              : "bg-orange-50 text-orange-500"
        }`}
      >
        <Icon size={18} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-1.5">
          {isNew && <span aria-label="새 알림" className="h-1.5 w-1.5 shrink-0 rounded-full bg-red-500" />}
          <span className="min-w-0 flex-1 truncate text-[15px] font-bold text-gray-900">{n.title}</span>
        </span>
        <span className="mt-1 block whitespace-pre-line break-words text-sm leading-relaxed text-gray-600">{n.body}</span>
        <span className="mt-1.5 block text-xs text-gray-400">{formatReceivedAt(n.created_at)}</span>
      </span>
    </>
  );
  const box = `flex gap-3 rounded-2xl px-4 py-3.5 ${isNew ? "bg-orange-50/70" : "bg-white"}`;

  if (n.link && isValidNotificationLink(n.link)) {
    return (
      <li>
        <Link href={n.link} className={`${box} active:bg-gray-100`}>
          {content}
          <ChevronRight size={18} className="mt-2 shrink-0 text-gray-300" />
        </Link>
      </li>
    );
  }
  return <li className={box}>{content}</li>;
}
