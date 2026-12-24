import { NextResponse, after } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";

const PHOTO_BUCKET = "review-photos";
/** 계정 삭제를 기다리는 최대 시간 — 넘으면 원인 안내와 함께 실패로 응답 (화면이 무한 대기하지 않게) */
const DELETE_TIMEOUT_MS = 15_000;

/**
 * 탈퇴한 회원의 개인 사진 정리 — 응답을 보낸 뒤(after) 실행. 실패해도 탈퇴는 이미 끝난 상태라 서버 로그만 남긴다.
 *  · {user_id}/*.jpg 리뷰 사진 · avatars/ 프로필 사진 · hall-of-fame/ 명예의 전당 사진 · matply/ 맛플리 대표 사진 → 삭제
 *  · places/ (직접 등록한 가게 사진) · menus/ (메뉴판 사진 제보) → 다른 회원도 보는 정보라 남긴다
 * 네 폴더를 동시에 훑고(list), 모은 파일을 한 번에 지운다(remove).
 */
async function removePersonalPhotos(userId: string) {
  const storage = createAdminClient().storage.from(PHOTO_BUCKET);
  const folders = [userId, `${userId}/avatars`, `${userId}/hall-of-fame`, `${userId}/matply`];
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

/** 실패 응답 — 화면에 보여 줄 안내(error) + 원인 코드(reason) · 상세(detail)는 서버 로그에만 (응답에는 개발 환경에서만 — 키 이름·DB 오류가 밖으로 나가지 않게) */
function fail(status: number, reason: string, error: string, detail?: string) {
  console.error(`[withdraw] 실패 (${reason})`, detail ?? "");
  return NextResponse.json({ error, reason, ...(process.env.NODE_ENV !== "production" ? { detail } : {}) }, { status });
}

/** DB 에러 메시지로 짐작한 원인 안내 ("database error deleting user" 는 supabase/withdraw_report_fix.sql 미실행일 때가 많다) */
function explainDeleteError(message: string) {
  if (/database error deleting user/i.test(message)) {
    return "계정과 연결된 데이터를 지우는 중 DB 규칙에 막혔어요. 설정의 문의하기로 알려 주세요.";
  }
  if (/invalid api key|jwt|unauthorized|not allowed|forbidden/i.test(message)) {
    return "서버 설정 문제로 탈퇴할 수 없어요. 설정의 문의하기로 알려 주세요.";
  }
  return "탈퇴 처리 중 문제가 생겼어요. 잠시 후 다시 시도해 주세요.";
}

/**
 * 회원탈퇴: 로그인한 본인 계정을 즉시 삭제한다.
 * auth.users 삭제 → public.users / reviews / bookmarks / follows / review_likes / reports 등은 cascade 로 함께 삭제,
 * 여러 사람이 함께 쓰는 places · place_menus · place_menu_photos 는 작성자 칸만 null 이 된다 ('탈퇴한 회원 제보').
 * 순서: ① 서버 키 확인 ② 로그인 확인 ③ 계정 삭제(최대 15초) ④ 응답 — 사진 파일 정리는 응답 뒤(after)라 삭제를 막지 않는다.
 * (작성자 칸 외래키 인덱스: supabase/withdraw_perf.sql · 처리한 신고가 있는 운영자 탈퇴: supabase/withdraw_report_fix.sql)
 */
export async function POST() {
  // 단계별 소요 시간 — 응답 헤더 Server-Timing (브라우저 개발자 도구 Network > Timing) · 서버 로그로 확인
  const t0 = performance.now();

  // ① 관리자 키: 없으면 계정 삭제가 불가능하므로 먼저 확인
  if (!process.env.NEXT_PUBLIC_SUPABASE_URL) {
    return fail(500, "missing_url", "서버 설정 오류로 탈퇴할 수 없어요. 설정의 문의하기로 알려 주세요.", "NEXT_PUBLIC_SUPABASE_URL 없음");
  }
  if (!process.env.SUPABASE_SECRET_KEY && !process.env.SUPABASE_SERVICE_ROLE_KEY) {
    return fail(
      500,
      "missing_secret_key",
      "서버 설정 오류로 탈퇴할 수 없어요. 설정의 문의하기로 알려 주세요.",
      "서버 환경변수 SUPABASE_SECRET_KEY(또는 SUPABASE_SERVICE_ROLE_KEY)가 없어요 — .env.local / 배포 환경변수에 등록 후 서버 재시작",
    );
  }

  // ② 로그인 확인: 이 프로젝트는 ES256 서명 키라 getClaims 가 토큰을 서버 안에서 검증
  const supabase = await createClient();
  let userId: string | undefined;
  try {
    const { data, error } = await supabase.auth.getClaims();
    if (error) throw error;
    userId = data?.claims?.sub;
  } catch (e) {
    console.warn("[withdraw] 로그인 확인 실패", e);
  }
  if (!userId) {
    return fail(401, "not_logged_in", "로그인이 풀렸어요. 다시 로그인한 뒤 탈퇴해 주세요.");
  }
  const t1 = performance.now();

  // ③ 계정 삭제 — 다른 작업을 끼우지 않고 바로, 시간 제한을 두고
  try {
    const admin = createAdminClient();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error("timeout")), DELETE_TIMEOUT_MS);
    });
    const { error } = await Promise.race([admin.auth.admin.deleteUser(userId), timeout]).finally(() =>
      clearTimeout(timer),
    );
    if (error) {
      const detail = [error.status, error.code, error.message].filter(Boolean).join(" · ");
      return fail(500, "delete_failed", explainDeleteError(error.message), detail);
    }
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    if (message === "timeout") {
      return fail(
        504,
        "delete_timeout",
        "탈퇴 처리가 너무 오래 걸려요. 잠시 후 다시 시도해 주세요.",
        `deleteUser ${DELETE_TIMEOUT_MS}ms 초과`,
      );
    }
    return fail(500, "delete_error", explainDeleteError(message), message);
  }
  const t2 = performance.now();

  // ④ 사진 파일 정리는 응답을 막지 않게 뒤로 (best-effort — 실패는 서버 로그로 확인)
  after(() => removePersonalPhotos(userId).catch((e) => console.error("[withdraw storage error]", e)));

  // 로그인 쿠키 삭제 (scope local = 네트워크 호출 없음, 실패해도 탈퇴는 끝난 상태) — 응답에 쿠키 삭제가 실려 간다
  await supabase.auth.signOut({ scope: "local" }).catch(() => {});

  const auth = (t1 - t0).toFixed(0);
  const del = (t2 - t1).toFixed(0);
  const total = (performance.now() - t0).toFixed(0);
  console.info(`[withdraw] 완료 · auth ${auth}ms · deleteUser ${del}ms · total ${total}ms`);
  return NextResponse.json(
    { ok: true },
    { headers: { "Server-Timing": `auth;dur=${auth}, delete;dur=${del}, total;dur=${total}` } },
  );
}
