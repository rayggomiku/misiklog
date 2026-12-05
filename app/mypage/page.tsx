"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Pencil, UserRound } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { isUniqueViolation, userTag } from "@/lib/nickname";
import NicknameField from "@/components/NicknameField";
import MyActivity from "@/components/mypage/MyActivity";

type Profile = { id: string; nickname: string; avatar_url: string | null };

export default function MyPage() {
  const router = useRouter();
  const [status, setStatus] = useState<"loading" | "guest" | "member" | "error">("loading");
  const [profile, setProfile] = useState<Profile | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    const supabase = createClient();
    (async () => {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return setStatus("guest");
      const { data, error } = await supabase
        .from("users")
        .select("id, nickname, avatar_url, agreed_terms")
        .eq("id", user.id)
        .maybeSingle();
      // 조회 실패는 "신규 유저"가 아니므로 온보딩으로 보내지 않고 다시 시도하게 한다
      if (error) return setStatus("error");
      if (!data || !data.agreed_terms) return router.replace("/onboarding");
      setProfile({ id: data.id, nickname: data.nickname ?? "", avatar_url: data.avatar_url });
      setStatus("member");
    })();
  }, [router, reloadKey]);

  if (status === "loading") return <p className="p-5 text-sm text-gray-400">불러오는 중…</p>;

  if (status === "error") {
    return (
      <section className="flex min-h-[calc(100dvh-var(--nav-space))] flex-col items-center justify-center px-6 text-center">
        <p className="text-sm text-gray-500">내 정보를 불러오지 못했어요.</p>
        <button
          onClick={() => {
            setStatus("loading");
            setReloadKey((k) => k + 1);
          }}
          className="mt-4 h-12 w-full max-w-[280px] rounded-xl border border-gray-300 text-sm font-medium active:bg-gray-50"
        >
          다시 시도
        </button>
      </section>
    );
  }

  if (status === "guest" || !profile) {
    return (
      <section className="flex min-h-[calc(100dvh-var(--nav-space))] flex-col items-center justify-center px-6 text-center">
        <UserRound size={48} className="text-gray-300" />
        <h1 className="mt-4 text-lg font-bold">로그인이 필요해요</h1>
        <p className="mt-2 text-sm text-gray-500">로그인하면 내 기록과 통계를 볼 수 있어요.</p>
        <Link
          href="/login"
          className="mt-6 flex h-12 w-full max-w-[280px] items-center justify-center rounded-xl bg-orange-500 text-base font-semibold text-white active:bg-orange-600"
        >
          로그인하러 가기
        </Link>
      </section>
    );
  }

  return <MemberView profile={profile} onProfileChange={setProfile} />;
}

