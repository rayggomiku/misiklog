"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { nextFromUrl, rememberLoginNext } from "@/lib/loginNext";

type Provider = "kakao" | "google";

export default function LoginPage() {
  const router = useRouter();
  const [loading, setLoading] = useState<Provider | null>(null);
  const [error, setError] = useState<string | null>(null);
  /** 카카오톡 안의 브라우저(인앱)로 열었는지 — 구글은 인앱 브라우저 로그인을 막는다 (disallowed_useragent) */
  const [inKakao, setInKakao] = useState(false);

  // 기기 정보는 브라우저에서만 읽는다 (서버 HTML 과 어긋나지 않게)
  useEffect(() => setInKakao(/KAKAOTALK/i.test(navigator.userAgent)), []);

  /** 카카오톡 인앱 → 기기 기본 브라우저로 지금 주소 열기 (카카오톡 공식 스킴) */
  function openExternal() {
    window.location.href = `kakaotalk://web/openExternal?url=${encodeURIComponent(window.location.href)}`;
  }

  useEffect(() => {
    // 이미 로그인했다면 보던 화면(없으면 홈)으로, 콜백에서 실패해 돌아왔다면 안내 문구 표시
    createClient()
      .auth.getUser()
      .then(({ data }) => {
        if (data.user) return router.replace(nextFromUrl() ?? "/");
        if (new URLSearchParams(window.location.search).get("error")) {
          setError("로그인에 실패했어요. 다시 시도해 주세요.");
        }
      });
  }, [router]);

  // 카카오·구글 화면에서 브라우저 뒤로가기로 돌아오면 '이동 중…'에 멈춰 있지 않게
  useEffect(() => {
    const onShow = (e: PageTransitionEvent) => e.persisted && setLoading(null);
    window.addEventListener("pageshow", onShow);
    return () => window.removeEventListener("pageshow", onShow);
  }, []);

  /** 로그인하지 않고 돌아가기: 보던 화면으로. 로그인에 실패해 돌아왔거나 이전 화면이 없으면 주소로 바로 연다 */
  function goBack() {
    const next = nextFromUrl();
    const failed = new URLSearchParams(window.location.search).has("error");
    if (!failed && window.history.length > 1) router.back();
    else router.replace(next ?? "/");
  }

  async function signIn(provider: Provider) {
    setLoading(provider);
    setError(null);
    rememberLoginNext(nextFromUrl());
    const { error } = await createClient().auth.signInWithOAuth({
      provider,
      options: {
        redirectTo: `${window.location.origin}/auth/callback`,
        // 구글이 브라우저에 로그인된 다른 계정으로 자동 진행하지 않도록 매번 계정 선택 화면을 띄움
        queryParams: provider === "google" ? { prompt: "select_account" } : undefined,
        // 카카오는 닉네임·프로필 사진만 요청 (이메일 account_email 권한은 요청하지 않음)
        scopes: provider === "kakao" ? "profile_nickname profile_image" : undefined,
      },
    });
    if (error) {
      setError("로그인을 시작하지 못했어요. 다시 시도해 주세요.");
      setLoading(null);
    }
  }

  return (
    <section className="flex min-h-[calc(100dvh-4rem)] flex-col px-6 pb-6 pt-[calc(0.5rem+env(safe-area-inset-top))]">
      {/* 하단 탭이 없는 화면이라 나갈 길을 따로 둔다: 왼쪽 위 뒤로가기 · 맨 아래 둘러보기 */}
      <button
        type="button"
        onClick={goBack}
        aria-label="뒤로가기"
        className="-ml-3 mb-10 flex h-11 w-11 items-center justify-center rounded-full text-gray-700 active:bg-gray-100"
      >
        <ArrowLeft size={22} />
      </button>
      <div className="flex-1">
        <p className="text-sm font-medium text-orange-500">스푼마크</p>
        <h1 className="mt-2 text-2xl font-bold leading-snug">
          나만의 미식 기록,
          <br />
          지금 시작해 보세요
        </h1>
        <p className="mt-3 text-sm text-gray-500">별점 인플레이션 없는 진짜 맛집 지도</p>
      </div>

      {inKakao && (
        <div className="mb-4 rounded-2xl bg-amber-50 px-4 py-3" role="note">
          <p className="text-[13px] font-semibold text-amber-900">카카오톡 안에서 열려 있어요</p>
          <p className="mt-1 text-[12.5px] leading-relaxed text-amber-900/80">
            카카오 로그인은 여기서 바로 할 수 있지만, Google 로그인과 홈 화면 추가는 외부 브라우저에서만 돼요.
          </p>
          <button
            type="button"
            onClick={openExternal}
            className="mt-2.5 h-10 w-full rounded-xl bg-white text-[13px] font-semibold text-amber-900 ring-1 ring-amber-200 active:bg-amber-100"
          >
            외부 브라우저로 열기
          </button>
        </div>
      )}

      {error && <p className="mb-4 rounded-xl bg-red-50 px-4 py-3 text-sm text-red-600">{error}</p>}

      <div className="flex flex-col gap-3">
        <button
          onClick={() => signIn("kakao")}
          disabled={loading !== null}
          className="flex h-14 items-center justify-center gap-2 rounded-xl bg-[#FEE500] text-base font-semibold text-black/85 active:brightness-95 disabled:opacity-60"
        >
          <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden>
            <path
              fill="currentColor"
              d="M12 3C6.48 3 2 6.5 2 10.8c0 2.78 1.86 5.22 4.66 6.6l-.95 3.48c-.08.3.26.54.52.37l4.12-2.72c.54.06 1.09.1 1.65.1 5.52 0 10-3.5 10-7.83C22 6.5 17.52 3 12 3z"
            />
          </svg>
          {loading === "kakao" ? "이동 중…" : "카카오로 시작하기"}
        </button>
        <button
          onClick={() => signIn("google")}
          disabled={loading !== null}
          className="flex h-14 items-center justify-center gap-2 rounded-xl border border-gray-300 bg-white text-base font-semibold text-gray-800 active:bg-gray-50 disabled:opacity-60"
        >
          <svg width="20" height="20" viewBox="0 0 48 48" aria-hidden>
            <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z" />
            <path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
            <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-7.9l-6.5 5C9.5 39.6 16.2 44 24 44z" />
            <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z" />
          </svg>
          {loading === "google" ? "이동 중…" : "Google로 시작하기"}
        </button>
      </div>
      <Link
        href="/"
        replace
        className="mt-3 flex h-12 items-center justify-center rounded-xl text-sm font-medium text-gray-500 active:bg-gray-100"
      >
        로그인 없이 둘러보기
      </Link>
    </section>
  );
}
