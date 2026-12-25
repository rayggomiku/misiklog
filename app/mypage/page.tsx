"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Pencil, Settings, UserRound } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { currentPath, loginHref, onboardingHref } from "@/lib/loginNext";
import { BLOCKED_NICKNAME_MESSAGE, isBlockedNicknameError, isNicknameBlocked, validateNickname } from "@/lib/nickname";
import NicknameField from "@/components/NicknameField";
import MyActivity from "@/components/mypage/MyActivity";
import BadgeMedal from "@/components/BadgeMedal";
import { BADGES_ENABLED } from "@/lib/badges";
import { isMissingSchema } from "@/lib/placeMenus";
import { withOptionalColumns } from "@/lib/optionalColumns";
import SpoonGradeBadge from "@/components/SpoonGradeBadge";
import { UserAvatar } from "@/components/UserListItem";
import AvatarEditor from "@/components/mypage/AvatarEditor";
import SanctionNotice from "@/components/SanctionNotice";
import {
  NICKNAME_LOCKED_MESSAGE,
  fetchUserSanctions,
  isNicknameLockedError,
  type ActiveSanction,
} from "@/lib/sanctions";

type Profile = {
  id: string;
  nickname: string;
  avatar_url: string | null;
  equipped_badge: string | null;
  /** 스푼 등급 (spoon_grade.sql 실행 전이면 null → 배지 숨김) */
  reviewer_level: number | null;
};
type ProfileRow = {
  id: string;
  nickname: string | null;
  avatar_url: string | null;
  agreed_terms: boolean;
  equipped_badge?: string | null;
  reviewer_level?: number | null;
};

