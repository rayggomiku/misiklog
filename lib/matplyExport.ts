/** 내보내기 이미지 파일 이름 규칙 (화면 · 서버 공용). 주소: /api/matply/exports/{exportId}/{file}.png */
export type ExportKind = "feed" | "story" | "sticker";
export type StickerVariant = "basic" | "hidden" | "rank";
export type StickerBoard = "clear" | "dark";

export const STICKER_VARIANTS: { key: StickerVariant; label: string }[] = [
  { key: "basic", label: "기본" },
  { key: "hidden", label: "이름 숨김" },
  { key: "rank", label: "순위" },
];

export const FEED_SIZE = { width: 1080, height: 1440 };
export const STORY_SIZE = { width: 1080, height: 1920 };
/** 글자가 가려지지 않는 영역 (1080×1920 기준) */
export const STORY_SAFE = { top: 269, bottom: 672, side: 65 };
export const STICKER_SIZE = { width: 720, height: 460 };

/** 피드: 표지 + 가게별 + 지도 = 5~7장 */
export const feedFiles = (places: number) => Array.from({ length: places + 2 }, (_, i) => `feed-${i + 1}`);
export const stickerFiles = (places: number, variant: StickerVariant, board: StickerBoard) =>
  Array.from({ length: places }, (_, i) => `sticker-${variant}-${board}-${i + 1}`);

export type ExportFile =
  | { kind: "feed"; page: number }
  | { kind: "story" }
  | { kind: "sticker"; variant: StickerVariant; board: StickerBoard; index: number };

export function parseExportFile(file: string): ExportFile | null {
  const name = file.replace(/\.png$/, "");
  if (name === "story") return { kind: "story" };
  const feed = /^feed-([1-7])$/.exec(name);
  if (feed) return { kind: "feed", page: Number(feed[1]) };
  const sticker = /^sticker-(basic|hidden|rank)-(clear|dark)-([1-5])$/.exec(name);
  return sticker
    ? { kind: "sticker", variant: sticker[1] as StickerVariant, board: sticker[2] as StickerBoard, index: Number(sticker[3]) }
    : null;
}
export const exportImageUrl = (exportId: string, file: string, download = false) =>
  `/api/matply/exports/${exportId}/${file}.png${download ? "?download=1" : ""}`;
