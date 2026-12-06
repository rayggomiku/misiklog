import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

/**
 * 페이지 요청 전에 Supabase 로그인 세션(쿠키)을 갱신한다.
 * 만료된 토큰이 자동으로 새로 발급되어 서버(Route Handler)에서도 로그인 상태를 읽을 수 있다.
 *
 * 속도를 위해
 *  - 로그인 쿠키(sb-…-auth-token)가 없으면(비로그인) Supabase 를 부르지 않고 바로 통과
 *  - getUser()(매번 Supabase Auth 서버 왕복) 대신 getClaims() — 토큰 서명을 여기서 바로 확인하고,
 *    만료됐을 때만 서버에 새 토큰을 받으러 간다
 *  - 정적 파일·API·링크 미리 불러오기(prefetch)에는 실행하지 않는다 (아래 matcher)
 */
export async function proxy(request: NextRequest) {
  const hasAuthCookie = request.cookies.getAll().some((c) => c.name.startsWith("sb-") && c.name.includes("auth-token"));
  if (!hasAuthCookie) return NextResponse.next({ request });

  let response = NextResponse.next({ request });

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
          response = NextResponse.next({ request });
          cookiesToSet.forEach(({ name, value, options }) =>
            response.cookies.set(name, value, options)
          );
        },
      },
    }
  );

  // 토큰 확인 + (만료 시) 갱신. 실패해도 페이지는 그대로 보여준다 (화면은 브라우저에서 다시 로그인 상태를 확인)
  await supabase.auth.getClaims().catch(() => null);

  return response;
}

export const config = {
  matcher: [
    {
      /*
       * 다음은 제외:
       *  - api/ (Route Handler 가 스스로 세션을 확인·갱신)  - auth/callback (자체 세션 처리)
       *  - _next/static · _next/image (빌드 파일·이미지 최적화)
       *  - icons/ · geo/ (public 폴더) · favicon.ico · manifest.webmanifest · robots.txt · sitemap.xml
       *  - 확장자가 있는 정적 파일 (이미지·json·js·css·폰트 등)
       */
      source:
        "/((?!api/|auth/callback|_next/static|_next/image|icons/|geo/|favicon\.ico|manifest\.webmanifest|robots\.txt|sitemap\.xml|.*\.(?:svg|png|jpg|jpeg|gif|webp|avif|ico|json|txt|xml|webmanifest|js|css|map|woff2?)$).*)",
      // 링크 미리 불러오기(prefetch)에는 실행하지 않는다 — 실제 이동 때만
      missing: [
        { type: "header", key: "next-router-prefetch" },
        { type: "header", key: "purpose", value: "prefetch" },
      ],
    },
  ],
};
