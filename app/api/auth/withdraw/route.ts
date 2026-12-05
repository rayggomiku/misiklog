import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * 회원탈퇴: 로그인한 본인 계정을 즉시 삭제한다.
 * auth.users 삭제 → public.users / reviews / bookmarks 는 cascade 로 함께 삭제,
 * 본인이 등록한 places 는 created_by 만 null 이 된다.
 */
export async function POST() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json({ error: "로그인이 필요해요." }, { status: 401 });
  }

  const admin = createAdminClient();

  // 리뷰 사진(review-photos/{user_id}/...) 정리 — 실패해도 탈퇴는 진행
  const { data: files } = await admin.storage.from("review-photos").list(user.id, { limit: 1000 });
  if (files?.length) {
    await admin.storage.from("review-photos").remove(files.map((f) => `${user.id}/${f.name}`));
  }

  const { error } = await admin.auth.admin.deleteUser(user.id);
  if (error) {
    return NextResponse.json({ error: "탈퇴 처리 중 문제가 생겼어요. 잠시 후 다시 시도해 주세요." }, { status: 500 });
  }

  // 로그인 쿠키 삭제
  await supabase.auth.signOut({ scope: "local" });

  return NextResponse.json({ ok: true });
}
