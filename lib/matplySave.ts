import { isInAppBrowser } from "@/lib/openMapApp";

/**
 * 이미지 저장. 그림은 항상 서버가 그린 PNG 주소라 (iOS Safari 의 글꼴 준비 전 그리기 문제 없음) 어떤 방식이 막혀도 다음 방법이 남는다.
 *  1) iOS: 공유 창으로 여러 장 한 번에 ('이미지 저장') — 막히면 한 장씩
 *  2) 그 밖: 파일 내려받기 — 파일로 못 받으면 서버의 내려받기 주소
 *  3) 인스타그램 · 카카오톡 안 브라우저: 내려받기가 막히므로 이미지를 길게 눌러 저장 (화면에 안내)
 */
export type SaveResult = "saved" | "cancelled" | "one-by-one" | "long-press";
export type SaveItem = { name: string; url: string; downloadUrl: string };

const isIos = () => /iPhone|iPad|iPod/i.test(navigator.userAgent) || (/Macintosh/i.test(navigator.userAgent) && navigator.maxTouchPoints > 1);

const files = new Map<string, Promise<File>>();
/**
 * 미리 받아 두기. 공유 창은 버튼을 누른 직후에만 열 수 있어서, 누르기 전에 파일이 준비돼 있어야 한다.
 */
export function preloadFile(item: SaveItem): Promise<File> {
  const hit = files.get(item.url);
  if (hit) return hit;
  const task = fetch(item.url).then(async (res) => {
    if (!res.ok) throw new Error(`이미지를 받지 못했어요 (${res.status})`);
    return new File([await res.blob()], item.name, { type: "image/png" });
  });
  files.set(item.url, task);
  task.catch(() => files.delete(item.url));
  return task;
}

function download(href: string, name: string) {
  const a = document.createElement("a");
  a.href = href;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
}

export async function saveImages(items: SaveItem[]): Promise<SaveResult> {
  if (isInAppBrowser()) return "long-press";
  const ready = await Promise.all(items.map(preloadFile)).catch(() => null);
  if (isIos()) {
    if (!ready || !navigator.canShare?.({ files: ready })) return items.length > 1 ? "one-by-one" : "long-press";
    try {
      await navigator.share({ files: ready });
      return "saved";
    } catch (e) {
      if (e instanceof DOMException && e.name === "AbortError") return "cancelled";
      return items.length > 1 ? "one-by-one" : "long-press";
    }
  }
  for (const [i, item] of items.entries()) {
    if (ready) {
      const url = URL.createObjectURL(ready[i]);
      download(url, item.name);
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } else download(item.downloadUrl, item.name);
    // 연달아 누르면 뒤쪽 파일을 버리는 브라우저가 있다
    if (i < items.length - 1) await new Promise((r) => setTimeout(r, 350));
  }
  return "saved";
}
