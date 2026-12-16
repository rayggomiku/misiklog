import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * 메뉴판 사진 → 메뉴·가격 목록 (AI 반자동 추출, 유저가 검토 후 등록).
 * - 로그인 유저만, 24시간에 5회까지 (AI 호출 전에 menu_extract_logs 로 1회 차감, 실패하면 돌려준다 — input_guards.sql)
 * - 서버 환경변수 GEMINI_API_KEY 사용 (브라우저에 절대 노출하지 않음 — NEXT_PUBLIC_ 금지)
 * - 실패해도 메뉴판 사진 업로드는 이미 끝난 뒤라 영향 없음 (화면은 '사진만 올리기'로 넘어간다)
 * 응답: { menus: { name: string; price: number | null }[] } 또는 { error: string }
 */
const DAILY_LIMIT = 5;
const MAX_IMAGE_BYTES = 6 * 1024 * 1024;
const MAX_ITEMS = 80;
/**
 * 모델: gemini-2.5-flash 는 새 API 키에서 404 ("no longer available to new users") 라 교체.
 * 바꾸고 싶으면 서버 환경변수 GEMINI_MODEL 로 덮어쓸 수 있다.
 */
const DEFAULT_MODEL = "gemini-3.5-flash-lite";

const PROMPT = `이 사진은 한국 식당의 메뉴판이다. 판매하는 메뉴 이름과 가격만 추출해라.
규칙:
- 메뉴 이름은 메뉴판에 적힌 그대로(30자 이내). 카테고리 제목·설명·원산지·영업시간·전화번호는 제외.
- 가격은 원 단위 정수. "8,000" "8천원" "8.0"(천원 단위 표기) 모두 8000. 가격이 없거나 '시가'면 null.
- 같은 메뉴가 크기별로 여러 가격이면 "메뉴명(소)" "메뉴명(대)"처럼 나눠라.
- 메뉴판이 아니거나 읽을 수 없으면 빈 배열.
- 다른 설명 없이 [{"name": "메뉴명", "price": 8000}] 형태의 JSON 배열만 출력해라.`;

const RESPONSE_SCHEMA = {
  type: "ARRAY",
  items: {
    type: "OBJECT",
    properties: {
      name: { type: "STRING" },
      price: { type: "INTEGER", nullable: true },
    },
    required: ["name", "price"],
  },
};

const fail = (error: string, status: number) => NextResponse.json({ error, menus: [] }, { status });

export async function POST(request: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return fail("로그인이 필요해요.", 401);

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return fail("AI 메뉴 읽기가 아직 준비 중이에요.", 503);

  let image: File;
  try {
    const form = await request.formData();
    const file = form.get("image");
    if (!(file instanceof File) || !file.type.startsWith("image/")) return fail("이미지 파일이 필요해요.", 400);
    if (file.size > MAX_IMAGE_BYTES) return fail("사진 용량이 너무 커요.", 413);
    image = file;
  } catch {
    return fail("이미지를 읽지 못했어요.", 400);
  }

  // 호출 제한: AI 를 부르기 전에 1회를 먼저 차감한다 (동시에 여러 번 요청해도 한도를 넘지 못하게)
  const claim = await claimExtract(supabase, user.id);
  if (claim.error) {
    console.error("[extract-menu] 호출 횟수 차감 실패", claim.error);
    return fail("AI 메뉴 읽기가 아직 준비 중이에요.", 503);
  }
  const logId = claim.id;
  if (logId === null) {
    return fail(`AI 메뉴 읽기는 하루 ${DAILY_LIMIT}번까지 쓸 수 있어요. 메뉴는 직접 추가해 주세요.`, 429);
  }
  try {
    const base64 = Buffer.from(await image.arrayBuffer()).toString("base64");
    const model = process.env.GEMINI_MODEL?.trim() || DEFAULT_MODEL;
    const call = (withSchema: boolean) =>
      fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
        body: JSON.stringify({
          contents: [{ parts: [{ inline_data: { mime_type: image.type, data: base64 } }, { text: PROMPT }] }],
          generationConfig: {
            temperature: 0,
            responseMimeType: "application/json",
            ...(withSchema ? { responseSchema: RESPONSE_SCHEMA } : {}),
          },
        }),
        signal: AbortSignal.timeout(30_000),
      });
    let res = await call(true);
    // 모델이 응답 형식 지정(responseSchema)을 거절하면 형식 지정 없이 한 번 더 (프롬프트로 JSON 배열 요청)
    if (res.status === 400) {
      console.error("[extract-menu] Gemini 400, 형식 지정 없이 재시도", (await res.text()).slice(0, 300));
      res = await call(false);
    }
    if (!res.ok) {
      console.error("[extract-menu] Gemini 응답 오류", res.status, (await res.text()).slice(0, 300));
      await refundExtract(logId);
      return fail("메뉴를 읽지 못했어요.", 502);
    }
    const body = (await res.json()) as {
      candidates?: { content?: { parts?: { text?: string }[] } }[];
    };
    const text = body.candidates?.[0]?.content?.parts?.map((p) => p.text ?? "").join("") ?? "[]";
    const menus = sanitize(parseJsonArray(text));

    return NextResponse.json({ menus });
  } catch (e) {
    console.error("[extract-menu] 추출 실패", e);
    await refundExtract(logId);
    return fail("메뉴를 읽지 못했어요.", 502);
  }
}

