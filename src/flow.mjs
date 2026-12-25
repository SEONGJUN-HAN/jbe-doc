// 한글 없이 쪽 배치를 셈한다: 문단·표의 높이를 줄 나눔(breakLines)으로 구해 쪽에 차례로 놓는다. 이 도구가 만든 문서(휴먼명조, 구역 하나)에만 맞는다.
// 쪽 번호를 적는 데 쓰지 말 것(목차 번호는 한글로 잰 값만 쓴다). 본문 끝이 다음 쪽으로 몇 줄 넘어갔는지 어림하는 데만 쓴다.
import JSZip from "jszip";
import { breakLines, glyph, splitTopParas, textOf } from "./parts/engine.mjs";

const num = (s, re, d = 0) => +((s.match(re) || [])[1] ?? d);
const dec = (s) => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&");
const leafs = (x) => x.match(/<hp:p\b[^>]*>(?:(?!<hp:p\b)[\s\S])*?<\/hp:p>/g) || [];

function shapes(header) {
  const char = {}, para = {};
  for (const m of header.matchAll(/<hh:charPr id="(\d+)"[\s\S]*?<\/hh:charPr>/g)) char[m[1]] = { h: num(m[0], /\bheight="(\d+)"/, 1000), r: num(m[0], /<hh:ratio hangul="(\d+)"/, 100), sp: num(m[0], /<hh:spacing hangul="(-?\d+)"/) };
  for (const m of header.matchAll(/<hh:paraPr id="(\d+)"[\s\S]*?<\/hh:paraPr>/g)) {
    // hp:case 안의 값은 HWPUNIT 그대로, hp:default는 두 배로 적혀 있다
    const c = (m[0].match(/<hp:case[\s\S]*?<\/hp:case>/) || [m[0]])[0], v = (k) => num(c, new RegExp(`<hc:${k} value="(-?\\d+)"`));
    para[m[1]] = { left: v("left"), right: v("right"), intent: v("intent"), prev: v("prev"), next: v("next"), ls: (c.match(/<hh:lineSpacing type="(\w+)" value="(\d+)"/) || [0, "PERCENT", 160]).slice(1), byWord: /breakNonLatinWord="BREAK_WORD"/.test(m[0]), keep: /keepWithNext="1"/.test(m[0]) };
  }
  return { char, para };
}
// 글 문단 → { n(줄 수), h(글자 높이), pitch(줄 간격까지), ...문단 모양 }
function textPara(p, width, F) {
  const P = F.para[num(p, /paraPrIDRef="(\d+)"/)] || { left: 0, right: 0, intent: 0, prev: 0, next: 0, ls: ["PERCENT", 160] };
  const runs = [...p.matchAll(/<hp:run charPrIDRef="(\d+)"(?:\/>|>([\s\S]*?)<\/hp:run>)/g)].map((m) => ({ c: F.char[m[1]] || { h: 1000, r: 100, sp: 0 }, t: dec([...(m[2] || "").matchAll(/<hp:t>([\s\S]*?)<\/hp:t>/g)].map((x) => x[1].replace(/<[^>]*>/g, "")).join("")) }));
  const cs = runs.flatMap(({ c, t }) => [...t].map((ch) => ({ ch, w: glyph(ch) * c.h * (c.r / 100) * (1 + c.sp / 100) })));
  const used = runs.filter((r) => r.t), h = Math.max(...(used.length ? used : runs).map((r) => r.c.h), 100), room = width - P.left - P.right;
  const n = cs.length ? breakLines(cs, room - Math.max(0, P.intent), room + Math.min(0, P.intent), P.byWord).starts.length : 1;
  return { ...P, n, h, pitch: P.ls[0] === "PERCENT" ? (h * +P.ls[1]) / 100 : Math.max(h, +P.ls[1]) };
}
function rowHeights(x, F) {
  return (x.match(/<hp:tr>[\s\S]*?<\/hp:tr>/g) || []).map((tr) => Math.max(0, ...(tr.match(/<hp:tc\b[\s\S]*?<\/hp:tc>/g) || []).map((tc) => {
    if (num(tc, /rowSpan="(\d+)"/, 1) > 1) return 0;
    const w = num(tc, /<hp:cellSz width="(\d+)"/), own = num(tc, /<hp:cellSz width="\d+" height="(\d+)"/);
    const tm = x.match(/<hp:inMargin left="(\d+)" right="(\d+)" top="(\d+)" bottom="(\d+)"/), cm = /^<hp:tc\b[^>]*hasMargin="1"/.test(tc) ? tc.match(/<hp:cellMargin left="(\d+)" right="(\d+)" top="(\d+)" bottom="(\d+)"/) : null;
    const [, l, r, t, b] = (cm || tm || [0, 510, 510, 141, 141]).map(Number);
    const ps = leafs(tc).map((p) => textPara(p, w - l - r, F));
    const inner = ps.reduce((a, q, i) => a + q.prev + q.n * q.pitch + (i < ps.length - 1 ? q.next : 0), 0) - (ps.length ? ps.at(-1).pitch - ps.at(-1).h : 0);
    return Math.max(own, inner + t + b);
  })));
}
async function parts(buffer) {
  const zip = await JSZip.loadAsync(buffer), F = shapes(await zip.file("Contents/header.xml").async("string")), sec = await zip.file("Contents/section0.xml").async("string");
  const pg = sec.match(/<hp:pagePr\b[^>]*\bwidth="(\d+)" height="(\d+)"/), mg = (sec.match(/<hp:pagePr\b[\s\S]*?<\/hp:pagePr>/) || [""])[0], m = (k) => num(mg, new RegExp(`<hp:margin\\b[^>]*\\b${k}="(\\d+)"`));
  const width = +pg[1] - m("left") - m("right"), body = +pg[2] - m("top") - m("bottom") - m("header") - m("footer");
  const paras = splitTopParas(sec).map(({ xml }) => {
    const brk = /^<hp:p\b[^>]*pageBreak="1"/.test(xml), tbl = /<hp:tbl\b/.test(xml);
    if (!tbl) return { ...textPara(xml, width, F), brk, xml };
    // 서식도우미 표에는 보이지 않는 설명 칸(caption)이 달려 있어 그만큼 자리를 차지한다
    const c = xml.match(/<hp:caption side="(?:TOP|BOTTOM)"[^>]*gap="(\d+)"[\s\S]*?<\/hp:caption>/), cap = c ? +c[1] + leafs(c[0]).reduce((a, p) => { const q = textPara(p, width, F); return a + q.n * q.pitch - (q.pitch - q.h); }, 0) : 0;
    // 쪽 번호를 새로 매기는 표시가 앞에 있고 표가 줄 폭보다 넓으면 표가 둘째 줄로 내려간다
    const wide = num(xml, /<hp:sz width="(\d+)"/) + num(xml, /<hp:outMargin left="(\d+)"/) + num(xml, /<hp:outMargin left="\d+" right="(\d+)"/) > width, lead = wide && /<hp:newNum\b/.test(xml.slice(0, xml.indexOf("<hp:tbl")));
    const rows = rowHeights(xml, F), T = textPara(xml.replace(/<hp:tbl\b[\s\S]*<\/hp:tbl>/, ""), width, F);
    return { ...T, n: 1, tbl: true, rows, gap: cap, lead, out: num(xml, /<hp:outMargin left="\d+" right="\d+" top="(\d+)"/) + num(xml, /<hp:outMargin [^>]*bottom="(\d+)"/), inline: /treatAsChar="1"/.test(xml), sz: num(xml, /<hp:sz width="\d+" widthRelTo="\w+" height="(\d+)"/), brk, xml };
  });
  return { body, width, paras };
}

