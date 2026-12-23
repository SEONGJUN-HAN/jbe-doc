// 부품 엔진·내장 서식(원본: src/parts/)을 공문만들기 HTML판의 src/로 내보낸다. HTML을 다시 빌드하기 전에 쓴다.
// 사용: npm run sync-parts -- "<공문만들기 폴더>"        (--check 를 붙이면 같은지만 본다)
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const args = process.argv.slice(2);
const check = args.includes("--check");
const root = args.find((a) => a !== "--check");
if (!root) { console.error('사용법: npm run sync-parts -- "<공문만들기 폴더>" [--check]'); process.exit(2); }
const src = join(dirname(fileURLToPath(import.meta.url)), "..", "src", "parts");
let diff = 0;
for (const [from, to] of [["engine.mjs", "parts-engine.mjs"], ["preset.mjs", "parts-preset.mjs"]]) {
  const a = readFileSync(join(src, from));
  const dst = join(root, "src", to);
  const same = existsSync(dst) && a.equals(readFileSync(dst));
  if (!same) { diff++; if (!check) writeFileSync(dst, a); }
  console.log(`${same ? "같음" : check ? "다름" : "내보냄"}  src/parts/${from} → ${to}`);
}
process.exit(check && diff ? 1 : 0);
