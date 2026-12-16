import { cookies } from "next/headers";
import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { LOGIN_NEXT_COOKIE, loginHref, onboardingHref, safeNextPath } from "@/lib/loginNext";
import { generateRandomNickname, isBlockedNicknameError, isUniqueViolation } from "@/lib/nickname";

/**
 * 소셜 로그인 후 돌아오는 곳.
 * 1) code → 세션 교환  2) public.users 조회(없으면 생성)  3) 닉네임 없으면 랜덤 배정
 * 4) 약관 미동의 → /onboarding, 동의 완료 → 로그인 전에 보던 화면 (없으면 /). 돌아갈 주소는 lib/loginNext.ts 쿠키
 */
export async function GET(request: NextRequest) {
  const { searchParams, origin } = request.nextUrl;
  const code = searchParams.get("code");
  const cookieStore = await cookies();
  const next = safeNextPath(cookieStore.get(LOGIN_NEXT_COOKIE)?.value);
  cookieStore.delete(LOGIN_NEXT_COOKIE); // 한 번만 쓴다 (실패하면 아래 주소의 ?next= 로 이어진다)

  const fail = (reason: string) => {
    const url = new URL(loginHref(next), origin);
    url.searchParams.set("error", reason);
    return NextResponse.redirect(url);
  };

  if (!code) return fail("no_code");

  const supabase = await createClient();
  const { error: exchangeError } = await supabase.auth.exchangeCodeForSession(code);
  if (exchangeError) return fail("exchange");

  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return fail("no_user");

  // 기존 프로필 조회. 조회 자체가 실패했을 때 "신규 가입"으로 오해해 닉네임을 덮어쓰지 않도록
  // 에러와 "레코드 없음"을 구분한다.
  const { data: existing, error: selectError } = await supabase
    .from("users")
    .select("nickname, agreed_terms")
    .eq("id", user.id)
    .maybeSingle();
  if (selectError) return fail("profile");

  let profile = existing;

  // 트리거가 실패해 레코드가 정말 없는 경우에만 관리자 권한으로 생성 (이미 있으면 건드리지 않음)
  if (!profile) {
    const admin = createAdminClient();
    const { error: insertError } = await admin
      .from("users")
      .upsert(
        { id: user.id, avatar_url: user.user_metadata?.avatar_url ?? null },
        { onConflict: "id", ignoreDuplicates: true }
      );
    if (insertError) return fail("profile");
    const { data: created, error: reloadError } = await admin
      .from("users")
      .select("nickname, agreed_terms")
      .eq("id", user.id)
      .single();
    if (reloadError) return fail("profile");
    profile = created;
  }

  // 닉네임이 없으면 랜덤 닉네임 배정 (중복이면 재생성)
  if (!profile.nickname) {
    for (let attempt = 0; attempt < 10; attempt++) {
      const nickname = generateRandomNickname(attempt < 5 ? 4 : 6);
      // nickname 이 비어 있을 때만 채운다 (동시에 들어온 다른 요청이 먼저 정했으면 유지)
      const { error } = await supabase
        .from("users")
        .update({ nickname })
        .eq("id", user.id)
        .is("nickname", null);
      if (!error) break;
      // 중복이거나 운영자가 초기화한(차단) 닉네임과 겹치면 다시 생성
      if (!isUniqueViolation(error) && !isBlockedNicknameError(error)) return fail("nickname");
    }
  }

  return NextResponse.redirect(new URL(profile.agreed_terms ? (next ?? "/") : onboardingHref(next), origin));
}
