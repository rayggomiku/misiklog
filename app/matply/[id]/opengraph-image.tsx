import { fetchPublicMatply } from "@/lib/matplyServer";
import { OG_SIZE, renderOg } from "@/lib/matplyImages";

export const alt = "맛플리 표지";
export const size = OG_SIZE;
export const contentType = "image/png";

export default async function Image({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const m = await fetchPublicMatply(id);
  return renderOg(m && { title: m.title, is_sponsored: m.is_sponsored, nickname: m.author.nickname, place_total: m.places.length, places: m.places });
}
