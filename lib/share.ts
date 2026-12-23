import { categoryLabel } from "@/lib/categories";
import type { Place } from "@/lib/places";

/** shared: 공유 창으로 보냄 · cancelled: 사용자가 공유 창을 닫음 · copied: 링크 복사 · failed: 둘 다 안 됨 */
export type ShareResult = "shared" | "cancelled" | "copied" | "failed";

/** 클립보드 복사. 최신 API 를 막아 둔 브라우저(일부 인앱 브라우저)에서는 예전 방식으로 한 번 더 */
export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const area = document.createElement("textarea");
    area.value = text;
    area.readOnly = true;
    area.style.cssText = "position:fixed;top:0;left:0;opacity:0";
    document.body.appendChild(area);
    area.select();
    try {
      return document.execCommand("copy");
    } catch {
      return false;
    } finally {
      area.remove();
    }
  }
}

/** 링크 공유: 휴대폰 기본 공유 창 → 안 되면 링크 복사 */
export async function shareLink(data: { title: string; text: string; url: string }): Promise<ShareResult> {
  if (typeof navigator.share === "function") {
    try {
      await navigator.share(data);
      return "shared";
    } catch (e) {
      if (e instanceof DOMException && e.name === "AbortError") return "cancelled";
    }
  }
  return (await copyText(data.url)) ? "copied" : "failed";
}

/** 가게 공유: 휴대폰 기본 공유 창(카카오톡 등) → 안 되면 가게 상세 링크 복사 */
export async function sharePlace(place: Place): Promise<ShareResult> {
  const address = place.road_address ?? place.address;
  return shareLink({
    title: `${place.name} | 스푼마크`,
    text: [`${place.name} · ${categoryLabel(place.category)}`, address].filter(Boolean).join("\n"),
    url: `${window.location.origin}/places/${place.id}`,
  });
}
