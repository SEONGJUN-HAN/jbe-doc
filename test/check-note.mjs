// 메신저 쪽지: 강조 표시 해석, RTF, 알림. --paste: 클립보드를 거쳐 메신저와 같은 입력창에 붙여 넣어 본다(클립보드는 되돌림)
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { copyNote, noteRtf, parseNote } from "../src/note.mjs";
import { PARTS_GUIDE } from "../src/parts.mjs";

const here = dirname(fileURLToPath(import.meta.url)), out = join(here, "out", "note"), paste = process.argv.includes("--paste");
rmSync(out, { recursive: true, force: true }); mkdirSync(out, { recursive: true });
let fail = 0;
const ok = (n, c, more = "") => { console.log(`${c ? "✓" : "✗"} ${n}${c ? "" : "  " + JSON.stringify(more)}`); if (!c) fail++; };
const bad = (n, t, w) => { let m = ""; try { parseNote(t); } catch (e) { m = e.message; } ok(n, m.includes(w), m); };
const sample = PARTS_GUIDE.match(/\[메신저 쪽지·문자\][^\n]*\n([\s\S]*?)\n- 강조 표시/)[1].replace(/^ {2}/gm, "");
const S = parseNote(sample);

if (!paste) {
  ok("작성법 보기에 걸리는 것이 없음", !S.warnings.length, S.warnings);
  ok("보통 글에는 표시가 남지 않음", !/\*\*|__|\{|\}/.test(S.text) && S.text.startsWith("[4. 12.(월)까지] 현장체험학습"), S.text);
  ok("색은 굵게도", S.lines[0][0].c === "빨강" && S.lines[0][0].b && S.lines[0].at(-1).b && !S.lines[0].at(-1).c);
  ok("회색은 굵게 하지 않음", !parseNote("{회색:덧붙임}").lines[0][0].b);
  ok("겹친 강조", (({ b, u, c }) => b && u && c === "파랑")(parseNote("__{파랑:가}__").lines[0][0]));
  const r = noteRtf(parseNote("**가\\나** 😀 A}B"));
  ok("RTF 특수 글자", r.includes("\\\\") && r.includes("\\}") && r.includes("\\u-10179?\\u-8704?") && /^[\x00-\x7f]+$/.test(r), r);
  bad("모르는 색", "{보라:가}", "모르는 색"); bad("닫지 않은 색", "{빨강:가", "닫지 않음"); bad("닫지 않은 굵게", "**가", "닫지 않음");
  bad("표", "가\n| 가 | 나 |", "표를 쓰지"); bad("제목 표시", "# 가", "첫 줄이"); bad("빈 글", " ", "글이 없음");
  const w = (t) => parseNote(t).warnings.join("\n");
  ok("강조가 없으면 알림", w("가나다").includes("강조가 없음"));
  ok("색이 많으면 알림", w("{빨강:가나다라마바사} 가").includes("많음"));
  ok("색 세 가지", w("{빨강:가} {파랑:나} {초록:다} 가나다라마바사아자차카타파하").includes("두 가지"));
  ok("긴 첫 줄·긴 글", w("가".repeat(40)).includes("첫 줄이 김") && w("가\n".repeat(27) + "나").includes("28줄임"));
  const long = (h) => `{빨강:기한} **제목**\n\n까닭을 적은 글\n${[1, 2, 3].map((n) => `\n${h(n)}\n- 가나다라\n- 마바사아\n- 자차카타\n`).join("")}`;
  ok("긴 쪽지는 소제목이 있으면 알리지 않음", !w(long((n) => `**${n}. 소제목**`)), w(long((n) => `**${n}. 소제목**`)));
  ok("긴 쪽지에 소제목이 없으면 알림", w(long((n) => `${n}. 소제목`)).includes("소제목이 없음"));
} else {
  const sys = process.env.SystemRoot || "C:\\Windows", ps = join(sys, "SysWOW64", "WindowsPowerShell", "v1.0", "powershell.exe");
  const run = (mode) => execFileSync(existsSync(ps) ? ps : "powershell.exe", ["-NoProfile", "-STA", "-ExecutionPolicy", "Bypass", "-File", join(here, "note-paste.ps1"), "-Mode", mode, "-Dir", out], { windowsHide: true, timeout: 60000 }).toString().trim();
  const had = run("backup");
  if (had === "other") { console.log("건너뜀: 클립보드에 파일 등 되돌리기 어려운 것이 있음"); process.exit(0); }
  try {
    await copyNote(noteRtf(S), S.text);
    ok("붙여 넣기", run("paste") === "pasted");
  } finally { ok("클립보드를 되돌림", run("restore") === "restored"); for (const f of ["UnicodeText.bak", "Rtf.bak", "Html.bak", "img.bak"]) rmSync(join(out, f), { force: true }); }
  const P = JSON.parse(readFileSync(join(out, "paste.json"), "utf8")), find = (t) => P.runs.find((x) => x.t.includes(t))?.k || "";
  console.log("입력창:", P.dll);
  ok("글이 같음", P.text.replace(/\r\n?/g, "\n").trim() === S.text, P.text);
  ok("기한은 빨강 굵게", find("[4. 12.").startsWith("True,False,C00000"), P.runs);
  ok("제목은 검정 굵게", find("안전 점검표 제출").startsWith("True,False,000000"), P.runs);
  ok("할 일은 파랑 굵게", find("붙임 점검표를").startsWith("True,False,0046AA"), P.runs);
  ok("나머지는 보통", find("대상").startsWith("False,False,000000,10"), P.runs);
}
console.log(fail ? `실패 ${fail}` : "모두 통과");
process.exit(fail ? 1 : 0);