function MemberView({ profile, onProfileChange }: { profile: Profile; onProfileChange: (p: Profile) => void }) {
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [nickname, setNickname] = useState(profile.nickname);
  const [verified, setVerified] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [withdrawing, setWithdrawing] = useState(false);

  const trimmed = nickname.trim();
  const canSave = !saving && trimmed !== profile.nickname && trimmed === verified;

  async function saveNickname() {
    if (!canSave) return;
    setSaving(true);
    setError(null);
    const { error } = await createClient().from("users").update({ nickname: trimmed }).eq("id", profile.id);
    setSaving(false);
    if (error) {
      setError(isUniqueViolation(error) ? "이미 사용 중인 닉네임이에요." : "저장하지 못했어요. 다시 시도해 주세요.");
      setVerified(null);
      return;
    }
    onProfileChange({ ...profile, nickname: trimmed });
    setEditing(false);
  }

  async function logout() {
    await createClient().auth.signOut();
    router.replace("/");
    router.refresh();
  }

  async function withdraw() {
    setWithdrawing(true);
    const res = await fetch("/api/auth/withdraw", { method: "POST" });
    if (!res.ok) {
      const { error } = await res.json().catch(() => ({ error: null }));
      alert(error ?? "탈퇴 처리 중 문제가 생겼어요.");
      setWithdrawing(false);
      return;
    }
    await createClient().auth.signOut({ scope: "local" });
    router.replace("/");
    router.refresh();
  }

  return (
    <section className="p-5">
      <h1 className="text-xl font-bold">마이페이지</h1>

      <div className="mt-6 rounded-2xl border border-gray-200 p-5">
        <div className="flex items-center gap-4">
          {profile.avatar_url ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={profile.avatar_url} alt="" className="h-14 w-14 rounded-full object-cover" />
          ) : (
            <span className="flex h-14 w-14 items-center justify-center rounded-full bg-gray-100">
              <UserRound className="text-gray-400" />
            </span>
          )}
          {!editing && (
            <>
              {/* 닉네임 + 동명이인 구분 태그 */}
              <p className="flex min-w-0 flex-1 items-baseline gap-1.5">
                <span className="truncate text-lg font-semibold">{profile.nickname}</span>
                <span className="shrink-0 text-xs text-gray-400">{userTag(profile.id)}</span>
              </p>
              <button
                onClick={() => {
                  setNickname(profile.nickname);
                  setVerified(null);
                  setError(null);
                  setEditing(true);
                }}
                className="flex h-10 items-center gap-1 rounded-lg px-3 text-sm text-gray-600 active:bg-gray-100"
              >
                <Pencil size={16} /> 수정
              </button>
            </>
          )}
        </div>

        {editing && (
          <div className="mt-4">
            <NicknameField
              userId={profile.id}
              value={nickname}
              onChange={setNickname}
              original={profile.nickname}
              verified={verified}
              onVerified={setVerified}
            />
            {error && <p className="mt-1 text-xs text-red-500">{error}</p>}
            <div className="mt-3 flex gap-2">
              <button
                onClick={() => setEditing(false)}
                className="h-12 flex-1 rounded-xl border border-gray-300 text-sm font-medium active:bg-gray-50"
              >
                취소
              </button>
              <button
                onClick={saveNickname}
                disabled={!canSave}
                className="h-12 flex-1 rounded-xl bg-orange-500 text-sm font-semibold text-white active:bg-orange-600 disabled:bg-gray-200 disabled:text-gray-400"
              >
                {saving ? "저장 중…" : "저장"}
              </button>
            </div>
          </div>
        )}
      </div>

      {/* 9-2단계: 팔로우 · 활동 수치 · 정복 지도 · 취향 분석 · 내 기록 */}
      <MyActivity userId={profile.id} />

      <div className="mt-10 flex flex-col gap-2">
        <button onClick={logout} className="h-12 rounded-xl border border-gray-300 text-sm font-medium active:bg-gray-50">
          로그아웃
        </button>
        <button onClick={() => setConfirmOpen(true)} className="h-12 rounded-xl text-sm text-gray-400 underline active:bg-gray-50">
          회원탈퇴
        </button>
      </div>

      {confirmOpen && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/40 px-8" role="dialog" aria-modal>
          <div className="w-full max-w-[340px] rounded-2xl bg-white p-6">
            <h2 className="text-lg font-bold">정말 탈퇴하시겠어요?</h2>
            <p className="mt-2 text-sm leading-relaxed text-gray-500">
              작성한 리뷰, 사진, 북마크가 모두 즉시 삭제되며 되돌릴 수 없어요.
            </p>
            <div className="mt-6 flex gap-2">
              <button
                onClick={() => setConfirmOpen(false)}
                disabled={withdrawing}
                className="h-12 flex-1 rounded-xl border border-gray-300 text-sm font-medium active:bg-gray-50"
              >
                취소
              </button>
              <button
                onClick={withdraw}
                disabled={withdrawing}
                className="h-12 flex-1 rounded-xl bg-red-500 text-sm font-semibold text-white active:bg-red-600 disabled:opacity-60"
              >
                {withdrawing ? "처리 중…" : "탈퇴하기"}
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
