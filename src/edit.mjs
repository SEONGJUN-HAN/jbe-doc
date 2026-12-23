// 고친 파일 이어받기: 사용자가 한글에서 손본 HWPX를 그대로 두고, 정한 글만 바꾼다(글꼴·크기·표·그림은 건드리지 않음).
// 하나라도 못 찾거나 여러 곳이면 아무것도 바꾸지 않고 알린다: 엉뚱한 숫자를 고치는 것보다 멈추는 편이 낫다.
import JSZip from "jszip";
import { addCellLinesegs, esc, splitTopParas, stripLineseg, textOf } from "./parts/engine.mjs";
import { findNumbers } from "./evidence.mjs";
import { chapterPages, layoutNotes, readLayout, readToc, tocMistakes } from "./layout.mjs";
import { validateHwpx } from "./validate.mjs";

const LEAF_P = /<hp:p\b[^>]*>(?:(?!<hp:p\b)[\s\S])*?<\/hp:p>/g;
const ENT = { "&lt;": "<", "&gt;": ">", "&amp;": "&", "&quot;": '"', "&apos;": "'" };
const cut = (s, n = 34) => { const t = s.replace(/\s+/g, " ").trim(); return t.length > n ? t.slice(0, n) + "…" : t; };
const around = (t, i, len) => cut((i > 14 ? "…" : "") + t.slice(Math.max(0, i - 14), i + len + 14), 60);

