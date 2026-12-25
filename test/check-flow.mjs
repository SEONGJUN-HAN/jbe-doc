// 한글 없이 셈한 쪽 배치(src/flow.mjs)를 실제 한글과 비교한다. 한글을 쓰므로 다른 한글 시험과 함께 돌리지 말 것
// node test/check-flow.mjs [문서 수=6] [시작 번호=1] [--all(다른 곳을 모두 보임)]
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { flow } from "../src/flow.mjs";
import { measureInHangul } from "../src/hangul.mjs";
import { readLayout } from "../src/layout.mjs";
import { generateParts } from "../src/parts.mjs";
import { textOf } from "../src/parts/engine.mjs";

const here = dirname(fileURLToPath(import.meta.url)), nums = process.argv.slice(2).filter((a) => /^\d+$/.test(a)).map(Number);
const src = ["부품시험문서.md", "통일성시험문서.md"].map((f) => readFileSync(join(here, f), "utf8")).join("\n");
const boxes = src.match(/^:::\S[\s\S]*?^:::$/gm).filter((b) => !/^:::사진/.test(b));
const words = "학교 업무 지원 계획 점검 담당자 자료(서식·예시) 제출 일정 조정 결과 공유 현장 의견 반영 안내 교육지원청 협의 운영 개선 확인 예산 집행 기준 마련 2027. 3. 5.까지 10,000원 K-에듀파인 NEIS 50% ○○학교".split(" ");
export const sample = (seed) => {
  let s = seed * 7919; const rnd = (n) => { s = (s * 1103515245 + 12345) % 2147483648; return Math.floor((s / 2147483648) * n); };
  const line = () => Array.from({ length: 4 + rnd(22) }, () => words[rnd(words.length)]).join(" ") + "함";
  const cell = () => Array.from({ length: 1 + rnd(rnd(3) ? 3 : 9) }, () => words[rnd(words.length)]).join(" ");
  const table = () => { const c = 2 + rnd(3); return [Array(c).fill(0).map(cell), Array(c).fill("---"), ...Array.from({ length: 2 + rnd(7) }, () => Array(c).fill(0).map((_, i) => (i && !rnd(6) ? "" : cell())))].map((r) => `| ${r.join(" | ")} |`).join("\n"); };
  let md = `# 쪽 배치 시험 ${seed}\n> 쪽을 확인하고자 함\n`;
  for (let c = 3 + rnd(4); c--;) {
    md += `## 추진 과제 ${c + 1}\n`;
    for (let k = 1 + rnd(5); k--;) {
      const r = rnd(10);
      if (r < 1) md += `### ${line().slice(0, 14).trim()}\n- ${line()}\n`;
      else if (r < 3) md += boxes[rnd(boxes.length)] + "\n";
      else if (r < 5) md += "\n" + table() + "\n\n";
      else md += `#### ${line().slice(0, 12).trim()}\n` + Array.from({ length: 1 + rnd(7) }, () => `${rnd(3) ? "- " : "  - "}${line()}\n`).join("");
    }
  }
  for (let k = 1; k <= rnd(3); k++) md += `## 붙임 ${k}. 자료 ${k}\n- ${line()}\n\n${table()}\n`;
  return md;
};
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  let bad = 0, paras = 0, off = 0; const N = nums[0] || 6, from = nums[1] || 1;
  for (let seed = from; seed < from + N; seed++) {
    const { buffer } = await generateParts(sample(seed), { front: seed % 2 ? "표지목차" : "없음", measure: async () => { throw new Error("재지 않음"); } });
    const L = await readLayout(await measureInHangul(buffer)), E = await flow(buffer);
    const start = seed % 2 ? 3 : 1;   // 표지·목차 쪽은 보지 않음
    const diff = L.paras.map((p, i) => [p, E.at[i], i]).filter(([p, e]) => p.first !== null && p.first >= start && (p.first !== e.page || Math.abs(p.segs[0].y - e.y) > 150));
    paras += L.paras.length; off += diff.length;
    const same = L.total === E.total; if (!same || diff.length) bad++;
    console.log(`${same && !diff.length ? "✓" : "✗"} ${seed}: 한글 ${L.total}쪽, 셈 ${E.total}쪽, 다른 문단 ${diff.length}/${L.paras.length}`);
    for (const [p, e, i] of diff.slice(0, process.argv.includes("--all") ? 99 : 1)) console.log(`   ${p.first}쪽 ${p.segs[0].y} / ${e.page}쪽 ${Math.round(e.y)} '${textOf(p.xml).slice(0, 20)}' ← '${textOf(L.paras[i - 1]?.xml || "").slice(0, 24)}'`);
  }
  console.log(`문서 ${N}개 가운데 ${N - bad}개가 모든 문단에서 같음, 다른 문단 ${off}/${paras}`);
  process.exit(bad > N * 0.1 ? 1 : 0);
}
