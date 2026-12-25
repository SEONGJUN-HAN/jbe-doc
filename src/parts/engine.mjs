// 견본 HWPX 틀 채우기 — 견본 문서의 서식(header.xml)·제목 틀·장 제목 띠·항목 문단·표를 그대로 복제해
// 마크다운 내용을 채운다. 서식을 새로 계산하지 않으므로 견본과 같은 모양이 나온다.
// 의존: JSZip (브라우저에서는 KD.JSZip, Node에서는 jszip 패키지)

const ROMAN = ["Ⅰ", "Ⅱ", "Ⅲ", "Ⅳ", "Ⅴ", "Ⅵ", "Ⅶ", "Ⅷ", "Ⅸ", "Ⅹ", "Ⅺ", "Ⅻ"];
const HANGUL_SEQ = "가나다라마바사아자차카타파하".split("");
const SYMS = "❍○◯❑□▣■◆◇●◦∙·•‧\\-–※▸▶❚*ㅇ";
const PREFIX_RE = new RegExp(`^(\\s*)((?:\\d+|[가-하])[.)]|[${SYMS}])(\\s*)`);

const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const unesc = (s) => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&");
const stripLineseg = (x) => x.replace(/<hp:linesegarray>[\s\S]*?<\/hp:linesegarray>/g, "");

// ───────────── 문단 쪼개기 ─────────────
function splitTopParas(sec) {
  const re = /<(\/?)hp:p\b[^>]*?(\/?)>/g;
  let depth = 0, start = -1, m;
  const paras = [];
  while ((m = re.exec(sec))) {
    if (m[2]) continue;
    if (!m[1]) { if (depth === 0) start = m.index; depth++; }
    else { depth--; if (depth === 0) paras.push({ s: start, e: re.lastIndex }); }
  }
  return paras.map((p) => ({ ...p, xml: sec.slice(p.s, p.e) }));
}
const textOf = (xml) => unesc((xml.match(/<hp:t>[\s\S]*?<\/hp:t>/g) || []).map((t) => t.slice(6, -7).replace(/<hp:tab\b[^>]*\/>/g, "\t").replace(/<[^>]+>/g, "")).join(""));
const attr = (tag, name) => { const m = tag.match(new RegExp(`\\b${name}="([^"]*)"`)); return m ? m[1] : null; };

function runsOf(pxml) {
  // 최상위 문단의 run (표가 없는 문단 전제)
  const out = [];
  const re = /<hp:run\b([^>]*?)(\/>|>([\s\S]*?)<\/hp:run>)/g;
  let m;
  while ((m = re.exec(pxml))) out.push({ cp: attr(m[1], "charPrIDRef"), text: textOf(m[3] || "") });
  return out;
}

function tableInfo(pxml) {
  const t = pxml.match(/<hp:tbl\b[^>]*>/);
  if (!t) return null;
  const rows = +attr(t[0], "rowCnt"), cols = +attr(t[0], "colCnt");
  const spans = [...pxml.matchAll(/<hp:cellSpan colSpan="(\d+)" rowSpan="(\d+)"\/>/g)];
  const merged = spans.some((s) => s[1] !== "1" || s[2] !== "1");
  const nested = (pxml.match(/<hp:tbl\b/g) || []).length > 1;
  const draw = /<hp:(container|rect|pic)\b/.test(pxml);
  return { rows, cols, merged, nested, draw };
}

// ───────────── 견본 분석 ─────────────
function classify(p) {
  const t = textOf(p.xml);
  const ti = tableInfo(p.xml);
  if (ti) {
    if (ti.rows <= 2 && ti.cols >= 2 && ti.cols <= 4 && /^\s*([ⅠⅡⅢⅣⅤⅥⅦⅧⅨⅩⅪⅫ]|\d{1,2}(?=\s|\.|$))/.test(t)) return { role: "chapter", numStyle: /^\s*\d/.test(t) ? "digit" : "roman" };
    if (ti.rows <= 2 && /^\s*붙\s*임/.test(t)) return { role: "attach" };
    if (!ti.merged && !ti.nested && !ti.draw && ti.rows >= 3 && ti.cols >= 2) return { role: "table", ti };
    return { role: "object", ti };
  }
  if (/<hp:(container|rect|pic)\b/.test(p.xml)) return { role: "object" };
  if (!t.trim()) return { role: "empty" };
  const m = t.match(PREFIX_RE);
  if (m) {
    let sym = m[2];
    let kind;
    if (/^\d+\.$/.test(sym)) kind = "n1";
    else if (/^[가-하]\.$/.test(sym)) kind = "n2";
    else if (/^\d+\)$/.test(sym)) kind = "n3";
    else if (/^[가-하]\)$/.test(sym)) kind = "n4";
    else kind = "s:" + sym;
    return { role: "item", kind, lead: m[1], sym, gap: m[3] };
  }
  return { role: "text" };
}

function mode(arr, keyFn) {
  const cnt = new Map();
  for (const a of arr) { const k = keyFn(a); cnt.set(k, (cnt.get(k) || [0, a])); cnt.get(k)[0]++; }
  let best = null;
  for (const [, v] of cnt) if (!best || v[0] > best[0]) best = v;
  return best ? best[1] : null;
}

export function analyzeSection(sec, H = null) {
  const paras = splitTopParas(sec);
  paras.forEach((p) => Object.assign(p, classify(p)));
  // 표지: 처음 40문단 안에서 pageBreak="1"인 문단 앞까지
  let coverEnd = -1;
  for (let i = 1; i < Math.min(paras.length, 40); i++) {
    if (paras[i].role === "chapter") break; // 장 제목이 먼저 나오면 표지가 없는 문서
    if (/^<hp:p\b[^>]*pageBreak="1"/.test(paras[i].xml)) { coverEnd = i; break; }
  }
  const bodyStart = coverEnd > 0 ? coverEnd : 0;
  // 제목: 본문 첫 글자 있는 문단
  // 제목: 첫 장 띠 앞, 마지막 쪽 나눔 이후의 첫 글자 문단 (목차 쪽은 건너뜀)
  const firstChapter = paras.findIndex((p, i) => i >= bodyStart && p.role === "chapter");
  let from = bodyStart;
  for (let i = bodyStart; i < firstChapter; i++) if (/^<hp:p\b[^>]*pageBreak="1"/.test(paras[i].xml)) from = i;
  let titleIdx = -1;
  for (let i = from; i < (firstChapter > 0 ? firstChapter : paras.length); i++) {
    const t = textOf(paras[i].xml).trim();
    if (t && !/^목\s*차/.test(t) && (t.match(/[ⅠⅡⅢⅣⅤ]/g) || []).length < 2) { titleIdx = i; break; }
  }
  // 글자가 없는 빈 틀: 첫 장 앞의 첫 표·그림 문단을 제목 틀로 본다
  if (titleIdx < 0 || (firstChapter > 0 && titleIdx > firstChapter)) {
    for (let i = from; i < (firstChapter > 0 ? firstChapter : paras.length); i++) if (paras[i].role === "object" || paras[i].role === "table") { titleIdx = i; break; }
  }
  // 제목과 첫 장 사이: 기관명 줄, 요약 상자
  let orgIdx = -1, summaryIdx = -1;
  for (let i = titleIdx + 1; i < firstChapter; i++) {
    const p = paras[i];
    if (summaryIdx < 0 && (p.role === "object" || p.role === "table" || (p.role === "item" && p.sym === "※"))) summaryIdx = i;
    else if (orgIdx < 0 && (p.role === "text" || p.role === "item") && !tableInfo(p.xml)) orgIdx = i;
  }
  const firstAttach = paras.findIndex((p) => p.role === "attach");
  const bodyEnd = firstAttach > 0 ? firstAttach : paras.length;

  // 항목 종류별 대표 문단
  const items = {};
  for (let i = Math.max(0, firstChapter); i < paras.length; i++) {
    const p = paras[i];
    if (p.role !== "item") continue;
    const runs = runsOf(p.xml);
    // 기호가 든 run, 본문이 가장 긴 run
    let acc = "", symCp = null;
    const prefixLen = (p.lead + p.sym).length;
    let bodyCp = null, bodyLen = -1;
    for (const r of runs) {
      const before = acc.length; acc += r.text;
      if (symCp == null && acc.length >= prefixLen && r.text.trim()) symCp = r.cp;
      const bodyPart = Math.max(0, acc.length - Math.max(before, prefixLen + p.gap.length));
      if (bodyPart > bodyLen) { bodyLen = bodyPart; bodyCp = r.cp; }
    }
    // 빈 틀(기호만 있고 본문 없음): 마지막 run이 본문 자리
    if (bodyLen <= 0 && runs.length) bodyCp = runs[runs.length - 1].cp;
    const info = {
      idx: i, kind: p.kind, lead: p.lead.replace(/\t/g, "  "), sym: p.sym, gap: p.gap || " ",
      pp: attr(p.xml.match(/<hp:p\b[^>]*>/)[0], "paraPrIDRef"),
      st: attr(p.xml.match(/<hp:p\b[^>]*>/)[0], "styleIDRef"),
      symCp, bodyCp: bodyCp || symCp, inBody: i < bodyEnd,
      tabXml: (p.xml.match(/<hp:tab\b[^>]*\/>/) || [])[0] || null,
    };
    (items[p.kind] = items[p.kind] || []).push(info);
    const kl = p.kind + "@" + info.lead.length;
    (items[kl] = items[kl] || []).push({ ...info, kind: p.kind });
  }
  const reps = {};
  for (const k in items) {
    const body = items[k].filter((x) => x.inBody);
    const pool = body.length ? body : items[k];
    reps[k] = { ...mode(pool, (x) => [x.lead.length, x.pp, x.symCp, x.bodyCp].join("|")), count: items[k].length, key: k };
  }
  // 수준 사슬: 견본 안에서 가장 깊게 이어진 항목 줄기(가. → 1) → - → · 처럼)를 찾는다
  const SKIP = new Set(["s:※", "s:▸", "s:▶", "s:❚", "s:*"]);
  const paths = { number: [], symbol: [] };
  let stack = [];
  for (let i = Math.max(0, firstChapter); i < bodyEnd; i++) {
    const p = paras[i];
    if (p.role === "chapter" || p.role === "attach") { stack = []; continue; }
    if (p.role !== "item" || SKIP.has(p.kind)) continue;
    const lead = p.lead.replace(/\t/g, "  ").length;
    const ind = lead * 1000 + (H ? H.left(attr(p.xml.match(/<hp:p\b[^>]*>/)[0], "paraPrIDRef")) : 0);
    while (stack.length && stack[stack.length - 1].ind >= ind) stack.pop();
    stack.push({ ind, key: p.kind + "@" + lead, kind: p.kind });
    const fam = /^n/.test(stack[0].kind) ? "number" : "symbol";
    // 같은 기호가 두 번 나오면(예: - 아래 -) 줄기로 보지 않는다
    const keys = stack.map((s) => s.kind);
    if (new Set(keys).size === keys.length && stack.length > paths[fam].length) paths[fam] = stack.map((s) => s.key);
  }
  const pick = (role, from = firstChapter) => paras.findIndex((p, i) => i >= from && p.role === role);
  const tables = paras.map((p, i) => [p, i]).filter(([p]) => p.role === "table");
  const tbl = tables.find(([p, i]) => i < bodyEnd && p.ti.cols >= 3) || tables.find(([p]) => p.ti.cols >= 3) || tables[0];
  const empties = paras.filter((p, i) => p.role === "empty" && i > firstChapter && i < bodyEnd);
  const spacer = mode(empties, (p) => attr(p.xml, "paraPrIDRef") + "|" + (p.xml.match(/charPrIDRef="(\d+)"/) || [])[1]);
  return {
    paras, coverEnd, titleIdx, orgIdx, summaryIdx, firstChapter, firstAttach,
    chapterIdx: pick("chapter"), attachIdx: firstAttach, tableIdx: tbl ? tbl[1] : -1,
    reps, paths, spacerXml: spacer ? stripLineseg(spacer.xml) : null,
  };
}

