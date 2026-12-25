// 시행 공문 본문: 보고서에 딸려 나가는 공문의 제목·본문·붙임을 항목 기호와 띄어쓰기 규칙에 맞춰 쓴다.
// 기관명·결재·문서번호·발신명의는 업무관리시스템이 붙이므로 넣지 않는다.
import JSZip from "jszip";
import { addCellLinesegs, analyzeSection, buildTable, esc, Header, splitTopParas, stripLineseg, stripSecCtrl } from "./parts/engine.mjs";
import { PRESET_BLOCKS, PRESET_FILES } from "./parts/preset.mjs";
import { lintMarkdown } from "./lint.mjs";
import { readReport, strayNumbers } from "./read.mjs";
import { validateHwpx } from "./validate.mjs";

const GANADA = "가나다라마바사아자차카타파하";
// 1. → 가. → 1) → 가) → (1) → (가)
const MARK = [(n) => `${n}.`, (n) => `${GANADA[n - 1]}.`, (n) => `${n})`, (n) => `${GANADA[n - 1]})`, (n) => `(${n})`, (n) => `(${GANADA[n - 1]})`];
const half = (s) => [...s].reduce((a, c) => a + (c.charCodeAt(0) < 128 ? 1 : 2), 0);

/** 원고 → { title, to, lines: [{ text, hang } | { rows }], warnings } */
export function parseLetter(md) {
  const src = md.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n").split("\n"), errors = [], warnings = [], body = [], files = [];
  let title = "", to = "";
  for (let i = 0; i < src.length; i++) {
    const line = src[i].replace(/\*\*/g, "").trimEnd(), n = i + 1;
    let m;
    if (!line.trim()) continue;
    if ((m = line.match(/^#\s+(.+)$/))) { if (title) errors.push(`${n}행: 제목은 하나만`); title = m[1].trim(); }
    else if (/^#{2,}|^\s*:::|^>/.test(line)) errors.push(`${n}행: 공문에는 장 제목·부품 상자·목적 줄을 쓰지 않음`);
    else if ((m = line.match(/^수신\s*:\s*(.+)$/))) to = m[1].trim();
    else if ((m = line.match(/^붙임\s*:\s*(.+)$/))) files.push(m[1].trim().replace(/^\d+\.\s*/, "").replace(/\s*끝\.?$/, ""));
    else if (/^\s*\|/.test(line)) {
      const rows = [];
      for (; i < src.length && /^\s*\|/.test(src[i]); i++) { const c = src[i].trim().replace(/^\||\|$/g, "").split("|").map((x) => x.trim()); if (!c.every((x) => /^:?-{2,}:?$/.test(x))) rows.push(c); }
      i--; body.push({ rows });
    } else if ((m = line.match(/^(\s*)-\s+(.+)$/))) {
      const d = Math.floor(m[1].replace(/\t/g, "  ").length / 2), prev = body.filter((b) => b.text).at(-1);
      if (d >= MARK.length || d > (prev ? prev.d + 1 : 0)) errors.push(`${n}행: 들여쓰기가 한 단계보다 깊음(한 단계에 공백 2칸)`);
      if (/^(?:\d{1,2}[.)]\s+(?!\d)|[가-하][.)]\s)/.test(m[2])) errors.push(`${n}행: 항목 기호(1. 가.)는 자동이니 쓰지 않음`);
      body.push({ d, text: m[2].trim().replace(/\s+끝\.$/, "") });
    } else errors.push(`${n}행: '- 항목', '수신: ', '붙임: ', 표 가운데 하나로 적을 것`);
  }
  if (!title) errors.push("'# 제목' 줄이 없음");
  if (!body.some((b) => b.text)) errors.push("본문 항목('- ')이 없음");
  // 같은 단계의 항목 수: 하나뿐이면 기호를 붙이지 않는다
  const items = body.filter((b) => b.text), num = [], group = [];
  let gid = 0; const cur = [];
  for (const b of items) { cur.length = b.d + 1; if (cur[b.d] === undefined) { cur[b.d] = gid++; num[cur[b.d]] = 0; } b.g = cur[b.d]; b.no = ++num[b.g]; group[b.g] = b.no; }
  for (const b of items) if (b.no > 14 && b.d % 2) errors.push(`'${b.text.slice(0, 12)}…': 가~하 항목은 14개까지`);
  if (errors.length) throw new Error("공문 원고를 고쳐 주세요\n- " + errors.join("\n- "));
  const lines = body.map((b) => {
    if (b.rows) return b;
    const pre = "  ".repeat(b.d) + (group[b.g] > 1 ? MARK[b.d](b.no) + " " : "");
    return { text: pre + b.text, hang: half(pre), d: b.d };
  });
  files.forEach((f, i) => {
    const pre = i ? "      " : "붙임  ", no = files.length > 1 ? `${i + 1}. ` : "";
    if (!/\d+\s*부\.?$|○+\s*부\.?$/.test(f)) warnings.push(`붙임 '${f}'에 수량이 없음(예: 1부.)`);
    lines.push({ text: pre + no + f.replace(/\.?$/, "."), hang: half(pre + no), attach: true, first: !i });
  });
  // 끝 표시: 마지막 글 뒤 한 글자(2타) 띄움. 표로 끝나면 다음 줄 왼쪽에서 한 글자 띄움
  if (lines.at(-1).rows) lines.push({ text: "  끝.", hang: 0 }); else lines.at(-1).text += "  끝.";
  if (!/[.?]\s*$/.test(items.filter((b) => !b.d).at(-1).text) && !lines.some((l) => l.rows)) warnings.push("본문의 마지막 문장은 '~하여 주시기 바랍니다.'처럼 온점으로 끝낼 것");
  warnings.push(...lintMarkdown(src.map((l) => (/^>/.test(l) ? "" : l)).join("\n")).filter((w) => !/개조식|명사형/.test(w)));
  return { title, to, lines, warnings };
}

/** 업무관리시스템에 붙여 넣을 글. 표는 칸을 탭으로 나눈다 */
export const letterText = (L) => L.lines.map((l) => (l.rows ? l.rows.map((r) => r.join("\t")).join("\n") : (l.first ? "\n" : "") + l.text)).join("\n");

/** 원고 → { buffer, text, title, warnings } */
export async function generateLetter(markdown, { sourcePath } = {}) {
  const L = parseLetter(markdown);
  if (sourcePath) {
    const stray = strayNumbers(L.lines.map((l) => (l.rows ? l.rows.flat().join(" ") : l.text.slice(l.hang ? l.text.search(/[^\s]/) : 0).replace(/^\(?\d+[.)]\s/, "").replace(/\s\d+부\.(?=\s|$)/, " "))).join("\n") + "\n" + L.title, await readReport(sourcePath));
    if (stray.length) L.warnings.push(`원본 보고서에 없는 숫자: ${stray.slice(0, 12).join(", ")}. 제출 기한처럼 새로 정한 값이 아니면 원본과 맞출 것`);
  }
  const bytes = (k) => new Uint8Array(Buffer.from(PRESET_FILES[k], "base64"));
  const zip = await JSZip.loadAsync(bytes("base")), S = "Contents/section0.xml";
  const sec = await zip.file(S).async("string"), H = new Header(await zip.file("Contents/header.xml").async("string"));
  const A = analyzeSection(sec, H), P = splitTopParas(sec), rep = A.reps[A.paths.number[0] || A.paths.symbol[0]];
  const thin = H._edit("charPr", "charProperties", rep.bodyCp, "thin", (c) => c.replace("<hh:bold/>", "")), cp = H.houseChar(thin, thin, 1200), pp0 = H.align(H.houseLine(H.shifted(rep.pp, -H.left(rep.pp)), 160), "JUSTIFY");
  const para = (text, hang = 0) => `<hp:p id="2147483648" paraPrIDRef="${H.withIntent(pp0, -hang * 600)}" styleIDRef="0" pageBreak="0" columnBreak="0" merged="0"><hp:run charPrIDRef="${cp}">${text ? `<hp:t>${esc(text)}</hp:t>` : ""}</hp:run></hp:p>`;
  const [file, idx] = PRESET_BLOCKS["표"], bz = await JSZip.loadAsync(bytes(file));
  const table = async (rows) => {
    const raw = splitTopParas(await bz.file(S).async("string")), one = idx != null ? raw[idx] : raw.find((p) => /<hp:tbl\b/.test(p.xml));
    const x = H.importFrom(await bz.file("Contents/header.xml").async("string"), stripSecCtrl(stripLineseg(one.xml))).replace(/charPrIDRef="(\d+)"/g, (_, c) => `charPrIDRef="${H.houseChar(c, cp, 1100)}"`);
    return buildTable(x, rows, H).replace(/(<hp:tbl\b[^>]*?\bid=")\d+/, `$1${1900000000 + Math.floor(Math.random() * 1e8)}`);
  };
  const out = [para(`수신  ${L.to || "○○○"}`, 6), para("(경유)"), para(`제목  ${L.title}`, 6), para("")];
  for (const l of L.lines) { if (l.first) out.push(para("")); out.push(l.rows ? await table(l.rows) : para(l.text, l.hang)); }
  const secPr = (P[0].xml.match(/<hp:run charPrIDRef="\d+"><hp:secPr\b[\s\S]*?<\/hp:secPr>(?:<hp:ctrl>(?:(?!<\/hp:ctrl>)[\s\S])*?<\/hp:ctrl>)*/) || [""])[0]
    .replace(/<hp:ctrl>(?:(?!<\/hp:ctrl>)[\s\S])*?<\/hp:ctrl>/g, (c) => (/<hp:colPr\b/.test(c) ? c : ""));
  if (!secPr) throw new Error("바탕 문서의 쪽 설정을 찾지 못함");
  out[0] = out[0].replace(/^(<hp:p\b[^>]*>)/, `$1${secPr}</hp:run>`);
  zip.file(S, addCellLinesegs(sec.slice(0, P[0].s) + out.join("") + sec.slice(P.at(-1).e), H.xml));
  zip.file("Contents/header.xml", H.xml);
  const text = letterText(L);
  if (zip.file("Preview/PrvText.txt")) zip.file("Preview/PrvText.txt", `${L.title}\r\n${text}`.slice(0, 1000));
  zip.file("mimetype", await zip.file("mimetype").async("string"), { compression: "STORE" });
  const buffer = await zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE", mimeType: "application/hwp+zip" });
  const issues = await validateHwpx(buffer);
  if (issues.length) throw new Error("만든 파일이 HWPX 구조 검사를 통과하지 못함\n- " + issues.slice(0, 5).join("\n- "));
  if (!L.to) L.warnings.push("수신을 '○○○'로 비워 둠");
  return { buffer, text, title: L.title, warnings: L.warnings };
}
