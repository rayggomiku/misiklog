import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";

/**
 * 서버(서버 컴포넌트, Route Handler, Server Action)용 Supabase 클라이언트.
 * 요청마다 새로 만들어 사용한다. (전역 변수에 저장하지 말 것)
 */
export async function createClient() {
  const cookieStore = await cookies();

  return createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    {
      cookies: {
        getAll() {
          return cookieStore.getAll();
        },
        setAll(cookiesToSet) {
          try {
            cookiesToSet.forEach(({ name, value, options }) =>
              cookieStore.set(name, value, options)
            );
          } catch {
            // 서버 컴포넌트에서 호출되면 쿠키를 쓸 수 없어 에러가 난다.
            // 미들웨어에서 세션을 갱신하고 있다면 무시해도 된다.
          }
        },
      },
    }
  );
}
