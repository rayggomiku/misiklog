/**
 * PWA 아이콘 PNG 생성 (로고를 바꿨을 때만 다시 실행).
 *   node scripts/build-icons.mjs
 * public/icons/icon.svg → icon-192.png, icon-512.png, apple-touch-icon.png(180, iOS 홈 화면)
 * sharp 는 next 가 함께 설치하는 이미지 라이브러리를 그대로 사용한다.
 */
import { readFile } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";

const dir = path.join(process.cwd(), "public", "icons");
const svg = await readFile(path.join(dir, "icon.svg"));

for (const [name, size] of [
  ["icon-192.png", 192],
  ["icon-512.png", 512],
  ["apple-touch-icon.png", 180],
]) {
  await sharp(svg, { density: Math.ceil((72 * size) / 512) * 2 })
    .resize(size, size)
    .flatten({ background: "#f97316" }) // iOS 는 투명 배경을 검게 칠하므로 불투명으로
    .png()
    .toFile(path.join(dir, name));
  console.log(`${name} (${size}x${size})`);
}