// ───────────── header.xml 조작 (굵게·깊은 수준 들여쓰기) ─────────────
class Header {
  constructor(xml) { this.xml = xml; this.boldMap = new Map(); this.ppMap = new Map(); }
  _get(tag, id) { const m = this.xml.match(new RegExp(`<hh:${tag} id="${id}"[\\s\\S]*?</hh:${tag}>`)); return m ? m[0] : null; }
  _add(tag, listTag, body) {
    const cntRe = new RegExp(`<hh:${listTag} itemCnt="(\\d+)"`);
    const n = +this.xml.match(cntRe)[1];
    // 새 번호 = 기존 최대 번호 + 1 (borderFill은 1부터, 글자·문단모양은 0부터 시작하므로 개수를 번호로 쓰면 겹친다)
    const list = (this.xml.match(new RegExp(`<hh:${listTag}\\b[\\s\\S]*?</hh:${listTag}>`)) || [""])[0];
    const ids = [...list.matchAll(new RegExp(`<hh:${tag} id="(\\d+)"`, "g"))].map((m) => +m[1]);
    const id = ids.length ? Math.max(...ids) + 1 : n;
    const nx = body.replace(/^(<hh:\w+ id=")\d+"/, `$1${id}"`);
    this.xml = this.xml.replace(cntRe, `<hh:${listTag} itemCnt="${n + 1}"`).replace(`</hh:${listTag}>`, nx + `</hh:${listTag}>`);
    return String(id);
  }
  // 셀 테두리의 위 선을 아래 선과 같게 바꾼 테두리 (머리행 밑 이중선이 가운데 행마다 반복되지 않게)
  topFromBottom(id) {
    const key = "TB" + id;
    if (this.ppMap.has(key)) return this.ppMap.get(key);
    const b = this._get("borderFill", id);
    let nid = id;
    if (b) {
      const bot = b.match(/<hh:bottomBorder ([^>]*)\/>/), top = b.match(/<hh:topBorder ([^>]*)\/>/);
      if (bot && top && bot[1] !== top[1]) nid = this._add("borderFill", "borderFills", b.replace(top[0], `<hh:topBorder ${bot[1]}/>`));
    }
    this.ppMap.set(key, nid); return nid;
  }
  // 테두리 섞기: id의 정의에서 아래 선을 bottomFrom 것으로, 채우기를 fillFrom 것으로(null이면 채우기 없앰) 바꾼 새 테두리
  bfMix(id, { bottomFrom, fillFrom } = {}) {
    const key = `MX${id}|${bottomFrom || ""}|${fillFrom === undefined ? "-" : fillFrom}`;
    if (this.ppMap.has(key)) return this.ppMap.get(key);
    const b = this._get("borderFill", id);
    let nid = id;
    if (b) {
      let q = b;
      const bf = bottomFrom && this._get("borderFill", bottomFrom);
      const bb = bf && bf.match(/<hh:bottomBorder [^>]*\/>/);
      if (bb) q = q.replace(/<hh:bottomBorder [^>]*\/>/, bb[0]);
      if (fillFrom !== undefined) {
        const ff = fillFrom && this._get("borderFill", fillFrom);
        const brush = ff && ff.match(/<hc:fillBrush>[\s\S]*?<\/hc:fillBrush>/);
        q = q.replace(/<hc:fillBrush>[\s\S]*?<\/hc:fillBrush>/, "");
        if (brush) q = q.replace("</hh:borderFill>", brush[0] + "</hh:borderFill>");
      }
      if (q !== b) nid = this._add("borderFill", "borderFills", q);
    }
    this.ppMap.set(key, nid); return nid;
  }
  // 네 변을 따로 정한 테두리: sides = { left, right, top, bottom } 각각 선이 있는 테두리 id(그 변 모양을 빌림) 또는 null(선 없음)
  bfSides(blankId, sides, fillFrom = null) {
    const key = `SD${blankId}|${["left", "right", "top", "bottom"].map((s) => sides[s] || "").join(",")}|${fillFrom || ""}`;
    if (this.ppMap.has(key)) return this.ppMap.get(key);
    let q = this._get("borderFill", blankId);
    if (!q) return blankId;
    for (const s of ["left", "right", "top", "bottom"]) {
      const re = new RegExp(`<hh:${s}Border [^>]*/>`);
      const src = sides[s] && this._get("borderFill", sides[s]);
      const m = src && (src.match(new RegExp(`<hh:${s}Border type="(?!NONE)[^>]*/>`)) || src.match(/<hh:(?:left|right|top|bottom)Border type="(?!NONE)([^>]*)\/>/));
      const el = m ? (m[0].startsWith(`<hh:${s}Border`) ? m[0] : `<hh:${s}Border type="${m[1]}/>`) : `<hh:${s}Border type="NONE" width="0.12 mm" color="#000000"/>`;
      q = q.replace(re, el);
    }
    const ff = fillFrom && this._get("borderFill", fillFrom);
    const brush = ff && ff.match(/<hc:fillBrush>[\s\S]*?<\/hc:fillBrush>/);
    q = q.replace(/<hc:fillBrush>[\s\S]*?<\/hc:fillBrush>/, "");
    if (brush) q = q.replace("</hh:borderFill>", brush[0] + "</hh:borderFill>");
    const id = this._add("borderFill", "borderFills", q);
    this.ppMap.set(key, id); return id;
  }
  // 자간·장평을 줄인 글자 모양(좁은 칸에 글이 넘칠 때). ds: 자간 더할 값(음수), dr: 장평 뺄 값
  squeeze(cp, ds, dr) {
    const key = `SQ${cp}|${ds}|${dr}`;
    if (this.ppMap.has(key)) return this.ppMap.get(key);
    const c = this._get("charPr", cp);
    let id = cp;
    if (c) {
      const q = c.replace(/<hh:spacing ([^>]*)\/>/, (_, a) => `<hh:spacing ${a.replace(/="(-?\d+)"/g, (__, v) => `="${Math.max(-50, +v + ds)}"`)}/>`)
        .replace(/<hh:ratio ([^>]*)\/>/, (_, a) => `<hh:ratio ${a.replace(/="(\d+)"/g, (__, v) => `="${Math.max(50, +v - dr)}"`)}/>`);
      id = this._add("charPr", "charProperties", q);
    }
    this.ppMap.set(key, id); return id;
  }
  // 글자 모양의 한글 장평·자간
  metrics(cp) {
    const c = this._get("charPr", cp) || "";
    return { h: this.height(cp), r: +((c.match(/<hh:ratio hangul="(\d+)"/) || [, 100])[1]), sp: +((c.match(/<hh:spacing hangul="(-?\d+)"/) || [, 0])[1]) };
  }
  // 글자 색만 바꾼 글자 모양(짙은 칸의 흰 글자)
  textColor(cp, color) {
    const key = `TC${cp}|${color}`;
    if (this.ppMap.has(key)) return this.ppMap.get(key);
    const c = this._get("charPr", cp);
    const id = c ? this._add("charPr", "charProperties", c.replace(/textColor="[^"]*"/, `textColor="${color}"`)) : cp;
    this.ppMap.set(key, id); return id;
  }
  // 채우기 색만 바꾼 테두리(피라미드 단 색)
  bfColor(id, color) {
    const key = `CL${id}|${color}`;
    if (this.ppMap.has(key)) return this.ppMap.get(key);
    const b = this._get("borderFill", id);
    const nid = b && /faceColor="/.test(b) ? this._add("borderFill", "borderFills", b.replace(/faceColor="[^"]*"/, `faceColor="${color}"`)) : id;
    this.ppMap.set(key, nid); return nid;
  }
  // 글꼴·크기를 기준 글자 모양에 맞추고 장평 100·자간 0으로 (굵기·색은 그대로)
  houseChar(cp, ref, height) {
    return this._edit("charPr", "charProperties", cp, `HC${ref}|${height}`, (c) => {
      const font = (this._get("charPr", ref) || "").match(/<hh:fontRef [^>]*\/>/);
      return c.replace(/height="\d+"/, `height="${height}"`).replace(/<hh:fontRef [^>]*\/>/, font ? font[0] : "$&")
        .replace(/<hh:ratio [^>]*\/>/, (m) => m.replace(/="\d+"/g, '="100"')).replace(/<hh:spacing [^>]*\/>/, (m) => m.replace(/="-?\d+"/g, '="0"'));
    });
  }
  houseLine(pp, v) { return this._edit("paraPr", "paraProperties", pp, "HL" + v, (p) => p.replace(/<hh:lineSpacing [^>]*\/>/g, (m) => m.replace(/type="\w+"/, 'type="PERCENT"').replace(/value="\d+"/, `value="${v}"`))); }
  align(pp, v) { return this._edit("paraPr", "paraProperties", pp, "AL" + v, (p) => p.replace(/<hh:align horizontal="\w+"/, `<hh:align horizontal="${v}"`)); }
  // 정의 하나를 fn으로 고친 새 번호(바뀐 게 없으면 그대로)
  _edit(tag, list, id, key, fn) {
    key = `ED${tag}${id}|${key}`;
    if (this.ppMap.has(key)) return this.ppMap.get(key);
    const b = this._get(tag, id), q = b && fn(b);
    const nid = b && q !== b ? this._add(tag, list, q) : id;
    this.ppMap.set(key, nid); return nid;
  }
  bfEdit(id, key, fn) { return this._edit("borderFill", "borderFills", id, key, fn); }
  filled(id) { const b = this._get("borderFill", id); const m = b && b.match(/faceColor="([^"]+)"/); return !!m && m[1] !== "none" && m[1] !== "#FFFFFF"; }
  height(cp) { const c = this._get("charPr", cp); return c ? +attr(c, "height") : 1000; }
  isBold(cp) { const c = this._get("charPr", cp); return !!c && c.includes("<hh:bold/>"); }
  bold(cp) {
    if (this.boldMap.has(cp)) return this.boldMap.get(cp);
    const c = this._get("charPr", cp);
    if (!c || c.includes("<hh:bold/>")) { this.boldMap.set(cp, cp); return cp; }
    const id = this._add("charPr", "charProperties", c.replace("<hh:underline", "<hh:bold/><hh:underline"));
    this.boldMap.set(cp, id); return id;
  }
  // 다른 HWPX(부품)의 문단 XML을 이 문서로 들여온다: 참조하는 글자모양·문단모양·테두리·탭·글꼴을 복사하고 번호를 바꾼다
  importFrom(bh, xml) {
    const LANG = { hangul: "HANGUL", latin: "LATIN", hanja: "HANJA", japanese: "JAPANESE", other: "OTHER", symbol: "SYMBOL", user: "USER" };
    const getB = (tag, id) => { const m = bh.match(new RegExp(`<hh:${tag} id="${id}"(?:[^>]*?/>|[\\s\\S]*?</hh:${tag}>)`)); return m ? m[0] : null; };
    const memo = { bf: {}, cp: {}, pp: {}, tab: {}, font: {} };
    const font = (lang, id) => {
      const key = lang + id;
      if (key in memo.font) return memo.font[key];
      const sec = (bh.match(new RegExp(`<hh:fontface lang="${lang}"[\\s\\S]*?</hh:fontface>`)) || [""])[0];
      const fm = sec.match(new RegExp(`<hh:font id="${id}"(?:[^>]*?/>|[\\s\\S]*?</hh:font>)`));
      if (!fm) return (memo.font[key] = "0");
      const face = attr(fm[0], "face");
      const msecRe = new RegExp(`<hh:fontface lang="${lang}" fontCnt="(\\d+)">([\\s\\S]*?)</hh:fontface>`);
      const ms = this.xml.match(msecRe);
      if (!ms) return (memo.font[key] = "0");
      const ex = ms[2].match(new RegExp(`<hh:font id="(\\d+)" face="${face.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}"`));
      if (ex) return (memo.font[key] = ex[1]);
      const n = +ms[1];
      const nf = fm[0].replace(/^<hh:font id="\d+"/, `<hh:font id="${n}"`);
      this.xml = this.xml.replace(msecRe, `<hh:fontface lang="${lang}" fontCnt="${n + 1}">${ms[2]}${nf}</hh:fontface>`);
      return (memo.font[key] = String(n));
    };
    const add = (tag, listTag, body) => {
      // 같은 정의가 이미 있으면 그 번호를 쓴다
      const norm = body.replace(/^(<hh:\w+) id="\d+"/, "$1");
      const re = new RegExp(`<hh:${tag} id="(\\d+)"(?:[^>]*?/>|[\\s\\S]*?</hh:${tag}>)`, "g");
      let m;
      const list = (this.xml.match(new RegExp(`<hh:${listTag}[\\s\\S]*?</hh:${listTag}>`)) || [""])[0];
      while ((m = re.exec(list))) if (m[0].replace(/^(<hh:\w+) id="\d+"/, "$1") === norm) return m[1];
      return this._add(tag, listTag, body);
    };
    const bf = (id) => memo.bf[id] || (memo.bf[id] = (getB("borderFill", id) ? add("borderFill", "borderFills", getB("borderFill", id)) : "1"));
    const tab = (id) => memo.tab[id] || (memo.tab[id] = (getB("tabPr", id) ? add("tabPr", "tabProperties", getB("tabPr", id)) : "0"));
    const cp = (id) => {
      if (memo.cp[id]) return memo.cp[id];
      let c = getB("charPr", id);
      if (!c) return (memo.cp[id] = "0");
      c = c.replace(/<hh:fontRef ([^>]*)\/>/, (_, a) => "<hh:fontRef " + a.replace(/(\w+)="(\d+)"/g, (__, k, v) => `${k}="${LANG[k] ? font(LANG[k], v) : v}"`) + "/>");
      c = c.replace(/borderFillIDRef="(\d+)"/, (_, v) => `borderFillIDRef="${bf(v)}"`);
      return (memo.cp[id] = add("charPr", "charProperties", c));
    };
    const pp = (id) => {
      if (memo.pp[id]) return memo.pp[id];
      let p = getB("paraPr", id);
      if (!p) return (memo.pp[id] = "0");
      p = p.replace(/tabPrIDRef="(\d+)"/, (_, v) => `tabPrIDRef="${tab(v)}"`)
        .replace(/(<hh:border borderFillIDRef=")(\d+)/, (_, a, v) => a + bf(v))
        .replace(/<hh:heading type="(?!NONE)\w+" idRef="\d+" level="\d+"\/>/, '<hh:heading type="NONE" idRef="0" level="0"/>');
      return (memo.pp[id] = add("paraPr", "paraProperties", p));
    };
    return xml.replace(/\b(charPrIDRef|paraPrIDRef|borderFillIDRef|styleIDRef)="(\d+)"/g, (_, k, v) =>
      `${k}="${k === "charPrIDRef" ? cp(v) : k === "paraPrIDRef" ? pp(v) : k === "borderFillIDRef" ? bf(v) : "0"}"`);
  }
  // 내어쓰기를 정한 값으로 (줄이 넘어가면 글머리 뒤 글자에 맞추도록)
  withIntent(pp, v) {
    const key = pp + "|I" + v;
    if (this.ppMap.has(key)) return this.ppMap.get(key);
    const p = this._get("paraPr", pp);
    if (!p) return pp;
    let q;
    if (/<hp:case/.test(p)) {
      q = p.replace(/(<hp:case[\s\S]*?<hc:intent value=")(-?\d+)/, (_, a) => a + v);
      q = q.replace(/(<hp:default>[\s\S]*?<hc:intent value=")(-?\d+)/, (_, a) => a + v * 2);
    } else q = p.replace(/(<hc:intent value=")(-?\d+)/, (_, a) => a + v);
    const id = this._add("paraPr", "paraProperties", q);
    this.ppMap.set(key, id); return id;
  }
  // '다음 문단과 함께'를 켠 문단 모양 (제목만 쪽 끝에 남지 않게)
  keepNext(pp) {
    const key = pp + "|KN";
    if (this.ppMap.has(key)) return this.ppMap.get(key);
    const p = this._get("paraPr", pp);
    const id = p && /keepWithNext="0"/.test(p) ? this._add("paraPr", "paraProperties", p.replace('keepWithNext="0"', 'keepWithNext="1"')) : pp;
    this.ppMap.set(key, id); return id;
  }
  intent(pp) {
    const p = this._get("paraPr", pp);
    const m = p && (p.match(/<hp:case[\s\S]*?<hc:intent value="(-?\d+)"/) || p.match(/<hc:intent value="(-?\d+)"/));
    return m ? +m[1] : 0;
  }
  left(pp) {
    const p = this._get("paraPr", pp);
    if (!p) return 0;
    const m = p.match(/<hp:case[\s\S]*?<hc:left value="(-?\d+)"/) || p.match(/<hc:left value="(-?\d+)"/);
    return m ? +m[1] : 0;
  }
  shifted(pp, dl) {
    const key = pp + "|L" + dl;
    if (this.ppMap.has(key)) return this.ppMap.get(key);
    const p = this._get("paraPr", pp);
    if (!p) return pp;
    let q;
    if (/<hp:case/.test(p)) {
      const cv = this.left(pp);
      const dm = p.match(/<hp:default>[\s\S]*?<hc:left value="(-?\d+)"/);
      const ratio = dm && cv ? +dm[1] / cv : 2;
      q = p.replace(/(<hp:case[\s\S]*?<hc:left value=")(-?\d+)/, (_, a, v) => a + (+v + dl));
      q = q.replace(/(<hp:default>[\s\S]*?<hc:left value=")(-?\d+)/, (_, a, v) => a + Math.round(+v + dl * ratio));
    } else q = p.replace(/(<hc:left value=")(-?\d+)/, (_, a, v) => a + (+v + dl));
    const id = this._add("paraPr", "paraProperties", q);
    this.ppMap.set(key, id); return id;
  }
  scaled(cp, f) {
    const c = this._get("charPr", cp);
    if (!c) return cp;
    const h = +attr(c, "height");
    return this._add("charPr", "charProperties", c.replace(/height="\d+"/, `height="${Math.round(h * f)}"`));
  }
  // 내어쓰기(intent)를 extra 만큼 더 깊게 — 앞 공백을 늘린 깊은 수준용
  deeper(pp, extra) {
    const key = pp + "|" + extra;
    if (this.ppMap.has(key)) return this.ppMap.get(key);
    const p = this._get("paraPr", pp);
    if (!p) return pp;
    const caseM = p.match(/<hp:case[\s\S]*?<hc:intent value="(-?\d+)"/);
    const defM = p.match(/<hp:default>[\s\S]*?<hc:intent value="(-?\d+)"/);
    const cv = caseM ? +caseM[1] : 0, dv = defM ? +defM[1] : 0;
    const ratio = cv ? dv / cv : 2;
    let q = p.replace(/(<hp:case[\s\S]*?<hc:intent value=")(-?\d+)/, (_, a) => a + (cv - extra));
    q = q.replace(/(<hp:default>[\s\S]*?<hc:intent value=")(-?\d+)/, (_, a) => a + Math.round(dv - extra * ratio));
    const id = this._add("paraPr", "paraProperties", q);
    this.ppMap.set(key, id); return id;
  }
}

// ───────────── 마크다운 → 블록 ─────────────
// 지원: # 제목, > 요약, ## 장, ### 절 제목(1. 2. 번호 띠), #### 1수준, - / 들여쓴 - (2칸당 1수준),
//       □○-· 기호로 시작하는 줄(□=0, ○=1, -=2, ·=3, 들여쓰기 무시), ※ 주석, | 표 |, ## 붙임 N. 제목, **굵게**
export function parseMd(md) {
  const lines = md.replace(/\r/g, "").split("\n");
  const blocks = [];
  let i = 0;
  const symDepth = { "□": 0, "▣": 0, "❑": 0, "■": 0, "○": 1, "❍": 1, "◯": 1, "-": 2, "·": 3, "∙": 3, "◦": 3, "•": 3 };
  while (i < lines.length) {
    const raw = lines[i];
    const line = raw.trimEnd();
    if (!line.trim()) { i++; continue; }
    let m;
    // :::참고 [제목] … :::  /  :::절차 … ::: (한 줄에 '단계 이름 | 내용 | 내용', 2~6단계)
    // :::비교 [현행 | 개선] … ::: (현행 줄 --- 개선 줄)  /  :::일정 [3~2월] … ::: ('과제 | 3~6월')
    // :::비전체계도 … ::: ('비전 | 글', '과제 | 이름 : 세부, 세부 | 이름 : 세부')  /  :::추진과제 … ::: ('과제명 | 세부 | 세부')
    // :::개요 … ::: ('목적 | 내용')  /  :::절차 시기 … ::: (마지막 칸이 맨 아랫줄)
    // :::예산 … ::: ('구분 | 산출 근거 | 금액')
    if ((m = line.match(/^\s*:::\s*(참고|활동\s*사진|사진\s*대지|사진|비전\s*체계도?|비전\s*목표|추진\s*과제|과제\s*총괄표?|사업\s*개요|개요|절차|현행\s*[·ㆍ・]?\s*개선\s*비교|현행\s*[·ㆍ・]?\s*개선|비교|추진\s*일정표?|일정표?|예산표?|단계별\s*운영|단계별|운영|체계도|추진\s*체계|시간\s*계획|시간표|일과|세부\s*일정|결론\s*도출|피라미드)\s*(.*)$/))) {
      const k0 = m[1].replace(/\s/g, "");
      const kind = /사진/.test(k0) ? "사진" : /비전/.test(k0) ? "비전" : /과제/.test(k0) ? "과제" : /개요/.test(k0) ? "개요" : /결론/.test(k0) ? "결론" : /피라미드/.test(k0) ? "피라미드" : /시간|일과|세부일정/.test(k0) ? "시간계획" : /비교|개선/.test(k0) ? "비교" : /일정/.test(k0) ? "일정" : /예산/.test(k0) ? "예산" : /단계별|운영/.test(k0) ? "운영" : /체계/.test(k0) ? "체계도" : k0;
      const label = m[2].trim();
      const body = [];
      i++;
      while (i < lines.length && !/^\s*:::\s*$/.test(lines[i])) { if (lines[i].trim()) body.push(lines[i].trim()); i++; }
      i++;
      blocks.push({ t: "box", kind, label, lines: body });
      continue;
    }
    if (/^\s*\|/.test(line)) {
      const rows = [];
      while (i < lines.length && /^\s*\|/.test(lines[i])) {
        const cells = lines[i].trim().replace(/^\||\|$/g, "").split("|").map((c) => c.trim());
        if (!cells.every((c) => /^:?-{2,}:?$/.test(c))) rows.push(cells);
        i++;
      }
      blocks.push({ t: "table", rows });
      continue;
    }
    if ((m = line.match(/^#{1,2}\s*붙\s*임\s*(\d*)\s*[.:]?\s*(.*)$/))) blocks.push({ t: "attach", no: m[1], text: m[2] });
    else if ((m = line.match(/^#\s+(.*)$/))) blocks.push({ t: "title", text: m[1] });
    else if ((m = line.match(/^##\s+(.*)$/))) blocks.push({ t: "chapter", text: m[1] });
    else if ((m = line.match(/^###\s+(.*)$/))) blocks.push({ t: "sub", text: m[1] });
    else if ((m = line.match(/^#{4,}\s+(.*)$/))) blocks.push({ t: "item", depth: 0, text: m[1], top: true });
    else if ((m = line.match(/^>\s?(.*)$/))) blocks.push({ t: "summary", text: m[1] });
    else if ((m = line.match(/^\s*※\s*(.*)$/))) blocks.push({ t: "note", text: m[1] });
    else if ((m = line.match(/^(\s*)[-*+]\s+(.*)$/))) blocks.push({ t: "item", depth: 1 + Math.floor(m[1].replace(/\t/g, "  ").length / 2), text: m[2] });
    else if ((m = line.match(/^\s*([□▣❑■○❍◯·∙◦•])\s*(.*)$/))) blocks.push({ t: "item", depth: symDepth[m[1]], text: m[2], sym: true });
    else if ((m = line.match(/^(\s*)\d+[.)]\s+(.*)$/))) blocks.push({ t: "item", depth: 1 + Math.floor(m[1].length / 2), text: m[2] });
    else blocks.push({ t: "text", text: line.trim() });
    i++;
  }
  // □○-· 기호 문서는 0부터, #### / - 문서는 #### 가 0 — '-'만 있고 ####가 없으면 1을 0으로 당김
  const items = blocks.filter((b) => b.t === "item");
  if (items.length && !items.some((b) => b.depth === 0)) for (const b of items) b.depth--;
  return blocks;
}

/** 사진 상자 → { cols, tall, slots: [{ title, sub, path }] }. 머리의 '3칸'·'4장'·'세로'를 읽고, 장수보다 줄이 모자라면 빈 칸으로 채운다 */
export function photoSlots(b) {
  const num = (re, d, lo, hi) => { const m = (b.label || "").match(re); return m ? Math.min(hi, Math.max(lo, +m[1])) : d; };
  const slots = b.lines.map((l) => {
    const m = l.match(/(?:^|\s)@\s*(\S.*?)\s*$/), [title = "", ...rest] = (m ? l.slice(0, m.index) : l).replace(/\*\*/g, "").split("|").map((t) => t.trim()).filter(Boolean);
    return { title, sub: rest.join(", "), path: m ? m[1] : null };
  });
  const n = num(/(\d+)\s*장/, 0, 1, 40);
  while (slots.length < Math.max(1, n)) slots.push({ title: "", sub: "", path: null });
  return { cols: Math.min(num(/(\d+)\s*칸/, 2, 1, 3), slots.length), tall: /세로/.test(b.label || ""), slots };
}

// 인라인 **굵게** → [{text,bold}]
function inl(s) {
  const out = []; const re = /\*\*(.+?)\*\*/g; let last = 0, m;
  while ((m = re.exec(s))) { if (m.index > last) out.push({ text: s.slice(last, m.index) }); out.push({ text: m[1], bold: true }); last = re.lastIndex; }
  if (last < s.length) out.push({ text: s.slice(last) });
  return out.length ? out : [{ text: "" }];
}

// ───────────── 문단 안 글자 바꾸기 ─────────────
// 가장 안쪽 문단(셀·글상자 속 문단)들을 돌며 fn(text, i) 이 문자열을 돌려주면 그 글자로 바꾼다
function replaceInner(xml, fn) {
  let i = 0;
  return xml.replace(/<hp:p\b[^>]*>(?:(?!<hp:p\b)[\s\S])*?<\/hp:p>/g, (p) => {
    const nt = fn(textOf(p), i++, p);
    if (nt == null) return p;
    return setParaText(p, nt);
  });
}
function setParaText(p, nt) {
  let done = false;
  let q = p.replace(/<hp:t>[\s\S]*?<\/hp:t>|<hp:t\/>/g, (t) => { if (done) return t === "<hp:t/>" ? t : "<hp:t></hp:t>"; done = true; return `<hp:t>${esc(nt)}</hp:t>`; });
  if (!done) q = q.replace(/<hp:run charPrIDRef="(\d+)"\/>/, (_, c) => { done = true; return `<hp:run charPrIDRef="${c}"><hp:t>${esc(nt)}</hp:t></hp:run>`; });
  return q;
}

// 부품 파일 첫 문단에 든 구역 설정·단 설정·쪽 번호 조판부호는 빼야 쪽이 나뉘지 않는다
const stripSecCtrl = (x) => x.replace(/<hp:secPr\b[\s\S]*?<\/hp:secPr>/g, "")
  .replace(/<hp:ctrl>(?:(?!<\/hp:ctrl>)[\s\S])*?<\/hp:ctrl>/g, (c) => (/<hp:(colPr|pageNum|newNum|pageHiding)\b/.test(c) ? "" : c))
  .replace(/^(<hp:p\b[^>]*?)pageBreak="1"/, '$1pageBreak="0"');

// ───────────── 표 상자 칸 다루기 ─────────────
// 문단 안 표의 칸들 (상자류는 중첩 표가 없다는 전제)
function boxCells(x) {
  const out = [];
  const re = /<hp:tc\b[\s\S]*?<\/hp:tc>/g;
  let m;
  while ((m = re.exec(x))) {
    const c = m[0];
    const sz = c.match(/<hp:cellSz width="(\d+)" height="(\d+)"/) || [0, 0, 0];
    const ad = c.match(/<hp:cellAddr colAddr="(\d+)" rowAddr="(\d+)"/) || [0, 0, 0];
    out.push({ s: m.index, e: re.lastIndex, xml: c, w: +sz[1], h: +sz[2], area: sz[1] * sz[2], text: textOf(c), col: +ad[1], row: +ad[2] });
  }
  return out;
}
function editCells(x, fn) {
  const cs = boxCells(x);
  let o = "", last = 0;
  for (const c of cs) { const n = fn(c, cs); o += x.slice(last, c.s) + (n == null ? c.xml : n); last = c.e; }
  return o + x.slice(last);
}
// 칸 안 첫 문단을 본떠 줄마다 문단을 만든다
function setCellLines(c, lines) {
  const sub = c.match(/(<hp:subList\b[^>]*>)([\s\S]*?)(<\/hp:subList>)/);
  if (!sub) return c;
  const proto = (sub[2].match(/<hp:p\b[\s\S]*?<\/hp:p>/) || [""])[0];
  return c.replace(sub[0], sub[1] + lines.map((l) => setParaText(proto, l)).join("") + sub[3]);
}

// ───────────── 생성 ─────────────
// 휴먼명조의 반각 글자(공백~물결표) 폭, 1000이 전각. 줄이 어디서 나뉘는지 한글 없이 셈하는 데 쓴다(한글과 204줄 가운데 198줄이 같았음)
const HM_ASCII = [500,203,500,656,504,750,770,289,312,312,500,500,270,500,270,312,500,500,500,500,500,500,500,500,500,500,270,270,500,500,500,430,777,660,602,641,680,625,582,703,680,258,395,645,578,781,691,715,574,688,652,496,625,676,664,934,711,672,598,320,312,320,363,500,324,508,543,484,508,523,391,516,555,250,266,523,250,797,551,512,539,539,402,410,340,539,539,723,488,512,453,293,203,293,500];
export const glyph = (ch) => { const c = ch.charCodeAt(0); return c >= 32 && c < 127 ? HM_ASCII[c - 32] / 1000 : 1; };
const OPENERS = "([{<‘“「『〈《【", CLOSERS = ")]}>.,!?:;%’”」』〉》】·";
// 줄 나누기: chars = [{ ch, w }], first·rest = 첫 줄과 다음 줄들의 폭 → { starts(줄마다 첫 글자 자리), left(마지막 줄에 남는 폭) }
// 영문·숫자 낱말은 통째로, 한글은 글자마다 나눈다(byWord면 낱말마다). 닫는 부호는 줄 첫머리에, 여는 괄호는 줄 끝에 오지 않는다. 줄 끝 공백은 폭에 넣지 않는다
export function breakLines(chars, first, rest, byWord = false) {
  const units = [];
  for (let i = 0; i < chars.length;) {
    let j = i + 1;
    const sp = (k) => chars[k].ch === " ", asc = (k) => chars[k].ch.charCodeAt(0) < 128 && !sp(k);
    if (!sp(i)) {
      if (byWord) while (j < chars.length && !sp(j)) j++;
      else {
        for (;;) {
          if (j >= chars.length || sp(j)) break;
          if (OPENERS.includes(chars[j - 1].ch) || CLOSERS.includes(chars[j].ch) || (asc(j - 1) && asc(j))) j++; else break;
        }
      }
    }
    units.push([i, j, chars.slice(i, j).reduce((a, c) => a + c.w, 0), sp(i)]);
    i = j;
  }
  const starts = [0]; let x = 0, room = first;
  for (const [i, , w, space] of units) {
    if (!space && x + w > room && i > starts.at(-1)) { starts.push(i); x = 0; room = rest; }
    x += w;
  }
  return { starts, left: room - x };
}

export function buildSection(sec, header, blocks, opts = {}) {
  const A = analyzeSection(sec, header);
  const H = header;
  const P = A.paras;
  const out = [];
  let idSeq = 1900000000 + Math.floor(Math.random() * 1000000);
  const freshIds = (x) => x.replace(/(<hp:(?:tbl|pic|rect|container|ellipse|line)\b[^>]*?\bid=")\d+"/g, (_, a) => a + idSeq++ + '"')
    .replace(/(\binstid=")\d+"/g, (_, a) => a + idSeq++ + '"');
  const clone = (i) => freshIds(stripLineseg(P[i].xml));
  const setBreak = (x, on) => (/^<hp:p\b[^>]*?pageBreak="/.test(x)
    ? x.replace(/^(<hp:p\b[^>]*?)pageBreak="\d"/, `$1pageBreak="${on ? 1 : 0}"`)
    : x.replace(/^<hp:p\b/, `<hp:p pageBreak="${on ? 1 : 0}"`));
  const warnings = [];

  // 항목 수준 사슬
  const R = A.reps;
  const PA = A.paths;
  // 번호형(1. 가.)으로 시작하는 줄기와 기호형(❍ □)으로 시작하는 줄기 중 고른다. 기본은 더 깊은 쪽
  const scheme = opts.scheme || (PA.number.length >= PA.symbol.length ? "number" : "symbol");
  const path = PA[scheme].length ? PA[scheme] : PA[scheme === "number" ? "symbol" : "number"];
  let chain = path.map((k) => R[k]).filter(Boolean);
  if (!chain.length) throw new Error("견본에서 항목 문단(기호로 시작하는 줄)을 찾지 못했습니다.");
  // 한 장 보고서: 번호 대신 (□) ○ - · 기호. 글꼴·크기는 본문 항목 그대로
  if (opts.onePage) {
    const base = chain[1] || chain[0], top = blocks.some((b) => b.t === "item" && b.top);
    const sy = ["○", "-", "·"].map((sym, k) => ({ ...base, lead: "  ".repeat(k) + (top ? " " : ""), sym, kind: "s", gap: " " }));
    chain = top ? [{ ...chain[0], lead: "", sym: "□", kind: "s", gap: " " }, ...sy] : sy;
  }
  const extraSyms = ["·", "◦", "∙", "-"];
  const NUMFMT = { n1: (n) => n + ".", n2: (n) => HANGUL_SEQ[(n - 1) % 14] + ".", n3: (n) => n + ")", n4: (n) => HANGUL_SEQ[(n - 1) % 14] + ")",
    n5: (n) => "(" + n + ")", n6: (n) => "(" + HANGUL_SEQ[(n - 1) % 14] + ")", n7: (n) => String.fromCharCode(0x2460 + Math.min(n, 20) - 1) };
  // 앞머리(공백+기호) 폭 — 반각 글자는 글자 높이의 절반, 전각은 글자 높이
  const wOf = (s, cp) => [...s].reduce((a, ch) => a + (ch.charCodeAt(0) < 128 ? 0.5 : 1), 0) * H.height(cp);
  const levelOf = (d) => {
    if (d < chain.length) return chain[d];
    // 견본에 없는 깊은 수준 — 마지막 수준을 본떠 앞 공백 2칸씩 더하고, 내어쓰기를 늘어난 앞머리 폭만큼 보정
    const base = chain[chain.length - 1];
    const k = d - chain.length + 1;
    const lead = base.lead + "  ".repeat(k);
    let sym, kind;
    if (/^n\d$/.test(base.kind)) { kind = "n" + Math.min(7, +base.kind.slice(1) + k); sym = NUMFMT[kind](1); }
    else { const used = new Set(chain.map((c) => c.sym)); sym = extraSyms.filter((s) => !used.has(s))[k - 1] || "·"; kind = base.kind + "+" + k; }
    // 견본이 문단 왼쪽 여백으로 들였으면 같은 간격으로 여백을 더 준다
    const prev = chain[chain.length - 2];
    const step = prev ? H.left(base.pp) - H.left(prev.pp) : 0;
    if (step > 0 && base.lead === prev.lead) return { ...base, sym, kind, pp: H.shifted(base.pp, step * k), synth: true };
    const extra = wOf(lead + sym + base.gap, base.symCp) - wOf(base.lead + base.sym + base.gap, base.symCp);
    return { ...base, lead, sym, kind, pp: H.deeper(base.pp, Math.round(extra)), synth: true };
  };
  const counters = [];
  const numSym = (lv, d) => {
    counters[d] = (counters[d] || 0) + 1; counters.length = d + 1;
    return NUMFMT[lv.kind] ? NUMFMT[lv.kind](counters[d]) : lv.sym;
  };
  const runsXml = (segs, cp) => segs.filter((s) => s.text).map((s) => `<hp:run charPrIDRef="${s.bold ? H.bold(cp) : cp}"><hp:t>${esc(s.text)}</hp:t></hp:run>`).join("");
  const itemXml = (lv, symText, text, { noSym = false } = {}) => {
    const pre = noSym ? lv.lead + " ".repeat(symText.length + lv.gap.length) : lv.lead + symText + lv.gap;
    const preX = esc(pre).replace(/\t/g, lv.tabXml || "  ");
    const symRun = `<hp:run charPrIDRef="${lv.symCp}"><hp:t>${preX}</hp:t></hp:run>`;
    // 공백으로 들인 견본: 내어쓰기 = -(앞머리 폭). 탭으로 들인 견본은 견본 문단 모양 그대로
    const base = opts.lineSpacing ? H.houseLine(lv.pp, opts.lineSpacing) : lv.pp;   // 본문 끝을 당길 때만(parts.mjs의 SNUG)
    const pp = /\t/.test(pre) || opts.keepIndent ? base : H.withIntent(base, -Math.round(wOf(pre, lv.symCp)));
    return tuckTail(`<hp:p id="2147483648" paraPrIDRef="${pp}" styleIDRef="${lv.st || 0}" pageBreak="0" columnBreak="0" merged="0">${symRun}${runsXml(inl(text), lv.bodyCp)}</hp:p>`);
  };
  // 마지막 줄에 한두 글자만 남는 문단은 자간을 조금(-7까지) 줄여 앞줄로 당긴다(한글의 '자간 줄이기'와 같은 방식). 글머리는 그대로 두어 내어쓰기가 맞는다
  const TUCK_MAX = 7;
  const tuckTail = (p) => {
    if (opts.tuck === false || !bodyW || /<hp:(tab|ctrl|lineBreak)\b/.test(p)) return p;
    const pp = (p.match(/paraPrIDRef="(\d+)"/) || [, "0"])[1], def = H._get("paraPr", pp) || "";
    const runs = [...p.matchAll(/<hp:run charPrIDRef="(\d+)"><hp:t>([\s\S]*?)<\/hp:t><\/hp:run>/g)].map((m) => ({ m: H.metrics(m[1]), t: m[2].replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&") }));
    if (runs.length < 2) return p;
    const wide = bodyW - H.left(pp), it = H.intent(pp), byWord = /breakNonLatinWord="BREAK_WORD"/.test(def);
    const lay = (ds) => {
      const cs = runs.flatMap(({ m, t }, i) => [...t].map((ch) => ({ ch, w: glyph(ch) * m.h * (m.r / 100) * (1 + (m.sp + (i ? ds : 0)) / 100) })));
      return { ...breakLines(cs, wide - Math.max(0, it), wide + Math.min(0, it), byWord), cs };
    };
    const L0 = lay(0), n = L0.starts.length;
    if (n < 2) return p;
    const tail = L0.cs.slice(L0.starts[n - 1]).map((c) => c.ch).join("").trim();
    // 어림이 아슬아슬하면(당긴 뒤 남는 폭이 글자의 1/7 안쪽) 한 단계 더 줄인다
    if (tail.replace(/[.,)\]]/g, "").length > 2) return p;
    for (let ds = -1; ds >= -TUCK_MAX; ds--) {
      const L = lay(ds);
      if (L.starts.length < n && L.left > runs[1].m.h / 7) { let k = 0; return p.replace(/(<hp:run charPrIDRef=")(\d+)"/g, (a, b, cp) => (k++ ? `${b}${H.squeeze(cp, ds, 0)}"` : a)); }
    }
    return p;
  };
  // 부품(참고·절차 상자): 다른 HWPX에서 가져오며, 그 파일의 글자·문단·테두리 모양을 이 문서 header로 옮긴다
  const imported = {};
  // 다른 문서에서 온 표 부품이 바탕 문서의 본문 폭보다 넓으면 비율대로 줄인다(쪽 여백이 문서마다 달라서)
  const pg = sec.match(/<hp:pagePr\b[^>]*\bwidth="(\d+)"[\s\S]*?<hp:margin\b[^>]*\bleft="(\d+)" right="(\d+)"/);
  const bodyW = pg ? +pg[1] - +pg[2] - +pg[3] : 0;
  const fitWidth = (x) => {
    const m = x.match(/<hp:tbl\b[\s\S]*?<hp:sz width="(\d+)"/);
    if (!bodyW || !m || +m[1] <= bodyW + 300) return x;
    const f = (bodyW - 200) / +m[1];
    return x.replace(/(<hp:(?:sz|cellSz) width=")(\d+)"/g, (_, a, w) => `${a}${Math.round(+w * f)}"`);
  };
  const blockXml = (name) => {
    const bd = (opts.blockData || {})[name];
    if (!bd) return null;
    if (!imported[name]) imported[name] = houseStyle(name, fitWidth(H.importFrom(bd.header, stripSecCtrl(stripLineseg(bd.para)))));
    return freshIds(imported[name]);
  };
  // 문서 안 통일: 출처가 다른 부품도 글꼴은 본문 항목과 같게, 줄 간격·폭·선은 '표' 부품에 맞춘다.
  // (누리집 계획서 80개 실측: 본문은 75개, 표 안은 가장 많은 35개가 휴먼명조)
  // 상자·표 안 글자는 11pt, 글로 읽는 상자(참고·개요)만 12pt. 화살표는 남색
  const NAVY = "#0C1F76";
  const houseStyle = (name, x) => {
    if (name === "제목" || name === "장제목" || !(opts.blockData || {})["표"]) return x;
    const accent = "#0080C0";                          // 장 제목 띠의 파랑
    const bfs = (y, key, fn) => y.replace(/(<hp:tc\b[^>]*?borderFillIDRef=")(\d+)/g, (_, a, id) => a + H.bfEdit(id, key, fn));
    const ref = chain[0].bodyCp;
    if (name === "표") return x.replace(/<hp:tc\b[\s\S]*<\/hp:tc>/, (cells) => cells.replace(/(<hp:run charPrIDRef=")(\d+)/g, (_, a, cp) => a + H.houseChar(cp, ref, 1100)));
    const T = blockXml("표"), tw = +attr(T.match(/<hp:sz\b[^>]*>/)[0], "width"), w = +attr(x.match(/<hp:sz\b[^>]*>/)[0], "width");
    if (w !== tw) x = x.replace(/(<hp:(?:sz|cellSz) width=")(\d+)"/g, (_, a, v) => `${a}${Math.round(+v * tw / w)}"`);
    if (name === "붙임") return bfs(x, "붙임", (b) => b.replace(/#3366FF/gi, accent).replace(/width="0\.1 mm"/g, 'width="0.12 mm"'));
    const size = name === "참고" ? 1200 : 1100;
    x = x.replace(/<hp:tc\b[\s\S]*<\/hp:tc>/, (cells) => cells.replace(/<hp:p\b[^>]*>[\s\S]*?<\/hp:p>/g, (p) => {
      const cp0 = attr(p.match(/<hp:run\b[^>]*>/)?.[0] || "", "charPrIDRef");
      if (cp0 == null || H.height(cp0) < 900) return p;  // 선 칸의 아주 작은 글자는 그대로
      const arrow = /^\s*[▶▼▲]\s*$/.test(textOf(p));
      return p.replace(/(<hp:run charPrIDRef=")(\d+)/g, (_, a, cp) => { const n = H.houseChar(cp, ref, size); return a + (arrow ? H.textColor(n, NAVY) : n); })
        .replace(/paraPrIDRef="(\d+)"/, (_, pp) => `paraPrIDRef="${H.houseLine(pp, 160)}"`);
    }));
    return bfs(x, "선", (b) => (name === "시간계획" ? b.replace(/type="DASH"/g, 'type="SOLID"') : b).replace(/width="0\.1 mm"/g, 'width="0.12 mm"').replace(/width="0\.4 mm"/g, 'width="0.5 mm"'));
  };
  const boxBlock = (name, lines, label) => {
    let x = blockXml(name);
    const cs = boxCells(x);
    const big = cs.slice().sort((a, b) => b.area - a.area)[0];
    const lab = cs.find((c) => c.s !== big.s && c.text.trim());
    // 본문 칸: 줄 수에 맞춰 높이를 줄이고(견본의 빈 상자 높이 그대로면 위아래가 휑함), 좌우 안쪽 여백을 조금 준다
    const cp = (big.xml.match(/charPrIDRef="(\d+)"/) || [, "0"])[1];
    const lineH = Math.round(H.height(cp) * 1.7);
    const newH = Math.min(big.h, lines.length * lineH + 2800);
    // 이름표(< 참고 > 칸)가 글보다 좁으면 오른쪽 옆 칸 폭을 떼어 이름표를 넓힌다
    let grow = 0;
    if (lab && label) {
      const mg = lab.xml.match(/<hp:cellMargin left="(\d+)" right="(\d+)"/);
      const need = Math.round(paraWidth(setCellLines(lab.xml, [label])).width * 1.06) + (mg ? +mg[1] + +mg[2] : 1020) + 400;
      const right = cs.filter((c) => c.col === lab.col + 1 && !/colSpan="[2-9]/.test(c.xml));
      if (need > lab.w && right.length) grow = Math.min(need - lab.w, Math.min(...right.map((c) => c.w)) - 2000);
    }
    const setW = (tc, w) => tc.replace(/<hp:cellSz width="\d+"/, `<hp:cellSz width="${Math.round(w)}"`);
    x = editCells(x, (c) => {
      if (grow > 0 && c.col === lab.col + 1 && c.s !== big.s && !/colSpan="[2-9]/.test(c.xml)) return setW(c.xml, c.w - grow);
      if (c.s === big.s) {
        let n = setCellLines(c.xml, lines.map((l) => l.replace(/\*\*/g, "")))
          .replace(/<hp:cellSz width="(\d+)" height="\d+"/, `<hp:cellSz width="$1" height="${newH}"`)
          .replace(/^(<hp:tc\b[^>]*?)hasMargin="0"/, '$1hasMargin="1"')
          .replace(/<hp:cellMargin left="\d+" right="\d+"/, '<hp:cellMargin left="1100" right="1100"');
        return n;
      }
      return lab && c.s === lab.s && label ? fitTc(setW(setCellLines(c.xml, [label]), c.w + grow), c.w + grow) : null;
    });
    return x.replace(/(<hp:tbl\b[\s\S]*?<hp:sz width="\d+" widthRelTo="\w+" height=")(\d+)/, (_, a, v) => a + Math.max(1000, +v - (big.h - newH)));
  };
  // 칸에 글머리 줄 넣기: 줄이 넘어가면 글머리 뒤에 맞추도록 내어쓰기
  // 글머리는 어느 부품이든 '·', 왼쪽 맞춤
  const bulletCell = (tcXml, texts) => hangCell(tcXml, texts.map((t) => ["· ", t]));
  const hangCell = (tcXml, rows) => {
    if (!rows.length) return setCellLines(tcXml, [""]);
    const cp = cpOf(tcXml);
    let k = 0;
    return slimMargin(setCellLines(tcXml, rows.map(([pre, t]) => pre + t.replace(/\*\*/g, ""))), 600)
      .replace(/(<hp:p\b[^>]*?paraPrIDRef=")(\d+)/g, (_, a, v) => a + H.withIntent(H.align(v, "LEFT"), (() => { const pre = rows[Math.min(k++, rows.length - 1)][0]; return -Math.round(wOf(pre, cp) - (/\(.*\)/.test(pre) ? 0.4 * H.height(cp) : 0)); })()));  // 휴먼명조 괄호는 반각보다 좁다
  };
  const cellLineH = (tcXml) => Math.round(H.height((tcXml.match(/charPrIDRef="(\d+)"/) || [, "0"])[1]) * 1.6);
  // 좁은 칸(달 칸·5단계 이상 절차)은 좌우 안쪽 여백을 줄여 '10월'이 꺾이지 않게
  const slimMargin = (tc, v = 60) => tc.replace(/<hp:cellMargin left="\d+" right="\d+"/, `<hp:cellMargin left="${v}" right="${v}"`).replace(/^(<hp:tc\b[^>]*?)hasMargin="0"/, '$1hasMargin="1"');
  // 좁은 칸 맞춤: 칸 폭보다 조금(최대 약 25%) 넘치는 문단은 자간·장평을 줄여 한 줄에 넣는다(한글의 '자간 줄이기'와 같은 방식).
  // 그보다 길면 줄바꿈이 낫다고 보고 그대로 둔다. 글자 폭은 어림값이라 4% 여유를 둔다
  // 문단 글자 폭 어림: width(실제 폭), base(장평 1%당 줄어드는 폭), em(자간 1%당 줄어드는 폭)
  const paraWidth = (p) => {
    const runs = [...p.matchAll(/<hp:run charPrIDRef="(\d+)">([\s\S]*?)<\/hp:run>/g)].map((m) => ({ cp: m[1], t: (m[2].match(/<hp:t>([\s\S]*?)<\/hp:t>/g) || []).map((x) => x.slice(6, -7)).join("").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&") }));
    let width = 0, base = 0, em = 0;
    for (const r of runs) {
      const { h, r: ra, sp } = H.metrics(r.cp);
      for (const ch of r.t) { const k = ch.charCodeAt(0) < 128 ? 0.5 : 1; width += k * h * ra / 100 + h * sp / 100; base += k * h / 100; em += h / 100; }
    }
    return { width, base, em, empty: !runs.some((r) => r.t.trim()) };
  };
  const FIT_MAX_DS = 15, FIT_MAX_DR = 12;
  const fitTc = (tc, w) => {
    const mg = tc.match(/<hp:cellMargin left="(\d+)" right="(\d+)"/);
    const inner = w - (mg ? +mg[1] + +mg[2] : 1020);
    return tc.replace(/<hp:p\b[^>]*>[\s\S]*?<\/hp:p>/g, (p) => {
      const { width, base, em, empty } = paraWidth(p);
      if (empty) return p;
      const pp = (p.match(/paraPrIDRef="(\d+)"/) || [, "0"])[1];
      const avail = (inner - Math.max(0, H.left(pp))) * 0.96;
      if (width <= avail) return p;
      const need = width - avail;
      if (need > em * FIT_MAX_DS + base * FIT_MAX_DR) return p;
      const ds = Math.min(FIT_MAX_DS, Math.ceil(need / em));
      const dr = Math.min(FIT_MAX_DR, Math.max(0, Math.ceil((need - em * ds) / base)));
      return p.replace(/(<hp:run charPrIDRef=")(\d+)"/g, (_, a, cp) => `${a}${H.squeeze(cp, -ds, dr)}"`);
    });
  };
  const fitCells = (cells) => cells.map((c) => ({ ...c, tc: c.loose ? c.tc : fitTc(c.tc, c.w) }));
  // 2~6단계 절차: 3단계(4단계 이상은 4단계) 상자의 단계 칸·화살표 칸을 단계 수만큼 복제해 폭을 나눈다
  // 머리에 '시기'·'담당' 따위를 적으면(:::절차 시기) 줄마다 마지막 칸을 상자 맨 아랫줄에 따로 둔다
  const stepBlock = (lines, label) => {
    let steps = lines.map((l) => l.split("|").map((s) => s.trim()).filter(Boolean)).filter((s) => s.length);
    if (steps.length > 6) { warnings.push("절차가 6단계를 넘어 앞 6단계만 넣음"); steps = steps.slice(0, 6); }
    const n = Math.max(1, steps.length);
    const foot = /시기|기간|기한|일정|담당|주관|부서|기관/.test(label || "");
    const feet = steps.map((s) => (foot && s.length > 1 ? s.pop() : ""));
    if (foot && feet.some((t) => !t)) warnings.push(`절차 상자에 ${label} 칸이 빈 단계가 있음`);
    const x = blockXml(n >= 4 && blockXml("절차4") ? "절차4" : "절차3");
    const cs = boxCells(x);
    const head = cs.find((c) => c.row === 0 && /단계/.test(c.text)) || cs.find((c) => c.row === 0);
    const arrow = cs.find((c) => /rowSpan="2"/.test(c.xml)) || cs.find((c) => c.row === 0 && c.s !== head.s);
    const body = cs.find((c) => c.row === 1);
    const W = boxCells(x).filter((c) => c.row === 0).reduce((a, c) => a + c.w, 0);
    const aw = Math.round(arrow.w * (n >= 5 ? 0.8 : 1));
    const sw = Math.floor((W - (n - 1) * aw) / n);
    const out = [];
    let maxL = 1;
    for (let i = 0; i < n; i++) maxL = Math.max(maxL, (steps[i] || []).length - 1);
    // 내용 줄이 많으면 칸을 늘린다(견본은 3줄 높이)
    const bodyH = Math.max(body.h, maxL * cellLineH(body.xml) + 1400);
    for (let i = 0; i < n; i++) {
      const s = steps[i] || [];
      const w = i === n - 1 ? W - (n - 1) * (sw + aw) : sw;
      const sm = (t) => (n >= 5 ? slimMargin(t, 280) : t);
      out.push({ tc: sm(setCellLines(head.xml, [s[0] || ""])), c: 2 * i, r: 0, w, h: head.h });
      out.push({ tc: sm(bulletCell(body.xml, s.slice(1))), c: 2 * i, r: 1, w, h: bodyH });
      if (foot) out.push({ tc: sm(setCellLines(head.xml, [feet[i] || ""])).replace(/charPrIDRef="\d+"/g, `charPrIDRef="${cpOf(body.xml)}"`).replace(/borderFillIDRef="\d+"/, `borderFillIDRef="${H.bfMix(attr(head.xml, "borderFillIDRef"), { fillFrom: null })}"`), c: 2 * i, r: 2, w, h: head.h });
      if (i < n - 1) out.push({ tc: arrow.xml, c: 2 * i + 1, r: 0, w: aw, h: head.h + bodyH + (foot ? head.h : 0), rs: foot ? 3 : 2 });
    }
    return assembleTable(x, fitCells(out));
  };
  // 현행·개선 비교: 왼쪽 상자 ▶ 오른쪽 상자. 줄은 '---' 또는 '[개선]'·'개선:' 줄로 나눈다
  const compareBlock = (lines, label) => {
    const x = blockXml("비교");
    const cs = boxCells(x);
    const g = (c, r) => cs.find((q) => q.col === c && q.row === r);
    const labs = (label || "").split("|").map((s) => s.trim()).filter(Boolean);
    const sides = [[], []], names = [labs[0] || null, labs[1] || null];
    let side = 0, seen = 0;
    const isName = (t, k) => names[k] && t.replace(/\s/g, "") === names[k].replace(/\s/g, "");
    for (let l of lines) {
      let m;
      if (/^-{3,}$/.test(l)) { side = 1; continue; }
      if ((m = l.match(/^\[\s*(.+?)\s*\]$/)) || (m = l.match(/^(현\s*행|개\s*선|기\s*존|변\s*경|문제점|개선\s*방안|As-?Is|To-?Be)\s*[:：]?\s*$/i))) {
        side = isName(m[1], 1) || /^(개\s*선|변\s*경|개선\s*방안|To-?Be)$/i.test(m[1].trim()) ? 1 : isName(m[1], 0) || /^(현\s*행|기\s*존|문제점|As-?Is)$/i.test(m[1].trim()) ? 0 : Math.min(1, seen);
        if (!names[side]) names[side] = m[1]; seen++; continue;
      }
      if ((m = l.match(/^(현\s*행|개\s*선|기\s*존|변\s*경)\s*[:：]\s*(.+)$/))) { side = /개|변/.test(m[1]) ? 1 : 0; l = m[2]; }
      sides[side].push(l.replace(/^\s*(?:[-*+]|[○◦·•❍□])\s*/, ""));
    }
    const sp = (t) => (t && [...t.replace(/\s/g, "")].length === 2 ? [...t.replace(/\s/g, "")].join("  ") : t);
    const maxL = Math.max(1, sides[0].length, sides[1].length);
    const bL = g(0, 1), bh = Math.max(bL.h, maxL * cellLineH(bL.xml) + 1600);
    const out = [];
    out.push({ tc: names[0] ? setCellLines(g(0, 0).xml, [sp(names[0])]) : g(0, 0).xml, c: 0, r: 0, w: g(0, 0).w, h: g(0, 0).h });
    out.push({ tc: g(1, 0).xml, c: 1, r: 0, w: g(1, 0).w, h: g(1, 0).h });
    out.push({ tc: names[1] ? setCellLines(g(2, 0).xml, [sp(names[1])]) : g(2, 0).xml, c: 2, r: 0, w: g(2, 0).w, h: g(2, 0).h });
    out.push({ tc: bulletCell(bL.xml, sides[0]), c: 0, r: 1, w: bL.w, h: bh });
    out.push({ tc: g(1, 1).xml, c: 1, r: 1, w: g(1, 1).w, h: bh });
    out.push({ tc: bulletCell(g(2, 1).xml, sides[1]), c: 2, r: 1, w: g(2, 1).w, h: bh });
    if (!sides[1].length) warnings.push("비교 상자에 개선 쪽 줄이 없음('---' 아래에 개선 내용을 쓰세요)");
    return assembleTable(x, fitCells(out));
  };
  // 추진 일정표: '과제 | 3~6월' 줄마다 해당 달 칸을 칠한다. 머리 '3~2월'이면 학년도 순서로 그 달만
  const scheduleBlock = (lines, label) => {
    const x = blockXml("일정");
    const cs = boxCells(x);
    const maxC = Math.max(...cs.map((c) => c.col)), maxR = Math.max(...cs.map((c) => c.row));
    const g = (c, r) => cs.find((q) => q.col === c && q.row === Math.min(r, maxR));
    let months = parseMonths(label);
    if (!months.length) months = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];
    const rows = lines.map((l) => { const p = l.split("|").map((s) => s.trim()); return { name: p[0].replace(/\*\*/g, ""), on: new Set(parseMonths(p.slice(1).join(","))) }; }).filter((r) => r.name);
    if (!rows.length) rows.push({ name: "", on: new Set() });
    const fillSrc = (cs.find((c) => c.row > 0 && c.col > 0 && H.filled(attr(c.xml, "borderFillIDRef"))) || {}).xml;
    const fillBf = fillSrc ? attr(fillSrc, "borderFillIDRef") : null;
    const W = cs.filter((c) => c.row === 0).reduce((a, c) => a + c.w, 0);
    const w0 = g(0, 0).w, k = months.length, mw = Math.floor((W - w0) / k);
    const out = [];
    const colProto = (i) => (i === 0 ? 0 : i === k ? maxC : 1);
    // 머리행
    for (let i = 0; i <= k; i++) {
      const p = g(colProto(i), 0);
      out.push({ tc: i === 0 ? p.xml : slimMargin(setCellLines(p.xml, [months[i - 1] + "월"])), c: i, r: 0, w: i === 0 ? w0 : i === k ? W - w0 - (k - 1) * mw : mw, h: p.h });
    }
    const n = rows.length;
    rows.forEach((row, ri) => {
      const top = ri === 0 ? 1 : Math.min(2, maxR), bot = ri === n - 1 ? maxR : Math.min(2, maxR);
      for (let i = 0; i <= k; i++) {
        const pc = colProto(i), pt = g(pc, top), pb = g(pc, bot);
        const on = i > 0 && row.on.has(months[i - 1]);
        const bf = H.bfMix(attr(pt.xml, "borderFillIDRef"), { bottomFrom: attr(pb.xml, "borderFillIDRef"), ...(i > 0 ? { fillFrom: on ? fillBf : null } : {}) });
        let tc = (i === 0 ? setCellLines(pt.xml, [row.name]) : pt.xml).replace(/^(<hp:tc\b[^>]*?borderFillIDRef=")\d+/, `$1${bf}`);
        out.push({ tc, c: i, r: ri + 1, w: out[i].w, h: pt.h });
      }
    });
    return assembleTable(x, fitCells(out));
  };
  // 예산표: '구분 | 산출 근거 | 금액' 줄. 마지막 '합계' 줄이 없으면 금액을 더해 넣는다
  const budgetBlock = (lines, label) => {
    const x = blockXml("예산");
    const cs = boxCells(x);
    const maxR = Math.max(...cs.map((c) => c.row));
    const g = (c, r) => cs.find((q) => q.col === c && q.row === r);
    let rows = lines.map((l) => l.split("|").map((s) => s.trim().replace(/\*\*/g, ""))).filter((r) => r.some(Boolean))
      .map((r) => (r.length >= 3 ? [r[0], r.slice(1, -1).join(", "), r[r.length - 1]] : r.length === 2 ? [r[0], "", r[1]] : [r[0], "", ""]));
    // 머리행을 같이 쓴 경우(구분 | 산출 근거 | 금액) 빼기
    let headTexts = null;
    if (rows.length && /^구\s*분$/.test(rows[0][0])) headTexts = rows.shift();
    let total = null;
    if (rows.length && /^(합계|총계|계)$/.test(rows[rows.length - 1][0].replace(/\s/g, ""))) total = rows.pop()[2];
    if (total == null) {
      const nums = rows.map((r) => r[2].replace(/[,\s]|천원|원$/g, ""));
      if (rows.length && nums.every((v) => /^\d+(\.\d+)?$/.test(v))) {
        const sum = nums.reduce((a, v) => a + +v, 0);
        const unit = (rows[0][2].match(/(천원|원)$/) || [""])[0];
        total = sum.toLocaleString("en-US", { maximumFractionDigits: 2 }) + unit;
      } else { total = ""; if (rows.some((r) => r[2])) warnings.push("예산표 금액을 숫자로 읽지 못해 합계를 비워 둠"); }
    }
    if (!rows.length) rows = [["", "", ""]];
    const out = [];
    const unitLabel = (label || "").trim();
    for (let c = 0; c < 3; c++) {
      const p = g(c, 0);
      const t = headTexts ? headTexts[c] : c === 2 && unitLabel ? unitLabel : null;
      out.push({ tc: t ? setCellLines(p.xml, [t]) : p.xml, c, r: 0, w: p.w, h: p.h });
    }
    rows.forEach((row, ri) => {
      const pr = ri === 0 ? 1 : Math.min(2, maxR - 1);
      for (let c = 0; c < 3; c++) { const p = g(c, pr); out.push({ tc: setCellLines(p.xml, [row[c]]), c, r: ri + 1, w: p.w, h: p.h }); }
    });
    const tl = cs.filter((c) => c.row === maxR).sort((a, b) => a.col - b.col);
    tl.forEach((p) => out.push({ tc: p.col === 0 ? p.xml : setCellLines(p.xml, [total]), c: p.col, r: rows.length + 1, w: p.w, h: p.h, cs: +(p.xml.match(/colSpan="(\d+)"/) || [, 1])[1] }));
    return assembleTable(x, fitCells(out));
  };
  // 단계별 운영: '시기 | 단계 | 내용 | 내용' 줄마다 【시기】【단계】【운영 내용】 한 줄, 사이에 ▼ 줄
  const stageBlock = (lines) => {
    const x = blockXml("운영");
    const cs = boxCells(x);
    const maxR = Math.max(...cs.map((c) => c.row));
    const g = (c, r) => cs.find((q) => q.col === c && q.row === r);
    let rows = lines.map((l) => l.split("|").map((s) => s.trim().replace(/\*\*/g, ""))).filter((r) => r.some(Boolean));
    if (rows.length > 8) { warnings.push("단계별 운영이 8단계를 넘어 앞 8단계만 넣음"); rows = rows.slice(0, 8); }
    if (!rows.length) rows = [["", ""]];
    const out = [];
    for (let c = 0; c < 5; c++) { const p = g(c, 0); out.push({ tc: p.xml, c, r: 0, w: p.w, h: p.h }); }
    let r = 1;
    rows.forEach((row, i) => {
      const last = i === rows.length - 1;
      const pr = last ? maxR : 1;
      const body = row.slice(2).filter(Boolean);
      const h = Math.max(g(0, 1).h, body.length * cellLineH(g(4, pr).xml) + 1200);
      for (let c = 0; c < 5; c++) {
        const p = g(c, pr);
        const tc = c === 0 ? setCellLines(p.xml, [row[0] || ""]) : c === 2 ? setCellLines(p.xml, [row[1] || ""]) : c === 4 ? bulletCell(p.xml, body) : g(c, 1).xml;
        out.push({ tc, c, r, w: p.w, h });
      }
      r++;
      if (!last) { for (let c = 0; c < 5; c++) { const p = g(c, 2); out.push({ tc: p.xml, c, r, w: p.w, h: p.h }); } r++; }
    });
    return assembleTable(x, fitCells(out));
  };
  // 선으로 그리는 표(체계도·결론도출·피라미드): 칸을 자리(x 범위·행)로 놓고, 선은 '그릴 변' 목록에서 각 칸 테두리로 바꾼다
  const lineGrid = (W, blankBf, lineBf) => {
    const H_ = [], V_ = [], specs = [], E = 30;
    const hOn = (y, a, b) => H_.some((s) => s.y === y && s.x1 <= a + E && s.x2 >= b - E);
    const vOn = (xx, r) => V_.some((s) => Math.abs(s.x - xx) < E && s.r1 <= r && s.r2 >= r + 1);
    return {
      E,
      hline: (y, x1, x2) => H_.push({ y, x1, x2 }),
      vline: (x, r1, r2) => V_.push({ x, r1, r2 }),
      rect(x1, x2, r1, r2) { H_.push({ y: r1, x1, x2 }, { y: r2, x1, x2 }); V_.push({ x: x1, r1, r2 }, { x: x2, r1, r2 }); },
      // o: { text, bullets, fill(채우기를 빌릴 테두리 id), cp(글자 모양 바꾸기) }
      cell: (proto, a, b, r, h, o = {}) => specs.push({ proto, a, b, r, h, o }),
      span(cuts, r, h, fn) {
        const pts = [...new Set([0, ...cuts, W].map((v) => Math.round(v)))].sort((p, q) => p - q);
        for (let i = 0; i < pts.length - 1; i++) if (pts[i + 1] - pts[i] > E) fn(pts[i], pts[i + 1], r, h);
      },
      build(x) {
        const xs = [...new Set(specs.flatMap((sp) => [sp.a, sp.b]).map((v) => Math.round(v)))].sort((p, q) => p - q)
          .filter((v, i, arr) => i === 0 || v - arr[i - 1] > E);
        const colOf = (v) => xs.findIndex((q) => Math.abs(q - v) <= E);
        const out = specs.map(({ proto, a, b, r, h, o }) => {
          const bf = H.bfSides(blankBf, { left: vOn(a, r) ? lineBf : null, right: vOn(b, r) ? lineBf : null, top: hOn(r, a, b) ? lineBf : null, bottom: hOn(r + (o.rs || 1), a, b) ? lineBf : null }, o.fill || null);
          let tc = o.lines ? setCellLines(proto.xml, o.lines) : o.rows ? hangCell(proto.xml, o.rows) : o.bullets ? bulletCell(proto.xml, o.bullets) : setCellLines(proto.xml, [o.text || ""]);
          if (o.slim) tc = slimMargin(tc, 250);
          if (b - a < 1100) tc = slimMargin(tc, 0);  // 여백이 칸보다 넓으면 한글이 칸을 넓힌다
          if (o.cp) tc = tc.replace(/charPrIDRef="\d+"/g, `charPrIDRef="${o.cp}"`);
          tc = tc.replace(/^(<hp:tc\b[^>]*?borderFillIDRef=")\d+/, `$1${bf}`);
          const c0 = colOf(a), c1 = colOf(b);
          return { tc, c: c0, r, w: xs[c1] - xs[c0], h, cs: c1 - c0, rs: o.rs || 1, loose: o.loose };
        });
        return assembleTable(x, fitCells(out));
      },
    };
  };
  // 체계도 부품에서 빌리는 것: 빈 칸·선·옅은 채우기·위 상자·머리 칸·내용 칸
  const chartKit = () => {
    const x = blockXml("체계도");
    const cs = boxCells(x);
    const g = (c, r) => cs.find((q) => q.col === c && q.row === r);
    const bfOf = (c) => attr(c.xml, "borderFillIDRef");
    const k = { x, g, topP: g(3, 0), headP: g(0, 3), bodyP: g(0, 4), blankP: g(0, 1), lineH: g(0, 2).h, gapW: g(2, 0).w };
    k.blankBf = bfOf(g(0, 0)); k.lineBf = bfOf(k.bodyP); k.fillBf = bfOf(k.headP);
    k.W = cs.filter((c) => c.row === 0).reduce((a, c) => a + c.w, 0);
    return k;
  };
  const cpOf = (tcXml) => (tcXml.match(/charPrIDRef="(\d+)"/) || [, "0"])[1];
  const boxesRow = (K, n) => {
    const gw = Math.min(K.gapW, Math.round(K.W * 0.07)), bw = (K.W - (n - 1) * gw) / n;
    const bx = [...Array(n)].map((_, i) => i * (bw + gw));
    return { bw, bx, ctr: bx.map((v) => v + bw / 2), cuts: bx.flatMap((v) => [v, v + bw]) };
  };
  // 체계도: 첫 줄은 위 상자, 다음 줄부터 아래 상자('제목 | 내용 | 내용', 2~6개). 선은 칸 테두리로 그린다
  const chartBlock = (lines) => {
    const K = chartKit();
    const rows = lines.map((l) => l.split("|").map((s) => s.trim().replace(/\*\*/g, "")));
    const top = (rows.shift() || [""]).filter(Boolean).join(" ");
    let subs = rows.filter((r) => r.some(Boolean));
    if (subs.length > 6) { warnings.push("체계도 아래 상자가 6개를 넘어 앞 6개만 넣음"); subs = subs.slice(0, 6); }
    if (subs.length < 2) warnings.push("체계도 아래 상자는 2개 이상이 보기 좋음");
    const n = Math.max(1, subs.length), W = K.W, cx = W / 2;
    const { bw, bx, ctr, cuts } = boxesRow(K, n);
    // 위 상자: 견본 폭을 기본으로, 글자가 길면 한 줄에 들어가게 넓힌다
    const need = Math.round(wOf(top, cpOf(K.topP.xml)) * 1.08) + 1600;
    const tw = Math.min(W, Math.max(bw, K.topP.w, need)), tL = cx - tw / 2, tR = cx + tw / 2;
    const hasBody = subs.some((s) => s.slice(1).some(Boolean));
    const G = lineGrid(W, K.blankBf, K.lineBf);
    G.rect(tL, tR, 0, 1);
    G.vline(cx, 1, 2);
    if (n > 1) G.hline(2, ctr[0], ctr[n - 1]);
    ctr.forEach((c) => G.vline(c, 2, 3));
    bx.forEach((v) => { G.rect(v, v + bw, 3, hasBody ? 5 : 4); if (hasBody) G.hline(4, v, v + bw); });
    const boxAt = (a) => bx.findIndex((v) => Math.abs(v - a) < G.E);
    G.span([tL, tR], 0, K.topP.h, (a, b, r, h) => (Math.abs(a - tL) < G.E ? G.cell(K.topP, a, b, r, h, { text: top, fill: K.fillBf }) : G.cell(K.blankP, a, b, r, h)));
    G.span([cx], 1, K.lineH, (a, b, r, h) => G.cell(K.blankP, a, b, r, h));
    G.span(ctr, 2, K.lineH, (a, b, r, h) => G.cell(K.blankP, a, b, r, h));
    G.span(cuts, 3, K.headP.h, (a, b, r, h) => { const k = boxAt(a); k >= 0 ? G.cell(K.headP, a, b, r, h, { text: subs[k][0] || "", fill: K.fillBf }) : G.cell(K.blankP, a, b, r, h); });
    if (hasBody) {
      const maxL = Math.max(1, ...subs.map((s) => s.slice(1).filter(Boolean).length));
      const bh = Math.max(K.bodyP.h, maxL * cellLineH(K.bodyP.xml) + 1200);
      G.span(cuts, 4, bh, (a, b, r, h) => { const k = boxAt(a); k >= 0 ? G.cell(K.bodyP, a, b, r, h, { bullets: subs[k].slice(1).filter(Boolean) }) : G.cell(K.blankP, a, b, r, h); });
    }
    return G.build(K.x);
  };
  // 짙은 강조 상자: 바탕은 비교 상자의 '개선' 머리 남색(없으면 같은 남색으로 칠함), 글자는 체계도 머리 칸 글꼴을 흰색으로
  const darkKit = (K) => {
    const vx = blockXml("비교");
    const c = vx && boxCells(vx).find((q) => q.row === 0 && H.filled(attr(q.xml, "borderFillIDRef")) && /#FFFFFF/i.test(H._get("charPr", cpOf(q.xml)) || ""));
    return { proto: K.headP, fill: c ? attr(c.xml, "borderFillIDRef") : H.bfColor(K.fillBf, "#0C1F76"), cp: H.textColor(cpOf(K.headP.xml), "#FFFFFF") };
  };
  // 칸 높이 어림: 줄마다 폭에 맞춰 넘어가는 줄 수를 더한다
  const textH = (tcXml, texts, w, pad = 700) => texts.reduce((a, t) => a + Math.max(1, Math.ceil(wOf(t, cpOf(tcXml)) * 1.08 / Math.max(1000, w - 1300))), 0) * cellLineH(tcXml) + pad;
  const splitRow = (l) => l.split("|").map((s) => s.trim().replace(/\*\*/g, ""));
  // 비전 체계도: 줄마다 한 층('비전 | 글', '목표 | 글 | 글'). 칸이 모두 '이름 : 세부, 세부' 꼴이면 상자를 나란히 놓는다
  const visionBlock = (lines) => {
    const K = chartKit(), D = darkKit(K), W = K.W;
    let layers = lines.map(splitRow).filter((r) => r.some(Boolean)).map(([name, ...rest]) => ({ name, items: rest.filter(Boolean) }));
    if (layers.length > 6) warnings.push("비전 체계도가 6층을 넘어 한 쪽에 들어가지 않을 수 있음");
    if (layers.length < 2) warnings.push("비전 체계도는 2층 이상이 보기 좋음");
    const lw = Math.round(W * 0.13), x0 = lw + 700, G = lineGrid(W, K.blankBf, K.lineBf);
    const blank = (a, b, r, h, o) => G.cell(K.blankP, a, b, r, h, o);
    let r = 0;
    layers.forEach((L, i) => {
      const cols = L.items.map((t) => t.match(/^([^:：]{1,24}?)\s*[:：]\s*(\S.*)$/)).map((m) => m && [m[1], m[2].split(/[,，]\s+(?![^(]*\))/).filter(Boolean)]);
      const multi = cols.length >= 2 && cols.length <= 5 && cols.every(Boolean);
      const label = (h, rs) => { G.rect(0, lw, r, r + rs); G.cell(K.headP, 0, lw, r, h, { text: L.name, fill: D.fill, cp: D.cp, rs }); };
      if (multi) {
        const n = cols.length, gw = 500, bw = (W - x0 - (n - 1) * gw) / n;
        const h1 = Math.max(K.headP.h, ...cols.map((c) => textH(K.headP.xml, [c[0]], bw, 500)));
        const h2 = Math.max(...cols.map((c) => textH(K.bodyP.xml, c[1].map((t) => "· " + t), bw, 900)));
        label(h1 + h2, 2); blank(lw, x0, r, h1); blank(lw, x0, r + 1, h2);
        cols.forEach(([t, sub], k) => {
          const a = x0 + k * (bw + gw), b = a + bw;
          G.rect(a, b, r, r + 2); G.hline(r + 1, a, b);
          G.cell(K.headP, a, b, r, h1, { text: t, fill: K.fillBf }); G.cell(K.bodyP, a, b, r + 1, h2, { bullets: sub, slim: n >= 4 });
          if (k < n - 1) { blank(b, b + gw, r, h1); blank(b, b + gw, r + 1, h2); }
        });
        r += 2;
      } else {
        const one = L.items.length <= 1;
        const h = Math.max(Math.round(K.headP.h * 1.3), textH(K.bodyP.xml, one ? L.items : L.items.map((t) => "· " + t), W - x0));
        label(h, 1); blank(lw, x0, r, h); G.rect(x0, W, r, r + 1);
        G.cell(one ? K.headP : K.bodyP, x0, W, r, h, one ? { text: L.items[0] || "", fill: i === 0 ? K.fillBf : null } : { bullets: L.items });
        r++;
      }
      // 층 사이: 위로 향하는 남색 화살표
      if (i < layers.length - 1) {
        const h = cellLineH(K.bodyP.xml) + 282;
        blank(0, lw, r, h); blank(lw, x0, r, h); G.cell(K.headP, x0, W, r, h, { text: "▲", cp: H.textColor(cpOf(K.headP.xml), NAVY) });
        r++;
      }
    });
    return G.build(K.x);
  };
  // 추진 과제 총괄표: '과제명 | 세부 | 세부' 줄마다 번호 칸·과제명·세부(1-1. 1-2.)
  const taskBlock = (lines, label) => {
    const K = chartKit(), D = darkKit(K), W = K.W;
    const rows = lines.map(splitRow).filter((r) => r.some(Boolean)).map((r) => [r[0].replace(/^\d+[.)]\s*/, ""), ...r.slice(1).filter(Boolean)]);
    if (rows.length > 9) warnings.push("추진 과제가 9개를 넘어 표가 길어짐");
    const heads = (label || "").split("|").map((s) => s.trim());
    const nw = Math.round(W * 0.06);
    // 세부가 길어 줄이 접히면(질문지 등) 이름 칸을 낱말이 들어갈 만큼만 남기고 세부 칸을 넓힌다
    const bw = (s, tc) => wOf(s, cpOf(tc)) * 1.08 + 1500, long = Math.max(0, ...rows.flatMap((r) => r.slice(1).map((t) => bw("1-1. " + t, K.bodyP.xml))));
    const word = Math.max(...rows.map((r) => r[0]).concat(heads[0] || "").flatMap((s) => s.split(/\s+/)).map((s) => bw(s, K.headP.xml)));
    const loose = long > W * 0.64 - 500;   // 어차피 줄이 접히는 표에서는 일부만 자간을 좁히지 않고 줄을 나눈다
    const tw = Math.round(loose ? Math.min(W * 0.36, Math.max(W * 0.2, nw + word)) : W * 0.36), x0 = tw + 500, G = lineGrid(W, K.blankBf, K.lineBf);
    G.rect(0, tw, 0, 1); G.rect(x0, W, 0, 1);
    G.cell(K.headP, 0, tw, 0, K.headP.h, { text: heads[0] || "추진 과제", fill: K.fillBf }); G.cell(K.blankP, tw, x0, 0, K.headP.h);
    G.cell(K.headP, x0, W, 0, K.headP.h, { text: heads[1] || "주요 추진 내용", fill: K.fillBf });
    rows.forEach(([name, ...sub], i) => {
      const g = 2 * i + 1, r = g + 1, det = sub.map((t, k) => [`${i + 1}-${k + 1}. `, t.replace(/^\d+-\d+\.?\s*/, "")]);
      G.cell(K.blankP, 0, W, g, 500);
      const h = Math.max(Math.round(K.headP.h * 1.3), textH(K.bodyP.xml, det.map((d) => d.join("")), W - x0), textH(K.headP.xml, [name], tw - nw));
      G.rect(0, nw, r, r + 1); G.rect(nw, tw, r, r + 1); G.rect(x0, W, r, r + 1);
      G.cell(K.headP, 0, nw, r, h, { text: String(i + 1), fill: D.fill, cp: D.cp }); G.cell(K.headP, nw, tw, r, h, { text: name, loose });
      G.cell(K.blankP, tw, x0, r, h); G.cell(K.bodyP, x0, W, r, h, { rows: det, loose });
    });
    return G.build(K.x);
  };
  // 사업 개요 상자: '목적 | 내용' 줄 → '○ (목적) 내용'. 참고 상자와 같은 점선·글자 크기, 이름표만 없음
  const overviewBlock = (lines) => {
    const x = blockXml("참고"), cs = boxCells(x), big = cs.slice().sort((a, b) => b.area - a.area)[0];
    const bf0 = attr(big.xml, "borderFillIDRef"), cp = cpOf(big.xml);
    const rows = lines.map((l) => { const c = l.replace(/^\s*(?:[-*+]|[○◦·•❍□])\s*/, "").replace(/\*\*/g, ""); const m = c.match(/^\(?([^|:：()]{1,12}?)\)?\s*[|:：]\s*(.*)$/); return m ? [`○ (${m[1].trim()}) `, m[2].split("|").map((s) => s.trim()).filter(Boolean).join(", ")] : ["○ ", c]; });
    let k = 0;
    const tc = hangCell(big.xml, rows).replace(/<hp:cellMargin left="\d+" right="\d+"/, '<hp:cellMargin left="1100" right="1100"')
      .replace(/<hp:run charPrIDRef="(\d+)"><hp:t>[^<]*<\/hp:t><\/hp:run>/g, () => { const [pre, t] = rows[k++]; const lab = pre.slice(2).trim();
        return `<hp:run charPrIDRef="${cp}"><hp:t>○ </hp:t></hp:run>` + (lab ? `<hp:run charPrIDRef="${H.bold(cp)}"><hp:t>${esc(lab)}</hp:t></hp:run>` : "") + `<hp:run charPrIDRef="${cp}"><hp:t>${lab ? " " : ""}${esc(t)}</hp:t></hp:run>`; })
      .replace(/borderFillIDRef="\d+"/, `borderFillIDRef="${H.bfSides(bf0, { left: bf0, right: bf0, top: bf0, bottom: bf0 })}"`);
    return assembleTable(x, [{ tc, c: 0, r: 0, w: big.w, h: textH(big.xml, rows.map((r) => r.join("")), big.w - 1000, 900) }]);
  };
  // 절 제목(### ): 장 제목 띠를 본떠 한 단계 옅고 작게 — 옅은 번호 칸, 가는 밑줄. 번호는 장마다 1부터
  const sectionHead = (no, text) => {
    const x = blockXml("장제목"), cs = boxCells(x), nw = 2800, w = cs.reduce((a, c) => a + c.w, 0);
    const accent = "#0080C0", small = (tc) => tc.replace(/(<hp:run charPrIDRef=")(\d+)/g, (_, a, cp) => a + (secCp[cp] = secCp[cp] || H.scaled(cp, 15 / 16)));
    const num = small(setCellLines(cs[0].xml, [String(no)])).replace(/(<hp:run charPrIDRef=")(\d+)/g, (_, a, cp) => a + H.textColor(cp, accent))
      .replace(/borderFillIDRef="(\d+)"/, (_, id) => `borderFillIDRef="${H.bfEdit(id, "절번호", (b) => b.replace(/faceColor="[^"]*"/, 'faceColor="#ECF2FA"').replace(/width="0\.7 mm"/g, 'width="0.4 mm"'))}"`);
    const ttl = small(setCellLines(cs[1].xml, [(/^\s/.test(cs[1].text) ? " " : "") + text.replace(/\*\*/g, "")]))
      .replace(/borderFillIDRef="(\d+)"/, (_, id) => `borderFillIDRef="${H.bfEdit(id, "절제목", (b) => b.replace(/width="0\.7 mm"/g, 'width="0.4 mm"'))}"`)
      .replace(/paraPrIDRef="(\d+)"/, (_, pp) => `paraPrIDRef="${H.withIntent(H.shifted(H.align(pp, "LEFT"), Math.max(0, H.intent(pp))), 0)}"`);
    const need = Math.min(47796, Math.max(w, nw + Math.round(wOf(text, cpOf(ttl)) * 1.05) + 1200));
    return assembleTable(x, [{ tc: num, c: 0, r: 0, w: nw, h: 2300 }, { tc: ttl, c: 1, r: 0, w: need - nw, h: 2300 }]);
  };
  const secCp = {};
  // 사진: '설명 | 둘째 줄' 한 줄이 사진 한 장. 위는 사진 칸(없으면 빈칸), 아래는 설명 칸
  // 표가 통째로 다음 쪽으로 밀리지 않게 사진 한 줄마다 표를 따로 둔다
  let photoNo = 0;
  const photoParas = new Set();
  const photoBlock = (b) => {
    const { cols, tall, slots } = photoSlots(b), K = chartKit(), W = K.W, gw = 600, bw = (W - (cols - 1) * gw) / cols;
    if (slots.length > 12) warnings.push("사진이 12장을 넘어 붙임이 길어짐");
    const air = opts.onePage ? Math.max(0.55, TIGHT[opts.onePage.tight || 0][1]) : 1;
    const ph = Math.round((tall ? Math.min(34000, bw * 4 / 3) : cols === 1 ? 26000 : bw * 3 / 4) * air);
    const named = slots.some((t) => t.title || t.sub), two = slots.some((t) => t.title && t.sub), body = cpOf(K.bodyP.xml);
    const ch = Math.max(K.headP.h, (two ? 2 : 1) * cellLineH(K.headP.xml) + 500), xs = [...Array(cols)].map((_, i) => i * (bw + gw));
    const rows = [];
    for (let i = 0; i < slots.length; i += cols) rows.push(slots.slice(i, i + cols));
    return rows.map((row, ri) => {
      const G = lineGrid(W, K.blankBf, K.lineBf), last = ri === rows.length - 1, pics = [], cuts = xs.flatMap((v) => [v, v + bw]);
      const at = (a) => { const k = xs.findIndex((v) => Math.abs(v - a) < G.E); return k >= 0 && k < row.length ? k : -1; };
      row.forEach((_, k) => { G.rect(xs[k], xs[k] + bw, 0, named ? 2 : 1); if (named) G.hline(1, xs[k], xs[k] + bw); });
      G.span(cuts, 0, ph, (a, e, r, h) => {
        const k = at(a);
        if (k < 0) return G.cell(K.blankP, a, e, r, h);
        const f = (opts.photoData || [])[photoNo++];
        G.cell(K.headP, a, e, r, h, { text: f ? `@@PIC${pics.push(picXml(f, bw - 500, ph - 500)) - 1}@@` : "", loose: true });
      });
      if (named) G.span(cuts, 1, ch, (a, e, r, h) => {
        const k = at(a), t = k >= 0 && row[k];
        if (!t) return G.cell(K.blankP, a, e, r, h);
        G.cell(K.headP, a, e, r, h, { lines: t.title && t.sub ? [t.title, t.sub] : [t.title || t.sub], fill: K.fillBf });
      });
      if (!last) G.cell(K.blankP, 0, W, named ? 2 : 1, 600);
      let x = G.build(ri ? freshIds(K.x) : K.x);
      x = editCells(x, (q) => {
        if (/@@PIC\d+@@/.test(q.text)) return q.xml.replace(/<hp:t>@@PIC(\d+)@@<\/hp:t>/, (_, i) => pics[+i] + "<hp:t/>").replace(/<hp:cellMargin [^>]*>/, '<hp:cellMargin left="140" right="140" top="140" bottom="140"/>').replace(/^(<hp:tc\b[^>]*?)hasMargin="0"/, '$1hasMargin="1"')
          .replace(/paraPrIDRef="(\d+)"/, (_, pp) => `paraPrIDRef="${H.houseLine(pp, 100)}"`);
        let i = 0;   // 설명 둘째 줄(날짜·장소)은 굵지 않게
        return (q.xml.match(/<hp:p\b/g) || []).length === 2 ? q.xml.replace(/<hp:p\b[\s\S]*?<\/hp:p>/g, (p) => (i++ ? p.replace(/charPrIDRef="\d+"/g, `charPrIDRef="${body}"`) : p)) : null;
      });
      if (!last) x = x.replace(/^(<hp:p\b[^>]*?paraPrIDRef=")(\d+)/, (_, a, pp) => a + H.houseLine(pp, 100));   // 사진 줄 사이가 벌어지지 않게
      photoParas.add(x);
      return x;
    }).join("");
  };
  // 그림 한 장: 비율을 지켜 maxW×maxH 안에 맞춘다(1화소 = 75)
  const picXml = (f, maxW, maxH) => {
    const ow = f.w * 75, oh = f.h * 75, k = Math.min(maxW / ow, maxH / oh), w = Math.round(ow * k), h = Math.round(oh * k), id = 1500000000 + Math.floor(Math.random() * 1e8);
    return `<hp:pic id="${id}" zOrder="0" numberingType="PICTURE" textWrap="TOP_AND_BOTTOM" textFlow="BOTH_SIDES" lock="0" dropcapstyle="None" href="" groupLevel="0" instid="${id + 1}" reverse="0"><hp:offset x="0" y="0"/><hp:orgSz width="${ow}" height="${oh}"/><hp:curSz width="${w}" height="${h}"/><hp:flip horizontal="0" vertical="0"/><hp:rotationInfo angle="0" centerX="${Math.round(w / 2)}" centerY="${Math.round(h / 2)}" rotateimage="1"/>`
      + `<hp:renderingInfo><hc:transMatrix e1="1" e2="0" e3="0" e4="0" e5="1" e6="0"/><hc:scaMatrix e1="${(w / ow).toFixed(6)}" e2="0" e3="0" e4="0" e5="${(h / oh).toFixed(6)}" e6="0"/><hc:rotMatrix e1="1" e2="0" e3="0" e4="0" e5="1" e6="0"/></hp:renderingInfo>`
      + `<hp:imgRect><hc:pt0 x="0" y="0"/><hc:pt1 x="${ow}" y="0"/><hc:pt2 x="${ow}" y="${oh}"/><hc:pt3 x="0" y="${oh}"/></hp:imgRect><hp:imgClip left="0" right="${ow}" top="0" bottom="${oh}"/><hp:inMargin left="0" right="0" top="0" bottom="0"/><hp:imgDim dimwidth="${ow}" dimheight="${oh}"/><hc:img binaryItemIDRef="${f.id}" bright="0" contrast="0" effect="REAL_PIC" alpha="0"/><hp:effects/>`
      + `<hp:sz width="${w}" widthRelTo="ABSOLUTE" height="${h}" heightRelTo="ABSOLUTE" protect="0"/><hp:pos treatAsChar="1" affectLSpacing="0" flowWithText="1" allowOverlap="0" holdAnchorAndSO="0" vertRelTo="PARA" horzRelTo="PARA" vertAlign="TOP" horzAlign="LEFT" vertOffset="0" horzOffset="0"/><hp:outMargin left="0" right="0" top="0" bottom="0"/></hp:pic>`;
  };
  // 결론도출: 위 상자들('제목 | 내용')에서 선이 내려와 하나로 모여 아래 결론 상자로. 결론은 '---' 아래 줄(없으면 마지막 줄)
  const convergeBlock = (lines, label) => {
    const K = chartKit(), D = darkKit(K);
    let body = lines.slice(), concl = [];
    const sep = body.findIndex((l) => /^-{3,}$/.test(l));
    if (sep >= 0) { concl = body.slice(sep + 1); body = body.slice(0, sep); } else if (body.length > 1) concl = [body.pop()];
    const conclText = concl.map((l) => l.split("|").map((s) => s.trim()).filter(Boolean).join(" : ")).join(" ").replace(/\*\*/g, "");
    let subs = body.map((l) => l.split("|").map((s) => s.trim().replace(/\*\*/g, ""))).filter((r) => r.some(Boolean));
    if (subs.length > 6) { warnings.push("결론도출 위 상자가 6개를 넘어 앞 6개만 넣음"); subs = subs.slice(0, 6); }
    if (subs.length < 2) warnings.push("결론도출 위 상자는 2개 이상이 보기 좋음");
    const n = Math.max(1, subs.length), W = K.W, cx = W / 2;
    const { bw, bx, ctr, cuts } = boxesRow(K, n);
    const hasBody = subs.some((s) => s.slice(1).some(Boolean));
    const r0 = hasBody ? 2 : 1;               // 선이 시작하는 행
    const need = Math.round(wOf(conclText, D.cp || cpOf(D.proto.xml)) * 1.08) + 2400;
    const tw = Math.min(W, Math.max(bw, W * 0.5, need)), tL = cx - tw / 2, tR = cx + tw / 2;
    const G = lineGrid(W, K.blankBf, K.lineBf);
    bx.forEach((v) => { G.rect(v, v + bw, 0, r0); if (hasBody) G.hline(1, v, v + bw); });
    ctr.forEach((c) => G.vline(c, r0, r0 + 1));
    if (n > 1) G.hline(r0 + 1, ctr[0], ctr[n - 1]);
    G.vline(cx, r0 + 1, r0 + 2);
    G.rect(tL, tR, r0 + 2, r0 + 3);
    const boxAt = (a) => bx.findIndex((v) => Math.abs(v - a) < G.E);
    G.span(cuts, 0, K.headP.h, (a, b, r, h) => { const k = boxAt(a); k >= 0 ? G.cell(K.headP, a, b, r, h, { text: subs[k][0] || "", fill: K.fillBf }) : G.cell(K.blankP, a, b, r, h); });
    if (hasBody) {
      const maxL = Math.max(1, ...subs.map((s) => s.slice(1).filter(Boolean).length));
      const bh = Math.max(Math.round(K.bodyP.h * 0.7), maxL * cellLineH(K.bodyP.xml) + 1200);
      G.span(cuts, 1, bh, (a, b, r, h) => { const k = boxAt(a); k >= 0 ? G.cell(K.bodyP, a, b, r, h, { bullets: subs[k].slice(1).filter(Boolean) }) : G.cell(K.blankP, a, b, r, h); });
    }
    G.span(ctr, r0, K.lineH, (a, b, r, h) => G.cell(K.blankP, a, b, r, h));
    G.span([cx], r0 + 1, K.lineH, (a, b, r, h) => G.cell(K.blankP, a, b, r, h));
    G.span([tL, tR], r0 + 2, Math.round(K.headP.h * 1.35), (a, b, r, h) => (Math.abs(a - tL) < G.E
      ? G.cell(D.proto, a, b, r, h, { text: (label ? label + " : " : "") + conclText, fill: D.fill, cp: D.cp })
      : G.cell(K.blankP, a, b, r, h)));
    return G.build(K.x);
  };
  // 피라미드: 첫 줄이 꼭대기. '단 이름 | 설명'으로 쓰면 오른쪽에 설명 칸. 위로 갈수록 좁고 짙다
  const pyramidBlock = (lines) => {
    const K = chartKit(), D = darkKit(K);
    let tiers = lines.map((l) => l.split("|").map((s) => s.trim().replace(/\*\*/g, ""))).filter((r) => r.some(Boolean));
    if (tiers.length > 6) { warnings.push("피라미드가 6단을 넘어 앞 6단만 넣음"); tiers = tiers.slice(0, 6); }
    if (tiers.length < 3) warnings.push("피라미드는 3단 이상이 보기 좋음");
    const n = Math.max(1, tiers.length), W = K.W;
    const hasDesc = tiers.some((t) => t.slice(1).some(Boolean));
    const P = hasDesc ? W * 0.5 : W * 0.78, off = hasDesc ? 0 : (W - P) / 2, gap = W * 0.04, dL = P + gap;
    const wTop = P * (n <= 3 ? 0.36 : 0.26);
    const tierX = (i) => { const w = n === 1 ? P : wTop + ((P - wTop) * i) / (n - 1); return [off + (P - w) / 2, off + (P + w) / 2]; };
    // 짙은 남색(꼭대기) → 옅은 하늘색(바닥)
    const hex = (c) => [1, 3, 5].map((k) => parseInt(c.slice(k, k + 2), 16));
    const A = hex("#0C1F76"), B = hex("#ECF2FA");
    const color = (t) => "#" + A.map((v, k) => Math.round(v + (B[k] - v) * t).toString(16).padStart(2, "0")).join("").toUpperCase();
    const darkCp = D.cp || null;
    const G = lineGrid(W, K.blankBf, K.lineBf);
    const rowH = (t) => Math.max(Math.round(K.headP.h * 1.25), (hasDesc ? t.slice(1).filter(Boolean).length : 1) * cellLineH(K.bodyP.xml) + 1000);
    tiers.forEach((t, i) => {
      const [l, r] = tierX(i);
      G.rect(l, r, i, i + 1);
      if (hasDesc) G.rect(dL, W, i, i + 1);
    });
    tiers.forEach((t, i) => {
      const [l, r] = tierX(i), nx = i < n - 1 ? tierX(i + 1) : [l, r];
      const tt = n === 1 ? 0 : i / (n - 1);
      const col = color(tt * 0.85), lum = hex(col).reduce((a, v, k) => a + v * [0.299, 0.587, 0.114][k], 0) / 255;
      const fill = H.bfColor(K.fillBf, col);
      const cuts = [l, r, nx[0], nx[1], ...(hasDesc ? [P, dL] : [])];
      G.span(cuts, i, rowH(t), (a, b, rr, h) => {
        if (Math.abs(a - l) < G.E && Math.abs(b - r) < G.E) G.cell(K.headP, a, b, rr, h, { text: t[0] || "", fill, cp: lum < 0.55 ? darkCp : null });
        else if (hasDesc && Math.abs(a - dL) < G.E) G.cell(K.bodyP, a, b, rr, h, { bullets: t.slice(1).filter(Boolean) });
        else G.cell(K.blankP, a, b, rr, h);
      });
    });
    return G.build(K.x);
  };
  // 시간계획: '13:00~13:30 | 주요 내용 | 비고' 줄. 소요 시간(30')은 시각에서 계산(둘째 칸에 30' / 30분을 직접 써도 됨)
  const timeBlock = (lines) => {
    const x = blockXml("시간계획");
    const cs = boxCells(x);
    const maxR = Math.max(...cs.map((c) => c.row));
    const g = (c, r) => cs.find((q) => q.col === c && q.row === Math.min(r, maxR));
    let rows = lines.map((l) => l.split("|").map((s) => s.trim().replace(/\*\*/g, ""))).filter((r) => r.some(Boolean));
    if (rows.length && /^시\s*간$/.test(rows[0][0])) rows.shift();
    const isDur = (s) => /^\d+\s*(['’′]|분|시간)$/.test(s || "");
    const mins = (t) => {
      const m = t.match(/(\d{1,2})\s*[:시]\s*(\d{1,2})?\s*분?\s*[~∼〜\-–]\s*(\d{1,2})\s*[:시]\s*(\d{1,2})?/);
      if (!m) return "";
      const d = (+m[3] * 60 + +(m[4] || 0)) - (+m[1] * 60 + +(m[2] || 0));
      return d > 0 ? `${d}'` : "";
    };
    rows = rows.map((r) => (isDur(r[1]) ? [r[0], r[1].replace(/\s*분$/, "'"), r[2] || "", r.slice(3).join(", ")] : [r[0], mins(r[0]), r[1] || "", r.slice(2).join(", ")]));
    if (!rows.length) rows = [["", "", "", ""]];
    const out = [];
    for (const c of cs.filter((q) => q.row === 0)) out.push({ tc: c.xml, c: c.col, r: 0, w: c.w, h: c.h, cs: +(c.xml.match(/colSpan="(\d+)"/) || [, 1])[1] });
    const n = rows.length;
    rows.forEach((row, ri) => {
      const top = ri === 0 ? 1 : 2, bot = ri === n - 1 ? maxR : 2;
      for (let c = 0; c < 4; c++) {
        const pt = g(c, top), pb = g(c, bot);
        const bf = H.bfMix(attr(pt.xml, "borderFillIDRef"), { bottomFrom: attr(pb.xml, "borderFillIDRef") });
        let tc = setCellLines(pt.xml, [row[c]]).replace(/^(<hp:tc\b[^>]*?borderFillIDRef=")\d+/, `$1${bf}`);
        if (c < 2) tc = slimMargin(tc, 200);
        out.push({ tc, c, r: ri + 1, w: pt.w, h: Math.max(pt.h, row[2].length > 40 ? pt.h * 1.6 : 0) });
      }
    });
    return assembleTable(x, fitCells(out));
  };
  const BOX = { 사진: photoBlock, 결론: (b) => convergeBlock(b.lines, b.label), 피라미드: (b) => pyramidBlock(b.lines), 시간계획: (b) => timeBlock(b.lines), 운영: (b) => stageBlock(b.lines),체계도: (b) => chartBlock(b.lines), 절차: (b) => stepBlock(b.lines, b.label), 비전: (b) => visionBlock(b.lines), 과제: (b) => taskBlock(b.lines, b.label), 개요: (b) => overviewBlock(b.lines),비교: (b) => compareBlock(b.lines, b.label), 일정: (b) => scheduleBlock(b.lines, b.label), 예산: (b) => budgetBlock(b.lines, b.label) };
  // 역할별 부품: 다른 문서에서 고른 부품이 있으면 그것을, 없으면 바탕 문서의 것을 쓴다
  const hasPart = (role) => !!(opts.blockData || {})[role];
  const roleXml = (role, idx) => (hasPart(role) ? blockXml(role) : clone(idx));
  const spacer = () => (opts.lineSpacing ? spacer0().replace(/(paraPrIDRef=")(\d+)/, (_, a, pp) => a + H.houseLine(pp, opts.lineSpacing)) : spacer0());
  const spacer0 = () => A.spacerXml || `<hp:p id="2147483648" paraPrIDRef="0" styleIDRef="0" pageBreak="0" columnBreak="0" merged="0"><hp:run charPrIDRef="0"/></hp:p>`;

  // 1) 머리 — 표지(선택) + 제목 + 기관명
  const titleB = blocks.find((b) => b.t === "title");
  const title = titleB ? titleB.text : (opts.title || "");
  const secPrRuns = (P[0].xml.match(/<hp:run charPrIDRef="\d+"><hp:secPr\b[\s\S]*?<\/hp:secPr>(?:<hp:ctrl>(?:(?!<\/hp:ctrl>)[\s\S])*?<\/hp:ctrl>)*<\/hp:run>/) || [""])[0];
  const longest = (x) => { let best = -1, bl = -1; replaceInner(x, (t, i) => { if (t.trim().length > bl) { bl = t.trim().length; best = i; } return null; }); return best; };
  const putTitle = (x, shrink = false) => {
    const k = longest(x);
    return x.replace(/<hp:p\b[^>]*>(?:(?!<hp:p\b)[\s\S])*?<\/hp:p>/g, (() => { let i = 0; return (p) => {
      if (i++ !== k) return p;
      const old = textOf(p).trim();
      let q = setParaText(p, title);
      // 표지 그림 틀은 크기가 고정이라, 제목이 길면 글자 크기를 줄여 한 줄에 맞춘다
      const wl = (s) => [...s].reduce((a, ch) => a + (ch.charCodeAt(0) < 128 ? 0.55 : 1), 0);
      if (shrink && wl(title) > wl(old) * 1.05) {
        const f = Math.max(0.6, wl(old) / wl(title));
        q = q.replace(/(<hp:run charPrIDRef=")(\d+)("><hp:t>)/, (_, a, cp, b) => a + H.scaled(cp, f) + b);
      }
      return q;
    }; })());
  };
  // 표 상자(제목 띠·장 제목·붙임·참고) 채우기: 글자가 없는 빈 틀이면 가장 넓은 칸이 본문 자리
  const fillTitle = (x, shrink = false) => {
    if (/<hp:tbl\b/.test(x) && !textOf(x).trim()) {
      const cs = boxCells(x);
      const big = cs.slice().sort((a, b) => b.area - a.area)[0];
      return editCells(x, (c) => (c.s === big.s ? setCellLines(c.xml, [title]) : null));
    }
    return putTitle(x, shrink);
  };
  const fillLabelBox = (x, labelRe, label, text) => {
    const cs = boxCells(x);
    const lab = cs.find((c) => labelRe.test(c.text));
    const target = cs.filter((c) => !lab || c.s !== lab.s).sort((a, b) => b.area - a.area)[0];
    // 제목 칸이 글자보다 좁으면(빈 틀의 밑줄 칸 등) 표 폭 안에서 칸을 넓힌다
    let grow = 0;
    if (target) {
      const cp = (target.xml.match(/charPrIDRef="(\d+)"/) || [])[1];
      const need = Math.round([...text].reduce((a, ch) => a + (ch.charCodeAt(0) < 128 ? 0.55 : 1), 0) * H.height(cp) * 1.05) + 1200;
      const tw = +attr(x.match(/<hp:sz\b[^>]*>/)[0], "width");
      const maxW = Math.max(tw, 47000);
      if (need > target.w) grow = Math.min(need - target.w, maxW - tw);
    }
    let y = editCells(x, (c) => {
      if (lab && c.s === lab.s) return setCellLines(c.xml, [label]);
      if (target && c.s === target.s) {
        let n = setCellLines(c.xml, [(/^\s/.test(c.text) ? " " : "") + text]);
        if (grow > 0) n = n.replace(/<hp:cellSz width="(\d+)"/, (_, w) => `<hp:cellSz width="${+w + grow}"`);
        return n;
      }
      return null;
    });
    if (grow > 0) y = y.replace(/(<hp:tbl\b[\s\S]*?<hp:sz width=")(\d+)/, (_, a, w) => a + (+w + grow));
    return y;
  };
  const FD = opts.frontData || {};
  const hasFront = !!(FD.cover || FD.toc);
  if (opts.cover && A.coverEnd > 0 && !hasFront) {
    for (let i = 0; i < A.coverEnd; i++) {
      let x = clone(i);
      if (x.includes(esc(textOf(P[A.titleIdx].xml).trim()).slice(0, 6)) || /<hp:(container|rect)\b/.test(x) && textOf(x).trim().length > 8) x = putTitle(x, true);
      if (opts.date && /^\s*\d{4}\.\s*\d{1,2}\.\s*$/.test(textOf(x))) x = setParaText(x, opts.date);
      out.push(x);
    }
    out.push(setBreak(fillTitle(roleXml("제목", A.titleIdx)), true));
  } else if (hasFront) {
    // 표지·목차가 앞에 붙으면 구역 설정은 맨 앞 쪽으로 옮기고(아래에서), 제목은 새 쪽에서 시작
    let x = setBreak(fillTitle(roleXml("제목", A.titleIdx)), true);
    if (secPrRuns) x = x.split(secPrRuns).join("");
    // 목차가 있으면 본문 첫 쪽을 1쪽으로 센다(아래 쪽 번호와 짝)
    if (FD.toc) x = x.replace(/^(<hp:p\b[^>]*>)/, `$1<hp:run charPrIDRef="${(x.match(/charPrIDRef="(\d+)"/) || [, "0"])[1]}"><hp:ctrl><hp:newNum num="1" numType="PAGE"/></hp:ctrl></hp:run>`);
    out.push(x);
  } else {
    // 구역 설정(secPr) run을 제목 문단 앞에 붙인다 (제목 문단이 첫 문단이면 이미 들어 있음)
    let x = setBreak(fillTitle(roleXml("제목", A.titleIdx)), false);
    if (A.titleIdx !== 0 || hasPart("제목")) x = x.replace(/^(<hp:p\b[^>]*>)/, `$1${secPrRuns}`);
    if (opts.onePage) {
      // 제목은 한 줄에 맞추고(긴 제목은 글자를 줄임), 기관명·날짜는 그 아래 오른쪽에 한 줄
      const p = (x.match(/<hp:p\b[^>]*>(?:(?!<hp:p\b)[\s\S])*?<\/hp:p>/g) || []).find((q) => title && textOf(q).trim() === title.trim());
      if (p) { const f = Math.max(0.65, Math.min(1, 45000 / (wOf(title, cpOf(p)) * 1.03))); if (f < 1) x = x.replace(p, p.replace(/(<hp:run charPrIDRef=")(\d+)/g, (_, a, cp) => a + H.scaled(cp, f))); }
    }
    out.push(x);
    const by = opts.onePage ? [opts.onePage.org, opts.onePage.date].filter(Boolean).join(", ") : "";
    if (by) out.push(`<hp:p id="2147483648" paraPrIDRef="${H.align(H.withIntent(chain[0].pp, 0), "RIGHT")}" styleIDRef="0" pageBreak="0" columnBreak="0" merged="0"><hp:run charPrIDRef="${H.houseChar(chain[0].bodyCp, chain[0].bodyCp, 1200)}"><hp:t>${esc(`(${by})`)}</hp:t></hp:run></hp:p>`);
  }
  if (A.orgIdx > 0) {
    let x = clone(A.orgIdx);
    if (opts.org) x = setParaText(x, opts.org);
    out.push(x);
  }
  const sumB = blocks.filter((b) => b.t === "summary").map((b) => b.text).join(" ");
  if (sumB) {
    const plain = sumB.replace(/\*\*/g, "");
    if (A.summaryIdx > 0) {
      let x = clone(A.summaryIdx);
      if (P[A.summaryIdx].role === "item") {
        // ※ 한 줄 요약: 기호 run은 두고 본문이 가장 긴 run의 글자만 바꾼다
        const ts = [...x.matchAll(/<hp:t>([\s\S]*?)<\/hp:t>/g)];
        let bi = 0; ts.forEach((m, i) => { if (textOf(m[0]).length > textOf(ts[bi][0]).length) bi = i; });
        let n = 0;
        x = x.replace(/<hp:t>[\s\S]*?<\/hp:t>/g, (m) => (n++ === bi ? `<hp:t>${esc(plain)}</hp:t>` : m));
      } else {
        const k = longest(x);
        x = replaceInner(x, (t, i) => (i === k ? plain : t.trim() ? (opts.summaryLabel || "추진 개요") : null));
      }
      out.push(x);
    } else if (blockXml("참고")) {
      out.push(boxBlock("참고", [plain], opts.summaryLabel || "< 개 요 >"));
    }
  }

  // 2) 본문
  const NUMRE = /^\s*([ⅠⅡⅢⅣⅤⅥⅦⅧⅨⅩⅪⅫ]|\d{1,2})\s*\.?\s*$/;
  const chapStyle = hasPart("장제목") ? (/[ⅠⅡⅢⅣⅤ]/.test(textOf(blockXml("장제목"))) ? "roman" : "digit") : P[A.chapterIdx].numStyle;
  const chapNo = (n) => (chapStyle === "digit" ? String(n) : ROMAN[n - 1] || String(n));
  let chapterNo = 0, subNo = 0, attachNo = 0, firstInChapter = true, lastDepth = 0;
  // 제목 문단(장·소제목·큰 항목·붙임)은 사이의 빈 줄까지 묶어 다음 내용과 같은 쪽에 둔다
  let hold = -1, prev = null;
  // 붙임 쪽 채우기: 붙임 하나가 한 쪽에 들어가고 자리가 남으면 표의 줄을 높인다. 손으로 적는 칸이 있는 표는 많이, 읽기만 하는 표는 조금만.
  // 높이는 어림이라 본문 높이의 90%까지만 쓴다. 한 쪽을 넘을 것 같은 붙임은 건드리지 않는다
  const attaches = [];
  const paraH = (p, w) => {
    const pp = (p.match(/paraPrIDRef="(\d+)"/) || [, "0"])[1], def = H._get("paraPr", pp) || "", v = (k, d) => +((def.match(new RegExp(`<hc:${k} value="(-?\\d+)"`)) || [])[1] ?? d);
    const ls = def.match(/<hh:lineSpacing type="(\w+)" value="(\d+)"/) || [, "PERCENT", 160];
    const h = Math.max(...[...p.matchAll(/<hp:run charPrIDRef="(\d+)"/g)].map((m) => H.height(m[1])), 100);
    const lines = Math.max(1, Math.ceil((paraWidth(p).width * 1.05) / Math.max(3000, w - H.left(pp))));
    return lines * (ls[1] === "PERCENT" ? (h * +ls[2]) / 100 : Math.max(h, +ls[2])) + v("prev", 0) + v("next", 0);
  };
  const leafs = (x) => x.match(/<hp:p\b[^>]*>(?:(?!<hp:p\b)[\s\S])*?<\/hp:p>/g) || [];
  const rowsOf = (x) => (x.match(/<hp:tr>[\s\S]*?<\/hp:tr>/g) || []).map((tr) => {
    let h = 0;
    for (const tc of tr.match(/<hp:tc\b[\s\S]*?<\/hp:tc>/g) || []) {
      if (/rowSpan="(?:[2-9]|\d\d)"/.test(tc)) continue;
      const cw = +((tc.match(/<hp:cellSz width="(\d+)"/) || [])[1] || 0), ch = +((tc.match(/<hp:cellSz width="\d+" height="(\d+)"/) || [])[1] || 0);
      const mg = (tc.match(/<hp:cellMargin left="(\d+)" right="(\d+)" top="(\d+)" bottom="(\d+)"/) || [0, 510, 510, 141, 141]).map(Number);
      h = Math.max(h, ch, leafs(tc).reduce((a, p) => a + paraH(p, cw - mg[1] - mg[2]), 0) + mg[3] + mg[4]);
    }
    return h;
  });
  const tallIn = (x) => (/<hp:tbl\b/.test(x) ? Math.max(rowsOf(x).reduce((a, b) => a + b, 0), /<hp:tbl\b[\s\S]*?<hp:sz width="\d+" widthRelTo="\w+" height="(\d+)"/.test(x) ? +RegExp.$1 : 0) + 900 : paraH(x, attW));
  const pgm = (k) => +((sec.match(new RegExp(`<hp:margin\\b[^>]*\\b${k}="(\\d+)"`)) || [])[1] || 0);
  const pgs = sec.match(/<hp:pagePr\b[^>]*\bwidth="(\d+)" height="(\d+)"/) || [0, 59528, 84186];
  const attW = +pgs[1] - pgm("left") - pgm("right"), attH = +pgs[2] - pgm("top") - pgm("bottom") - pgm("header") - pgm("footer");
  const fillAttach = (at) => {
    const idx = out.map((_, i) => i).slice(at.from), used = idx.reduce((a, i) => a + tallIn(out[i]), 0), goal = attH * 0.9;
    let now = used;
    if (used < goal && at.tables.length) {
      const jobs = at.tables.map((t) => {
        const hs = rowsOf(out[t.i]), two = t.rows[0].length === 2;
        // 줄마다 어디까지 높일지: 빈칸이 있는 줄은 2.4배, 길게 적는 항목은 4배, 읽는 줄은 1.45배, 머리 줄은 1.2배까지
        const caps = hs.map((h, r) => {
          const row = t.rows[r] || [], write = r > 0 && row.some((c, k) => k > 0 && !(c || "").trim());
          const essay = write && two && !/[가까?]\s*$/.test(row[0]) && /의견|내용|소감|느낀|까닭|이유|장면|생각|질문|건의|사유|계획|궁금|알게|새롭/.test(row[0]);
          return h * (r === 0 ? 1.2 : essay ? 4 : write ? 2.4 : 1.45);
        });
        return { t, hs, caps };
      });
      const room = jobs.reduce((a, j) => a + j.caps.reduce((b, c, r) => b + c - j.hs[r], 0), 0), k = Math.min(1, (goal - used) / Math.max(1, room));
      for (const { t, hs, caps } of jobs) {
        let r = -1; const nh = hs.map((h, i) => Math.round(h + (caps[i] - h) * k));
        out[t.i] = out[t.i].replace(/<hp:tr>[\s\S]*?<\/hp:tr>/g, (tr) => { r++; return tr.replace(/(<hp:cellSz width="\d+" height=")\d+/g, `$1${nh[r]}`); })
          .replace(/(<hp:tbl\b[\s\S]*?<hp:sz width="\d+" widthRelTo="\w+" height=")\d+/, `$1${nh.reduce((a, b) => a + b, 0)}`);
      }
      now = used + room * k;
    }
    // 사진 상자 등은 어림이 맞지 않으니 표나 글만 있는 붙임만 알린다
    if (now < attH * 0.6 && !at.box) warnings.push(`붙임 ${at.no} '${at.text}'이 한 쪽의 ${Math.round((now / attH) * 100)}%만 참. 서식이면 위에 작성 방법, 아래에 확인·서명 칸을, 자료면 표 아래에 운영 방법·준비물 4∼6줄을 더할 것. 더할 내용이 없으면 본문 표로 옮길 것`);
  };
  const settle = (next) => {
    if (!prev) return;
    if (hold >= 0) for (let k = hold; k < out.length - 1; k++) out[k] = out[k].replace(/^(<hp:p\b[^>]*?paraPrIDRef=")(\d+)/, (_, a, pp) => a + H.keepNext(pp));
    const isHead = ["chapter", "sub", "attach"].includes(prev.t) || (prev.t === "item" && prev.depth === 0 && next && !["chapter", "sub", "attach"].includes(next.t) && !(next.t === "item" && next.depth === 0));
    hold = isHead && next ? out.length - 1 : -1;
  };
  for (const b of blocks) {
    if (b.t === "title" || b.t === "summary") continue;
    settle(b); prev = b;
    if ((b.t === "attach" || b.t === "chapter") && attaches.length && !attaches.at(-1).done) { fillAttach(attaches.at(-1)); attaches.at(-1).done = true; }
    if (b.t === "chapter") {
      if (chapterNo > 0 || out.length) out.push(spacer());
      chapterNo++;
      let x = setBreak(roleXml("장제목", A.chapterIdx), false);
      x = fillLabelBox(x, NUMRE, chapNo(chapterNo), b.text);
      out.push(x); firstInChapter = true; subNo = 0; counters.length = 0; continue;
    }
    if (b.t === "attach") {
      attachNo++;
      const no = b.no || String(attachNo);
      const fallback = A.attachIdx < 0 && !hasPart("붙임");
      if (fallback && attachNo === 1) warnings.push("견본에 붙임 머리가 없어 장 제목 틀로 대신함");
      let x = setBreak(fallback ? roleXml("장제목", A.chapterIdx) : roleXml("붙임", A.attachIdx), true);
      if (fallback) x = fillLabelBox(x, NUMRE, "", `붙임 ${no}  ${b.text}`);
      else {
        const lab = (boxCells(x).find((c) => /^\s*붙\s*임/.test(c.text)) || { text: "붙임" }).text.trim();
        x = fillLabelBox(x, /^\s*붙\s*임/, lab.replace(/\s*\d*$/, "") + (/\s$/.test(lab) || /\s/.test(lab) ? " " : "") + no, b.text);
      }
      if (!opts.onePage && opts.fill !== false) attaches.push({ from: out.length, no, text: b.text.replace(/\*\*/g, ""), tables: [], box: false });
      out.push(x); firstInChapter = true; subNo = 0; counters.length = 0; continue;
    }
    if (b.t === "box") {
      if (attaches.length) attaches.at(-1).box = true;
      if (!blockXml({ 사진: "체계도", 절차: "절차3", 결론: "체계도", 피라미드: "체계도", 비전: "체계도", 과제: "체계도", 개요: "참고" }[b.kind] || b.kind)) { warnings.push(`'${b.kind}' 부품이 없어 일반 항목으로 넣음`); for (const l of b.lines) out.push(itemXml(levelOf(0), "", l.replace(/\|/g, " / "), { noSym: true })); continue; }
      if (!firstInChapter) out.push(spacer());
      out.push(BOX[b.kind] ? BOX[b.kind](b) : boxBlock(b.kind, b.lines, b.label));
      firstInChapter = false; continue;
    }
    if (b.t === "sub") {
      if (!firstInChapter) out.push(spacer());
      const r = A.reps["s:▸"] || A.reps["s:▶"];
      if (hasPart("장제목")) out.push(sectionHead(++subNo, b.text));
      else if (r) out.push(itemXml(r, r.sym, b.text));
      else out.push(itemXml(levelOf(0), levelOf(0).sym || "", "**" + b.text + "**"));
      counters.length = 0; firstInChapter = true; continue;
    }
    if (b.t === "item") {
      if (b.depth === 0 && !firstInChapter && !opts.onePage && opts.spaceBetweenTop !== false) out.push(spacer());
      const lv = levelOf(b.depth);
      out.push(itemXml(lv, numSym(lv, b.depth), b.text));
      firstInChapter = false; lastDepth = b.depth; continue;
    }
    if (b.t === "note") {
      const r = A.reps["s:※"];
      const base = levelOf(Math.min(lastDepth + 1, 8));
      const lv = r ? { ...r, lead: base.lead, pp: r.pp } : base;
      out.push(itemXml(lv, "※", b.text)); continue;
    }
    if (b.t === "text") {
      const lv = levelOf(Math.min(lastDepth, 8));
      out.push(itemXml(lv, lv.sym || "1.", b.text, { noSym: true })); continue;
    }
    if (b.t === "table") {
      if (A.tableIdx < 0 && !hasPart("표")) { warnings.push("견본에 쓸 만한 표가 없어 표를 건너뜀"); continue; }
      if (attaches.length) attaches.at(-1).tables.push({ i: out.length, rows: b.rows });
      out.push(buildTable(roleXml("표", A.tableIdx), b.rows, H));
      firstInChapter = false; continue;
    }
  }
  settle(null);
  if (attaches.length && !attaches.at(-1).done) fillAttach(attaches.at(-1));
  // 3) 앞 쪽 — 표지·목차 (서식도우미 양식). 다른 문서의 문단을 들여오며 구역 설정만 빼고 쪽 번호 감추기는 둔다
  if (hasFront) {
    const front = [];
    const importDoc = (fd) => fd.paras.map((p) => freshIds(H.importFrom(fd.header, stripLineseg(p)
      .replace(/<hp:secPr\b[\s\S]*?<\/hp:secPr>/g, "")
      .replace(/<hp:ctrl>(?:(?!<\/hp:ctrl>)[\s\S])*?<\/hp:ctrl>/g, (c) => (/<hp:(colPr|pageNum|newNum)\b/.test(c) ? "" : c)))));
    if (FD.cover) {
      const date = FD.date || `${new Date().getFullYear()}. ${new Date().getMonth() + 1}.`;
      const ps = importDoc(FD.cover).map((x) => replaceInner(x, (t) => {
        const s = t.trim();
        if (/^제\s*목$/.test(s)) return title;
        if (/^\d{4}\.\s*\d{1,2}\.?$/.test(s)) return date;
        if (/【\s*기관명\s*】/.test(s)) return FD.org ? `【 ${FD.org} 】` : "";
        return null;
      // 표지 제목이 두 줄이면 내어쓰기 때문에 둘째 줄이 오른쪽으로 밀린다 → 제목 문단만 내어쓰기를 없앤다
      })).map((x) => x.replace(/<hp:p\b[^>]*>(?:(?!<hp:p\b)[\s\S])*?<\/hp:p>/g, (p) => (title && textOf(p) === title
        ? p.replace(/paraPrIDRef="(\d+)"/, (_, pp) => `paraPrIDRef="${H.withIntent(pp, 0)}"`) : p)));
      front.push(...ps);
    }
    if (FD.toc) {
      const ps = importDoc(FD.toc);
      const bi = ps.findIndex((x) => /Ⅰ/.test(textOf(x)) && /<hp:tab\b/.test(x));
      if (bi >= 0) {
        const box = ps[bi];
        const sub = box.match(/(<hp:subList\b[^>]*>)([\s\S]*?)(<\/hp:subList>)/);
        const inner = sub[2].match(/<hp:p\b[\s\S]*?<\/hp:p>/g) || [];
        const chP = inner.find((p) => /<hp:tab\b/.test(p));
        const atH = inner.find((p) => /\[\s*붙\s*임\s*\]/.test(textOf(p)));
        const atI = atH ? inner[inner.indexOf(atH) + 1] : null;
        const chs = blocks.filter((b) => b.t === "chapter").map((b) => b.text.replace(/\*\*/g, ""));
        const ats = blocks.filter((b) => b.t === "attach").map((b, i) => `${b.no || i + 1}. ${b.text.replace(/\*\*/g, "")}`);
        // 오른쪽 탭까지 점선: 견본 첫 줄(글자 + 탭)의 폭을 기준으로 탭 폭을 어림(한글이 열 때 다시 맞춤)
        const tabM = chP.match(/<hp:t>([^<]*)<hp:tab width="(\d+)"/);
        const cpT = (chP.match(/<hp:run charPrIDRef="(\d+)"><hp:t>[^<]*<hp:tab/) || [, "0"])[1];
        const lineW = tabM ? +tabM[2] + wOf(tabM[1], cpT) : 34000;
        const rows = chs.map((t, i) => {
          let k = 0;
          return chP.replace(/<hp:t>[\s\S]*?<\/hp:t>/g, (m) => {
            k++;
            if (k === 1) return `<hp:t>${esc(chapNo(i + 1))}</hp:t>`;
            if (k === 2) return `<hp:t>${esc(". " + t)}<hp:tab width="${Math.max(1000, Math.round(lineW - wOf(". " + t, cpT)))}" leader="3" type="2"/>${FD.pages ? FD.pages[i] : ""}</hp:t>`;
            return m;
          });
        });
        if (ats.length && atH && atI) rows.push(atH, ...ats.map((t) => setParaText(atI, "  " + t)));
        front.push(...ps.slice(0, bi), box.replace(sub[0], sub[1] + rows.join("") + sub[3]), ...ps.slice(bi + 1));
        if (FD.cover) front[front.length - ps.length] = setBreak(front[front.length - ps.length], true);
      } else warnings.push("목차 양식에서 목차 칸을 찾지 못해 목차를 뺌");
    }
    if (front.length) {
      // 목차에 쪽 번호가 있으므로 아래 가운데에 '- 1 -'을 찍는다(표지·목차 쪽은 양식의 감추기 설정으로 안 나옴)
      const no = FD.toc ? `<hp:run charPrIDRef="${(front[0].match(/charPrIDRef="(\d+)"/) || [, "0"])[1]}"><hp:ctrl><hp:pageNum pos="BOTTOM_CENTER" formatType="DIGIT" sideChar="-"/></hp:ctrl></hp:run>` : "";
      front[0] = setBreak(front[0], false).replace(/^(<hp:p\b[^>]*>)/, `$1${secPrRuns}${no}`);
      out.unshift(...front);
    }
  }
  const pre = sec.slice(0, P[0].s), post = sec.slice(P[P.length - 1].e);
  return { xml: pre + out.join("") + post, analysis: A, scheme, chain, warnings, photoParas };
}

// 칸 목록으로 표를 다시 짠다: cells = [{ tc(칸 XML), c, r, w, h, cs?, rs? }]
// 표 문단 px의 표 머리(크기·위치)는 두고 행·열 수와 전체 크기를 새로 적는다
function assembleTable(px, cells) {
  const tblOpen = px.match(/<hp:tbl\b[^>]*>/)[0];
  const nR = Math.max(...cells.map((x) => x.r + (x.rs || 1)));
  const nC = Math.max(...cells.map((x) => x.c + (x.cs || 1)));
  const rowH = [];
  for (const x of cells) if ((x.rs || 1) === 1) rowH[x.r] = Math.max(rowH[x.r] || 0, x.h);
  const totalH = rowH.reduce((a, v) => a + (v || 0), 0);
  const totalW = cells.filter((x) => x.r === 0).reduce((a, x) => a + x.w, 0);
  const trs = [];
  for (const x of cells.slice().sort((a, b) => a.r - b.r || a.c - b.c)) {
    const tc = x.tc
      .replace(/<hp:cellAddr colAddr="\d+" rowAddr="\d+"\/>/, `<hp:cellAddr colAddr="${x.c}" rowAddr="${x.r}"/>`)
      .replace(/<hp:cellSpan colSpan="\d+" rowSpan="\d+"\/>/, `<hp:cellSpan colSpan="${x.cs || 1}" rowSpan="${x.rs || 1}"/>`)
      .replace(/<hp:cellSz width="\d+" height="\d+"/, `<hp:cellSz width="${Math.round(x.w)}" height="${Math.round(x.h)}"`)
      .replace(/^(<hp:tc\b[^>]*?)header="\d"/, `$1header="${x.r === 0 ? 1 : 0}"`);
    (trs[x.r] = trs[x.r] || []).push(tc);
  }
  const start = px.indexOf(tblOpen), end = px.indexOf("</hp:tbl>") + 9;
  const inner = px.slice(start + tblOpen.length, end - 9);
  const head = inner.slice(0, inner.indexOf("<hp:tr>"))
    .replace(/(<hp:sz width=")\d+(" widthRelTo="\w+" height=")\d+/, `$1${totalW}$2${totalH}`);
  const open = tblOpen.replace(/rowCnt="\d+"/, `rowCnt="${nR}"`).replace(/colCnt="\d+"/, `colCnt="${nC}"`);
  return px.slice(0, start) + open + head + trs.map((r) => `<hp:tr>${(r || []).join("")}</hp:tr>`).join("") + "</hp:tbl>" + px.slice(end);
}

// '3~6월', '3, 5, 7~8월', '11~2월', '연중', '1학기' → 달 번호 목록(적은 순서대로, 해를 넘기면 이어서)
function parseMonths(s) {
  const out = [];
  const add = (m) => { if (m >= 1 && m <= 12 && !out.includes(m)) out.push(m); };
  const t = String(s || "").replace(/\*\*/g, "");
  if (/연중|상시|매월|연간/.test(t)) { for (let m = 1; m <= 12; m++) add(m); return out; }
  for (const part of t.split(/[,，、/]+/)) {
    let m;
    if (/1\s*학기/.test(part)) { for (const k of [3, 4, 5, 6, 7]) add(k); continue; }
    if (/2\s*학기/.test(part)) { for (const k of [8, 9, 10, 11, 12, 1, 2]) add(k); continue; }
    if ((m = part.match(/(\d{1,2})\s*월?\s*[~∼〜\-–]\s*(?:\d{2,4}\s*\.\s*)?(\d{1,2})\s*월?/))) {
      let a = +m[1], b = +m[2];
      for (let k = 0; k < 12; k++) { add(((a - 1 + k) % 12) + 1); if (((a - 1 + k) % 12) + 1 === b) break; }
      continue;
    }
    for (const n of part.matchAll(/(\d{1,2})\s*월?/g)) add(+n[1]);
  }
  return out;
}

// 견본 표를 본떠 새 표 만들기: 머리행·가운데행·끝행, 왼끝·가운데·오른끝 칸의 셀 서식을 골라 쓴다
function buildTable(px, rows, H) {
  const tblOpen = px.match(/<hp:tbl\b[^>]*>/)[0];
  const trs = [...px.matchAll(/<hp:tr>([\s\S]*?)<\/hp:tr>/g)].map((m) => [...m[1].matchAll(/<hp:tc\b[\s\S]*?<\/hp:tc>/g)].map((c) => c[0]));
  const totalW = +attr(px.match(/<hp:sz\b[^>]*>/)[0], "width");
  const nR = rows.length, nC = Math.max(...rows.map((r) => r.length));
  const pickRow = (r) => (r === 0 ? trs[0] : r === nR - 1 ? trs[trs.length - 1] : trs[Math.min(1, trs.length - 1)]);
  const pickCol = (row, c) => (c === 0 ? row[0] : c === nC - 1 ? row[row.length - 1] : row[Math.min(1, row.length - 1)]);
  // 열 너비: 글자 수 비례(최소 반각 6글자)
  const w = [];
  for (let c = 0; c < nC; c++) w.push(Math.max(6, ...rows.map((r) => [...(r[c] || "")].reduce((a, ch) => a + (ch.charCodeAt(0) > 255 ? 2 : 1), 0))));
  const sw = w.reduce((a, b) => a + b, 0);
  let widths = w.map((x) => Math.round((totalW * x) / sw));
  // 긴 글 칸 옆의 짧은 칸('배점' '100점')이 낱말 중간에서 쪼개지지 않게: 짧은 칸은 글 전체, 긴 칸은 가장 긴 낱말만큼 폭을 보장
  const cellW = (s) => [...s].reduce((a, ch) => a + (ch.charCodeAt(0) > 255 ? 2 : 1), 0) * 575 + 1300;
  const min = w.map((x, c) => Math.max(...rows.map((r) => { const t = (r[c] || "").replace(/\*\*/g, ""); return x <= 16 ? cellW(t) : Math.max(...t.split(/\s+/).map(cellW)); })));
  const lack = widths.reduce((a, x, c) => a + Math.max(0, min[c] - x), 0), spare = widths.reduce((a, x, c) => a + Math.max(0, x - min[c]), 0);
  if (lack > 0 && spare >= lack) widths = widths.map((x, c) => (x < min[c] ? min[c] : Math.round(x - ((x - min[c]) * lack) / spare)));
  // 손으로 적는 빈 열: 글이 있는 열은 글이 한 줄에 들어갈 만큼만 쓰고 나머지를 빈 열이 나눠 갖는다('비고'·'의견'처럼 길게 적는 칸은 더 넓게)
  const blank = w.map((_, c) => nR > 1 && rows.slice(1).every((r) => !(r[c] || "").trim()));
  if (blank.some(Boolean) && !blank.every(Boolean)) {
    const full = (c) => Math.max(...rows.map((r) => cellW((r[c] || "").replace(/\*\*/g, "")))) * 1.05, short = (c) => Math.max(5200, cellW(rows[0][c] || ""));
    const long = (c) => /비고|의견|내용|사유|결과|사항|기록|작성|답|소감|서명/.test(rows[0][c] || ""), nB = blank.filter(Boolean).length;
    const floorB = w.reduce((a, _, c) => a + (blank[c] ? short(c) : 0), 0);
    const cap = Math.max(totalW - floorB, 0) && Math.min(totalW - floorB, totalW * (nB > 1 || blank.length > 3 ? 0.7 : 0.6));
    const want = w.map((_, c) => (blank[c] ? 0 : full(c))), sumW = want.reduce((a, b) => a + b, 0), k = Math.min(1, cap / sumW);
    const least = w.reduce((a, _, c) => a + (blank[c] ? 0 : Math.min(want[c], min[c])), 0);
    if (least <= cap) {
      const left = totalW - sumW * k, part = w.map((_, c) => (blank[c] ? (long(c) ? 3 : 1) : 0)), sp = part.reduce((a, b) => a + b, 0), extra = left - floorB;
      widths = w.map((_, c) => Math.round(blank[c] ? short(c) + (extra * part[c]) / sp : want[c] * k));
    }
  }
  widths[nC - 1] += totalW - widths.reduce((a, b) => a + b, 0);
  let totalH = 0;
  const trXml = rows.map((cells, r) => {
    const protoRow = pickRow(r);
    let rowH = 0;
    const tcs = [];
    for (let c = 0; c < nC; c++) {
      let tc = pickCol(protoRow, c);
      const h = +((tc.match(/<hp:cellSz width="\d+" height="(\d+)"/) || [])[1] || 1000);
      const hh = Math.min(h, 2000);
      rowH = Math.max(rowH, hh);
      // 셀 안 첫 문단만 남기고 글자 교체
      const sub = tc.match(/(<hp:subList\b[^>]*>)([\s\S]*?)(<\/hp:subList>)/);
      const firstP = (sub[2].match(/<hp:p\b[\s\S]*?<\/hp:p>/) || [""])[0];
      const txt = (cells[c] || "").replace(/\*\*/g, "");
      const np = setParaText(firstP, txt);
      tc = tc.replace(sub[0], sub[1] + np + sub[3])
        .replace(/<hp:cellAddr colAddr="\d+" rowAddr="\d+"\/>/, `<hp:cellAddr colAddr="${c}" rowAddr="${r}"/>`)
        .replace(/<hp:cellSz width="\d+" height="\d+"/, `<hp:cellSz width="${widths[c]}" height="${hh}"`)
        .replace(/^<hp:tc\b([^>]*?)header="\d"/, `<hp:tc$1header="${r === 0 ? 1 : 0}"`);
      // 가운데 행을 반복할 때: 둘째 가운데 행부터는 위 선을 견본 가운데 행의 아래 선으로
      if (H && r >= 2 && r < nR - 1) tc = tc.replace(/^(<hp:tc\b[^>]*?borderFillIDRef=")(\d+)/, (_, a2, v) => a2 + H.topFromBottom(v));
      tcs.push(tc);
    }
    totalH += rowH;
    return `<hp:tr>${tcs.join("")}</hp:tr>`;
  });
  const newOpen = tblOpen.replace(/rowCnt="\d+"/, `rowCnt="${nR}"`).replace(/colCnt="\d+"/, `colCnt="${nC}"`);
  const start = px.indexOf(tblOpen);
  const end = px.indexOf("</hp:tbl>") + 9;
  let inner = px.slice(start + tblOpen.length, end - 9);
  const firstTr = inner.indexOf("<hp:tr>");
  const head = inner.slice(0, firstTr).replace(/(<hp:sz width="\d+" widthRelTo="\w+" height=")\d+/, `$1${totalH}`);
  return px.slice(0, start) + newOpen + head + trXml.join("") + "</hp:tbl>" + px.slice(end);
}

// ───────────── 한 장 보고서: 빈틈 좁히기 ─────────────
// 문서 전체를 같은 비율로 좁힌다(일부만 좁히면 부품끼리 달라 보인다). 글자 크기는 건드리지 않는다.
export const TIGHT = [[160, 1], [155, 0.92], [150, 0.84], [142, 0.72], [134, 0.6], [126, 0.48]];   // [줄 간격 %, 빈 줄·칸 높이 배율]
function tighten(sec, H, k, keep) {
  const [ls, air] = TIGHT[k], floor = Math.round(1100 * ls / 100) + 60;   // 칸은 글자 한 줄 높이 아래로 줄이지 않는다
  sec = sec.replace(/(<hp:margin header=")\d+(" footer=")\d+("[^>]*? top=")\d+(" bottom=")\d+/, "$11417$21417$32834$42834");
  if (!k) return sec;
  H.xml = H.xml.replace(/<hh:lineSpacing type="PERCENT" value="(\d+)"/g, (m, v) => (+v > ls && +v <= 180 ? m.replace(/value="\d+"/, `value="${ls}"`) : m));
  splitTopParas(sec).map((p) => p.xml).forEach((x, i) => {
    let y = x;
    if (keep.has(x)) return;   // 사진 칸은 만들 때 이미 줄였다
    if (!/<hp:(tbl|secPr|pic)\b/.test(x) && !textOf(x).trim()) y = x.replace(/(<hp:run charPrIDRef=")(\d+)/g, (_, a, cp) => a + H.scaled(cp, air));
    else if (i && /<hp:tbl\b/.test(x) && !/^\s*</.test(textOf(x).replace(/&lt;/g, "<"))) y = x.replace(/(<hp:cellSz width="\d+" height=")(\d+)/g, (_, a, h) => a + (+h > floor ? Math.max(floor, Math.round(+h * air)) : h));
    if (y !== x) sec = sec.replace(x, () => y);
  });
  return sec;
}

// ───────────── 표 칸 안 줄 위치(lineseg) ─────────────
// 한글 프로그램은 줄 위치가 없으면 다시 계산하지만, 웹 한글 편집기(전북AI HWP 편집 등)는
// 칸 안 문단을 모두 같은 높이에 겹쳐 그린다. 칸 안 문단에만 어림한 줄 위치를 적어 둔다(한글에서 열면 새로 계산됨).
function addCellLinesegs(sec, headerXml) {
  const charH = {}, paraLS = {};
  for (const m of headerXml.matchAll(/<hh:charPr id="(\d+)"[^>]*?\bheight="(\d+)"/g)) charH[m[1]] = +m[2];
  for (const m of headerXml.matchAll(/<hh:paraPr id="(\d+)"[\s\S]*?<\/hh:paraPr>/g)) {
    const ls = m[0].match(/<hh:lineSpacing type="(\w+)" value="(\d+)"/);
    const it = m[0].match(/<hp:case[\s\S]*?<hc:intent value="(-?\d+)"/) || m[0].match(/<hc:intent value="(-?\d+)"/);
    paraLS[m[1]] = { ...(ls ? { type: ls[1], value: +ls[2] } : { type: "PERCENT", value: 160 }), hang: Math.max(0, it ? -it[1] : 0) };
  }
  const textW = (t, h) => { let w = 0; for (const ch of t) w += /[\u1100-\u11FF\u3130-\u318F\uAC00-\uD7AF\u4E00-\u9FFF\u3000-\u303F\uFF00-\uFFEF○●□■◦※·]/.test(ch) ? h : h * 0.5; return w; };
  // 안에 다른 칸이 없는 칸만 (겹친 표는 바깥 칸을 건드리지 않음)
  return sec.replace(/<hp:tc\b(?:(?!<hp:tc\b)[\s\S])*?<\/hp:tc>/g, (tc) => {
    if (/<hp:linesegarray>/.test(tc) || /<hp:tbl\b/.test(tc)) return tc;
    // 문단 하나짜리 칸은 웹 편집기도 제대로 그린다 → 건드리지 않음(한글이 우리 어림값을 그대로 믿기 때문)
    if ((tc.match(/<hp:p\b/g) || []).length < 2) return tc;
    const cw = +((tc.match(/<hp:cellSz width="(\d+)"/) || [])[1] || 0);
    const mg = tc.match(/<hp:cellMargin left="(\d+)" right="(\d+)"/);
    const avail = Math.max(1000, cw - (mg ? +mg[1] + +mg[2] : 1020));
    let y = 0;
    return tc.replace(/(<hp:p\b[^>]*paraPrIDRef="(\d+)"[^>]*>)([\s\S]*?)(<\/hp:p>)/g, (all, open, pid, body, close) => {
      const cid = (body.match(/charPrIDRef="(\d+)"/) || [])[1];
      const h = charH[cid] || 1000;
      const ls = paraLS[pid] || { type: "PERCENT", value: 160, hang: 0 };
      const hang = ls.hang < avail / 2 ? ls.hang : 0;  // 내어쓰기: 둘째 줄부터 글머리 뒤에 맞춤
      const spacing = ls.type === "PERCENT" ? Math.round(h * (ls.value - 100) / 100) : Math.max(0, ls.value - h);
      const text = [...body.matchAll(/<hp:t>([^<]*)<\/hp:t>/g)].map((m) => m[1].replace(/&(lt|gt|amp|quot|apos);/g, "x")).join("");
      // 줄 나눔 어림: 낱말(띄어쓰기) 단위로 칸 폭을 넘으면 다음 줄 (한글의 어절 단위 나눔과 같게)
      const starts = [0]; let w = 0, pos = 0;
      for (const word of text.split(/(?<= )/)) {
        if (w > 0 && w + textW(word.trimEnd(), h) > avail - (starts.length > 1 ? hang : 0)) { starts.push(pos); w = 0; }
        w += textW(word, h); pos += word.length;
      }
      const segs = starts.map((tp, li) => { const s = `<hp:lineseg textpos="${tp}" vertpos="${y}" vertsize="${h}" textheight="${h}" baseline="${Math.round(h * 0.85)}" spacing="${spacing}" horzpos="${li ? hang : 0}" horzsize="${avail - (li ? hang : 0)}" flags="393216"/>`; y += h + spacing; return s; });
      return open + body + `<hp:linesegarray>${segs.join("")}</hp:linesegarray>` + close;
    });
  });
}

// 다른 HWPX의 그림(BinData)을 이 문서로 복사: 겹치지 않는 imageN 이름을 주고 content.hpf에 올린 뒤 본문의 참조를 바꾼다
async function copyBinData(zip, bz, xml) {
  const hpfName = "Contents/content.hpf";
  const src = bz.file(hpfName) ? await bz.file(hpfName).async("string") : "";
  if (!zip.file(hpfName) || !src) return xml;
  let hpf = await zip.file(hpfName).async("string");
  const used = new Set([...hpf.matchAll(/<opf:item id="image(\d+)"/g)].map((m) => +m[1]).concat(Object.keys(zip.files).map((n) => +((n.match(/^BinData\/image(\d+)\./) || [])[1] || 0))));
  let next = Math.max(0, ...used) + 1;
  const ren = [];
  for (const m of src.matchAll(/<opf:item\b[^>]*\bid="([^"]+)"[^>]*\bhref="(BinData\/[^"]+)"[^>]*\/>/g)) {
    const [item, id, href] = m;
    if (!xml.includes(`binaryItemIDRef="${id}"`) || !bz.file(href)) continue;
    const ext = href.slice(href.lastIndexOf("."));
    const nid = "image" + next++, nhref = "BinData/" + nid + ext;
    zip.file(nhref, await bz.file(href).async("uint8array"));
    hpf = hpf.replace("</opf:manifest>", item.replace(`id="${id}"`, `id="${nid}"`).replace(`href="${href}"`, `href="${nhref}"`) + "</opf:manifest>");
    // 바로 바꾸면 image1→image2, image2→image3 처럼 겹칠 수 있어 임시 이름을 거친다
    xml = xml.split(`binaryItemIDRef="${id}"`).join(`binaryItemIDRef="@@BIN${ren.length}@@"`);
    ren.push(nid);
  }
  ren.forEach((nid, i) => { xml = xml.split(`binaryItemIDRef="@@BIN${i}@@"`).join(`binaryItemIDRef="${nid}"`); });
  zip.file(hpfName, hpf);
  return xml;
}

// 사진(JPEG)을 문서에 담는다: photos = [{ bytes, w, h } | null] (사진 칸 순서) → [{ id, w, h } | null]
async function addPhotos(zip, photos) {
  if (!photos?.some(Boolean)) return [];
  const name = "Contents/content.hpf", items = [];
  let hpf = await zip.file(name).async("string"), n = Math.max(0, ...[...hpf.matchAll(/<opf:item id="image(\d+)"/g)].map((m) => +m[1]));
  const out = photos.map((f) => {
    if (!f) return null;
    const id = "image" + ++n;
    zip.file(`BinData/${id}.jpg`, f.bytes);
    items.push(`<opf:item id="${id}" href="BinData/${id}.jpg" media-type="image/jpg" isEmbeded="1"/>`);
    return { id, w: f.w, h: f.h };
  });
  zip.file(name, hpf.replace("</opf:manifest>", items.join("") + "</opf:manifest>"));
  return out;
}

// ───────────── 입구 ─────────────
export async function fillTemplate(JSZip, templateBytes, md, opts = {}) {
  const zip = await JSZip.loadAsync(templateBytes);
  const secName = Object.keys(zip.files).filter((n) => /^Contents\/section\d+\.xml$/.test(n)).sort()[0];
  const sec = await zip.file(secName).async("string");
  const header = new Header(await zip.file("Contents/header.xml").async("string"));
  const blocks = parseMd(md);
  // 부품 HWPX: { 참고: bytes, 절차3: bytes, 절차4: bytes }
  const blockData = {};
  for (const [name, v] of Object.entries(opts.blocks || {})) {
    const { bytes, idx } = v && v.bytes ? v : { bytes: v, idx: null };
    const bz = await JSZip.loadAsync(bytes);
    const bs = await bz.file("Contents/section0.xml").async("string");
    const ps = splitTopParas(bs);
    const first = idx != null ? ps[idx] : ps.find((p) => /<hp:tbl\b/.test(p.xml));
    if (first) blockData[name] = { header: await bz.file("Contents/header.xml").async("string"), para: first.xml };
  }
  // 표지·목차 양식(opts.front = { cover: bytes, toc: bytes, org, date, logo, pages }): 문단 전부와 그림을 이 문서로 옮긴다
  const frontData = {};
  const fr = opts.front || {};
  for (const k of ["cover", "toc"]) {
    if (!fr[k]) continue;
    const bz = await JSZip.loadAsync(fr[k]);
    let bs = await bz.file("Contents/section0.xml").async("string");
    if (k === "cover" && fr.logo === false) bs = bs.replace(/<hp:pic\b[\s\S]*?<\/hp:pic>/g, "");
    bs = await copyBinData(zip, bz, bs);
    frontData[k] = { header: await bz.file("Contents/header.xml").async("string"), paras: splitTopParas(bs).map((p) => p.xml) };
  }
  if (frontData.cover || frontData.toc) Object.assign(frontData, { org: fr.org, date: fr.date, pages: fr.pages });
  const photoData = await addPhotos(zip, opts.photos);
  const r = buildSection(sec, header, blocks, { ...opts, blockData, frontData, photoData });
  if (opts.onePage) r.xml = tighten(r.xml, header, opts.onePage.tight || 0, r.photoParas);
  zip.file(secName, addCellLinesegs(r.xml, header.xml));
  zip.file("Contents/header.xml", header.xml);
  // 다른 구역(section1..)은 견본 내용이라 지운다
  for (const n of Object.keys(zip.files)) if (/^Contents\/section\d+\.xml$/.test(n) && n !== secName) zip.remove(n);
  if (zip.file("Preview/PrvText.txt")) zip.file("Preview/PrvText.txt", blocks.map((b) => b.text || "").join("\r\n").slice(0, 1000));
  const out = await packZip(zip);
  return { bytes: out, scheme: r.scheme, chain: r.chain.map((c) => c.lead + (c.sym || "")), warnings: r.warnings, analysis: r.analysis };
}

export { Header, addCellLinesegs, assembleTable, buildTable, splitTopParas, stripLineseg, stripSecCtrl, textOf, setParaText, esc };


// HWPX는 mimetype이 맨 앞·무압축이어야 한다
async function packZip(zip) {
  const mt = zip.file("mimetype");
  if (mt) zip.file("mimetype", await mt.async("string"), { compression: "STORE" });
  return zip.generateAsync({ type: "uint8array", compression: "DEFLATE", mimeType: "application/hwp+zip" });
}

// ───────────── 부품 창고 (공문만들기 '내 견본 조합' 유형) ─────────────
// files: [{ name, bytes }] — 사용자가 넣은 HWPX들. 브라우저 안에서만 읽는다.
const BLOCK_ROLE = { 시간계획박스: "시간계획", 제목박스: "제목", 소제목박스: "장제목", 붙임박스: "붙임", 참고박스: "참고", "3단계절차박스": "절차3", "4단계절차박스": "절차4", 표박스: "표" };
export const PART_ROLES = ["제목", "장제목", "붙임", "표", "참고", "절차3", "절차4"];

async function readDoc(JSZip, bytes) {
  const zip = await JSZip.loadAsync(bytes);
  const secName = Object.keys(zip.files).filter((n) => /^Contents\/section\d+\.xml$/.test(n)).sort()[0];
  if (!secName) throw new Error("HWPX 본문(section0.xml)이 없습니다");
  return { zip, sec: await zip.file(secName).async("string"), header: await zip.file("Contents/header.xml").async("string") };
}

// 상자 하나짜리 문서(부품 파일)의 역할: 파일 이름 → 글자 → 모양으로 짐작
function guessBlockRole(name, xml) {
  const bk = name.replace(/\.hwpx$/i, "").replace(/^(부품_|blocks?_hwp__)/, "");
  if (BLOCK_ROLE[bk]) return BLOCK_ROLE[bk];
  // 이름 일부가 맞으면 긴 이름부터(소제목박스가 제목박스로 잡히지 않게)
  for (const k of Object.keys(BLOCK_ROLE).sort((a, b) => b.length - a.length)) if (bk.includes(k)) return BLOCK_ROLE[k];
  const t = textOf(xml);
  if (/참\s*고/.test(t)) return "참고";
  if (/붙\s*임/.test(t)) return "붙임";
  const steps = (t.match(/\d\s*단계/g) || []).length;
  if (steps >= 4) return "절차4";
  if (steps === 3) return "절차3";
  return null;
}

export async function extractParts(JSZip, files) {
  const docs = [], parts = [];
  for (const f of files) {
    let d;
    try { d = await readDoc(JSZip, f.bytes); } catch (e) { docs.push({ name: f.name, error: e.message }); continue; }
    const P = splitTopParas(d.sec);
    const add = (role, idx) => {
      if (idx == null || idx < 0 || !P[idx]) return;
      const id = f.name + "#" + idx;
      if (parts.some((p) => p.id === id)) return;
      parts.push({ id, role, file: f.name, idx, preview: textOf(P[idx].xml).replace(/\s+/g, " ").trim().slice(0, 40) });
    };
    const tbls = P.filter((p) => /<hp:tbl\b/.test(p.xml));
    const textParas = P.filter((p) => !/<hp:tbl\b/.test(p.xml) && textOf(p.xml).trim()).length;
    // 표 문단 하나에 글이 거의 없으면 부품 파일
    if (tbls.length === 1 && textParas <= 1) {
      const role = guessBlockRole(f.name, tbls[0].xml);
      if (role) add(role, P.indexOf(tbls[0]));
      docs.push({ name: f.name, block: true, role });
      continue;
    }
    try {
      const A = analyzeSection(d.sec, new Header(d.header));
      add("제목", A.titleIdx); add("장제목", A.chapterIdx); add("붙임", A.attachIdx); add("표", A.tableIdx);
      const chain = (A.paths.number.length >= A.paths.symbol.length ? A.paths.number : A.paths.symbol);
      docs.push({ name: f.name, base: chain.length > 0, levels: chain.length });
    } catch (e) { docs.push({ name: f.name, error: e.message }); }
  }
  return { docs, parts };
}

// 부품 하나만 든 HWPX(미리보기용): 원래 문서의 구역 설정을 두고 그 문단만 남긴다
export async function partPreviewHwpx(JSZip, bytes, idx) {
  const { zip, sec } = await readDoc(JSZip, bytes);
  const P = splitTopParas(sec);
  const secPrRuns = (P[0].xml.match(/<hp:run charPrIDRef="\d+"><hp:secPr\b[\s\S]*?<\/hp:secPr>(?:<hp:ctrl>(?:(?!<\/hp:ctrl>)[\s\S])*?<\/hp:ctrl>)*<\/hp:run>/) || [""])[0];
  let x = stripLineseg(P[idx].xml);
  if (idx !== 0) x = stripSecCtrl(x).replace(/^(<hp:p\b[^>]*>)/, `$1${secPrRuns.replace(/<hp:ctrl>(?:(?!<\/hp:ctrl>)[\s\S])*?<\/hp:ctrl>/g, (c) => (/<hp:colPr\b/.test(c) ? c : ""))}`);
  x = x.replace(/^(<hp:p\b[^>]*?)pageBreak="1"/, '$1pageBreak="0"');
  zip.file(Object.keys(zip.files).filter((n) => /^Contents\/section\d+\.xml$/.test(n)).sort()[0], sec.slice(0, P[0].s) + x + sec.slice(P[P.length - 1].e));
  for (const n of Object.keys(zip.files)) if (/^Contents\/section[1-9]\d*\.xml$/.test(n)) zip.remove(n);
  return packZip(zip);
}

// 바탕 문서 + 역할별 부품(picks: { 역할: "파일#번호" })으로 문서를 만든다
export async function composeDoc(JSZip, files, baseName, picks, md, opts = {}) {
  const byName = Object.fromEntries(files.map((f) => [f.name, f.bytes]));
  if (!byName[baseName]) throw new Error("바탕 문서를 고르세요");
  const blocks = {};
  for (const [role, id] of Object.entries(picks || {})) {
    if (!id) continue;
    const k = id.lastIndexOf("#");
    const file = id.slice(0, k), idx = +id.slice(k + 1);
    if (!byName[file]) continue;
    blocks[role] = { bytes: byName[file], idx };
  }
  return fillTemplate(JSZip, byName[baseName], md, { ...opts, blocks });
}
