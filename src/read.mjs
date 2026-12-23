// 완성된 HWPX 보고서를 글로 읽는다(요약용)와, 요약에 쓴 숫자가 원본에 있는지 본다. 의존: jszip뿐.
import { readFileSync } from "node:fs";
import JSZip from "jszip";
import { splitTopParas, textOf } from "./parts/engine.mjs";

const clean = (s) => s.replace(/\s+/g, " ").trim();
const paras = (x) => (x.match(/<hp:p\b[^>]*>(?:(?!<hp:p\b)[\s\S])*?<\/hp:p>/g) || []).map((p) => clean(textOf(p))).filter(Boolean);

/** HWPX → 줄글. 표는 한 행을 '칸 | 칸'으로, 칸 안 여러 줄은 ' / '로 잇는다 */
export async function readReport(path) {
  if (!/\.hwpx$/i.test(path)) throw new Error("HWPX만 읽을 수 있습니다. HWP라면 한글에서 'HWPX로 저장'한 뒤 다시 하세요: " + path);
  let zip;
  try { zip = await JSZip.loadAsync(readFileSync(path)); } catch (e) {
    throw new Error((e.code === "ENOENT" ? "파일이 없습니다: " : "HWPX 파일로 열 수 없습니다: ") + path);
  }
  const names = Object.keys(zip.files).filter((n) => /^Contents\/section\d+\.xml$/.test(n)).sort((a, b) => a.match(/\d+/)[0] - b.match(/\d+/)[0]);
  if (!names.length) throw new Error("본문을 찾지 못했습니다(암호가 걸렸거나 HWPX가 아님): " + path);
  // 일정표는 칸을 칠해서 달을 나타낸다 → 색이 있는 빈 칸을 그 열의 달로 읽는다
  const filled = new Set([...(await zip.file("Contents/header.xml").async("string")).matchAll(/<hh:borderFill id="(\d+)"[\s\S]*?<\/hh:borderFill>/g)]
    .filter((m) => { const c = m[0].match(/faceColor="#(?:[0-9A-F]{2})?([0-9A-F]{6})"/i); return c && c[1].toUpperCase() !== "FFFFFF"; }).map((m) => m[1]));
  const out = [];
  for (const n of names) {
    for (const p of splitTopParas(await zip.file(n).async("string"))) {
      if (!/<hp:tbl\b/.test(p.xml)) { const t = clean(textOf(p.xml)); if (t) out.push(t); continue; }
      if ((p.xml.match(/<hp:tbl\b/g) || []).length > 1) { out.push(...paras(p.xml)); continue; }   // 표 안의 표는 줄 단위로만
      const month = {};
      for (const tr of p.xml.match(/<hp:tr\b[\s\S]*?<\/hp:tr>/g) || []) {
        const tcs = (tr.match(/<hp:tc\b[\s\S]*?<\/hp:tc>/g) || []).map((c) => ({ t: paras(c).join(" / "), col: +(c.match(/colAddr="(\d+)"/) || [0, 0])[1], span: +(c.match(/colSpan="(\d+)"/) || [0, 1])[1], on: filled.has((c.match(/borderFillIDRef="(\d+)"/) || [])[1]) }));
        const cells = tcs.map((c) => c.t).filter(Boolean);
        for (const c of tcs) if (/^\d{1,2}\s*월?$/.test(c.t) && tcs.filter((d) => /^\d{1,2}\s*월?$/.test(d.t)).length >= 3 && tcs.some((d) => /월$/.test(d.t))) month[c.col] = c.t;
        const on = tcs.filter((c) => !c.t && c.on).flatMap((c) => Array.from({ length: c.span }, (_, i) => month[c.col + i])).filter(Boolean);
        if (on.length) cells.push("칠한 달: " + on.join(", "));
        if (cells.length) out.push(cells.join(" | "));
      }
    }
  }
  return out.join("\n");
}

// 날짜의 점은 소수점이 아니다: 2026.12.28. → 2026 12 28
export const nums = (s) => (s.replace(/(\d{4})\.\s*(\d{1,2})\.(\s*\d{1,2}\b)?/g, "$1 $2 $3 ").match(/\d+(?:,\d{3})*(?:\.\d+)?/g) || []).map((n) => String(+n.replace(/,/g, "")));
/** 요약에는 있는데 원본에는 없는 숫자 */
export function strayNumbers(summary, source) {
  const have = new Set(nums(source));
  return [...new Set(nums(summary.replace(/^\s*\d+[.)]\s/gm, "")))].filter((n) => !have.has(n));
}

/** 두 글의 달라진 줄만: ["- 옛 줄", "+ 새 줄"]. 사용자가 한글에서 무엇을 고쳤는지 볼 때 쓴다 */
export function diffLines(a, b) {
  let A = a.split("\n"), B = b.split("\n");
  while (A.length && B.length && A[0] === B[0]) { A.shift(); B.shift(); }
  while (A.length && B.length && A.at(-1) === B.at(-1)) { A.pop(); B.pop(); }
  const W = B.length + 1, L = new Uint16Array((A.length + 1) * W);
  for (let i = A.length - 1; i >= 0; i--) for (let j = B.length - 1; j >= 0; j--) L[i * W + j] = A[i] === B[j] ? L[(i + 1) * W + j + 1] + 1 : Math.max(L[(i + 1) * W + j], L[i * W + j + 1]);
  const out = [];
  let i = 0, j = 0;
  while (i < A.length || j < B.length) {
    if (i < A.length && j < B.length && A[i] === B[j]) { i++; j++; }
    else if (j >= B.length || (i < A.length && L[(i + 1) * W + j] >= L[i * W + j + 1])) out.push("- " + A[i++]);
    else out.push("+ " + B[j++]);
  }
  return out;
}
