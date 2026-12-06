import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * 회원탈퇴: 로그인한 본인 계정을 즉시 삭제한다.
 * auth.users 삭제 → public.users / reviews / bookmarks / follows / review_likes / reports 등은 cascade 로 함께 삭제,
 * 여러 사람이 함께 쓰는 places · place_menus · place_menu_photos 는 작성자 칸만 null 이 된다 ('탈퇴한 회원 제보').
 */
export async function POST() {
  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) {
      return NextResponse.json({ error: "로그인이 필요해요." }, { status: 401 });
    }

    const admin = createAdminClient();

    // 개인 사진 정리 — 실패해도 탈퇴는 진행 (서버 로그만 남김)
    //  · {user_id}/*.jpg 리뷰 사진 · avatars/ 프로필 사진 · hall-of-fame/ 명예의 전당 사진 → 삭제
    //  · places/ (직접 등록한 가게 사진) · menus/ (메뉴판 사진 제보) → 다른 회원도 보는 정보라 남긴다
    for (const folder of [user.id, `${user.id}/avatars`, `${user.id}/hall-of-fame`]) {
      try {
        const { data: files, error: listError } = await admin.storage.from("review-photos").list(folder, { limit: 1000 });
        if (listError) throw listError;
        // 폴더 항목(id 없음)은 빼고 파일만
        const paths = (files ?? []).filter((f) => f.id).map((f) => `${folder}/${f.name}`);
        if (paths.length) {
          const { error: removeError } = await admin.storage.from("review-photos").remove(paths);
          if (removeError) throw removeError;
        }
      } catch (storageError) {
        console.error("[withdraw storage error]", folder, storageError);
      }
    }

    const { error } = await admin.auth.admin.deleteUser(user.id);
    if (error) throw error;

    // 로그인 쿠키 삭제 (실패해도 탈퇴는 끝난 상태)
    await supabase.auth.signOut({ scope: "local" }).catch(() => {});

    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("[withdraw error]", error);
    const detail = error instanceof Error ? error.message : String((error as { message?: string })?.message ?? error);
    return NextResponse.json(
      { error: `탈퇴 처리 중 문제가 생겼어요. (${detail})`, detail },
      { status: 500 },
    );
  }
}
