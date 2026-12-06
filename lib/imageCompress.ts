/**
 * 업로드 전 브라우저에서 사진을 줄인다.
 * - 긴 변 최대 1280px 로 리사이즈 (휴대폰 사진 기준 보통 4~8MB → 200~500KB)
 * - JPEG 로 변환, 용량이 크면 화질을 단계적으로 낮춤
 * - 휴대폰 사진의 회전 정보(EXIF)를 반영해 눕지 않게 그림
 */
const MAX_SIDE = 1280;
const TARGET_BYTES = 500 * 1024;
const QUALITIES = [0.82, 0.7, 0.55];

export async function compressImage(file: File): Promise<Blob> {
  const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
  const width = Math.round(bitmap.width * scale);
  const height = Math.round(bitmap.height * scale);

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("이미지를 처리할 수 없어요.");
  ctx.fillStyle = "#fff"; // 투명 PNG 가 검게 나오지 않도록
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();

  let blob: Blob | null = null;
  for (const quality of QUALITIES) {
    blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", quality));
    if (blob && blob.size <= TARGET_BYTES) break;
  }
  if (!blob) throw new Error("이미지를 처리할 수 없어요.");
  return blob;
}

/**
 * 프로필 사진용: 가운데를 정사각형으로 잘라 size×size JPEG 로 줄인다 (보통 30~60KB).
 */
export async function compressAvatar(file: File, size = 400): Promise<Blob> {
  const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  const side = Math.min(bitmap.width, bitmap.height);
  const sx = (bitmap.width - side) / 2;
  const sy = (bitmap.height - side) / 2;
  const out = Math.min(size, side);

  const canvas = document.createElement("canvas");
  canvas.width = out;
  canvas.height = out;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("이미지를 처리할 수 없어요.");
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, out, out);
  ctx.drawImage(bitmap, sx, sy, side, side, 0, 0, out, out);
  bitmap.close();

  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.85));
  if (!blob) throw new Error("이미지를 처리할 수 없어요.");
  return blob;
}
