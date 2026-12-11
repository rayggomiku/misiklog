"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, BookOpen, CalendarDays, ChevronRight, FileText, Flag, Info, Loader2, LogIn, LogOut, MessageCircle, Send, ShieldCheck, Siren, UserPen, X } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { PRIVACY_POLICY, TERMS_OF_SERVICE, type PolicyDoc } from "@/lib/terms";
import WelcomeModal from "@/components/WelcomeModal";
import { prefersMonthVisit, setPrefersMonthVisit } from "@/lib/preferences";

const APP_VERSION = "v0.1 Beta";
/** 피드백·문의 이메일 */
const FEEDBACK_EMAIL = "rayggomiku@gmail.com";
const FEEDBACK_URL: string | null = `mailto:${FEEDBACK_EMAIL}?subject=${encodeURIComponent("[스푼마크] 피드백·문의")}`;

/** 마이페이지 ⚙️ → 설정: 계정 · 개인 설정 · 안내 · 서비스 정보 · (하단) 회원 탈퇴 */
export default function SettingsPage() {
  const router = useRouter();
  /** undefined = 확인 중, null = 비로그인 */
  const [userId, setUserId] = useState<string | null | undefined>(undefined);
  const [welcomeOpen, setWelcomeOpen] = useState(false);
  const [doc, setDoc] = useState<PolicyDoc | null>(null);
  const [loggingOut, setLoggingOut] = useState(false);
  const [withdrawOpen, setWithdrawOpen] = useState(false);
  const [withdrawing, setWithdrawing] = useState(false);
  const [withdrawError, setWithdrawError] = useState<string | null>(null);
  /** 탈퇴 요청 중복 방지 (state 가 반영되기 전 빠른 연타까지 막는다) */
  const withdrawingRef = useRef(false);
  /** 탈퇴 완료 → 홈으로 이동하는 중 (새로고침이 끝날 때까지 안내) */
  const [withdrawDone, setWithdrawDone] = useState(false);
  /** 개인 설정: 리뷰 방문 날짜 '월' 단위 기본 (이 기기 localStorage) — 처음 그릴 땐 꺼짐, 마운트 후 저장값으로 */
  const [monthDefault, setMonthDefault] = useState(false);

  useEffect(() => {
    setMonthDefault(prefersMonthVisit()); // eslint-disable-line react-hooks/set-state-in-effect -- 서버 렌더와 맞추려고 마운트 후 읽음
  }, []);

  function toggleMonthDefault() {
    const next = !monthDefault;
    setMonthDefault(next);
    setPrefersMonthVisit(next);
  }

  /** 운영자(users.role = 'supervisor')면 [운영 > 신고 관리 · 알림 발송] 을 보여준다 */
  const [isSupervisor, setIsSupervisor] = useState(false);

  useEffect(() => {
    const supabase = createClient();
    supabase.auth.getSession().then(async ({ data }) => {
      const id = data.session?.user.id ?? null;
      setUserId(id);
      if (!id) return;
      // role 칸이 없는 DB(supervisor_reports.sql 미실행)면 에러 → 메뉴만 숨김
      const { data: me } = await supabase.from("users").select("role").eq("id", id).maybeSingle();
      setIsSupervisor((me as { role?: string } | null)?.role === "supervisor");
    });
  }, []);

  function goBack() {
    if (window.history.length > 1) router.back();
    else router.push("/mypage");
  }

  async function logout() {
    setLoggingOut(true);
    await createClient().auth.signOut();
    router.replace("/");
    router.refresh();
  }

  async function withdraw() {
    if (withdrawingRef.current) return;
    withdrawingRef.current = true;
    setWithdrawing(true);
    setWithdrawError(null);
    const fail = (message: string) => {
      setWithdrawError(message);
      setWithdrawing(false);
      withdrawingRef.current = false;
    };
    const started = performance.now();
    let res: Response;
    try {
      res = await fetch("/api/auth/withdraw", { method: "POST" });
    } catch {
      return fail("네트워크 연결을 확인하고 다시 시도해 주세요.");
    }
    if (!res.ok) {
      const body = (await res.json().catch(() => null)) as { error?: string } | null;
      return fail(body?.error ?? "탈퇴 처리 중 문제가 생겼어요. 잠시 후 다시 시도해 주세요.");
    }
    console.info(
      `[withdraw] 요청 ${(performance.now() - started).toFixed(0)}ms (서버: ${res.headers.get("Server-Timing") ?? "-"})`,
    );
    setWithdrawDone(true);
    // 로그인 쿠키는 서버 응답이 이미 지웠다 → 이 기기의 남은 세션 정리는 기다리지 않는다 (scope local = 인증 서버 호출 없음)
    void createClient()
      .auth.signOut({ scope: "local" })
      .catch(() => {});
    // 화면 상태(캐시된 화면·use() 대기 중인 Promise 등)를 남기지 않도록 새로 불러오며 홈으로.
    // replace: 뒤로가기로 탈퇴한 계정의 설정 화면에 돌아오지 않게
    window.location.replace("/");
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
        <h1 className="text-base font-bold">설정</h1>
      </header>

      {/* 계정 */}
      <Group title="계정">
        {userId === undefined ? (
          <li className="h-14 animate-pulse bg-white" />
        ) : userId ? (
          <>
            <Row icon={<UserPen size={19} />} label="프로필 수정" href="/mypage?edit=1" />
            <Row icon={<Siren size={19} />} label="내 신고 내역" href="/settings/reports" />
            <Row icon={<LogOut size={19} />} label={loggingOut ? "로그아웃 중…" : "로그아웃"} onClick={logout} disabled={loggingOut} />
          </>
        ) : (
          <Row icon={<LogIn size={19} />} label="로그인" href="/login" />
        )}
      </Group>

      {/* 개인 설정 (이 기기에 저장) */}
      <Group title="개인 설정">
        <li>
          <button
            type="button"
            role="switch"
            aria-checked={monthDefault}
            onClick={toggleMonthDefault}
            className="flex min-h-14 w-full items-center gap-3 px-5 py-3 text-left active:bg-gray-50"
          >
            <span className="shrink-0 text-gray-500">
              <CalendarDays size={19} />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-[15px] text-gray-900">리뷰 남길 때 &lsquo;월&rsquo; 단위로 기본 설정</span>
              <span className="mt-0.5 block text-xs text-gray-400">새 리뷰의 방문 날짜를 연·월까지만 입력하도록 시작해요</span>
            </span>
            {/* 토글 스위치: 트랙 48×28, 손잡이 24 — 켜면 왼쪽 2px → 22px 로 이동 */}
            <span
              aria-hidden
              className={`relative block shrink-0 rounded-full transition-colors duration-200 ${monthDefault ? "bg-orange-500" : "bg-gray-300"}`}
              style={{ width: 48, height: 28 }}
            >
              <span
                className="absolute block rounded-full bg-white shadow-[0_1px_3px_rgba(0,0,0,0.25)] transition-[left] duration-200 ease-out"
                style={{ top: 2, left: monthDefault ? 22 : 2, width: 24, height: 24 }}
              />
            </span>
          </button>
        </li>
      </Group>

      {/* 운영 (슈퍼바이저만) */}
      {userId && isSupervisor && (
        <Group title="운영">
          <Row icon={<Flag size={19} />} label="신고 관리" href="/admin/reports" />
          <Row icon={<Send size={19} />} label="알림 발송" href="/admin/notifications" />
        </Group>
      )}

      {/* 안내 */}
      <Group title="안내">
        <Row icon={<BookOpen size={19} />} label="스푼마크 가이드 다시 보기" onClick={() => setWelcomeOpen(true)} />
        <Row icon={<FileText size={19} />} label="이용약관" onClick={() => setDoc(TERMS_OF_SERVICE)} />
        <Row icon={<ShieldCheck size={19} />} label="개인정보처리방침" onClick={() => setDoc(PRIVACY_POLICY)} />
      </Group>

      {/* 서비스 */}
      <Group title="서비스">
        <Row icon={<Info size={19} />} label="버전 정보" value={APP_VERSION} />
        {FEEDBACK_URL ? (
          <Row icon={<MessageCircle size={19} />} label="피드백 · 문의하기" href={FEEDBACK_URL} external />
        ) : (
          <Row icon={<MessageCircle size={19} />} label="피드백 · 문의" value="창구 준비 중" />
        )}
      </Group>
      <p className="mx-5 mt-2 text-xs leading-relaxed text-gray-400">
        스푼마크는 베타 서비스예요. 불편한 점이나 바라는 기능이 있다면 언제든 알려 주세요.
        <br />
        문의: <span className="select-all text-gray-500">{FEEDBACK_EMAIL}</span>
      </p>

      {/* 하단: 회원 탈퇴 (작게) */}
      {userId && (
        <div className="mt-12 flex justify-center">
          <button
            type="button"
            onClick={() => {
              setWithdrawError(null);
              setWithdrawOpen(true);
            }}
            className="h-10 rounded-lg px-3 text-xs text-gray-400 underline active:bg-gray-100"
          >
            회원 탈퇴
          </button>
        </div>
      )}

      {welcomeOpen && <WelcomeModal onClose={() => setWelcomeOpen(false)} />}

      {/* 약관 전문 */}
      {doc && (
        <div className="fixed inset-0 z-[70] mx-auto flex max-w-[430px] flex-col bg-white" role="dialog" aria-modal aria-label={doc.title}>
          <header className="flex h-14 shrink-0 items-center justify-between border-b border-gray-100 pl-5 pr-2">
            <h2 className="text-base font-bold">{doc.title}</h2>
            <button
              type="button"
              onClick={() => setDoc(null)}
              aria-label="닫기"
              className="flex h-11 w-11 items-center justify-center rounded-full text-gray-500 active:bg-gray-100"
            >
              <X size={22} />
            </button>
          </header>
          <div className="min-h-0 flex-1 overflow-y-auto px-5 pb-[calc(2rem+env(safe-area-inset-bottom))] pt-4">
            <p className="text-xs text-gray-400">시행일 {doc.updated} · 베타 기간 버전</p>
            {doc.sections.map((s) => (
              <section key={s.heading} className="mt-5">
                <h3 className="text-sm font-bold text-gray-900">{s.heading}</h3>
                <p className="mt-1.5 whitespace-pre-line text-sm leading-relaxed text-gray-600">{s.body}</p>
              </section>
            ))}
          </div>
        </div>
      )}

      {/* 회원 탈퇴 확인 */}
      {withdrawOpen && (
        <div className="fixed inset-0 z-[70] mx-auto flex max-w-[430px] items-center justify-center bg-black/40 px-6" role="dialog" aria-modal aria-label="회원 탈퇴">
          <div className="max-h-[85dvh] w-full max-w-[360px] overflow-y-auto rounded-2xl bg-white p-6">
            <h2 className="text-lg font-bold">정말 탈퇴하시겠어요?</h2>
            <p className="mt-2 text-sm leading-relaxed text-gray-500">탈퇴하면 바로 처리되며 되돌릴 수 없어요.</p>
            <div className="mt-4 rounded-xl bg-red-50 px-4 py-3 text-[13px] leading-relaxed text-gray-700">
              <p className="font-semibold text-red-600">바로 삭제돼요</p>
              <p className="mt-0.5">계정·프로필, 내 기록(별점·한 줄 평·사진), 북마크, 팔로우, 좋아요, 스푼 등급, 신고 내역</p>
            </div>
            <div className="mt-2 rounded-xl bg-gray-50 px-4 py-3 text-[13px] leading-relaxed text-gray-700">
              <p className="font-semibold text-gray-800">작성자 정보 없이 남아요</p>
              <p className="mt-0.5">
                직접 등록한 가게, 등록한 메뉴, 메뉴판 사진(&lsquo;탈퇴한 회원 제보&rsquo;로 표시) — 다른 회원들도 함께 쓰는 정보라서예요.
              </p>
            </div>
            {withdrawError && <p className="mt-3 text-sm text-red-500">{withdrawError}</p>}
            <div className="mt-5 flex gap-2">
              <button
                type="button"
                onClick={() => setWithdrawOpen(false)}
                disabled={withdrawing}
                className="h-12 flex-1 rounded-xl border border-gray-300 text-sm font-medium active:bg-gray-50"
              >
                취소
              </button>
              <button
                type="button"
                onClick={withdraw}
                disabled={withdrawing}
                aria-busy={withdrawing}
                className="flex h-12 flex-1 items-center justify-center gap-1.5 rounded-xl bg-red-500 text-sm font-semibold text-white active:bg-red-600 disabled:opacity-60"
              >
                {withdrawing ? (
                  <>
                    <Loader2 size={16} className="animate-spin" aria-hidden />{" "}
                    {withdrawDone ? "탈퇴 완료 · 이동 중..." : "탈퇴 처리 중..."}
                  </>
                ) : (
                  "탈퇴하기"
                )}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="mt-5">
      <h2 className="px-5 pb-1.5 text-xs font-semibold text-gray-500">{title}</h2>
      <ul className="divide-y divide-gray-100 border-y border-gray-100 bg-white">{children}</ul>
    </section>
  );
}

/** 설정 한 줄: 링크(href) · 버튼(onClick) · 값만 표시(value) */
function Row({
  icon,
  label,
  value,
  href,
  external,
  onClick,
  disabled,
}: {
  icon: ReactNode;
  label: string;
  value?: string;
  href?: string;
  external?: boolean;
  onClick?: () => void;
  disabled?: boolean;
}) {
  const inner = (
    <>
      <span className="shrink-0 text-gray-500">{icon}</span>
      <span className="min-w-0 flex-1 truncate text-[15px] text-gray-900">{label}</span>
      {value && <span className="shrink-0 text-sm text-gray-400">{value}</span>}
      {(href || onClick) && <ChevronRight size={18} className="shrink-0 text-gray-300" />}
    </>
  );
  const cls = "flex h-14 w-full items-center gap-3 px-5 text-left active:bg-gray-50 disabled:opacity-60";
  return (
    <li>
      {href ? (
        external ? (
          <a href={href} target="_blank" rel="noopener noreferrer" className={cls}>
            {inner}
          </a>
        ) : (
          <Link href={href} className={cls}>
            {inner}
          </Link>
        )
      ) : onClick ? (
        <button type="button" onClick={onClick} disabled={disabled} className={cls}>
          {inner}
        </button>
      ) : (
        <div className="flex h-14 items-center gap-3 px-5">{inner}</div>
      )}
    </li>
  );
}
