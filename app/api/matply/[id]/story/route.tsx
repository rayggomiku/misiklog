import { EXPORT_MAX } from "@/lib/matply";
import { fetchPublicMatply } from "@/lib/matplyServer";
import { renderSharedStory } from "@/lib/matplyImages";

/** 남의 맛플리 공유용 스토리 한 장 (전체 공개 · 링크만). 만든 사람 이름이 들어가고 사진은 쓰지 않는다 */
export async function GET(request: Request, { params }: RouteContext<"/api/matply/[id]/story">) {
  const { id } = await params;
  const m = await fetchPublicMatply(id);
  if (!m) return new Response("맛플리를 찾을 수 없어요.", { status: 404 });
  const download = new URL(request.url).searchParams.has("download");
  return renderSharedStory(
    { title: m.title, is_sponsored: m.is_sponsored, nickname: m.author.nickname, place_total: m.places.length, places: m.places.slice(0, EXPORT_MAX), all_places: m.places },
    m.published_at ?? new Date().toISOString(),
    {
      "Cache-Control": "public, max-age=300",
      ...(download ? { "Content-Disposition": 'attachment; filename="matply-story.png"' } : {}),
    },
  );
}
