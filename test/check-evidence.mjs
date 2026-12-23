// 숫자의 근거 표시: 떼어 내기, 붙는 자리, 검산, 파일 대조, 출처표 만들기
import { mkdirSync, rmSync, writeFileSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { calc, checkFiles, evidenceNotes, evidenceTable, findNumbers, splitEvidence } from "../src/evidence.mjs";
import { generateParts } from "../src/parts.mjs";
import { readReport } from "../src/read.mjs";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const here = dirname(fileURLToPath(import.meta.url)), out = join(here, "out", "evidence");
rmSync(out, { recursive: true, force: true }); mkdirSync(out, { recursive: true });
let fail = 0;
const ok = (name, c, more = "") => { console.log(`${c ? "✓" : "✗"} ${name}${c ? "" : "  " + JSON.stringify(more)}`); if (!c) fail++; };
const same = (name, a, b) => ok(name, JSON.stringify(a) === JSON.stringify(b), a);

for (const [t, want] of [["공문 3,869건으로 682건(21.4%) 늘어남", ["3,869건", "682건", "21.4%"]], ["2026. 3. 1.(일) 14:00~16:00, 3~6월, 2026학년도 1학기", []], ["제3조제2항에 따라 2024 교사 대책 시행", []],
  ["063-123-4567, K-1 자료", []], ["2023년 9개교 60,555건", ["9개교", "60,555건"]], ["강사수당 300천원×2회", ["300천원", "2회"]], ["1. 첫째 항목", []], ["만족도 4.5점, 응답 2000명", ["4.5점", "2000명"]]])
  same(`숫자 찾기: ${t}`, findNumbers(t).map((x) => x.text), want);
for (const [e, v] of [["3,869-3,187", 682], ["(3,869-3,187)/3,187", 682 / 3187], ["300천원×2회", 600], ["100×50%", 50], ["2-(-3)", 5]]) ok(`셈: ${e}`, Math.abs(calc(e) - v) < 1e-9, calc(e));
for (const e of ["alert(1)", "3건쯤", "1/0", "(1+2", "1 2+", "process.exit()"]) ok(`셈 거절: ${e}`, calc(e) === null, calc(e));

const src = join(out, "자료.txt"); writeFileSync(src, "학교 발송 3,187건 → 3,869건, 게시 비율 0.1%, 고등학교 22교");
const md = `# 시험 보고서
> 근거 표시를 시험하고자 함
{자료 가: 실태 분석(정책기획과) @ ${src}}
## 현황
- 공문은 3,869건 {출처: 가; 5쪽; 2023년}으로 682건 {계산: 3,869-3,187} 늘어남
- 증감률은 21.4% {계산: (3,869-3,187)/3,187}, 틀린 값 25% {계산: 682/3,187}
### 표
| 구분 | 학교 수 | 비율(%) |
|---|---|---|
| 초등학교 | 7,777 | 0.1 |
| 중학교 | 26 {제안: 어림} | 5.5 |
| 고등학교 | 22 | 0.1 |
{출처: 가; 7쪽}
- 표 뒤의 88명은 근거 없음
- 다시 나온 3,869건, 짧은 26개교
:::참고
- 만족도 98% {출처: 누리집 조사}
:::
- 시범학교 ○개교, 담당 ○○○
## 붙임 1. 목표
- 목표 10% {제안}
`;
const ev = splitEvidence(md), bad = await checkFiles(ev), by = (t, n = 0) => ev.items.filter((x) => x.text === t)[n];
same("읽기 오류 없음", ev.errors, []); same("파일 대조 문제 없음", bad, []);
ok("표시가 본문에 남지 않음", !/[{}]/.test(ev.md) && ev.md.split("\n").length === md.split("\n").length, ev.md);
ok("조사 앞 빈칸이 남지 않음", ev.md.includes("3,869건으로 682건 늘어남"));
ok("출처·쪽·기준", by("3,869건").tag.page === "5쪽" && by("3,869건").tag.base === "2023년" && by("3,869건").tag.source.key === "가");
ok("계산은 바로 앞 숫자에만", by("682건").tag.kind === "계산" && by("682건").wrong === undefined && by("21.4%").wrong === undefined);
ok("틀린 계산을 잡음", by("25%").wrong > 0.2);
ok("표 다음 줄 표시가 표 전체에 붙음", by("7,777").tag.page === "7쪽" && by("5.5").tag.page === "7쪽");
ok("칸에 적은 표시가 우선", by("26").tag.kind === "제안");
ok("표 밖으로 번지지 않음", by("88명").tag === null);
ok("같은 숫자는 앞의 근거를 따름", by("3,869건", 1).same === by("3,869건"));
ok("짧은 숫자는 따르지 않음", by("26개교").tag === null);
ok("파일에 있는 숫자·없는 숫자", by("3,869건").found === true && by("7,777").found === false);
ok("위치", by("7,777").place === "Ⅰ-1" && by("10%").place === "붙임 1", [by("7,777").place, by("10%").place]);
same("빈칸 한 줄은 한 곳", ev.blanks.length, 1);
const notes = evidenceNotes(ev).join("\n");
for (const w of ["계산이 맞지 않음", "찾지 못한 숫자: 7,777", "88명", "제안값 2개", "채울 빈칸 1곳"]) ok(`알림: ${w}`, notes.includes(w), notes);
const cellTags = splitEvidence("# 가\n## 나\n| 지표 | 기준값 | 목표 |\n|---|---|---|\n| 공문 | 3,869건 | 10% {제안} |\n\n- 지금 120명을 150명 {제안}으로, 5~7% {제안} 늘림\n").items;
same("제안은 옆 칸·앞 숫자의 사실로 번지지 않음", cellTags.map((x) => [x.text, x.tag?.kind || "없음"]), [["3,869건", "없음"], ["10%", "제안"], ["120명", "없음"], ["150명", "제안"], ["5", "제안"], ["7%", "제안"]]);
const clash = splitEvidence("# 가\n## 나\n- 1,234건 {출처: 자료집}\n- 1,234건 {제안}\n- 1,234건\n");
ok("근거가 엇갈리면 따르지 않음", clash.items[2].tag === null);

for (const [t, w] of [["- 5명 {출처: 나; 3쪽}", "풀이가 없음"], ["- 5명 {계산: 2명쯤}", "읽지 못함"], ["- 5명 {출처 가}", "읽지 못함"], ["- 5명 {제안", "읽지 못함"], ["- 2026년 {출처: 누리집}", "붙일 숫자가 없음"], ["## 장 5명 {제안}", "제목 줄"], ["{자료 나: 제목 @ a.hwpx}", "절대 경로"]]) {
  const e = splitEvidence("# 가\n## 나\n" + t + "\n").errors; ok(`잘못 적음: ${t}`, e.some((x) => x.includes(w)), e);
}
let stopped = ""; try { await generateParts("# 가\n## 나\n- 5명 {출처 가}\n", { front: "없음", measure: null }); } catch (e) { stopped = e.message; }
ok("잘못 적은 표시가 있으면 만들지 않음", stopped.includes("3행"), stopped);
const none = splitEvidence("# 가\n## 나\n:::일정\n조사 | 3~5월\n:::\n- {이름}은 그대로 둠\n");
ok("표시가 없는 원고는 그대로", none.md.includes("{이름}은 그대로") && !none.errors.length && !evidenceNotes(none).length);

// 출처표 자체와 서버
const table = evidenceTable(ev, "시험 보고서");
ok("출처표에 묶음이 모두 있음", ["## 근거 자료", "## 출처가 있는 숫자", "## 계산한 숫자", "## 제안한 값", "## 출처를 적지 않은 숫자", "## 채울 빈칸"].every((h) => table.includes(h)));
const client = new Client({ name: "check-evidence", version: "0" });
await client.connect(new StdioClientTransport({ command: process.execPath, args: [join(here, "../src/server.mjs")], env: { ...process.env, JBE_NO_HANGUL: "1" } }));
const call = (a) => client.callTool({ name: "generate_jbe_parts_report", arguments: { markdown: md, front: "없음", ...a } });
const A = join(out, "보고서.hwpx"), B = join(out, "출처표.hwpx");
const r = await call({ output_path: A, evidence_path: B });
ok("서버: 두 파일 저장", !r.isError && existsSync(A) && existsSync(B), r.content);
ok("보고서에 표시·자료 이름이 찍히지 않음", !/출처:|계산:|\{제안|실태 분석/.test(await readReport(A)));
const tb = await readReport(B);
ok("출처표 글", ["실태 분석(정책기획과)", "못 찾음: ", "다름(", "직접 확인"].every((w) => tb.includes(w)), tb);
ok("출처표가 있으면 보고서도 만들지 않음", (await call({ output_path: join(out, "새보고서.hwpx"), evidence_path: B })).isError && !existsSync(join(out, "새보고서.hwpx")));
ok("같은 이름 거절", (await call({ output_path: join(out, "x.hwpx"), evidence_path: join(out, "X.hwpx") })).isError);
await client.close();
console.log(fail ? `실패 ${fail}` : "모두 통과"); process.exit(fail ? 1 : 0);
