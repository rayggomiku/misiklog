import { NextResponse, after } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";

const PHOTO_BUCKET = "review-photos";

/**
 * 탈퇴한 회원의 개인 사진 정리 — 응답을 보낸 뒤(after) 실행. 실패해도 탈퇴는 이미 끝난 상태라 서버 로그만 남긴다.
 *  · {user_id}/*.jpg 리뷰 사진 · avatars/ 프로필 사진 · hall-of-fame/ 명예의 전당 사진 → 삭제
 *  · places/ (직접 등록한 가게 사진) · menus/ (메뉴판 사진 제보) → 다른 회원도 보는 정보라 남긴다
 * 세 폴더를 동시에 훑고(list), 모은 파일을 한 번에 지운다(remove).
 */
async function removePersonalPhotos(userId: string) {
  const storage = createAdminClient().storage.from(PHOTO_BUCKET);
  const folders = [userId, `${userId}/avatars`, `${userId}/hall-of-fame`];
  const listed = await Promise.all(
    folders.map(async (folder) => {
      const { data, error } = await storage.list(folder, { limit: 1000 });
      if (error) {
        console.error("[withdraw storage list error]", folder, error);
        return [];
      }
      // 폴더 항목(id 없음)은 빼고 파일만
      return (data ?? []).filter((f) => f.id).map((f) => `${folder}/${f.name}`);
    }),
  );
  const paths = listed.flat();
  // remove 는 한 번에 최대 1000개
  for (let i = 0; i < paths.length; i += 1000) {
    const { error } = await storage.remove(paths.slice(i, i + 1000));
    if (error) console.error("[withdraw storage remove error]", error);
  }
}

/**
 * 회원탈퇴: 로그인한 본인 계정을 즉시 삭제한다.
 * auth.users 삭제 → public.users / reviews / bookmarks / follows / review_likes / reports 등은 cascade 로 함께 삭제,
 * 여러 사람이 함께 쓰는 places · place_menus · place_menu_photos 는 작성자 칸만 null 이 된다 ('탈퇴한 회원 제보').
 * 계정 삭제가 끝나면 바로 응답하고, 개인 사진 파일 정리는 응답 뒤(after)에 한다.
 * (작성자 칸 외래키 인덱스: supabase/withdraw_perf.sql — 없으면 cascade 때 큰 테이블을 통째로 훑어 느려진다)
 */
export async function POST() {
  try {
    const supabase = await createClient();
    // 로그인 확인: getClaims 는 서명 키로 토큰을 서버 안에서 검증 (인증 서버 왕복 없이 — 비대칭 키가 아니면 자동으로 getUser 와 같게 동작)
    const { data: claimsData, error: claimsError } = await supabase.auth.getClaims();
    const userId = claimsData?.claims?.sub;
    if (claimsError || !userId) {
      return NextResponse.json({ error: "로그인이 필요해요." }, { status: 401 });
    }

    const { error } = await createAdminClient().auth.admin.deleteUser(userId);
    if (error) throw error;

    // 사진 파일 정리는 응답을 막지 않게 뒤로 (best-effort — 실패는 서버 로그로 확인)
    after(() => removePersonalPhotos(userId).catch((e) => console.error("[withdraw storage error]", e)));

    // 로그인 쿠키 삭제 (scope local = 네트워크 호출 없음, 실패해도 탈퇴는 끝난 상태)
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