// 문단 XML → 글자마다 원래 자리 [{ ch, s, e }]. 글자 사이의 형광펜 같은 표시는 건너뛴다
function charsOf(p) {
  const out = [];
  for (const m of p.matchAll(/<hp:t(?:\s[^>]*)?>([\s\S]*?)<\/hp:t>/g)) {
    if (/^<hp:t\b[^>]*\/>/.test(m[0])) continue;
    const base = m.index + m[0].indexOf(">") + 1;
    for (const k of m[1].matchAll(/<[^>]+>|&(?:#x?[0-9a-fA-F]+|\w+);|[\s\S]/g)) {
      const s = base + k.index, e = s + k[0].length;
      if (k[0][0] === "<") {
        const tag = (k[0].match(/^<hp:(\w+)/) || [])[1], ch = { tab: "\t", lineBreak: "\n", fwSpace: " ", nbSpace: " " }[tag];
        if (ch) out.push({ ch, s, e });
      } else if (k[0][0] === "&" && k[0].length > 1) {
        const n = k[0].match(/^&#(x?)([0-9a-fA-F]+);/);
        out.push({ ch: n ? String.fromCharCode(parseInt(n[2], n[1] ? 16 : 10)) : ENT[k[0]] || "\uFFFD", s, e });
      } else out.push({ ch: k[0] === "\u00A0" ? " " : k[0], s, e });
    }
  }
  return out;
}
// 글자 a~b(b 앞까지)를 text로 바꾼 문단. 새 글은 첫 글자의 모양을 따른다
function splice(p, chars, a, b, text) {
  const ins = b > a ? chars[a].s : a > 0 ? chars[a - 1].e : chars[a].s;
  let out = p;
  for (let i = b - 1; i >= a; i--) out = out.slice(0, chars[i].s) + (i === a ? esc(text) : "") + out.slice(chars[i].e);
  return b > a ? out : p.slice(0, ins) + esc(text) + p.slice(ins);
}
// 숫자 중간에서 맞은 것은 다른 숫자다: '10%'를 찾는데 '110%'나 '3,10%'가 걸리면 안 된다
function wholeMatch(t, i, find) {
  const before = t.slice(0, i), after = t.slice(i + find.length);
  if (/^\d/.test(find) && /(?:\d|\d[.,])$/.test(before)) return false;
  return !(/\d$/.test(find) && /^(?:\d|[.,]\d)/.test(after));
}
function findAll(t, find) {
  const at = [];
  for (let i = t.indexOf(find); i >= 0; i = t.indexOf(find, i + find.length)) if (wholeMatch(t, i, find)) at.push(i);
  return at;
}

async function open(bytes) {
  const zip = await JSZip.loadAsync(bytes);
  const names = Object.keys(zip.files).filter((n) => /^Contents\/section\d+\.xml$/.test(n)).sort((a, b) => a.match(/\d+/)[0] - b.match(/\d+/)[0]);
  if (!names.length) throw new Error("본문을 찾지 못했습니다(암호가 걸렸거나 HWPX가 아님)");
  const secs = [];
  for (const n of names) secs.push({ name: n, xml: await zip.file(n).async("string") });
  return { zip, secs };
}
async function pack(zip) {
  const mt = zip.file("mimetype");
  if (mt) zip.file("mimetype", await mt.async("string"), { compression: "STORE" });
  return zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE", mimeType: "application/hwp+zip" });
}
const parasOf = (secs) => secs.flatMap((s) => (s.xml.match(LEAF_P) || []).map((p) => charsOf(p).map((c) => c.ch).join("")));

// 줄 위치: 한글이 다시 계산하도록 지우되, 손대지 않은 여러 문단 칸은 그대로 둔다(웹 편집기가 겹쳐 그리지 않게)
function relayout(xml, headerXml) {
  const x = xml.replace(/<hp:tc\b(?:(?!<hp:tc\b)[\s\S])*?<\/hp:tc>/g, (tc) => (/ jbeEdited="1"/.test(tc) || (tc.match(/<hp:p\b/g) || []).length < 2 ? tc : tc.replace(/<(\/?)hp:linesegarray>/g, "<$1hp:keepseg>")));
  return addCellLinesegs(stripLineseg(x).replace(/<(\/?)hp:keepseg>/g, "<$1hp:linesegarray>").replace(/ jbeEdited="1"/g, ""), headerXml);
}

// 합계 줄이 위 숫자의 합과 다른 칸. 합친 칸이 있는 표는 보지 않는다
function wrongTotals(secs) {
  const out = [];
  for (const s of secs) for (const tb of s.xml.match(/<hp:tbl\b(?:(?!<hp:tbl\b)[\s\S])*?<\/hp:tbl>/g) || []) {
    if (/(?:colSpan|rowSpan)="(?!1")\d+"/.test(tb)) continue;
    const rows = (tb.match(/<hp:tr\b[\s\S]*?<\/hp:tr>/g) || []).map((r) => (r.match(/<hp:tc\b[\s\S]*?<\/hp:tc>/g) || []).map((c) => textOf(c).trim()));
    if (rows.length < 4 || !/^(?:합\s*계|총\s*계|계)$/.test(rows.at(-1)[0] || "")) continue;
    const val = (t) => { const m = t.replace(/,/g, "").match(/^(\d+(?:\.\d+)?)\s*(?:천원|만원|원|명|개교|개|교|건|회|학급)?$/); return m ? +m[1] : null; };
    for (let c = 1; c < rows[0].length; c++) {
      const body = rows.slice(1, -1).map((r) => val(r[c] || "")), total = val(rows.at(-1)[c] || "");
      if (total === null || body.some((v) => v === null) || body.length < 2) continue;
      const sum = +body.reduce((a, b) => a + b, 0).toFixed(6), dec = /\.\d/.test(rows.map((r) => r[c]).join());
      if (sum !== total && !dec && !/평균|당|비율|률|%/.test(rows[0][c])) out.push({ key: `${rows[0].join()}#${c}`, say: `'${cut(rows[0][c], 14)}' 열의 합계가 ${rows.at(-1)[c]}인데 위 숫자의 합은 ${sum.toLocaleString("en-US")}` });
    }
  }
  return out;
}

/** 글자 바꾸기. changes: [{ find, replace, all }] → { buffer, done: [{ find, count }], notes } */
export async function replaceText(bytes, changes) {
  const { zip, secs } = await open(bytes), errors = [];
  if (secs.some((s) => /<hp:(?:insertBegin|deleteBegin)\b/.test(s.xml))) throw new Error("변경 내용 추적이 남아 있는 문서입니다. 한글에서 변경 내용을 모두 적용하거나 취소하고 저장한 뒤 다시 하세요");
  changes.forEach((c, i) => {
    if (!c.find.trim()) errors.push(`${i + 1}번: 찾을 글이 비어 있음`);
    if (/[\n\t]/.test(c.find + c.replace)) errors.push(`${i + 1}번: 한 문단 안의 글만 바꿀 수 있음(줄바꿈·탭 불가)`);
    if (c.find === c.replace) errors.push(`${i + 1}번: 바꿀 글이 찾을 글과 같음`);
  });
  if (errors.length) throw new Error("바꿀 내용을 고쳐 주세요\n- " + errors.join("\n- "));
  const before = wrongTotals(secs).map((x) => x.key), hits = changes.map(() => []);
  // 모두 처음 글에서 찾는다: 'A→B, B→C'를 함께 시켜도 이어서 바뀌지 않는다
  secs.forEach((s, si) => { let k = 0; for (const m of s.xml.matchAll(LEAF_P)) {
    const t = charsOf(m[0]).map((c) => c.ch).join("");
    changes.forEach((c, i) => { for (const at of findAll(t, c.find.replace(/\u00A0/g, " "))) hits[i].push({ si, k, at, len: c.find.length, t }); });
    k++;
  } });
  changes.forEach((c, i) => {
    const h = hits[i];
    if (!h.length) errors.push(`'${cut(c.find)}'을(를) 찾지 못함. read_jbe_report로 지금 글을 확인하고 그대로 적을 것`);
    else if (h.length > 1 && !c.all) errors.push(`'${cut(c.find)}'이(가) ${h.length}곳에 있음: ${h.slice(0, 5).map((x) => `"${around(x.t, x.at, x.len)}"`).join(", ")}. 앞뒤 글을 더 적어 한 곳만 가리키거나, 모두 바꾸려면 all: true`);
  });
  const flat = hits.flatMap((h, i) => h.map((x) => ({ ...x, i })));
  for (const a of flat) for (const b of flat) if (a.i < b.i && a.si === b.si && a.k === b.k && a.at < b.at + b.len && b.at < a.at + a.len) errors.push(`'${cut(changes[a.i].find)}'과(와) '${cut(changes[b.i].find)}'이(가) 같은 글자를 바꾸려 함`);
  if (errors.length) throw new Error("아무것도 바꾸지 않았습니다\n- " + [...new Set(errors)].join("\n- "));
  const header = await zip.file("Contents/header.xml").async("string");
  secs.forEach((s, si) => {
    let k = 0, touched = false;
    const x = s.xml.replace(LEAF_P, (p) => {
      const mine = flat.filter((h) => h.si === si && h.k === k).sort((a, b) => b.at - a.at); k++;
      if (!mine.length) return p;
      touched = true;
      for (const h of mine) {
        // 달라지는 글자만 바꿔 굵은 글씨 같은 모양을 지킨다
        const from = changes[h.i].find, to = changes[h.i].replace; let a = 0, z = 0;
        while (a < from.length && a < to.length && from[a] === to[a]) a++;
        while (z < from.length - a && z < to.length - a && from.at(-1 - z) === to.at(-1 - z)) z++;
        p = splice(p, charsOf(p), h.at + a, h.at + h.len - z, to.slice(a, to.length - z));
      }
      return p.replace(/^<hp:p\b/, '<hp:p jbeEdited="1"');
    });
    if (touched) { s.xml = relayout(x, header); zip.file(s.name, s.xml); }
  });
  const prv = zip.file("Preview/PrvText.txt");
  if (prv) { let t = await prv.async("string"); for (const c of changes) if (!c.all || findAll(t, c.find).length) t = t.split(c.find).join(c.replace); zip.file("Preview/PrvText.txt", t); }
  const buffer = await pack(zip), issues = await validateHwpx(buffer);
  if (issues.length) throw new Error("바꾼 파일이 HWPX 구조 검사를 통과하지 못함\n- " + issues.slice(0, 5).join("\n- "));
  const notes = [], now = parasOf(secs);
  for (const n of oldNumbers(changes)) {
    const left = now.flatMap((t) => findAll(t, n).map((i) => `"${around(t, i, n.length)}"`));
    if (left.length) notes.push(`바꾸기 전 숫자 '${n}'이(가) ${left.length}곳에 남아 있음: ${left.slice(0, 4).join(", ")}. 함께 바꿀 곳인지 확인`);
  }
  notes.push(...wrongTotals(secs).filter((x) => !before.includes(x.key)).map((x) => "표의 합계를 확인: " + x.say));
  return { buffer, done: changes.map((c, i) => ({ find: c.find, replace: c.replace, count: hits[i].length })), notes };
}
// 바꾸면서 사라진 숫자(단위까지). 한 자리 숫자는 우연히 같은 곳이 많아 단위가 있을 때만
function oldNumbers(changes) {
  return [...new Set(changes.flatMap((c) => { const to = findNumbers(c.replace).map((x) => x.text); return findNumbers(c.find).filter((x) => !to.includes(x.text) && (x.unit || x.value.length > 1)).map((x) => x.text); }))];
}
/** 딸린 파일(요약본 등)에 옛 글·옛 숫자가 남았는지 */
export async function leftovers(bytes, changes) {
  const now = parasOf((await open(bytes)).secs), out = [];
  for (const n of [...new Set([...changes.map((c) => c.find), ...oldNumbers(changes)])]) {
    const left = now.flatMap((t) => findAll(t, n).map((i) => `"${around(t, i, n.length)}"`));
    if (left.length) out.push(`'${cut(n)}' ${left.length}곳: ${left.slice(0, 4).join(", ")}`);
  }
  return out;
}

/** 바꾼 뒤 목차 쪽 번호를 본다. 번호가 적혀 있던 목차만, 한글로 두 번 확인해 모두 맞을 때만 고친다 → { buffer, notes, pages } */
export async function refreshToc(buffer, measure) {
  let L;
  try { L = await readLayout(await measure(buffer)); } catch (e) { return { buffer, notes: [`목차 쪽 번호와 모양을 확인하지 못함(${e.message}). 쪽이 밀렸는지 한글에서 확인`], pages: null }; }
  const wrong = tocMistakes(L), toc = readToc(L);
  if (!wrong.length) return { buffer, notes: layoutNotes(L), pages: null };
  const giveUp = { buffer, notes: [...wrong, ...layoutNotes(L)], pages: null };
  if (!toc || toc.rows.some((r) => r.page === null)) return giveUp;
  const got = chapterPages(L, toc.rows.map((r) => r.title));
  if (!got.pages) return giveUp;
  const { zip, secs } = await open(buffer);
  if (secs.length !== 1) return giveUp;
  const tops = splitTopParas(secs[0].xml), box = tops[toc.at];
  if (!box || textOf(box.xml) !== L.paras[toc.at].text) return giveUp;
  let i = 0;
  const x = box.xml.replace(LEAF_P, (p) => {
    const cs = charsOf(p), tab = cs.findIndex((c) => c.ch === "\t");
    if (tab < 0 || !/^\s*[Ⅰ-Ⅻ]\s*\./.test(cs.map((c) => c.ch).join(""))) return p;
    return splice(p, cs, tab + 1, cs.length, String(got.pages[i++]));
  });
  if (i !== got.pages.length) return giveUp;
  zip.file(secs[0].name, secs[0].xml.slice(0, box.s) + x + secs[0].xml.slice(box.e));
  const fixed = await pack(zip);
  try {
    const L2 = await readLayout(await measure(fixed));
    if (!tocMistakes(L2).length && L2.total === L.total && readToc(L2).rows.map((r) => r.page).join() === got.pages.join()) return { buffer: fixed, notes: layoutNotes(L2), pages: got.pages };
  } catch { /* 확인하지 못하면 고치지 않은 것을 돌려준다 */ }
  return giveUp;
}
