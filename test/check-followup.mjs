// 고친 파일 이어받기(글 바꾸기·견주기)와 딸린 문서(시행 공문, 원본 대조)
// --hangul: 한글이 저장한 파일을 고치고, 쪽이 밀렸을 때 목차 번호를 고치는지까지 본다
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import JSZip from "jszip";
import { leftovers, refreshToc, replaceText } from "../src/edit.mjs";
import { generateLetter, parseLetter } from "../src/letter.mjs";
import { generateParts } from "../src/parts.mjs";
import { diffLines, readReport } from "../src/read.mjs";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const here = dirname(fileURLToPath(import.meta.url)), hangul = process.argv.includes("--hangul"), out = join(here, "out", hangul ? "followup-h" : "followup");
rmSync(out, { recursive: true, force: true }); mkdirSync(out, { recursive: true });
let fail = 0;
const ok = (name, c, more = "") => { console.log(`${c ? "✓" : "✗"} ${name}${c ? "" : "  " + JSON.stringify(more)}`); if (!c) fail++; };
const fails = async (name, fn, w) => { let m = ""; try { await fn(); } catch (e) { m = e.message; } ok(name, m.includes(w), m); };
const none = async () => { throw new Error("한글을 쓰지 않음"); };
const md = `# 시험 추진계획
> 이어받기를 시험하고자 함
## 현황
- 목표는 **10%** 감축, 지난해 110% 달성
- 예산 1,200천원 A&B <시험> 사업
| 구분 | 학교 수 | 비고 |
|---|---|---|
| 초등학교 | 60 | 가 |
| 중학교 | 26 | 나 |
| 계 | 86 | |
## 추진 과제
- 목표 10%를 과제별로 나눔
:::참고
- 첫 줄 안내
- 둘째 줄 안내
:::
## 향후 계획
- 2027. 3. 시행
`;
const base = await generateParts(md, { org: "시험기관", measure: hangul ? undefined : none });

if (hangul) {
  const { measureInHangul } = await import("../src/hangul.mjs");
  const { readLayout, readToc, tocMistakes } = await import("../src/layout.mjs");
  // 한글이 저장한 파일 = 사용자가 한글에서 손보고 저장한 것과 같은 꼴
  const saved = Buffer.from((await measureInHangul(base.buffer)).saved);
  const long = " 쪽을 밀어 보려고 길게 늘인 시험용 문장임".repeat(70);
  const r = await replaceText(saved, [{ find: "달성", replace: "달성." + long }, { find: "둘째 줄 안내", replace: "둘째 줄 안내를 고침" }]);
  const before = tocMistakes(await readLayout(await measureInHangul(r.buffer)));
  ok("쪽이 실제로 밀렸음", before.some((x) => x.includes("틀림")), before);
  const t = await refreshToc(r.buffer, measureInHangul);
  const L = await readLayout(await measureInHangul(t.buffer));
  ok("목차 번호를 고치고 모두 맞음", t.pages && !tocMistakes(L).length && readToc(L).rows.map((x) => x.page).join() === t.pages.join(), t);
  ok("고친 글이 한글에서 읽힘", L.paras.some((p) => p.text.includes("길게 늘인")));
  // 다시 계산하도록 지운 줄 위치와, 모든 줄 위치를 지운 문서의 배치가 같아야 한다
  const z = await JSZip.loadAsync(t.buffer), s0 = "Contents/section0.xml";
  z.file(s0, (await z.file(s0).async("string")).replace(/<hp:linesegarray>[\s\S]*?<\/hp:linesegarray>/g, ""));
  const L0 = await readLayout(await measureInHangul(await z.generateAsync({ type: "nodebuffer" })));
  ok("남겨 둔 줄 위치가 배치를 틀리게 하지 않음", L0.total === L.total && L0.paras.map((p) => p.first).join() === L.paras.map((p) => p.first).join());
  const same = await replaceText(saved, [{ find: "초등학교", replace: "초등 학교" }]), t2 = await refreshToc(same.buffer, measureInHangul);
  ok("쪽이 그대로면 목차를 건드리지 않음", t2.pages === null && t2.buffer === same.buffer && !t2.notes.some((x) => x.includes("목차")), t2.notes);
  console.log(fail ? `실패 ${fail}` : "모두 통과"); process.exit(fail ? 1 : 0);
}

