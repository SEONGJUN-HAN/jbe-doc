// 끝 글자 당기기: 마지막 줄에 한두 글자만 남는 본문 문단을 자간으로 앞줄에 넣는지. --hangul이면 무작위 문서를 실제 한글로 잰다
// node test/check-tuck.mjs [--hangul] [문서 수] [씨앗]
import JSZip from "jszip";
import { generateParts } from "../src/parts.mjs";
import { breakLines, textOf } from "../src/parts/engine.mjs";
import { measureInHangul } from "../src/hangul.mjs";
import { layoutNotes, readLayout } from "../src/layout.mjs";

let bad = 0;
const ok = (c, name, more = "") => { console.log(`${c ? "✓" : "✗"} ${name}${c ? "" : " " + more}`); if (!c) bad++; };
const none = async () => { throw new Error("재지 않음"); };
const HEAD = "# 끝 글자 시험\n> 끝 글자를 확인하고자 함\n## 시험\n";
const make = async (md, tuck) => (await generateParts(md, { front: "없음", measure: none, tuck })).buffer;
const section = async (buf) => (await JSZip.loadAsync(buf)).file("Contents/section0.xml").async("string");

{
  const cs = (t) => [...t].map((ch) => ({ ch, w: ch === " " ? 0.5 : 1 }));
  const cut = (t, w, word) => { const s = breakLines(cs(t), w, w, word).starts; return s.map((a, i) => t.slice(a, s[i + 1])).join("/"); };
  ok(cut("가나다라마", 3) === "가나다/라마", "한글은 글자마다 나눔", cut("가나다라마", 3));
  ok(cut("가나 ABC", 4) === "가나 /ABC", "영문 낱말은 통째로", cut("가나 ABC", 4));
  ok(cut("가나다)라", 3) === "가나/다)라", "닫는 괄호는 줄 첫머리에 오지 않음", cut("가나다)라", 3));
  ok(cut("가나(다라", 3) === "가나/(다라", "여는 괄호는 줄 끝에 오지 않음", cut("가나(다라", 3));
  ok(cut("가나 다라마", 4, true) === "가나 /다라마", "낱말 단위 문단", cut("가나 다라마", 4, true));
  const md = HEAD + Array.from({ length: 12 }, (_, i) => "- " + "가나다라마".repeat(6) + "바".repeat(i + 1)).join("\n") + "\n";
  const a = await section(await make(md, false)), b = await section(await make(md, true));
  ok(a !== b, "넘친 문단의 글자 모양을 바꿈");
  ok(textOf(a) === textOf(b), "글은 그대로");
  const short = HEAD + "- 짧은 항목\n  - 짧은 하위 항목\n";
  ok((await section(await make(short, false))) .replace(/ id="\d+"/g, "") === (await section(await make(short, true))).replace(/ id="\d+"/g, ""), "한 줄 문단은 그대로");
}

if (process.argv.includes("--hangul")) {
  const nums = process.argv.slice(2).filter((x) => /^\d+$/.test(x)).map(Number), docs = nums[0] || 4;
  let s = nums[1] || 3;
  const rnd = () => ((s = (s * 1103515245 + 12345) % 2147483648) / 2147483648), int = (x, y) => x + Math.floor(rnd() * (y - x + 1)), pick = (x) => x[int(0, x.length - 1)];
  const W = "학생이 스스로 책을 선택하고 충분히 읽을 시간을 교육과정 안팎에 마련하여 담당 교사가 자료(책·카드)를 준비하고 2027. 3. 5.까지 제출 10,000원 A4 읽기, 쓰기, **말하기** 12명 ○○학교 이상 및 등 협의·조정 3~4월 상담 50% K-에듀파인 NEIS 입력 결과를 다음 계획에 반영".split(" ");
  const line = (a, b) => Array.from({ length: int(a, b) }, () => pick(W)).join(" ") + pick(["함", " 확인함", " 안내함", "(안)", "."]);
  const t0 = Date.now(); let before = 0, after = 0;
  for (let d = 0; d < docs; d++) {
    const md = HEAD + Array.from({ length: 12 }, (_, g) => `#### 항목 ${g + 1}\n` + Array.from({ length: 8 }, (_, i) => "  ".repeat(i % 3) + "- " + line(6, 26)).join("\n") + `\n※ ${line(8, 20)}\n` + (g % 4 ? "" : `:::참고 < 참 고 >\n- ${line(8, 20)}\n- ${line(8, 20)}\n:::\n`)).join("");
    const got = [];
    for (const tuck of [false, true]) { const L = await readLayout(await measureInHangul(await make(md, tuck))); got.push({ n: layoutNotes(L, 9999).filter((x) => /만 남음\. 글을/.test(x)), pages: L.total }); }
    const [x, y] = got; before += x.n.length; after += y.n.length;
    ok(y.pages <= x.pages, `문서 ${d + 1}: 끝 글자만 남은 줄 ${x.n.length} → ${y.n.length}, ${x.pages} → ${y.pages}쪽`);
    for (const m of y.n) console.log("   남음 " + m);
  }
  ok(after <= before * 0.1, `모두 ${before} → ${after}곳(열에 아홉은 당김), ${Math.round((Date.now() - t0) / 1000)}초`);
}
console.log(bad ? `실패 ${bad}개` : "모두 통과");
process.exit(bad ? 1 : 0);
