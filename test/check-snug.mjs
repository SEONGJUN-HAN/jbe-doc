// 본문 끝 당기기: 마지막 쪽에 몇 줄만 넘어간 본문을 줄 간격으로 당기는지. --hangul이면 실제 한글로 잰다
// node test/check-snug.mjs [--hangul] [당긴 문서 수=3] [시작 번호=1]
import JSZip from "jszip";
import { bodyEnd, flow } from "../src/flow.mjs";
import { measureInHangul } from "../src/hangul.mjs";
import { readLayout } from "../src/layout.mjs";
import { generateParts } from "../src/parts.mjs";
import { textOf } from "../src/parts/engine.mjs";
import { sample } from "./check-flow.mjs";

let bad = 0;
const ok = (c, name, more = "") => { console.log(`${c ? "✓" : "✗"} ${name}${c ? "" : " " + more}`); if (!c) bad++; };
const none = async () => { throw new Error("재지 않음"); };
const make = async (md, snug, front = "없음") => (await generateParts(md, { front, measure: none, snug })).buffer;
const text = async (b) => textOf(await (await JSZip.loadAsync(b)).file("Contents/section0.xml").async("string"));
const body = (n) => "# 본문 끝 시험\n> 끝을 확인하고자 함\n## 시험\n" + Array.from({ length: n }, (_, i) => `- 확인할 항목 ${i + 1}을 적음\n`).join("");

// 한 줄씩 늘려 가며 마지막 쪽에 조금 넘친 원고를 찾는다
let n = 60, plain, a;
for (; n < 90; n++) { plain = await make(body(n), false); a = bodyEnd(await flow(plain)); if (a.pages > 1 && a.fill > 0.02 && a.fill < 0.12) break; }
{
  const b = await make(body(n), true), e = bodyEnd(await flow(b));
  ok(e.page === a.page - 1, `넘친 본문을 당김(${Math.round(a.fill * 100)}%)`, JSON.stringify([a, e]));
  ok(await text(plain) === await text(b), "글은 그대로");
  const full = body(n + 9), x = await make(full, false), y = await make(full, true);
  ok(bodyEnd(await flow(x)).fill >= 0.25 && bodyEnd(await flow(x)).page === bodyEnd(await flow(y)).page, "많이 넘친 본문은 그대로");
  const withA = body(n) + "## 붙임 1. 자료\n- 붙임 내용\n", p = await flow(await make(withA, false)), q = await flow(await make(withA, true));
  ok(q.total === p.total - 1, "붙임이 있어도 본문 끝만 봄", `${p.total} → ${q.total}`);
  // 한글로 잰 쪽수가 셈과 다르면 원래 간격으로 되돌린다
  let k = 0; const fake = async () => { k++; throw new Error("한글 없음"); };
  await generateParts(body(n), { front: "없음", measure: fake }); ok(k === 1, "한글이 없어도 만듦");
}
if (process.argv.includes("--hangul")) {
  const nums = process.argv.slice(2).filter((x) => /^\d+$/.test(x)).map(Number), want = nums[0] || 3;
  let seed = nums[1] || 1, tried = 0, tails = 0, done = 0, hit = 0;
  for (; done < want && tried < 300; seed++, tried++) {
    const md = sample(seed), p = await make(md, false), e = bodyEnd(await flow(p));
    if (e.pages < 2 || e.fill >= 0.25) continue;
    tails++;
    const q = await make(md, true), f = await flow(q);
    if (bodyEnd(f).page === e.page) continue;
    done++;
    const A = await readLayout(await measureInHangul(p)), B = await readLayout(await measureInHangul(q));
    const good = B.total === A.total - 1 && B.total === f.total; if (good) hit++;
    ok(good, `${seed}: 본문 끝 ${Math.round(e.fill * 100)}% 넘침, 한글 ${A.total} → ${B.total}쪽(셈 ${f.total}쪽)`);
  }
  console.log(`무작위 문서 ${tried}개 가운데 끝이 조금 넘친 것 ${tails}개, 당긴 것 ${done}개, 한글에서도 준 것 ${hit}개`);
}
console.log(bad ? `실패 ${bad}개` : "모두 통과");
process.exit(bad ? 1 : 0);