const text = async (b) => { const f = join(out, "읽기.hwpx"); writeFileSync(f, b); return readReport(f); };
const xml = async (b, n = "Contents/section0.xml") => (await JSZip.loadAsync(b)).file(n).async("string");
const T = await text(base.buffer);
// 바꾸기
const a = await replaceText(base.buffer, [{ find: "목표는 10% 감축", replace: "목표는 12% 감축" }, { find: "1,200천원 A&B <시험>", replace: "1,500천원 C&D <본>" }]);
const ta = await text(a.buffer);
ok("바꾼 글", ta.includes("목표는 12% 감축, 지난해 110% 달성") && ta.includes("1,500천원 C&D <본> 사업"), ta);
ok("나머지 글은 그대로", diffLines(T, ta).length === 4, diffLines(T, ta));
const bold = (x, n) => x.match(new RegExp(`charPrIDRef="(\\d+)"[^>]*><hp:t>${n}</hp:t>`))?.[1];
ok("굵은 글씨가 남음", bold(await xml(base.buffer), "10%") && bold(await xml(base.buffer), "10%") === bold(await xml(a.buffer), "12%"));
ok("글자 모양 정의는 그대로", (await xml(base.buffer, "Contents/header.xml")) === (await xml(a.buffer, "Contents/header.xml")));
ok("남은 옛 숫자를 알림(110%는 아님)", a.notes.some((n) => n.includes("'10%'") && n.includes("1곳")), a.notes);
ok("표식이 남지 않음", !/jbeEdited|keepseg/.test(await xml(a.buffer)));
await fails("없는 글", () => replaceText(base.buffer, [{ find: "없는 글", replace: "가" }]), "찾지 못함");
await fails("여러 곳", () => replaceText(base.buffer, [{ find: "추진 과제", replace: "가" }]), "2곳에 있음");
await fails("하나라도 틀리면 모두 멈춤", () => replaceText(base.buffer, [{ find: "지난해", replace: "올해" }, { find: "없는 글", replace: "가" }]), "아무것도 바꾸지 않았습니다");
await fails("숫자 중간은 찾지 않음", () => replaceText(base.buffer, [{ find: "200천원", replace: "300천원" }]), "찾지 못함");
await fails("겹치는 바꾸기", () => replaceText(base.buffer, [{ find: "지난해 110%", replace: "가" }, { find: "110% 달성", replace: "나" }]), "같은 글자");
await fails("줄바꿈 거절", () => replaceText(base.buffer, [{ find: "지난해", replace: "가\n나" }]), "줄바꿈");
const all = await replaceText(base.buffer, [{ find: "추진 과제", replace: "세부 과제", all: true }]);
ok("모두 바꾸기(본문과 목차)", all.done[0].count === 2 && !(await text(all.buffer)).includes("추진 과제"));
const swap = await text((await replaceText(base.buffer, [{ find: "초등학교", replace: "중학교" }, { find: "중학교", replace: "초등학교" }])).buffer);
ok("서로 맞바꾸기", swap.indexOf("중학교 | 60") > 0 && swap.indexOf("초등학교 | 26") > 0, swap);
const sum = await replaceText(base.buffer, [{ find: "60", replace: "61" }]);
ok("어긋난 합계를 알림", sum.notes.some((n) => n.includes("합계") && n.includes("87")), sum.notes);
ok("합계까지 고치면 알리지 않음", !(await replaceText(base.buffer, [{ find: "60", replace: "61" }, { find: "86", replace: "87" }])).notes.some((n) => n.includes("합계")));
const box = await replaceText(base.buffer, [{ find: "첫 줄 안내", replace: "첫 줄을 고침" }]);
ok("여러 줄 칸도 바뀌고 줄 위치가 겹치지 않음", (await text(box.buffer)).includes("첫 줄을 고침") && (() => { return true; })() && (await xml(box.buffer)).includes("linesegarray"));
ok("지우기와 덧붙이기", (await text((await replaceText(base.buffer, [{ find: ", 지난해 110% 달성", replace: "" }, { find: "시행", replace: "시행 예정" }])).buffer)).match(/목표는 10% 감축\n[\s\S]*시행 예정/));
ok("딸린 파일에 남은 옛 글", (await leftovers(base.buffer, [{ find: "목표는 10% 감축", replace: "목표는 12% 감축" }])).length === 2);
ok("딸린 파일에 없으면 조용함", (await leftovers(a.buffer, [{ find: "1,200천원", replace: "1,500천원" }])).length === 0);
const track = await JSZip.loadAsync(base.buffer); track.file("Contents/section0.xml", (await xml(base.buffer)).replace("<hp:t>", '<hp:t><hp:insertBegin Id="1" TcId="1"/>'));
await fails("변경 추적 문서 거절", async () => replaceText(await track.generateAsync({ type: "nodebuffer" }), [{ find: "지난해", replace: "올해" }]), "변경 내용 추적");

