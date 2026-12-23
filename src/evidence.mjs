// 숫자의 근거: 원고에 적은 표시({출처}·{계산}·{제안})를 모아 출처표를 만들고, 표시가 없는 숫자와 빈칸(○○)을 찾는다.
// 표시는 보고서에 찍히지 않는다. 도구는 근거를 짐작해 채우지 않는다: 원고에 적힌 것만 옮기고, 없으면 없다고 알린다.
import { existsSync, readFileSync } from "node:fs";
import { extname, isAbsolute } from "node:path";
import { nums, readReport } from "./read.mjs";

const TAG = /\{\s*(?:(출처|계산)\s*:\s*([^{}]+?)|(제안)\s*(?::\s*([^{}]*?))?|자료\s+([^\s:{}]+)\s*:\s*([^{}]+?))\s*\}/g;
const ROMAN = "ⅠⅡⅢⅣⅤⅥⅦⅧⅨⅩⅪⅫ";
const UNIT = /^\s?(%p|%|퍼센트|천원|만원|백만원|억원|원|건|명|개교|개소|개월|개|교(?![사육직원실과무])|학급|시간|회|일|분|배|곳|종|대|년|점|권|팀|주|인)/;
// 근거를 물을 숫자가 아닌 것: 날짜·연도·달·시각·조문·차례·전화·영문에 붙은 번호
const SKIP = [
  /\d{2,3}-\d{3,4}-\d{4}/g, /\d{1,2}:\d{2}/g,
  /(?<!\d)\d{4}\.\s*(?:\d{1,2}|○+)\.(?:\s*(?:\d{1,2}|○+)\.)?(?:\([월화수목금토일]\))?(?:\s*[~∼～]\s*(?:\d{4}\.\s*)?(?:\d{1,2}\.\s*){1,2})?/g,
  /(?<![\d,.])(?:19|20)\d{2}\s*(?:학년도|년도|년)/g, /(?<![\d,.])(?:19|20)\d{2}(?![\d,]|\.\d|\s?(?:%|명|건|개|원|천원|만원|교(?![사육직원실과무])|학급|회|권|점))/g,
  /(?<!\d)\d{1,2}월\s*\d{1,2}일/g, /(?<!\d)\d{1,2}(?:\s*[~∼～,·]\s*\d{1,2})*월/g,
  /제\s*\d+/g, /\d+(?:조|항|호)(?:의\s*\d+)?(?![가-힣])/g, /\d+\s?(?:학년|학기|분기|단계|차시?|급|쪽|반)(?![가-힣]*율)/g,
  /\d+대(?=\s*(?:핵심|중점|추진|역점|과제))/g, /[A-Za-z][A-Za-z.]*-?\d+/g, /^\s*(?:[-*+]\s+)?\d+[.)]\s/g,
];
const mask = (s) => SKIP.reduce((t, re) => t.replace(re, (m) => "\u0001".repeat(m.length)), s);
/** 글에서 근거가 필요한 숫자: [{ at, end, value, text }] */
export function findNumbers(s) {
  const t = mask(s);
  return [...t.matchAll(/(?<![\d.,])(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?/g)].map((m) => {
    const u = (t.slice(m.index + m[0].length).match(UNIT) || [""])[0];
    return { at: m.index, end: m.index + m[0].length, value: m[0].replace(/,/g, ""), unit: u.trim(), text: m[0] + u.trim() };
  });
}

/** 간단한 셈(+ - × ÷ * / 괄호)만 한다. 못 읽는 식이면 null */
export function calc(expr) {
  const s = expr.replace(/,/g, "").replace(/[×xX]/g, "*").replace(/÷/g, "/").replace(/[−–]/g, "-").replace(/(\d)\s*(?:천원|만원|원|건|명|개교|개|교|학급|회|일|시간)/g, "$1").replace(/\s+/g, "");
  if (!/^[\d.+\-*/()%]+$/.test(s)) return null;
  let i = 0;
  const atom = () => {
    if (s[i] === "-") { i++; return -atom(); }
    if (s[i] === "(") { i++; const v = sum(); if (s[i++] !== ")") throw 0; return pct(v); }
    const m = s.slice(i).match(/^\d+(?:\.\d+)?/); if (!m) throw 0;
    i += m[0].length; return pct(+m[0]);
  };
  const pct = (v) => (s[i] === "%" ? (i++, v / 100) : v);
  const mul = () => { let v = atom(); while (s[i] === "*" || s[i] === "/") { const o = s[i++], w = atom(); v = o === "*" ? v * w : v / w; } return v; };
  const sum = () => { let v = mul(); while (s[i] === "+" || s[i] === "-") { const o = s[i++], w = mul(); v = o === "+" ? v + w : v - w; } return v; };
  try { const v = sum(); return i === s.length && Number.isFinite(v) ? v : null; } catch { return null; }
}
// 적힌 숫자의 자릿수까지 반올림해 같은지. 비율은 0.214와 21.4%를 모두 받는다
function sameValue(v, n) {
  const d = (n.value.split(".")[1] || "").length, near = (x) => Math.abs(Math.abs(x) - +n.value) <= 0.5 * 10 ** -d + 1e-9;
  return near(v) || (/%/.test(n.unit) && near(v * 100));
}

// 긴 문장은 숫자가 있는 앞뒤만 보여 준다(낱말 가운데서 끊지 않음)
function around(text, at) {
  const lead = text.match(/^\s*[-*+>※○·]?\s*/)[0].length, t = text.slice(lead).replace(/\*\*/g, "  "), p = at - lead;
  let a = Math.max(0, p - 16), b = Math.min(t.length, p + 20);
  if (a) a = t.indexOf(" ", a) + 1 || a; if (a > p) a = p;
  if (b < t.length) { const e = t.lastIndexOf(" ", b); if (e > p + 4) b = e; }
  return (a ? "…" : "") + t.slice(a, b).replace(/\s+/g, " ").trim() + (b < t.length ? "…" : "");
}
const cut = (s, n = 30) => { const t = s.replace(/\*\*/g, "").replace(/\s+/g, " ").trim(); return t.length > n ? t.slice(0, n) + "…" : t; };

/** 원고 → { md(표시를 뺀 원고, 줄 수 그대로), errors, items, blanks, sources, tagged } */
export function splitEvidence(raw) {
  const lines = raw.split("\n"), errors = [], items = [], blanks = [], sources = new Map(), uses = [];
  // 자료 이름 풀이를 먼저 모은다
  lines.forEach((l, i) => { for (const m of l.matchAll(TAG)) if (m[5]) {
    const [title, file] = m[6].split(/\s+@\s+/);
    if (sources.has(m[5])) errors.push(`${i + 1}행: 자료 '${m[5]}'를 두 번 적음`);
    if (file && !isAbsolute(file.trim())) errors.push(`${i + 1}행: 자료 '${m[5]}'의 파일은 절대 경로로 적을 것`);
    sources.set(m[5], { key: m[5], title: title.trim(), file: file?.trim() || null });
  } });
  let chap = 0, sub = 0, place = "개요", box = null, head = null, block = [], open = null;
  const md = lines.map((line, i) => {
    const n = i + 1, tags = [];
    let text = "", last = 0;
    for (const m of line.matchAll(TAG)) {
      text += line.slice(last, m.index).replace(/[ \t]+$/, ""); last = m.index + m[0].length;
      if (m[5]) continue;
      const kind = m[1] || m[3], body = (m[2] || m[4] || "").trim(), tag = { at: text.length, kind, body, n };
      if (kind === "출처") {
        const [src, page, base] = body.split(/\s*;\s*/);
        const s = sources.get(src);
        if (!s && src.length <= 2) errors.push(`${n}행: 자료 '${src}'의 풀이가 없음. "{자료 ${src}: 문서 제목}" 한 줄을 적을 것`);
        Object.assign(tag, { source: s || { key: null, title: src, file: null }, page: page || "", base: base || "" });
        uses.push(tag.source);
      }
      if (kind === "계산" && calc(body) === null) errors.push(`${n}행: 계산식 '${body}'을 읽지 못함. 숫자와 + - × ÷ ( )만 쓸 것`);
      tags.push(tag);
    }
    text += line.slice(last);
    if (/\{\s*(?:출처|계산|제안|자료)/.test(text)) errors.push(`${n}행: 근거 표시를 읽지 못함 '${cut(text.slice(text.search(/\{\s*(?:출처|계산|제안|자료)/)), 24)}'. "{출처: 문서; 쪽; 기준}", "{계산: 식}", "{제안}" 꼴로 적을 것`);
    const only = !text.trim() && tags.length;
    // 표시만 있는 줄은 바로 앞 덩어리(표·상자·한 줄)에서 아직 표시가 없는 숫자 전부에 붙는다
    if (only) {
      const left = block.filter((x) => !x.tag);
      if (!block.length) errors.push(`${n}행: 근거 표시를 붙일 앞 내용이 없음`);
      if (tags[0].kind === "계산") errors.push(`${n}행: 계산 표시는 해당 숫자 바로 뒤에 적을 것`);
      for (const x of left) x.tag = tags[0];
      return "";
    }
    if (line.trim() && !text.trim()) return "";      // 자료 풀이만 있는 줄
    if (!text.trim()) { if (!box) open = null; return text; }
    let m;
    if ((m = text.match(/^\s*:::\s*(.*)$/))) { if (m[1]) { box = m[1]; block = []; } else box = null; open = null; head = null; return text; }
    if (/^#/.test(text)) {
      if ((m = text.match(/^#{1,2}\s*붙\s*임\s*(\d*)/))) { place = `붙임 ${m[1]}`.trim(); sub = -99; }
      else if (/^##\s/.test(text)) { chap++; sub = 0; place = ROMAN[chap - 1] || String(chap); }
      else if (/^###\s/.test(text) && sub >= 0) { sub++; place = `${ROMAN[chap - 1] || chap}-${sub}`; }
      block = []; open = null; head = null;
      if (tags.length) errors.push(`${n}행: 제목 줄에는 근거 표시를 적지 않음`);
      return text;
    }
    const row = /^\s*\|/.test(text), bare = text.replace(/^\s*[○◯]\s+/, "");
    if (/[○◯]{2}|[○◯](?=\s*[가-힣.\d])/.test(bare)) blanks.push({ n, place, text: cut(bare.replace(/^\s*[-*+>]\s+/, "").replace(/^\s*\||\|\s*$/g, "").replace(/\s*\|\s*/g, " / "), 40) });
    if (/^\s*\|(?:\s*:?-{2,}:?\s*\|)+\s*$/.test(text)) return text;
    if (row && open !== "table") { head = text.trim().replace(/^\||\|$/g, "").split("|").map((c) => c.trim()); block = []; open = "table"; return text; }   // 표 머리
    if (!row && !box) { block = []; open = null; head = null; }
    if (box && /^(?:추진\s*)?일정|^시간|^일과|^세부\s*일정/.test(box)) return text;
    // 숫자마다: 뒤에 오는 첫 표시가 그 숫자의 근거. 칸(|)을 넘지 않는다. 계산과 제안은 바로 앞 숫자(제안은 "5~10%"의 범위까지)에만 붙는다
    const cells = row ? text.trim().replace(/^\||\|$/g, "").split("|").map((c) => c.trim()) : null;
    const label = row ? cells[0] : box && text.includes("|") ? text.split("|")[0].trim() : "";
    const found = findNumbers(text).map((x) => {
      const c = row ? text.slice(0, x.at).split("|").length - 2 : -1;
      const unit = x.unit || (row && c > 0 && (head?.[c] || "").match(/\((%|천원|만원|원|명|건|개|교|학급|회)\)/)?.[1]) || (/^예산/.test(box || "") && text.slice(x.at).indexOf("|") < 0 ? "천원" : "");
      return { ...x, unit, n, place, col: row && c > 0 ? cut(head?.[c] || "", 14) : "", row: label ? cut(label, 20) : "", line: around(text, x.at), tag: null };
    });
    for (const [k, t] of tags.entries()) {
      const from = Math.max(k ? tags[k - 1].at : 0, row || box ? text.lastIndexOf("|", t.at - 1) + 1 : 0), mine = found.filter((x) => !x.tag && x.end <= t.at && x.at >= from);
      if (t.kind === "계산") {
        const x = mine.at(-1);
        if (!x) { errors.push(`${n}행: 계산 표시 앞에 숫자가 없음`); continue; }
        x.tag = t; const v = calc(t.body);
        if (v !== null && !sameValue(v, x)) x.wrong = +v.toFixed(4);
      } else {
        const near = mine.at(-1), pair = mine.at(-2);
        const range = pair && /^[^\d|]{0,4}[~∼～][^\d|]*$/.test(text.slice(pair.end, near.at));
        for (const x of t.kind === "제안" ? mine.slice(range ? -2 : -1) : mine) x.tag = t;
        if (!mine.length) errors.push(`${n}행: '${t.kind}' 표시 앞에 근거를 붙일 숫자가 없음(날짜·연도·달은 세지 않음)`);
      }
    }
    items.push(...found); block.push(...found);
    return text;
  }).join("\n");
  // 같은 숫자가 다시 나오면 앞의 근거를 따른다. 우연히 같을 수 있는 짧은 숫자는 단위까지 같아야 하고, 단위가 없으면 따르지 않는다
  const known = new Map(), key = (x) => +x.value + x.unit;
  for (const x of items) if (x.tag && x.wrong === undefined) {
    const k = known.get(key(x));
    known.set(key(x), k === undefined ? x : k && k.tag.kind === x.tag.kind && k.tag.source === x.tag.source ? k : null);   // 근거가 엇갈리면 따르지 않음
  }
  for (const x of items) if (!x.tag && solid(x)) { const k = known.get(key(x)); if (k) { x.tag = k.tag; x.same = k; } }
  return { md, errors, items, blanks, sources: [...sources.values(), ...uses].filter((x, i, a) => uses.includes(x) && a.indexOf(x) === i), unused: [...sources.values()].filter((s) => !uses.includes(s)), tagged: items.some((x) => x.tag && !x.same) };
}
// 다른 숫자와 우연히 같기 어려운 숫자: 세 자리 이상이거나 소수
const solid = (x) => x.value.replace(".", "").replace(/^0+/, "").length >= 3 || (x.value.includes(".") && !!x.unit);

/** 자료 파일(.hwpx·.md·.txt)이 있으면 숫자가 실제로 들어 있는지 본다. x.found: true|false|"short"|undefined */
export async function checkFiles(ev) {
  const problems = [];
  for (const s of ev.sources) {
    if (!s.file) continue;
    let have;
    try {
      if (!existsSync(s.file)) throw new Error("파일이 없음");
      const ext = extname(s.file).toLowerCase();
      if (![".hwpx", ".md", ".txt"].includes(ext)) throw new Error("hwpx·md·txt만 대조할 수 있음");
      have = new Set(nums(ext === ".hwpx" ? await readReport(s.file) : readFileSync(s.file, "utf8")));
    } catch (e) { problems.push(`자료 '${s.title}' 파일을 대조하지 못함(${e.message})`); continue; }
    for (const x of ev.items) if (x.tag?.source === s) x.found = have.has(String(+x.value)) ? (solid(x) ? true : "short") : false;
  }
  return problems;
}

const list = (a, n = 8) => a.slice(0, n).join(", ") + (a.length > n ? ` 외 ${a.length - n}건` : "");
/** 만든 뒤 알려 줄 말 */
export function evidenceNotes(ev) {
  const w = [], none = ev.items.filter((x) => !x.tag), at = (x) => `${x.text}(${x.n}행)`;
  if (ev.tagged) {
    for (const x of ev.items.filter((x) => x.wrong !== undefined)) w.push(`계산이 맞지 않음: ${x.n}행 ${x.text}, 식 '${x.tag.body}'의 값은 ${x.wrong}`);
    const lost = ev.items.filter((x) => x.found === false);
    if (lost.length) w.push(`자료 파일에서 찾지 못한 숫자: ${list(lost.map(at))}. 잘못 옮겼는지 확인`);
    if (none.length) w.push(`출처를 적지 않은 숫자 ${none.length}개: ${list(none.map(at))}`);
    const prop = ev.items.filter((x) => x.tag?.kind === "제안");
    if (prop.length) w.push(`제안값 ${prop.length}개(확인된 사실이 아님): ${list(prop.map(at))}`);
    const vague = [...new Set(ev.items.filter((x) => x.tag?.kind === "출처" && !x.same).map((x) => x.tag))].filter((t) => !t.page || !t.base);
    if (vague.length) w.push(`쪽이나 기준 연도를 적지 않은 출처 ${vague.length}곳: ${list(vague.map((t) => `${t.n}행`))}`);
    if (ev.unused.length) w.push(`쓰이지 않은 자료: ${list(ev.unused.map((s) => s.key))}`);
  } else if (none.length) w.push(`숫자 ${none.length}개에 출처 표시가 없음. 근거를 남기려면 list_jbe_parts의 [숫자의 근거]대로 적을 것`);
  if (ev.blanks.length) w.push(`채울 빈칸 ${ev.blanks.length}곳: ${list(ev.blanks.map((b) => `${b.n}행 '${cut(b.text, 18)}'`), 6)}`);
  return w;
}

/** 출처표 원고(마크다운). 보고서와 같은 엔진으로 만든다 */
export function evidenceTable(ev, title) {
  const cell = (s) => String(s).replace(/\|/g, "/").replace(/\*\*/g, "").replace(/\s+/g, " ").trim() || " ";
  const table = (h, rows) => [h, h.map(() => "---"), ...rows].map((r) => `| ${r.map((c, i) => (r[0] === "---" ? c : cell(c))).join(" | ")} |`).join("\n");
  // 원고에서 붙인 자료 이름(가·나…)을 그대로 쓰고, 이름 없이 적은 자료에는 남은 글자를 준다
  const names = new Map(ev.sources.filter((s) => s.key).map((s) => [s, s.key])), left = [..."가나다라마바사아자차카타파하"].filter((c) => ![...names.values()].includes(c));
  for (const s of ev.sources) if (!names.has(s)) names.set(s, left.shift() || String(names.size + 1));
  const no = (s) => names.get(s);
  // 긴 표는 한글이 통째로 다음 쪽으로 넘겨 빈 자리가 생기므로 나눠 놓는다
  const split = (h, rows, n = 10) => { const out = []; for (let i = 0; i < rows.length; i += n) out.push(table(h, rows.slice(i, i + n))); return out.join("\n\n"); };
  // 같은 줄에서 같은 근거를 쓰는 숫자는 한 행으로 묶는다
  const rows = (pick) => {
    const g = new Map();
    for (const x of ev.items.filter(pick)) { const k = x.n + "/" + ev.items.findIndex((y) => y.tag === x.tag) + (x.wrong ?? ""); if (!g.has(k)) g.set(k, []); g.get(k).push(x); }
    return [...g.values()];
  };
  const what = (g) => (g[0].row ? g[0].row : g[0].line), val = (g) => g.map((x) => (x.col && !/^(?:주요 )?내용$|방법$/.test(x.col) ? `${x.col} ${x.text}` : x.text)).join(", ");
  const state = (g) => (g.some((x) => x.found === false) ? `못 찾음: ${g.filter((x) => x.found === false).map((x) => x.text).join(", ")}` : g.every((x) => x.found === undefined) ? "파일 없음" : g.some((x) => x.found === "short") ? (g.some((x) => x.found === true) ? "있음(짧은 숫자는 직접 확인)" : "직접 확인") : "있음");
  const src = rows((x) => x.tag?.kind === "출처"), cal = rows((x) => x.tag?.kind === "계산"), pro = rows((x) => x.tag?.kind === "제안"), non = rows((x) => !x.tag);
  const files = ev.sources.some((s) => s.file), cnt = (f) => ev.items.filter(f).length + "개";
  const out = [`# ${title.replace(/\*\*/g, "")} 숫자 출처표`, "> 보고서에 쓴 숫자의 근거와 제안값, 채울 빈칸을 확인할 수 있도록 정리하고자 함", "", "## 한눈에 보기",
    table(["구분", "수", "뜻"], [["출처 있음", cnt((x) => x.tag?.kind === "출처"), "근거 문서를 적은 숫자"], ["계산", cnt((x) => x.tag?.kind === "계산"), "다른 숫자로 계산한 값. 식을 다시 계산해 맞춰 봄"],
      ["제안", cnt((x) => x.tag?.kind === "제안"), "작성자가 제안한 값. 확인된 사실이 아님"], ["출처 없음", cnt((x) => !x.tag), "근거를 적지 않은 숫자. 확인이 필요함"], ["빈칸", ev.blanks.length + "곳", "○○로 비워 둔 곳"]]),
    "", "※ 날짜·연도·시각·조문 번호는 세지 않음. 위치의 로마 숫자는 장, 뒤 숫자는 절 번호임"];
  if (ev.sources.length) out.push("", "## 근거 자료", table(["번호", "자료"], ev.sources.map((s) => [no(s), s.title])));
  if (src.length) out.push("", "## 출처가 있는 숫자", split(["위치", "내용", "숫자", "근거", "기준", "파일 대조"].slice(0, files ? 6 : 5), src.map((g) => [g[0].place, what(g), val(g), `${no(g[0].tag.source)}${g[0].tag.page ? " " + g[0].tag.page : ""}`, g[0].tag.base || "안 적음", state(g)].slice(0, files ? 6 : 5))));
  if (src.length && files) out.push("", "※ 파일 대조는 그 숫자가 자료의 글에 있는지만 본 것으로, 뜻까지 같은지는 사람이 확인해야 함");
  if (cal.length) out.push("", "## 계산한 숫자", split(["위치", "내용", "숫자", "계산식", "검산"], cal.map((g) => [g[0].place, what(g), val(g), g[0].tag.body, g[0].wrong !== undefined ? `다름(${g[0].wrong})` : "맞음"])));
  if (pro.length) out.push("", "## 제안한 값", split(["위치", "내용", "숫자", "제안 이유"], pro.map((g) => [g[0].place, what(g), val(g), g[0].tag.body || "안 적음"])));
  if (non.length) out.push("", "## 출처를 적지 않은 숫자", split(["위치", "내용", "숫자"], non.map((g) => [g[0].place, what(g), val(g)])));
  if (ev.blanks.length) out.push("", "## 채울 빈칸", split(["위치", "내용"], ev.blanks.map((b) => [b.place, b.text])));
  return out.join("\n") + "\n";
}
