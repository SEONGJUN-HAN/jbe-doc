// kordoc 대신 쓰는 우리 점검 코드 시험 + 깔끔 보고서가 kordoc 없이 되는지(서버를 kordoc 차단 상태로 띄움)
import { readFileSync, mkdirSync, rmSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import JSZip from "jszip";
import { validateHwpx as kordocValidate } from "kordoc";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { lintMarkdown } from "../src/lint.mjs";
import { validateHwpx } from "../src/validate.mjs";
import { generateParts } from "../src/parts.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const md = readFileSync(join(here, "부품시험문서.md"), "utf8");
let fail = 0;
const ok = (name, cond, more = "") => { console.log(`${cond ? "✓" : "✗"} ${name}${cond ? "" : "  " + more}`); if (!cond) fail++; };

// 표기법: 걸려야 하는 것 / 걸리면 안 되는 것
for (const [t, w] of [["2026-3-1", "2026. 3. 1."], ["2026.03.01.", "2026. 3. 1."], ["2026. 3. 1(일)", "2026. 3. 1."], ["2026. 12. 23.(목)", "(수)"], ["2026. 2. 30.", "없는 날짜"],
  ["2026. 12. 21.(월)∼12. 23.(목)", "(수)"], ["오후 3시 30분", "15:30"], ["오전 12시", "00:00"], ["9:00", "09:00"], ["14:00-16:00", "물결표"], ["14:00 ~ 16:00", "붙여"], ["년도별 년말", "연말"],
  ["컨텐츠 제작", "콘텐츠"], ["컨셉 정리", "콘셉트"], ["연수를 운영한다.", "명사형"], ["가 — 나", "줄표"], ["> 연수를 운영함", "하고자 함"]])
  ok(`표기법 잡음: ${t}`, lintMarkdown(t).some((x) => x.includes(w)), JSON.stringify(lintMarkdown(t)));
for (const t of ["2026. 12. 23.(수)", "2026. 12. 21.(월)∼12. 23.(수)", "14:00∼16:00", "2026년도 연간 계획", "콘셉트 정리", "3년간 운영", "오후 3시간 운영", "운영비 | 강사수당 300천원×2회 | 600", "063-123-4567", "| 13:00~13:30 | 등록 |", "- 2026. 3.∼2027. 2.", "> 연수를 운영하고자 함", "제4조-2", "학교 이다음 과정"])
  ok(`표기법 통과: ${t}`, !lintMarkdown(t).length, JSON.stringify(lintMarkdown(t)));
ok("시험 원고 표기법 통과", !lintMarkdown(md).length, lintMarkdown(md).join(" / "));

// 구조 검사: 정상 파일은 kordoc과 같이 통과, 일부러 망가뜨린 파일은 잡아야 한다
const { buffer } = await generateParts(md, { org: "시험기관", date: "2027. 3." });
ok("정상 파일 통과", !(await validateHwpx(buffer)).length, (await validateHwpx(buffer)).join(" / "));
ok("정상 파일 kordoc 검사도 통과", (await kordocValidate(buffer)).ok);
const S = "Contents/section0.xml", H = "Contents/header.xml";
const broken = async (fn) => { const z = await JSZip.loadAsync(buffer); await fn(z); return validateHwpx(await z.generateAsync({ type: "nodebuffer" })); };
const swap = (n, a, b) => async (z) => { const x = await z.file(n).async("string"), y = x.replace(a, b); if (x === y) throw new Error("시험용 바꾸기가 안 됨 " + a); z.file(n, y); };
for (const [name, fn, w] of [
  ["닫는 태그 없음", swap(S, "</hp:tbl>", ""), "태그"], ["풀지 않은 &", swap(S, "<hp:t>", "<hp:t>A&B "), "&"], ["제어 문자", swap(S, "<hp:t>", "<hp:t>\u0001"), "제어"],
  ["없는 글자 모양", swap(S, /charPrIDRef="\d+"/, 'charPrIDRef="99999"'), "charPr"], ["개수 표시 틀림", swap(H, /(<hh:charProperties itemCnt=")\d+/, "$19"), "개수"],
  ["표 칸 겹침", swap(S, /colAddr="1" rowAddr="0"/, 'colAddr="0" rowAddr="0"'), "표"], ["구역 수 틀림", swap(H, /secCnt="\d+"/, 'secCnt="3"'), "secCnt"], ["필수 파일 없음", async (z) => z.remove("version.xml"), "필수"],
]) { const e = await broken(fn); ok(`구조 잡음: ${name}`, e.some((x) => x.includes(w)), JSON.stringify(e)); }
const odd = await generateParts("# A & B <시험>\u0001\n## 장 \"따옴표\"\n- 값 < 3 & \u000b끝\n", { front: "없음" });
ok("특수 문자 원고", odd.buffer.length > 0);

// kordoc을 부르면 바로 실패하게 막은 서버
const block = "data:text/javascript," + encodeURIComponent(`import{register}from"node:module";register("data:text/javascript,"+encodeURIComponent('export async function resolve(s,c,n){if(s==="kordoc"||s.startsWith("kordoc/"))throw new Error("kordoc 차단");return n(s,c)}'))`);
const client = new Client({ name: "check-own", version: "0" });
await client.connect(new StdioClientTransport({ command: process.execPath, args: ["--import", block, join(here, "..", "src", "server.mjs")], env: { ...process.env, JBE_NO_HANGUL: "1" } }));
const out = join(here, "out", "own"); rmSync(out, { recursive: true, force: true }); mkdirSync(out, { recursive: true });
const p = await client.callTool({ name: "generate_jbe_parts_report", arguments: { markdown: md, output_path: join(out, "독립.hwpx"), org: "시험기관" } });
ok("kordoc 막은 채 깔끔 보고서 생성", !p.isError, p.content[0].text);
let blocked = ""; try { execFileSync(process.execPath, ["--import", block, "--input-type=module", "-e", 'await import("kordoc")'], { cwd: here, stdio: "pipe" }); } catch (e) { blocked = String(e.stderr); }
ok("차단이 실제로 걸렸음(kordoc을 부르면 실패)", /kordoc 차단/.test(blocked), blocked.slice(0, 200));
await client.close();
process.exit(fail ? 1 : 0);
