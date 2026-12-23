// node --test 에서 "@/lib/…" 경로(tsconfig paths)와 확장자 없는 .ts 가져오기를 풀어 주는 훅.
// Node 의 TypeScript 타입 지우기(기본 켜짐)로 .ts 를 바로 실행한다 — 추가 패키지 없음.
import { registerHooks } from "node:module";
import { existsSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import path from "node:path";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const EXTENSIONS = [".ts", ".tsx", "/index.ts"];

function withExtension(file) {
  if (existsSync(file) && path.extname(file)) return file;
  for (const ext of EXTENSIONS) if (existsSync(file + ext)) return file + ext;
  return null;
}

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith("@/")) {
      const file = withExtension(path.join(root, specifier.slice(2)));
      if (file) return nextResolve(pathToFileURL(file).href, context);
    }
    if ((specifier.startsWith("./") || specifier.startsWith("../")) && context.parentURL?.startsWith("file:")) {
      const file = withExtension(path.resolve(path.dirname(fileURLToPath(context.parentURL)), specifier));
      if (file) return nextResolve(pathToFileURL(file).href, context);
    }
    return nextResolve(specifier, context);
  },
});
