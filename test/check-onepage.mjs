// 한 장 보고서 점검: 간격 고르기(가짜 쪽수)와, 이 PC에 한글이 있으면 실제 한 쪽인지까지 본다.
import { mkdirSync, readFileSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import JSZip from "jszip";
import { generateOnePage } from "../src/parts.mjs";
import { strayNumbers } from "../src/read.mjs";
import { TIGHT } from "../src/parts/engine.mjs";

const here = dirname(fileURLToPath(import.meta.url)), out = join(here, "out", "onepage");
rmSync(out, { recursive: true, force: true }); mkdirSync(out, { recursive: true });
let fail = 0;
const ok = (n, c, more = "") => { console.log(`${c ? "✓" : "✗"} ${n}${c ? "" : "  " + more}`); if (!c) fail++; };
const md = readFileSync(join(here, "한장시험문서.md"), "utf8");
const xml = async (b, n = "Contents/section0.xml") => (await JSZip.loadAsync(b)).file(n).async("string");
const ls = async (b) => Math.max(...[...(await xml(b, "Contents/header.xml")).matchAll(/lineSpacing type="PERCENT" value="(\d+)"/g)].map((m) => +m[1]).filter((v) => v <= 180));

// 줄 간격이 want 이하일 때 한 쪽이 된다고 치면 그중 가장 여유 있는 단계를 골라야 한다
for (const [want] of TIGHT.slice(1)) {
  const r = await generateOnePage(md, { count: (bs) => Promise.all(bs.map(async (b) => ((await ls(b)) <= want ? 1 : 2))) });
  ok(`줄 간격 ${want}%에서 들어가면 그 간격`, r.pages === 1 && (await ls(r.buffer)) === want, `${r.pages}쪽, ${await ls(r.buffer)}`);
}
const big = await generateOnePage(md, { count: async (bs) => bs.map(() => 3) });
ok("넘치면 알려 줌", big.pages === 3 && big.warnings.some((w) => /가장 촘촘히 해도 3쪽/.test(w)));
const no = await generateOnePage(md, { count: async () => { throw new Error("한글 없음"); } });
ok("한글이 없으면 확인 못 했다고 알림", no.pages === null && no.warnings.some((w) => /확인하지 못함/.test(w)));
const s = await xml(no.buffer);
ok("기호 ○, 번호 가. 없음", />○ </.test(s) && !/>\s*가\. </.test(s));
const sizes = async (b) => [...new Set([...(await xml(b)).matchAll(/<hp:run charPrIDRef="(\d+)"><hp:t>[^<]*[가-힣]/g)].map((m) => m[1]))];
ok("가장 촘촘해도 글자는 11포인트 이상", (await sizes(big.buffer)).length > 0 && (await Promise.all((await sizes(big.buffer)).map(async (id) => +((await xml(big.buffer, "Contents/header.xml")).match(new RegExp(`<hh:charPr id="${id}"[^>]*height="(\\d+)"`))[1])))).every((h) => h >= 1100));

const client = new Client({ name: "check", version: "0" });
await client.connect(new StdioClientTransport({ command: process.execPath, args: [join(here, "..", "src", "server.mjs")] }));
const call = async (a) => { const r = await client.callTool({ name: "generate_jbe_onepage", arguments: a }); return { err: !!r.isError, text: r.content[0].text }; };
const f = join(out, "한장.hwpx"), a = { markdown: md, output_path: f, org: "○○교육지원청", date: "2027. 3." };
const r = await call(a);
ok("MCP로 만들면 한 쪽(한글 실측)", !r.err && (process.platform !== "win32" || /한글에서 1쪽/.test(r.text)), r.text);
ok("기관명·날짜 줄", /\(○○교육지원청, 2027\. 3\.\)/.test(await xml(readFileSync(f))));
ok("있는 파일은 덮어쓰지 않음", (await call(a)).err);
{
  const long = await call({ markdown: md + Array.from({ length: 40 }, (_, i) => `- 넘치는 줄 ${i + 1}`).join("\n"), output_path: join(out, "넘침.hwpx") });
  ok("실제로 넘치면 줄이라고 알림", !long.err && (process.platform !== "win32" || /가장 촘촘히 해도 [2-9]쪽/.test(long.text)), long.text);
}
// 요약 보고: 완성된 보고서를 읽어(칠한 달 포함) 원본에 없는 숫자를 알려 준다
const src = join(out, "원본.hwpx");
await client.callTool({ name: "generate_jbe_parts_report", arguments: { markdown: readFileSync(join(here, "통일성시험문서.md"), "utf8"), output_path: src } });
const tool = async (name, args) => { const r = await client.callTool({ name, arguments: args }); return { err: !!r.isError, text: r.content[0].text }; };
const rd = await tool("read_jbe_report", { file_path: src });
ok("원본 읽기: 장·표·합계", !rd.err && /Ⅱ \| 추진 과제/.test(rd.text) && /합\s*계 \| 1,000/.test(rd.text), rd.text.slice(0, 300));
ok("원본 읽기: 일정표의 칠한 달", /집합 연수 \| 칠한 달: 5월, 6월/.test(rd.text));
ok("HWP는 안내하고 막음", (await tool("read_jbe_report", { file_path: join(out, "a.hwp") })).err);
const sum = "# 계획(요약)\n> 업무를 줄이고자 함\n## 예산\n- 집합 연수 600천원, 컨설팅 450천원\n";
const sm = await call({ markdown: sum, source_path: src, output_path: join(out, "요약.hwpx") });
ok("원본에 없는 숫자만 알림", !sm.err && /원본에 없는 숫자: 450\./.test(sm.text), sm.text);
ok("원본을 덮어쓰지 못함", (await call({ markdown: sum, source_path: src, output_path: src, overwrite: true })).err);
ok("날짜는 띄어쓰기가 달라도 같은 숫자", strayNumbers("2026. 12. 28.(월) 1.5배", "2026.12.28.(월) 1.5배").length === 0 && strayNumbers("2026. 12. 29.", "2026.12.28.").join() === "29");
{
  const t = await generateOnePage("# 표\n## 표\n| 평가항목 | 배점 | 내용 | 확인할 점 |\n|---|---|---|---|\n| 직무수행 태도 | 100점 | " + "성실성과 안전수칙 준수 ".repeat(4) + " | " + "급한 일 우선 처리와 보고 ".repeat(3) + " |\n", { count: async () => [1] });
  const w = [...(await xml(t.buffer)).matchAll(/colAddr="(\d)" rowAddr="1"\/>[\s\S]*?<hp:cellSz width="(\d+)"/g)].map((m) => +m[2]).slice(-4);
  ok("표의 짧은 칸이 쪼개지지 않을 폭", w[0] >= 8000 && w[1] >= 4000 && Math.abs(w.reduce((a, b) => a + b, 0) - 47796) < 300, w.join());
}
{
  const w = async (t) => +(await xml((await generateOnePage(`# 표\n## 표\n:::추진과제\n업무관련 전문성(40점) | ${t}\n:::\n`, { count: async () => [1] })).buffer)).match(/전문성\(40점\)[\s\S]*?<hp:cellSz width="(\d+)"/)[1];
  ok("추진과제: 세부가 길 때만 이름 칸을 좁힘", (await w("짧은 내용")) > 13000 && (await w("직접 고칠 수 있는 일과 전문 업체를 불러야 하는 일은 어떻게 구분하시겠습니까?")) < 9500);
}
const br = await call({ markdown: readFileSync(join(here, "간이보고시험문서.md"), "utf8"), output_path: join(out, "간이보고.hwpx") });
ok("간이 보고", !br.err && !/원본에 없는/.test(br.text) && (process.platform !== "win32" || /한글에서 1쪽/.test(br.text)), br.text);
const at = await call({ markdown: md + "\n## 붙임 1. 자료\n- 내용\n", output_path: join(out, "붙임.hwpx") });
ok("붙임이 있으면 두 쪽", !at.err && (process.platform !== "win32" || /한글에서 2쪽/.test(at.text)) && !/촘촘히/.test(at.text), at.text);
const a3 = await call({ markdown: md + [1, 2, 3].map((n) => `\n## 붙임 ${n}. 자료\n- 내용\n`).join(""), output_path: join(out, "x.hwpx") });
ok("붙임 3개는 막고 이유를 알림", a3.err && /붙임은 2개까지/.test(a3.text));
await client.close();
console.log(fail ? `실패 ${fail}` : "모두 통과");
process.exit(fail ? 1 : 0);
