// 한글이 실제로 배치한 결과(한글이 저장한 HWPX의 줄 위치 + 한글이 알려 주는 쪽)를 읽어 목차 쪽 번호와 모양을 본다.
// 쪽 번호는 틀리면 안 된다: 어림값을 쓰지 않고, 서로 다른 두 방법이 모든 문단에서 같을 때만 믿는다.
import JSZip from "jszip";
import { splitTopParas, textOf } from "./parts/engine.mjs";

const flat = (s) => s.replace(/\s+/g, "");
const dec = (s) => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&");
const leafParas = (x) => x.match(/<hp:p\b[^>]*>(?:(?!<hp:p\b)[\s\S])*?<\/hp:p>/g) || [];
const segsOf = (x) => [...x.matchAll(/<hp:lineseg textpos="(\d+)" vertpos="(-?\d+)" vertsize="(\d+)"/g)].map((m) => ({ pos: +m[1], y: +m[2], h: +m[3] }));
const short = (s, n = 18) => { const t = s.replace(/\s+/g, " ").trim(); return t.length > n ? t.slice(0, n) + "…" : t; };

/** measureInHangul 결과 → { total, body(본문 높이), paras: [{ xml, text, table, segs, first, last, page, print }] }. first·last는 줄 위치로 센 쪽 */
export async function readLayout({ total, places, saved }) {
  const zip = await JSZip.loadAsync(saved);
  const names = Object.keys(zip.files).filter((n) => /^Contents\/section\d+\.xml$/.test(n));
  if (names.length !== 1) throw new Error("구역이 여러 개인 문서는 쪽을 확인하지 못함");
  const sec = await zip.file(names[0]).async("string");
  const n = (re) => +((sec.match(re) || [])[1] || 0);
  const mg = (sec.match(/<hp:pagePr\b[\s\S]*?<\/hp:pagePr>/) || [""])[0];
  const m = (k) => +((mg.match(new RegExp(`<hp:margin\\b[^>]*\\b${k}="(\\d+)"`)) || [])[1] || 0);
  const body = n(/<hp:pagePr\b[^>]*\bheight="(\d+)"/) - m("top") - m("bottom") - m("header") - m("footer");
  let page = 1, y = -1, end = 0;
  const paras = splitTopParas(sec).map((p, i) => {
    const table = /<hp:tbl\b/.test(p.xml);
    const segs = segsOf(p.xml.replace(/<hp:tbl\b[\s\S]*<\/hp:tbl>/g, ""));
    const out = { xml: p.xml, text: textOf(p.xml), table, segs, first: null, last: null, ...(places[i] || { page: null, print: null }) };
    for (const s of segs) {
      if (s.y <= y) page++;
      y = s.y; s.page = page; end = s.y + s.h;
      out.first ??= page; out.last = page;
    }
    // 사진이 든 표에는 한글이 줄 위치를 저장하지 않는다. 그 표만 한글이 알려 준 쪽을 따라가고(first는 비워 둠), 뒤 문단들은 다시 두 방법으로 맞춰 본다
    if (table && !segs.length && /<hp:pic\b/.test(p.xml) && out.page >= page) {
      y = out.page > page ? 0 : end; page = out.page;
      const h = +((p.xml.match(/<hp:sz width="\d+" widthRelTo="\w+" height="(\d+)"/) || [])[1] || 0);
      segs.push({ pos: 0, y, h, page }); end = y + h;
    }
    return out;
  });
  return { total, body, paras, last: page, count: places.length };
}

/** 두 방법이 다른 곳을 찾는다. null이면 모든 문단에서 같음 */
export function disagreement(L) {
  if (L.count !== L.paras.length) return `문단 수가 다름(${L.count}/${L.paras.length})`;
  if (L.last !== L.total) return `전체 쪽수가 다름(${L.last}/${L.total})`;
  const i = L.paras.findIndex((p) => p.first !== null && p.first !== p.page);
  return i < 0 ? null : `'${short(L.paras[i].text)}'의 쪽이 다름(${L.paras[i].first}/${L.paras[i].page})`;
}

const ROMAN = "ⅠⅡⅢⅣⅤⅥⅦⅧⅨⅩⅪⅫ";
/** 목차의 장 줄: { at, rows: [{ no, title, page(적힌 번호|null), lines }] }. 목차가 없으면 null */
export function readToc(L) {
  const at = L.paras.findIndex((p) => leafParas(p.xml).filter((q) => /<hp:tab\b/.test(q) && /^\s*[Ⅰ-Ⅻ]\s*\./.test(textOf(q))).length > 0);
  if (at < 0) return null;
  const rows = leafParas(L.paras[at].xml).filter((q) => /<hp:tab\b/.test(q)).map((q) => {
    const m = dec(textOf(q)).match(/^\s*([Ⅰ-Ⅻ])\s*\.\s*([^\t]*)\t\s*(.*?)\s*$/);
    return m && { no: m[1], title: m[2].trim(), page: m[3] === "" ? null : m[3], lines: segsOf(q).length };
  }).filter(Boolean);
  return { at, rows };
}
// 장 제목 띠는 '번호 칸 + 제목 칸'이라 글을 이으면 'Ⅱ추진 과제'가 된다
function chapterOf(L, from, row) {
  const want = flat(row.no + row.title), hit = L.paras.filter((p, i) => i > from && p.table && flat(dec(p.text)) === want);
  return hit.length === 1 ? hit[0] : null;
}