export default function MyPage() {
  const router = useRouter();
  const [status, setStatus] = useState<"loading" | "guest" | "member" | "error">("loading");
  const [profile, setProfile] = useState<Profile | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    const supabase = createClient();
    (async () => {
      // 기기에 저장된 로그인 정보만 읽는다 (getUser 는 매번 인증 서버를 다녀와 느림 — 데이터 보호는 DB 의 RLS 가 담당)
      const { data: { session } } = await supabase.auth.getSession();
      const user = session?.user;
      if (!user) return setStatus("guest");
      const query = (columns: string) =>
        supabase.from("users").select(columns).eq("id", user.id).maybeSingle<ProfileRow>();
      // badges.sql · spoon_grade.sql 실행 전이면 없는 칸만 빼고 다시 조회
      const { data, error } = await withOptionalColumns(["equipped_badge", "reviewer_level"], (enabled) =>
        query(["id, nickname, avatar_url, agreed_terms", ...enabled].join(", ")),
      );
      // 조회 실패는 "신규 유저"가 아니므로 온보딩으로 보내지 않고 다시 시도하게 한다
      if (error) return setStatus("error");
      if (!data || !data.agreed_terms) return router.replace(onboardingHref(currentPath()));
      setProfile({
        id: data.id,
        nickname: data.nickname ?? "",
        avatar_url: data.avatar_url,
        equipped_badge: data.equipped_badge ?? null,
        reviewer_level: data.reviewer_level ?? null,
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
        <button
          type="button"
          onClick={() => router.push(loginHref(currentPath()))}
          className="mt-6 flex h-12 w-full max-w-[280px] items-center justify-center rounded-xl bg-orange-500 text-base font-semibold text-white active:bg-orange-600"
        >
          로그인하러 가기
        </button>
      </section>
    );
  }

  return <MemberView profile={profile} onProfileChange={setProfile} />;
}

function MemberView({ profile, onProfileChange }: { profile: Profile; onProfileChange: (p: Profile) => void }) {
  const [editing, setEditing] = useState(false);
  const [nickname, setNickname] = useState(profile.nickname);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** 대표 뱃지 메달 → [뱃지] 탭 열기 요청 */
  const [tabRequest, setTabRequest] = useState<{ tab: "badges"; n: number } | undefined>(undefined);
  /** 운영자가 건 닉네임 변경 제한 (supabase/user_sanctions.sql) — 수정 화면을 열 때마다 새로 확인 */
  const [nicknameLock, setNicknameLock] = useState<ActiveSanction | null>(null);

  function startEdit() {
    setNickname(profile.nickname);
    setError(null);
    setEditing(true);
    fetchUserSanctions(createClient(), profile.id).then((s) => setNicknameLock(s.nickname));
  }

  // 설정 > [프로필 수정] (/mypage?edit=1) 로 들어오면 바로 수정 화면
  useEffect(() => {
    if (new URLSearchParams(window.location.search).get("edit") !== "1") return;
    window.history.replaceState(null, "", "/mypage");
    // 주소(외부 상태)를 읽어 한 번만 여는 것 — 화면이 캐시돼 있다가 다시 보일 때도 동작해야 해서 effect 에서 연다
    // eslint-disable-next-line react-hooks/set-state-in-effect
    startEdit();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const trimmed = nickname.trim();
  // 다른 사람과 같은 닉네임도 허용 — 형식·금지어만 본다
  const canSave = !saving && !nicknameLock && trimmed !== profile.nickname && !validateNickname(trimmed);

  async function saveNickname() {
    if (!canSave) return;
    // 금지어·형식 재확인 (저장 직전)
    const invalid = validateNickname(trimmed);
    if (invalid) return setError(invalid);
    setSaving(true);
    setError(null);
    const supabase = createClient();
    // 운영자가 초기화한 닉네임(되돌리기 전)인지 확인 — 확인에 실패해도 저장할 때 DB 트리거(SM001)가 막는다
    if (await isNicknameBlocked(supabase, trimmed).catch(() => false)) {
      setSaving(false);
      return setError(BLOCKED_NICKNAME_MESSAGE);
    }
    const { error } = await supabase.from("users").update({ nickname: trimmed }).eq("id", profile.id);
    setSaving(false);
    if (error) {
      if (isNicknameLockedError(error)) {
        fetchUserSanctions(createClient(), profile.id).then((s) => setNicknameLock(s.nickname));
      }
      setError(
        isNicknameLockedError(error)
          ? NICKNAME_LOCKED_MESSAGE
          : isBlockedNicknameError(error)
          ? BLOCKED_NICKNAME_MESSAGE
          : "저장하지 못했어요. 다시 시도해 주세요.",
      );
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

  return (
    <section className="p-5">
      <div className="flex items-center justify-between gap-2">
        <h1 className="text-xl font-bold">마이페이지</h1>
        <div className="flex items-center gap-1">
          {/* 프로필 수정 (사진 · 닉네임) */}
          {!editing && (
            <button
              type="button"
              onClick={startEdit}
              className="flex h-9 items-center gap-1 rounded-full bg-gray-100 px-3 text-xs font-semibold text-gray-700 active:bg-gray-200"
            >
              <Pencil size={14} /> 프로필 수정
            </button>
          )}
          {/* 설정: 프로필 수정 · 로그아웃 · 가이드 · 약관 · 버전 · 회원 탈퇴 */}
          <Link
            href="/settings"
            aria-label="설정"
            className="-mr-2 flex h-11 w-11 items-center justify-center rounded-full text-gray-600 active:bg-gray-100"
          >
            <Settings size={22} />
          </Link>
        </div>
      </div>

      <div className="mt-5">
        <div className="flex items-center gap-4">
          {editing ? (
            // 수정 화면: 프로필 사진 등록·변경·기본 이미지로 (바로 저장)
            <AvatarEditor
              userId={profile.id}
              url={profile.avatar_url}
              onChange={(avatar_url) => onProfileChange({ ...profile, avatar_url })}
            />
          ) : (
            <UserAvatar url={profile.avatar_url} size={64} />
          )}
          {!editing && (
            <>
              {/* 굵은 닉네임 / 아랫줄에 스푼 등급 */}
              <div className="min-w-0 flex-1">
                <p className="flex min-w-0 items-center gap-1.5">
                  <span className="truncate text-xl font-extrabold">{profile.nickname}</span>
                </p>
                {profile.reviewer_level != null && (
                  <p className="mt-1 flex items-center">
                    <SpoonGradeBadge level={profile.reviewer_level} />
                  </p>
                )}
              </div>
              {/* 대표 뱃지 메달 (없으면 빈 슬롯) — 누르면 [뱃지] 탭 */}
              {BADGES_ENABLED && (
                <BadgeMedal
                  value={profile.equipped_badge}
                  onClick={() => setTabRequest((r) => ({ tab: "badges", n: (r?.n ?? 0) + 1 }))}
                />
              )}
            </>
          )}
        </div>

        {editing && (
          <div className="mt-4">
            {nicknameLock ? (
              // 닉네임 변경 제한 중: 입력 대신 현재 닉네임 + 사유·해제 일시 (프로필 사진은 위에서 그대로 바꿀 수 있음)
              <>
                <p className="mb-2 text-sm font-semibold text-gray-700">닉네임</p>
                <p className="flex h-12 items-center rounded-xl border border-gray-200 bg-gray-50 px-4 text-base text-gray-500">
                  {profile.nickname}
                </p>
                <SanctionNotice type="nickname" sanction={nicknameLock} className="mt-2" />
              </>
            ) : (
              <NicknameField
                value={nickname}
                onChange={(v) => {
                  setNickname(v);
                  setError(null);
                }}
                original={profile.nickname}
              />
            )}
            {error && <p className="mt-1 text-xs text-red-500">{error}</p>}
            <div className="mt-3 flex gap-2">
              <button
                onClick={() => setEditing(false)}
                className="h-12 flex-1 rounded-xl border border-gray-300 text-sm font-medium active:bg-gray-50"
              >
                {/* 프로필 사진은 고르는 즉시 저장되므로 '취소' 대신 '닫기' */}
                닫기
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
      <MyActivity userId={profile.id} equipped={profile.equipped_badge} onEquip={equip} tabRequest={tabRequest} />

    </section>
  );
}
