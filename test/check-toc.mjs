// 목차 쪽 번호 정확도: 무작위 문서를 만들어 한글로 PDF를 뽑고, 인쇄된 글자(목차 번호·장 제목이 있는 쪽·그 쪽 아래 번호)를 대조한다.
// 쓰기: node test/check-toc.mjs [문서 수=12] [시작 번호=1]. 파이썬과 pymupdf 필요. 한글을 쓰므로 다른 한글 시험과 함께 돌리지 말 것.
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { generateParts } from "../src/parts.mjs";
import { measureInHangul, viewInHangul } from "../src/hangul.mjs";
import { readLayout, tocMistakes } from "../src/layout.mjs";
import { bmp } from "./사진만들기.mjs";

const here = dirname(fileURLToPath(import.meta.url)), out = join(here, "out", "toc");
mkdirSync(out, { recursive: true });
const N = +(process.argv[2] || 12), from = +(process.argv[3] || 1);
const src = ["부품시험문서.md", "통일성시험문서.md"].map((f) => readFileSync(join(here, f), "utf8")).join("\n");
const boxes = src.match(/^:::\S[\s\S]*?^:::$/gm), tables = src.match(/(?:^\|.*\|$\n?){3,}/gm) || [];
const shot = [[1200, 900], [900, 1200], [1600, 900]].map(([w, h], i) => { const f = join(out, `사진${i}.bmp`); writeFileSync(f, bmp(w, h)); return f; });
boxes.push(`:::사진 2칸\n집합 연수 | 1차 @ ${shot[0]}\n컨설팅 @ ${shot[1]}\n사례 나눔 @ ${shot[2]}\n:::`, `:::사진 1칸\n전경 @ ${shot[2]}\n:::`, `:::사진 3칸 6장\n:::`, `:::사진 3칸 세로\n전 @ ${shot[1]}\n중 @ ${shot[1]}\n후 @ ${shot[1]}\n:::`);
const words = "학교 업무 지원 계획 점검 담당자 자료 제출 일정 조정 결과 공유 현장 의견 반영 안내 교육지원청 협의 운영 개선 확인 예산 집행 기준 마련 추진".split(" ");
const heads = ["추진 배경", "현황과 문제점", "추진 방향", "세부 추진 과제", "추진 일정과 역할", "성과 관리와 기대 효과", "행정 사항", "예산 집행 계획(안)", "2027년 달라지는 점", "질의·응답 정리"];
const read = `import sys,json,pymupdf
d=pymupdf.open(sys.argv[1]);sys.stdout.reconfigure(encoding="utf-8");print(json.dumps([p.get_text() for p in d]))`;
let bad = 0, blank = 0, checked = 0;
for (let seed = from; seed < from + N; seed++) {
  let s = seed * 7919;
  const rnd = (n) => { s = (s * 1103515245 + 12345) % 2147483648; return Math.floor((s / 2147483648) * n); };
  const line = () => Array.from({ length: 4 + rnd(22) }, () => words[rnd(words.length)]).join(" ") + "함";
  const titles = heads.slice(rnd(3)).filter(() => rnd(4) > 0).slice(0, 7);
  if (!titles.length) titles.push("추진 배경");
  let md = `# 정확도 시험 문서 ${seed}\n> 쪽 번호를 확인하고자 함\n`;
  for (const t of titles) {
    md += `## ${t}\n`;
    for (let k = 1 + rnd(5); k--;) {
      const r = rnd(10);
      if (r < 2) md += `### ${line().slice(0, 14).trim()}\n- ${line()}\n`;
      else if (r < 5) md += boxes[rnd(boxes.length)] + "\n";
      else if (r < 6 && tables.length) md += "\n" + tables[rnd(tables.length)].trim() + "\n\n";
      else for (let j = 1 + rnd(7); j--;) md += `${rnd(3) ? "- " : "  - "}${line()}\n`;
    }
  }
  for (let k = 1; k <= rnd(3); k++) md += `## 붙임 ${k}. 자료 ${k}\n- ${line()}\n`;
  const f = join(out, `${seed}.hwpx`), pdf = join(out, `${seed}.pdf`);
  if (existsSync(pdf)) rmSync(pdf);
  writeFileSync(join(out, `${seed}.md`), md);
  // 두 번째 확인(번호를 넣은 완성본) 때 PDF도 함께 뽑아 한글을 한 번 덜 켠다
  let v = null, pass = 0;
  const measure = async (buffer) => {
    if (!pass++) return measureInHangul(buffer);
    writeFileSync(f, buffer);
    v = await viewInHangul(f, { count: 1, dpi: 40, pdfPath: pdf });
    return v.measured;
  };
  const r = await generateParts(md, { measure, front: seed % 3 ? "표지목차" : "목차", logo: seed % 2 === 0, org: "시험기관", date: "2027. 3." });
  if (!r.tocPages) { blank++; console.log(`- ${seed}: 비워 둠 — ${r.warnings.find((w) => /목차/.test(w))}`); continue; }
  if (!r.buffer.equals(readFileSync(f))) { bad++; console.log(`✗ ${seed}: 확인한 파일과 결과가 다름`); continue; }
  const pages = JSON.parse(execFileSync("python", ["-c", read, pdf], { encoding: "utf8", maxBuffer: 1e8 })).map((t) => t.replace(/\s+/g, ""));
  const wrong = tocMistakes(await readLayout(v.measured));
  const ti = pages.findIndex((p) => p.startsWith("목차") || /목차/.test(p) && /Ⅰ\./.test(p));
  if (ti < 0 || pages.length !== v.total) wrong.push(`PDF를 못 읽음(${ti}, ${pages.length}/${v.total})`);
  else titles.forEach((t, i) => {
    const flat = t.replace(/\s+/g, ""), no = "ⅠⅡⅢⅣⅤⅥⅦⅧⅨⅩ"[i];
    const at = pages.map((p, k) => (k > ti && p.includes(no + flat) ? k : -1)).filter((k) => k >= 0);
    const foot = at.length === 1 && (pages[at[0]].match(/-(\d+)-/g) || []);
    const printed = (pages[ti].match(new RegExp(flat.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "[^0-9가-힣Ⅰ-Ⅻ]*(\\d+)")) || [])[1];
    if (at.length !== 1 || printed !== String(at[0] - ti) || printed !== String(r.tocPages[i]) || !foot.includes(`-${printed}-`)) wrong.push(`${t}: 목차 ${printed}, 실제 ${at.map((k) => k - ti)}, 아래 ${foot}`);
    else checked++;
  });
  if (wrong.length) bad++;
  console.log(`${wrong.length ? "✗" : "✓"} ${seed}: ${v.total}쪽, 목차 ${r.tocPages.join(",")} ${wrong.join(" / ")}`);
}
console.log(`문서 ${N}개: 틀림 ${bad}, 비워 둠 ${blank}, 맞은 장 ${checked}개`);
process.exit(bad ? 1 : 0);