/** 목차에 적을 장별 인쇄 쪽 → { pages } 또는 { why }. 조금이라도 불확실하면 why */
export function chapterPages(L, titles) {
  const bad = disagreement(L);
  if (bad) return { why: bad };
  const toc = readToc(L);
  if (!toc || toc.rows.length !== titles.length) return { why: "목차의 장 수가 본문과 다름" };
  const pages = [];
  let prev = null;
  for (const [i, r] of toc.rows.entries()) {
    if (r.no !== ROMAN[i] || flat(r.title) !== flat(titles[i])) return { why: `목차의 '${short(r.title)}'이 본문 제목과 다름` };
    if (r.lines !== 1) return { why: `목차의 '${short(r.title)}'이 한 줄에 들어가지 않음` };
    const c = chapterOf(L, toc.at, r);
    if (!c) return { why: `본문에서 '${short(r.title)}' 장을 하나로 찾지 못함` };
    // 인쇄 번호 = 실제 쪽 - 앞 쪽(표지·목차). 한글이 준 인쇄 번호와 맞는지 본다
    if (c.print !== c.first - L.paras[toc.at].last) return { why: `'${short(r.title)}'의 인쇄 번호가 맞지 않음` };
    if (prev !== null && c.print < prev) return { why: "쪽 순서가 맞지 않음" };
    pages.push(prev = c.print);
  }
  return { pages };
}

/** 목차에 적힌 번호가 실제와 다른 줄(사용자가 고친 파일도 볼 수 있음) */
export function tocMistakes(L) {
  const toc = readToc(L);
  if (!toc || toc.rows.every((r) => r.page === null)) return [];
  if (disagreement(L)) return ["목차 쪽 번호가 맞는지 확인하지 못함. 직접 맞춰 볼 것"];
  return toc.rows.flatMap((r) => {
    const c = chapterOf(L, toc.at, r);
    if (!c) return [`목차의 '${short(r.title)}' 장을 본문에서 찾지 못함(제목을 고쳤으면 목차도 고칠 것)`];
    return String(c.print) === r.page ? [] : [`목차 쪽 번호가 틀림: '${short(r.title)}' ${r.page ?? "빈칸"} → ${c.print}`];
  });
}

// 문단의 마지막 줄 글과, 낱말 중간에서 끊겼는지. 탭·그림이 든 문단은 글자 위치를 셀 수 없어 건너뛴다
function lastLine(px) {
  const segs = segsOf(px);
  if (segs.length < 2 || /<hp:(tab|ctrl|pic|tbl|lineBreak|fwSpace|nbSpace)\b/.test(px)) return null;
  const t = dec(textOf(px)), p = segs.at(-1).pos;
  return p >= t.length ? null : { tail: t.slice(p).trim(), cut: !/\s/.test(t[p - 1] || " "), text: t };
}

/** 고치면 좋을 모양 목록. 쪽은 view_in_hangul 그림의 쪽(표지부터 셈) */
export function layoutNotes(L, limit = 12) {
  if (disagreement(L)) return [];
  const notes = [], toc = readToc(L), from = toc ? toc.at + 1 : 0, P = L.paras;
  for (let i = from; i < P.length; i++) {
    for (const q of P[i].table ? leafParas(P[i].xml) : [P[i].xml]) {
      const r = lastLine(q);
      const n = r && r.tail.replace(/[.,)\]]/g, "").length;
      if (r && n <= 2 && (!P[i].table || r.cut)) notes.push(`${P[i].table ? P[i].page : P[i].last}쪽: '${short(r.text)}'의 마지막 줄에 '${r.tail}'만 남음. 글을 조금 줄일 것`);
    }
  }
  const startPage = P[from]?.first ?? 1;
  for (let pg = startPage; pg <= L.total; pg++) {
    const on = P.flatMap((p) => p.segs.filter((s) => s.page === pg).map((s) => ({ ...s, blank: !p.table && !p.text.trim() && !/<hp:pic\b/.test(p.xml) }))).filter((s) => !s.blank);
    const used = on.length ? Math.max(...on.map((s) => s.y + s.h)) / L.body : 0;
    const next = P.find((p) => p.first === pg + 1 && (p.table || p.text.trim()));
    const forced = !next || /^<hp:p\b[^>]*pageBreak="1"/.test(next.xml);
    if (used < 0.25 && L.total > startPage) notes.push(`${pg}쪽: 거의 비어 있음(${Math.round(used * 100)}%)`);
    else if (!forced && used < 0.6) notes.push(`${pg}쪽: 아래가 비어 있음. 다음 '${short(next.text, 12)}'이 한 덩어리라 넘어감. 순서를 바꾸거나 나눌 것`);
    const real = P.filter((p) => p.first === pg && (p.table || p.text.trim())), end = real.at(-1);
    if (next && end && end.table && /rowCnt="1" colCnt="2"/.test(end.xml) && !forced && end.last === pg) notes.push(`${pg}쪽: 제목 '${short(end.text)}'만 쪽 끝에 남음`);
  }
  return notes.length > limit ? [...notes.slice(0, limit), `그 밖에 ${notes.length - limit}건 더 있음`] : notes;
}
