import { createClient } from "@/lib/supabase/server";
import { isUuid, type MatplySnapshot } from "@/lib/matply";
import { parseExportFile } from "@/lib/matplyExport";
import { renderExport } from "@/lib/matplyImages";

/**
 * 내보내기 이미지 한 장. 저장된 스냅샷으로만 그리므로 나중에 별점을 고쳐도 이 주소의 숫자는 그대로다.
 * 로그인 쿠키로 조회 → RLS 가 본인 기록만 돌려준다.
 */
export async function GET(request: Request, { params }: RouteContext<"/api/matply/exports/[id]/[file]">) {
  const { id, file } = await params;
  const spec = parseExportFile(file);
  if (!isUuid(id) || !spec) return new Response("잘못된 주소예요.", { status: 400 });
  const supabase = await createClient();
  const { data, error } = await supabase.from("matply_exports").select("kind, snapshot, created_at").eq("id", id).maybeSingle();
  if (error) console.error("[matply] 내보내기 조회 실패", error);
  if (!data || data.kind !== spec.kind) return new Response("이미지를 찾을 수 없어요.", { status: 404 });
  const download = new URL(request.url).searchParams.has("download");
  try {
    const image = await renderExport(data.snapshot as MatplySnapshot, spec, data.created_at, {
      "Cache-Control": "private, max-age=86400",
      ...(download ? { "Content-Disposition": `attachment; filename="matply-${file}"` } : {}),
    });
    return image ?? new Response("이미지를 찾을 수 없어요.", { status: 404 });
  } catch (e) {
    console.error("[matply] 이미지 생성 실패", e);
    return new Response("이미지를 만들지 못했어요.", { status: 500 });
  }
}
