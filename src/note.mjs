// 메신저 쪽지: 굵게·밑줄·색을 입힌 글을 클립보드에 담는다. 쪽지 창에서 Ctrl+V로 붙여 넣는다. 보내지는 않는다.
// JB메신저(JBEdu Messenger+)의 쪽지 창은 RTF를 받는 입력창(RICHEDIT50W)이다. 웹 화면이 아니므로 HTML은 담지 않는다.
import { execFile } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { windowsEnv } from "./hangul.mjs";
import { lintMarkdown } from "./lint.mjs";

export const COLORS = { 빨강: [192, 0, 0], 파랑: [0, 70, 170], 초록: [0, 110, 60], 회색: [110, 110, 110] };
const NAMES = Object.keys(COLORS), SIZE = 10;
const half = (s) => [...s].reduce((a, c) => a + (c.charCodeAt(0) < 128 ? 1 : 2), 0);

/** 한 줄 → [{ t, b(굵게), u(밑줄), c(색 이름) }]. 색을 입힌 글은 굵게도 한다(회색은 빼고) */
function parseLine(line, n, errors) {
  const out = [], st = { b: false, u: false, c: null };
  const push = (t) => { if (!t) return; const s = { t, b: st.b || (!!st.c && st.c !== "회색"), u: st.u, c: st.c }, p = out.at(-1); if (p && p.b === s.b && p.u === s.u && p.c === s.c) p.t += t; else out.push(s); };
  for (const x of line.split(/(\*\*|__|\{[가-힣]+:|\})/)) {
    if (x === "**") st.b = !st.b;
    else if (x === "__") st.u = !st.u;
    else if (/^\{[가-힣]+:$/.test(x)) { const c = x.slice(1, -1); if (!COLORS[c]) errors.push(`${n}행: 모르는 색 '${c}'. ${NAMES.join("·")} 가운데 하나로`); if (st.c) errors.push(`${n}행: 색 안에 색을 넣지 않음`); st.c = c; }
    else if (x === "}" && st.c) st.c = null;
    else push(x);
  }
  if (st.b) errors.push(`${n}행: 굵게(**)를 닫지 않음`);
  if (st.u) errors.push(`${n}행: 밑줄(__)을 닫지 않음`);
  if (st.c) errors.push(`${n}행: 색 '{${st.c}:'을 '}'로 닫지 않음`);
  return out;
}

/** 원고 → { lines: [[조각]], text, warnings } */
export function parseNote(src) {
  const raw = src.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n").replace(/\u00A0/g, " ").trim().split("\n").map((l) => l.trimEnd()), errors = [], warnings = [];
  raw.forEach((l, i) => { if (/^\s*\|.*\|\s*$/.test(l)) errors.push(`${i + 1}행: 쪽지에는 표를 쓰지 않음. '- 항목: 내용' 줄로 풀어 쓸 것`); if (/^#{1,6}\s/.test(l)) errors.push(`${i + 1}행: '# 제목'은 쓰지 않음. 첫 줄이 제목 구실을 함`); });
  const lines = raw.map((l, i) => parseLine(l, i + 1, errors));
  if (!lines[0]?.length) errors.push("쪽지에 글이 없음");
  if (errors.length) throw new Error("쪽지 글을 고쳐 주세요\n- " + errors.join("\n- "));
  const text = lines.map((l) => l.map((s) => s.t).join("")).join("\n"), all = lines.flat(), colored = all.filter((s) => s.c && s.c !== "회색");
  const len = (a) => a.reduce((x, s) => x + s.t.replace(/\s/g, "").length, 0);
  if (half(text.split("\n")[0]) > 70) warnings.push("첫 줄이 김. 쪽지 목록에는 첫 줄 앞부분만 보이니 35자 안쪽으로 줄일 것");
  if (lines.length > 25) warnings.push(`${lines.length}줄임. 25줄 안쪽으로 줄이거나, 긴 내용은 붙임 파일로 돌릴 것`);
  else if (lines.length > 14 && lines.filter((l) => l.length && l.every((s) => s.b && !s.c)).length < 2) warnings.push(`${lines.length}줄인데 소제목이 없음. '**1. 협의회**'처럼 굵은 소제목으로 나눌 것`);
  if (!all.some((s) => s.b || s.u || s.c)) warnings.push("강조가 없음. 기한처럼 꼭 봐야 할 한두 곳에 {빨강:…}을 쓸 것");
  if (colored.length > 4 || len(colored) > len(all) * 0.3) warnings.push("색을 입힌 곳이 많음. 강조가 묻히니 기한과 할 일 등 2∼3곳만 남길 것");
  if (new Set(colored.map((s) => s.c)).size > 2) warnings.push("색은 두 가지까지만 쓸 것");
  warnings.push(...lintMarkdown(text).filter((w) => !/개조식|명사형/.test(w)));
  return { lines, text, warnings };
}

const esc = (t) => [...t].flatMap((c) => (c === "\\" || c === "{" || c === "}" ? ["\\" + c] : c === "\t" ? ["\\tab "] : c.charCodeAt(0) < 128 ? [c] : c.split("").map((u) => `\\u${u.charCodeAt(0) > 32767 ? u.charCodeAt(0) - 65536 : u.charCodeAt(0)}?`))).join("");
/** 조각 → RTF. 글꼴은 맑은 고딕(한글 이름을 적으면 메신저 입력창이 이름을 본문에 찍는다), 크기는 size(pt) */
export function noteRtf({ lines }, size = SIZE) {
  const body = lines.map((l) => l.map((s) => `{\\f0\\fs${Math.round(size * 2)}\\cf${s.c ? NAMES.indexOf(s.c) + 2 : 1}${s.b ? "\\b" : ""}${s.u ? "\\ul" : ""} ${esc(s.t)}}`).join("")).join(`\\par\n`);
  return `{\\rtf1\\ansi\\ansicpg949\\deff0\\uc1{\\fonttbl{\\f0\\fnil\\fcharset129 Malgun Gothic;}}{\\colortbl;\\red0\\green0\\blue0;${NAMES.map((n) => { const [r, g, b] = COLORS[n]; return `\\red${r}\\green${g}\\blue${b};`; }).join("")}}\\pard\\f0\\fs${Math.round(size * 2)} ${body}}`;
}

/** 클립보드에 서식 있는 글과 보통 글을 함께 담는다 */
export async function copyNote(rtf, text) {
  if (process.platform !== "win32") throw new Error("클립보드에 담기는 윈도우에서만 됩니다");
  const dir = mkdtempSync(join(tmpdir(), "jbe-note-")), job = join(dir, "job.json");
  try {
    writeFileSync(job, JSON.stringify({ rtf, text: text.replace(/\n/g, "\r\n") }), "utf8");
    const out = await new Promise((res, rej) => execFile("powershell.exe", ["-NoProfile", "-NonInteractive", "-STA", "-ExecutionPolicy", "Bypass", "-File", join(dirname(fileURLToPath(import.meta.url)), "note.ps1"), "-Job", job],
      { env: windowsEnv(), windowsHide: true, timeout: 20000 }, (e, so) => (e ? rej(new Error("다른 프로그램이 클립보드를 쓰고 있을 수 있습니다. 잠시 뒤 다시 하세요")) : res(String(so).trim()))));
    if (out !== "ok") throw new Error("클립보드에 담긴 내용이 다릅니다. 다시 하세요");
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

// 직접 실행: node src/note.mjs 쪽지.txt
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const N = parseNote(readFileSync(process.argv[2], "utf8"));
  await copyNote(noteRtf(N), N.text);
  console.log("클립보드에 담았습니다. 쪽지 창에서 Ctrl+V를 누르세요." + (N.warnings.length ? "\n- " + N.warnings.join("\n- ") : ""));
}
