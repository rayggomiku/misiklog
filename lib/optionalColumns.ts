import { isMissingSchema } from "@/lib/placeMenus";

type Result = { error: { code?: string; message?: string } | null };

/**
 * 새 SQL 파일(menus.sql · hall_of_fame.sql · badges.sql …)을 아직 실행하지 않은 DB 에서도
 * 화면이 깨지지 않게, 없는 칸만 빼고 다시 조회한다.
 * run(enabled) 은 enabled 에 든 선택 칸들을 넣어 쿼리를 만든다.
 * 에러 메시지에 이름이 나온 칸만 빼고, 어느 칸인지 모르면 선택 칸을 모두 뺀다.
 */
export async function withOptionalColumns<R extends Result>(
  optional: string[],
  run: (enabled: string[]) => PromiseLike<R>,
): Promise<R> {
  let enabled = [...optional];
  for (;;) {
    const res = await run(enabled);
    if (!isMissingSchema(res.error) || enabled.length === 0) return res;
    const message = res.error?.message ?? "";
    const missing = enabled.filter((c) => message.includes(c));
    enabled = missing.length > 0 ? enabled.filter((c) => !missing.includes(c)) : [];
  }
}