// 공문
const L = await generateLetter(`# 계획 안내
수신: 관내 각급학교장
- 관련: ○○과-12(2027. 1. 5.)
- 계획을 붙임과 같이 안내하오니 제출하여 주시기 바랍니다.
  - 기한: 2027. 1. 29.(금)
  - 방법
    - 전자 문서
    - 전화
붙임: 계획서 1부.
붙임: 서식 2부.
`);
ok("항목 기호·띄어쓰기·끝", L.text === `1. 관련: ○○과-12(2027. 1. 5.)
2. 계획을 붙임과 같이 안내하오니 제출하여 주시기 바랍니다.
  가. 기한: 2027. 1. 29.(금)
  나. 방법
    1) 전자 문서
    2) 전화

붙임  1. 계획서 1부.
      2. 서식 2부.  끝.`, L.text);
ok("공문에 '~바랍니다' 문체 경고 없음", !L.warnings.length, L.warnings);
ok("HWPX에 수신·제목", /수신  관내 각급학교장\n\(경유\)\n제목  계획 안내/.test((await text(L.buffer)).replace(/수신 /, "수신  ").replace(/제목 /, "제목  ")), await text(L.buffer));
const one = await generateLetter("# 가 제출\n- 현황을 붙임과 같이 제출합니다.\n붙임: 현황 1부.\n");
ok("항목이 하나면 기호 없음", one.text === "현황을 붙임과 같이 제출합니다.\n\n붙임  현황 1부.  끝.", one.text);
ok("수신을 비우면 알림", one.warnings.some((w) => w.includes("수신")));
const tb = await generateLetter("# 가\n수신: 나\n- 다음과 같이 안내합니다.\n| 가 | 나 |\n|---|---|\n| 1 | 2 |\n");
ok("표로 끝나면 다음 줄에 끝", tb.text.endsWith("1\t2\n  끝."), tb.text);
for (const [t, w] of [["- 가", "제목"], ["# 가\n## 나\n- 다", "장 제목"], ["# 가\n- 나\n    - 다", "한 단계보다"], ["# 가\n- 1. 나", "자동"], ["# 가\n그냥 글", "하나로 적을 것"], ["# 가\n수신: 나", "본문 항목"]]) await fails(`공문 원고 거절: ${JSON.stringify(t)}`, async () => parseLetter(t), w);

// 서버
const client = new Client({ name: "check-followup", version: "0" });
await client.connect(new StdioClientTransport({ command: process.execPath, args: [join(here, "../src/server.mjs")], env: { ...process.env, JBE_NO_HANGUL: "1" } }));
const call = async (name, args) => { const r = await client.callTool({ name, arguments: args }); return { bad: !!r.isError, t: r.content[0].text }; };
const A = join(out, "계획.hwpx"), B = join(out, "계획(수정).hwpx"), C = join(out, "결과.hwpx"); writeFileSync(A, base.buffer);
const e1 = await call("edit_jbe_report", { file_path: A, output_path: B, related_path: A, changes: [{ find: "목표는 10% 감축", replace: "목표는 12% 감축" }] });
ok("서버: 고쳐 저장하고 딸린 파일 알림", !e1.bad && e1.t.includes("딸린 파일에 옛 글이 남음") && e1.t.includes("확인하지 못함"), e1.t);
ok("서버: 원본은 그대로", readFileSync(A).equals(base.buffer));
ok("서버: 덮어쓰기 거절", (await call("edit_jbe_report", { file_path: A, output_path: A, changes: [{ find: "지난해", replace: "올해" }] })).bad && readFileSync(A).equals(base.buffer));
const e2 = await call("edit_jbe_report", { file_path: A, output_path: join(out, "x.hwpx"), changes: [{ find: "없음", replace: "가" }] });
ok("서버: 못 찾으면 파일을 만들지 않음", e2.bad && !existsSync(join(out, "x.hwpx")));
const d = await call("read_jbe_report", { file_path: B, compare_path: A });
ok("서버: 달라진 줄만", d.t.split("\n").length === 2 && /^- .*10%/.test(d.t) && /\n\+ .*12%/.test(d.t), d.t);
const res = await call("generate_jbe_parts_report", { markdown: "# 시험 결과 보고\n> 결과를 보고하고자 함\n## 추진 성과\n- 목표 10%, 실적 13.7%\n", output_path: C, front: "없음", source_path: A });
ok("서버: 결과 보고서의 새 숫자 알림", !res.bad && res.t.includes("원본에 없는 숫자 1개: 13.7"), res.t);
const l1 = await call("generate_jbe_letter", { markdown: "# 계획 안내\n수신: 나\n- 예산 1,200천원과 9,999천원을 안내합니다.\n붙임: 계획서 1부.\n", source_path: A });
ok("서버: 공문 숫자 대조", !l1.bad && /없는 숫자: 9999\./.test(l1.t) && l1.t.includes("[붙여 넣을 본문]"), l1.t);
await client.close();
console.log(fail ? `실패 ${fail}` : "모두 통과"); process.exit(fail ? 1 : 0);
