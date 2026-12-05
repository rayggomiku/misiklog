"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Pencil, UserRound } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { isUniqueViolation, userTag } from "@/lib/nickname";
import NicknameField from "@/components/NicknameField";
import MyActivity from "@/components/mypage/MyActivity";
import EquippedBadge from "@/components/EquippedBadge";
import { isMissingSchema } from "@/lib/placeMenus";

type Profile = { id: string; nickname: string; avatar_url: string | null; equipped_badge: string | null };
type ProfileRow = {
  id: string;
  nickname: string | null;
  avatar_url: string | null;
  agreed_terms: boolean;
  equipped_badge?: string | null;
};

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
      const query = (columns: string) =>
        supabase.from("users").select(columns).eq("id", user.id).maybeSingle<ProfileRow>();
      // badges.sql 실행 전이면 장착 칸 없이 다시 조회
      let res = await query("id, nickname, avatar_url, agreed_terms, equipped_badge");
      if (isMissingSchema(res.error)) res = await query("id, nickname, avatar_url, agreed_terms");
      const { data, error } = res;
      // 조회 실패는 "신규 유저"가 아니므로 온보딩으로 보내지 않고 다시 시도하게 한다
      if (error) return setStatus("error");
      if (!data || !data.agreed_terms) return router.replace("/onboarding");
      setProfile({
        id: data.id,
        nickname: data.nickname ?? "",
        avatar_url: data.avatar_url,
        equipped_badge: data.equipped_badge ?? null,
      });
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

  /** 대표 칭호·뱃지 장착 / 해제 (null = 해제). 실패하면 안내 문구를 돌려준다 */
  async function equip(value: string | null): Promise<string | null> {
    const { error } = await createClient().from("users").update({ equipped_badge: value }).eq("id", profile.id);
    if (error) {
      console.error("[MyPage] 장착 저장 실패", error);
      return isMissingSchema(error)
        ? "DB 업데이트(supabase/badges.sql) 후 사용할 수 있어요."
        : "저장하지 못했어요. 다시 시도해 주세요.";
    }
    onProfileChange({ ...profile, equipped_badge: value });
    return null;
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

      <div className="mt-5">
        <div className="flex items-center gap-4">
          {profile.avatar_url ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={profile.avatar_url} alt="" className="h-16 w-16 shrink-0 rounded-full object-cover" />
          ) : (
            <span className="flex h-16 w-16 shrink-0 items-center justify-center rounded-full bg-gray-100">
              <UserRound className="text-gray-400" />
            </span>
          )}
          {!editing && (
            <>
              {/* 굵은 닉네임 + 장착한 칭호·뱃지 / 아랫줄에 동명이인 구분 태그 */}
              <div className="min-w-0 flex-1">
                <p className="flex min-w-0 items-center gap-1.5">
                  <span className="truncate text-xl font-extrabold">{profile.nickname}</span>
                  <EquippedBadge value={profile.equipped_badge} />
                </p>
                <p className="mt-0.5 text-xs text-gray-400">{userTag(profile.id)}</p>
              </div>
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

      {/* 팔로워·팔로잉 / 핵심 지표 / [홈]·[나의 기록]·[입맛 분석]·[뱃지] 탭 */}
      <MyActivity userId={profile.id} equipped={profile.equipped_badge} onEquip={equip} />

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