/** 사용 횟수 1회 차감 → 기록 id (한도를 다 썼으면 id = null) */
async function claimExtract(
  supabase: Awaited<ReturnType<typeof createClient>>,
  userId: string,
): Promise<{ id: number | null; error: unknown }> {
  const { data, error } = await supabase.rpc("claim_menu_extract");
  if (error?.code !== "PGRST202") return { id: (data as number | null) ?? null, error };

  // input_guards.sql 실행 전이면 예전처럼 직접 세고 기록한다 (RLS 로 본인 기록만 보인다)
  const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
  const { count, error: countError } = await supabase
    .from("menu_extract_logs")
    .select("id", { count: "exact", head: true })
    .eq("user_id", userId)
    .gte("created_at", since);
  if (countError || (count ?? 0) >= DAILY_LIMIT) return { id: null, error: countError };
  const log = await supabase.from("menu_extract_logs").insert({ user_id: userId }).select("id").single<{ id: number }>();
  return { id: log.data?.id ?? null, error: log.error };
}

/** AI·서버 오류로 실패한 호출은 차감한 1회를 돌려준다 (유저는 기록을 지울 수 없어 서버 키로) */
async function refundExtract(logId: number) {
  try {
    const { error } = await createAdminClient().from("menu_extract_logs").delete().eq("id", logId);
    if (error) console.error("[extract-menu] 횟수 돌려주기 실패", error);
  } catch (e) {
    console.error("[extract-menu] 횟수 돌려주기 실패", e);
  }
}

/** 응답 글에서 JSON 배열만 꺼낸다 (```json … ``` 로 감싸 오는 경우 포함) */
function parseJsonArray(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    const start = text.indexOf("[");
    const end = text.lastIndexOf("]");
    if (start < 0 || end <= start) return [];
    try {
      return JSON.parse(text.slice(start, end + 1));
    } catch {
      return [];
    }
  }
}

/** AI 응답을 믿지 않고 형태·길이·가격 범위를 다시 정리한다 */
function sanitize(raw: unknown): { name: string; price: number | null }[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: { name: string; price: number | null }[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const { name, price } = item as { name?: unknown; price?: unknown };
    if (typeof name !== "string") continue;
    const clean = name.replace(/\s+/g, " ").trim().slice(0, 30);
    const key = clean.replace(/\s+/g, "").toLowerCase();
    if (!clean || seen.has(key)) continue;
    seen.add(key);
    const n = typeof price === "number" ? Math.round(price) : typeof price === "string" ? Number(price.replace(/[^\d]/g, "")) : NaN;
    out.push({ name: clean, price: Number.isFinite(n) && n > 0 && n <= 10_000_000 ? n : null });
    if (out.length >= MAX_ITEMS) break;
  }
  return out;
}