/** 본문(붙임 앞)의 끝: { page, pages(본문 쪽수), fill(마지막 쪽이 찬 정도 0~1) } */
export function bodyEnd({ at, body }) {
  const cut = at.findIndex((p) => p.attach), end = cut < 0 ? at.length : cut;
  let start = 0; for (let i = 1; i < end; i++) if (at[i].brk) start = i;
  const real = at.slice(start, end).filter((p) => !p.blank), page = Math.max(...real.map((p) => p.end));
  return { page, pages: page - at[start].page + 1, fill: Math.max(...real.filter((p) => p.end === page).map((p) => p.bottom)) / body };
}

/** 쪽 배치 어림 → { total, body, at: [{ page, y, end(마지막 줄이 있는 쪽), bottom, blank, brk }](문단 순서) } */
export async function flow(buffer) {
  const { body, paras: P } = await parts(buffer), at = [];
  const lines = (e) => (e.tbl ? [...(e.lead ? [e.h] : []), e.rows.reduce((a, b) => a + b, 0) + e.gap + e.out] : Array(e.n).fill(e.h));
  const step = (e, h) => h + e.pitch - e.h;
  // i번째 문단부터 놓아 본다: 줄마다 자리가 없으면 다음 쪽 맨 위로. 돌려주는 값은 { page, y(첫 줄), end, next(다음 문단이 시작할 높이) }
  const put = (i, page, y) => {
    const e = P[i]; let first = null, bottom = 0;
    if (y > 0) y += e.prev;
    for (const h of lines(e)) {
      if (y > 0 && y + h > body + 1) { page++; y = 0; }
      first ??= { page, y }; bottom = y + h; y += step(e, h);
    }
    return { ...first, end: page, bottom, next: y + e.next };
  };
  let page = 1, y = 0;
  for (let i = 0; i < P.length; i++) {
    if (P[i].brk && i) { page++; y = 0; }
    // '다음 문단과 함께'로 묶인 문단들은 뒤따르는 문단의 첫 줄까지 한 쪽에 들어가지 않으면 함께 다음 쪽으로
    if (P[i].keep && y > 0 && !(i && P[i - 1].keep && !P[i].brk)) {
      let j = i, a = page, b = y, first = null, last = null;
      for (; j < P.length; j++) { if (j > i && P[j].brk) break; const r = put(j, a, b); first ??= r; last = r; a = r.end; b = r.next; if (!P[j].keep) break; }
      if (last.page > page) { page++; y = 0; }
    }
    const r = put(i, page, y);
    at.push({ page: r.page, y: r.y, end: r.end, bottom: r.bottom, blank: !P[i].tbl && !/<hp:t>[^<]*\S/.test(P[i].xml), brk: P[i].brk, attach: P[i].brk && P[i].tbl && /^\s*붙\s*임/.test(textOf(P[i].xml)) });
    page = r.end; y = r.next;
  }
  return { total: page, body, at };
}
