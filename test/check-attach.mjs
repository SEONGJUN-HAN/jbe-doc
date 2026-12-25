// 붙임 쪽 채우기: 줄을 높여도 쪽수가 늘지 않는지, 적는 칸이 넓어지는지. --hangul이면 무작위 붙임을 실제 한글로 잰다
// node test/check-attach.mjs [--hangul] [문서 수] [씨앗]
import JSZip from "jszip";
import { generateParts } from "../src/parts.mjs";
import { measureInHangul } from "../src/hangul.mjs";
import { readLayout } from "../src/layout.mjs";
import { pageFill } from "../src/notice.mjs";

let bad = 0;
const ok = (c, name, more = "") => { console.log(`${c ? "✓" : "✗"} ${name}${c ? "" : " " + more}`); if (!c) bad++; };
const none = async () => { throw new Error("재지 않음"); };
const HEAD = "# 붙임 시험\n> 붙임 쪽을 확인하고자 함\n## 개요\n- 붙임 모양 시험\n";
const table = (rows) => rows.map((r, i) => `| ${r.join(" | ")} |${i ? "" : "\n|" + "---|".repeat(r.length)}`).join("\n") + "\n";
const tbls = async (buf) => {
  const xml = await (await JSZip.loadAsync(buf)).file("Contents/section0.xml").async("string");
  return xml.match(/<hp:tbl\b[\s\S]*?<\/hp:tbl>/g).map((t) => (t.match(/<hp:tr>[\s\S]*?<\/hp:tr>/g) || []).map((tr) => [...tr.matchAll(/<hp:cellSz width="(\d+)" height="(\d+)"/g)].map((m) => [+m[1], +m[2]])));
};

const form = HEAD + "## 붙임 1. 기록 카드\n" + table([["항목", "작성 내용"], ["읽은 날짜", ""], ["책 제목", ""], ["기억에 남는 장면이나 내용", ""], ["궁금한 점", ""]]);
{
  const on = await generateParts(form, { front: "없음", measure: none }), off = await generateParts(form, { front: "없음", measure: none, fill: false });
  const a = (await tbls(on.buffer)).at(-1), b = (await tbls(off.buffer)).at(-1);
  ok(a[1][1][0] > a[1][0][0], "적는 칸이 항목 칸보다 넓음", JSON.stringify(a[1]));
  ok(a[1][1][1] > b[1][1][1] * 2, "적는 줄을 높임", `${b[1][1][1]} → ${a[1][1][1]}`);
  ok(a[3][1][1] > a[1][1][1], "길게 적는 줄을 더 높임");
  ok(a.every((r) => r.reduce((s, c) => s + c[0], 0) === a[0].reduce((s, c) => s + c[0], 0)), "줄마다 폭이 같음");
  const short = await generateParts(HEAD + "## 붙임 1. 시간표\n" + table([["시간", "활동"], ["09:00", "읽기"], ["09:20", "나누기"]]), { front: "없음", measure: none });
  ok(short.warnings.some((w) => /붙임 1 '시간표'.*%만 참/.test(w)), "너무 짧은 붙임을 알림", short.warnings.join("/"));
  const body = HEAD + table([["항목", "금액"], ["도서", "○○원"], ["계", "○○원"]]);
  ok(JSON.stringify(await tbls((await generateParts(body, { front: "없음", measure: none })).buffer)) === JSON.stringify(await tbls((await generateParts(body, { front: "없음", measure: none, fill: false })).buffer)), "본문 표는 그대로");
}

if (process.argv.includes("--hangul")) {
  const nums = process.argv.slice(2).filter((a) => /^\d+$/.test(a)).map(Number), docs = nums[0] || 5;
  let s = nums[1] || 7;
  const rnd = () => ((s = (s * 1103515245 + 12345) % 2147483648) / 2147483648), int = (a, b) => a + Math.floor(rnd() * (b - a + 1)), pick = (a) => a[int(0, a.length - 1)];
  const W = "학생 독서 활동 운영 결과 확인 담당 교사 자료 준비 시간 장소 안전 점검 의견 정리 도서관 학급 협의 안내 계획 신청 제출 기록".split(" ");
  const words = (n) => Array.from({ length: n }, () => pick(W)).join(" ");
  const items = (n) => Array.from({ length: n }, () => (rnd() < 0.3 ? "  - " : "- ") + words(int(4, 22)) + "함").join("\n").replace(/^  /, "") + "\n";
  const tab = () => {
    const nC = int(2, 5), blank = Array.from({ length: nC }, (_, c) => c > 0 && rnd() < 0.5), long = int(1, 9);
    return table([Array.from({ length: nC }, (_, c) => (blank[c] ? pick(["확인", "비고", "작성 내용", "의견"]) : words(int(1, 2)))), ...Array.from({ length: int(1, 24) }, () => blank.map((b) => (b ? "" : words(int(1, long)))))]);
  };
  const t0 = Date.now(); let n = 0, grown = 0, gain = 0;
  for (let d = 0; d < docs; d++) {
    const N = 12, md = HEAD + Array.from({ length: N }, (_, i) => `\n## 붙임 ${i + 1}. ${words(3)}\n` + (rnd() < 0.5 ? "#### 작성 방법\n" + items(int(1, 6)) + "\n" : "") + tab() + (rnd() < 0.5 ? "\n#### 확인\n" + (rnd() < 0.5 ? items(int(1, 8)) : table([["작성일", "작성자", "확인자"], ["", "", ""]])) : "")).join("");
    const fills = [];
    for (const fill of [false, true]) fills.push(pageFill(await readLayout(await measureInHangul((await generateParts(md, { front: "없음", measure: none, fill })).buffer))));
    const [a, b] = fills; n += N;
    ok(a.length === b.length, `문서 ${d + 1}: 붙임 ${N}개, 쪽수 그대로(${a.length}쪽)`, `${a.length} → ${b.length}쪽`);
    if (a.length === b.length) a.forEach((v, i) => { if (b[i] > v + 0.03) { grown++; gain += b[i] - v; } });
    console.log("   채움 " + b.map((v) => Math.round(v * 100)).join(" "));
  }
  console.log(`붙임 ${n}개, 더 찬 쪽 ${grown}개(평균 +${Math.round((gain / Math.max(1, grown)) * 100)}%p), ${Math.round((Date.now() - t0) / 1000)}초`);
}
console.log(bad ? `실패 ${bad}개` : "모두 통과");
process.exit(bad ? 1 : 0);
