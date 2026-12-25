// 가정통신문: 머리 상자(학교·번호·담당) + 제목 + 안내 글 + 학교장 이름, 필요하면 자르는 선 아래 회신서.
// 배치는 학교 누리집과 도교육청 지침의 가정통신문을 살펴 정했고, 글꼴·선·색은 깔끔 보고서와 같다.
import JSZip from "jszip";
import { addCellLinesegs, analyzeSection, assembleTable, buildTable, esc, Header, splitTopParas, stripLineseg, stripSecCtrl, TIGHT } from "./parts/engine.mjs";
import { PRESET_BLOCKS, PRESET_FILES } from "./parts/preset.mjs";
import { countPages, measureInHangul } from "./hangul.mjs";
import { layoutNotes, readLayout } from "./layout.mjs";
import { lintMarkdown } from "./lint.mjs";
import { readReport, strayNumbers } from "./read.mjs";
import { validateHwpx } from "./validate.mjs";

const GANADA = "가나다라마바사아자차카타파하";
const MARK = [(n) => `${n}.`, (n) => `${GANADA[n - 1]}.`, (n) => `${n})`, (n) => `${GANADA[n - 1]})`];
const HEAD = ["학교", "번호", "담당", "문의", "날짜", "교훈", "발신"];
const plain = (s) => s.replace(/\*\*/g, "");
const half = (s) => [...plain(s)].reduce((a, c) => a + (c.charCodeAt(0) < 128 ? 1 : 2), 0);
const cut = (s) => s.split("|").map((x) => x.trim());
const isRule = (c) => c.every((x) => /^:?-{2,}:?$/.test(x));

/** 원고 → { title, head, body: [...], reply: { title, rows, sign } | null, warnings } */
export function parseNotice(md) {
  const src = md.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n").split("\n"), errors = [], warnings = [], head = {}, body = [];
  let title = "", reply = null, inReply = 0;
  const table = (i) => { const rows = []; for (; i < src.length && /^\s*\|/.test(src[i]); i++) { const c = cut(src[i].trim().replace(/^\||\|$/g, "")); if (!isRule(c)) rows.push(c); } return { rows, i: i - 1 }; };
  for (let i = 0; i < src.length; i++) {
    const line = src[i].trimEnd(), t = line.trim(), n = i + 1;
    let m;
    if (!t) continue;
    if (/^:::/.test(t)) {
      if (t === ":::") { if (!inReply) errors.push(`${n}행: 여는 줄 없이 ':::'로 닫음`); inReply = 0; }
      else if (!(m = t.match(/^:::\s*회신서\s*(.*)$/))) errors.push(`${n}행: 가정통신문에서 쓰는 상자는 ':::회신서 제목'뿐임`);
      else if (reply) errors.push(`${n}행: 회신서는 하나만`);
      else { reply = { title: plain(m[1]).trim() || "회신서", rows: [], sign: ["보호자"] }; inReply = n; }
      continue;
    }
    if (inReply) {
      if (/^\|/.test(t)) { const r = table(i); i = r.i; reply.rows.push({ k: "table", rows: r.rows }); }
      else if ((m = t.match(/^선택\s*:\s*(.+)$/))) { const c = cut(m[1]).filter(Boolean); if (c.length < 3) errors.push(`${n}행: '선택: 물음 | 답 | 답'처럼 답을 둘 이상 적을 것`); else reply.rows.push({ k: "pick", label: c[0], options: c.slice(1) }); }
      else if ((m = t.match(/^(큰칸|칸)\s*:\s*(.+)$/))) { const c = cut(m[2]).filter(Boolean); if (c.length > 2 || (m[1] === "큰칸" && c.length > 1)) errors.push(`${n}행: 한 줄에 칸은 2개까지(큰칸은 1개)`); else reply.rows.push({ k: m[1] === "칸" ? "blank" : "big", labels: c }); }
      else if ((m = t.match(/^(개인정보|민감정보)\s*:\s*(.+)$/))) {
        const c = cut(m[2]);
        if (c.length !== 4 || c.some((x) => !x)) errors.push(`${n}행: '${m[1]}: 수집 항목 | 목적 | 보유 기간 | 거부하면 생기는 불이익' 네 가지를 모두 적을 것(개인정보 보호법 제15조제2항)`);
        else reply.rows.push({ k: "consent", kind: m[1], cells: c.slice(0, 3), refuse: c[3].replace(/\.$/, "") });
      }
      else if ((m = t.match(/^서명\s*:\s*(.+)$/))) reply.sign = m[1].split(/[,|·]/).map((x) => x.trim()).filter(Boolean);
      else if (/^(#|>)/.test(t)) errors.push(`${n}행: 회신서 안에는 '선택:', '칸:', '큰칸:', '개인정보:', '민감정보:', '서명:', 표, 짧은 글만 씀`);
      else reply.rows.push({ k: "text", text: t.replace(/^-\s+/, "") });
      continue;
    }
    if (reply) { errors.push(`${n}행: 회신서는 맨 끝에 둠. 안내 글은 회신서 앞으로`); continue; }
    if ((m = t.match(/^#\s+(.+)$/))) { if (title) errors.push(`${n}행: 제목은 하나만`); title = plain(m[1]).trim(); }
    else if (!body.length && (m = t.match(/^([가-힣]+)\s*:\s*(.+)$/)) && HEAD.includes(m[1])) head[m[1]] = plain(m[2]).trim();
    else if ((m = t.match(/^##\s+(.+)$/))) body.push({ k: "head", text: plain(m[1]).trim().replace(/^\d+\.\s*/, "") });
    else if (/^(#{3,}|>)/.test(t)) errors.push(`${n}행: 안내 글에는 '## 항목 제목', '- 내용', 표, '※ 참고', 문장만 씀`);
    else if (/^\|/.test(t)) { const r = table(i); i = r.i; body.push({ k: "table", rows: r.rows }); }
    else if (/^※/.test(t)) body.push({ k: "note", text: t.replace(/^※\s*/, "") });
    else if ((m = line.match(/^(\s*)-\s+(.+)$/))) {
      const d = Math.floor(m[1].replace(/\t/g, "  ").length / 2), prev = body.at(-1);
      const last = body.slice(body.findLastIndex((b) => b.k === "head") + 1).filter((b) => b.k === "item").at(-1);
      if (d > 2 || d > (last ? last.d + 1 : 0)) errors.push(`${n}행: 들여쓰기가 한 단계보다 깊음(한 단계에 공백 2칸, 세 단계까지)`);
      if (/^(?:\d{1,2}[.)]\s+(?!\d)|[가-하][.)]\s)/.test(m[2])) errors.push(`${n}행: 항목 기호(1. 가.)는 자동이니 쓰지 않음`);
      body.push({ k: "item", d, text: m[2].trim(), fresh: prev?.k === "text" });
    } else body.push({ k: "text", text: t });
  }
  if (inReply) errors.push(`${inReply}행 ':::회신서' 상자를 ':::'로 닫지 않음`);
  if (!title) errors.push("'# 제목' 줄이 없음");
  if (!body.some((b) => b.k === "text")) errors.push("인사말·안내 문장이 없음");
  for (const b of [...body, ...(reply?.rows || [])]) if (b.k === "table" && (b.rows.length < 2 || !b.rows[0].length)) errors.push("표는 머리 줄과 내용 줄이 있어야 함");
  if (/주민\s*등록\s*번호|주민번호/.test(JSON.stringify(reply || ""))) errors.push("주민등록번호는 법령에 근거가 있을 때만 받을 수 있어(개인정보 보호법 제24조의2) 회신서에 넣지 않음. 생년월일 등으로 바꿀 것");
  // 번호: 항목 제목이 둘 이상이면 제목이 1. 2., 그 아래가 가. 나.
  const heads = body.filter((b) => b.k === "head"), off = heads.length > 1 ? 1 : 0;
  let h = 0, cnt = [];
  body.forEach((b, i) => {
    if (b.k === "head") { b.pre = off ? `${++h}. ` : ""; cnt = []; }
    if (b.k === "text") cnt = [];
    if (b.k !== "item") return;
    cnt.length = b.d + 1; cnt[b.d] = (cnt[b.d] || 0) + 1;
    b.no = cnt[b.d];
    let alone = b.no === 1;
    for (let j = i + 1; alone && j < body.length && !["head", "text"].includes(body[j].k); j++) if (body[j].k === "item") { if (body[j].d < b.d) break; if (body[j].d === b.d) alone = false; }
    if (b.no > 14 && (b.d + off) % 2) errors.push(`'${plain(b.text).slice(0, 12)}…': 가~하 항목은 14개까지`);
    else b.pre = "  ".repeat(b.d + off) + (alone ? "" : MARK[b.d + off](b.no) + " ");
  });
  if (errors.length) throw new Error("가정통신문 원고를 고쳐 주세요\n- " + errors.join("\n- "));

  const all = body.map((b) => (b.rows ? b.rows.flat().join(" ") : b.text)).join("\n");
  if (!head.학교) warnings.push("학교 이름을 '○○학교'로 비워 둠");
  if (!head.날짜) warnings.push("날짜를 비워 둠(날짜: 2027. 3. 5.)");
  if (!head.문의 && !/문의|전화/.test(all)) warnings.push("문의할 곳이 없음. 담당 부서와 학교 전화번호를 적을 것");
  if (reply) {
    if (!/까지/.test(all)) warnings.push("회신서가 있는데 안내 글에 언제까지 내는지가 없음");
    const labels = reply.rows.flatMap((r) => (r.k === "pick" ? [r.label] : r.labels || (r.k === "table" ? r.rows[0] : []))).join(" "), has = (k) => reply.rows.some((r) => r.kind === k);
    if (/알레르기|질환|질병|건강|복용|장애|병력/.test(labels) && !has("민감정보")) warnings.push("건강에 관한 칸이 있음. 동의를 받아 모으는 것이면 다른 동의와 따로 '민감정보:' 줄을 둘 것(개인정보 보호법 제23조)");
    if (/연락처|전화|휴대|생년월일|주소|계좌|이메일/.test(labels) && !has("개인정보")) warnings.push("연락처 같은 개인정보를 받는 칸이 있음. 꼭 필요한 칸인지, '개인정보:' 동의 줄이 필요한지 확인할 것");
    if (reply.rows.some((r) => r.k === "consent") && !reply.sign.some((s) => /보호자|학부모|법정대리인/.test(s))) warnings.push("만 14세 미만 학생의 개인정보 동의는 보호자(법정대리인)가 해야 함. 서명에 보호자를 넣을 것");
  }
  warnings.push(...lintMarkdown(src.map((l) => (/^>/.test(l) ? "" : l)).join("\n")).filter((w) => !/개조식|명사형/.test(w)));
  return { title, head, body, reply, warnings };
}

const bytes = (k) => new Uint8Array(Buffer.from(PRESET_FILES[k], "base64")), S = "Contents/section0.xml";
async function part(role) {
  const [file, idx] = PRESET_BLOCKS[role], z = await JSZip.loadAsync(bytes(file)), raw = splitTopParas(await z.file(S).async("string"));
  return { header: await z.file("Contents/header.xml").async("string"), xml: stripSecCtrl(stripLineseg((idx != null ? raw[idx] : raw.find((p) => /<hp:tbl\b/.test(p.xml))).xml)) };
}

// 간격 단계: [줄 간격 %, 빈 줄 배율, 본문 글자, 회신서 칸 배율]. 넉넉한 것부터. 내용이 적은 통신문도 한 쪽을 거의 채우게 앞쪽 단계를 둔다
export const STEPS = [
  ...[1.6, 1.4, 1.25, 1.1, 1, 0.9, 0.8, 0.7, 0.6, 0.5, 0.4, 0.3, 0.2, 0.1].map((t) => [Math.min(210, Math.round(160 + 45 * t)), 1 + 2.4 * t, t > 0.75 ? 1400 : t > 0.35 ? 1300 : 1200, 1 + 0.9 * Math.min(1.3, t)]),
  ...TIGHT.slice(0, 4).map(([ls, air]) => [ls, air, 1200, 1]),   // 읽는 사람이 학부모라 142%보다 촘촘하게는 하지 않는다
];
// step: 안내 글의 간격 단계, replyStep: 회신서의 단계, apart: 회신서를 새 쪽에 둘지, only: "body"·"reply"면 그 부분만(쪽수 재기용)
export async function draw(N, { step, replyStep = step, apart, only }) {
  let [LS, air, F, tall] = STEPS[step];
  const zip = await JSZip.loadAsync(bytes("base"));
  const sec = await zip.file(S).async("string"), H = new Header(await zip.file("Contents/header.xml").async("string"));
  const A = analyzeSection(sec, H), P = splitTopParas(sec), rep = A.reps[A.paths.number[0] || A.paths.symbol[0]];
  const T = await part("표"), J = await part("제목"), tx = H.importFrom(T.header, T.xml), jx = H.importFrom(J.header, J.xml);
  // 글자: 본문 휴먼명조, 제목은 깔끔 보고서 제목과 같은 글꼴
  const thin = H._edit("charPr", "charProperties", rep.bodyCp, "thin", (c) => c.replace("<hh:bold/>", ""));
  const big = [...jx.matchAll(/charPrIDRef="(\d+)"/g)].map((m) => m[1]).sort((a, b) => H.height(b) - H.height(a))[0];
  const cp = (h, bold) => { const c = H.houseChar(thin, thin, h); return bold ? H.bold(c) : c; };
  const tcp = (h, color) => { const c = H.houseChar(big, big, h); return color ? H.textColor(c, color) : c; };
  const NAVY = "#0C1F76";
  // 줄이 낱말 가운데에서 넘어가지 않게
  const base = H._edit("paraPr", "paraProperties", H.shifted(rep.pp, -H.left(rep.pp)), "word", (p) => p.replace(/breakNonLatinWord="\w+"/, 'breakNonLatinWord="BREAK_WORD"'));
  const pp = (al = "JUSTIFY", intent = 0, ls = LS) => H.withIntent(H.align(H.houseLine(base, ls), al), intent);
  const runs = (text, c) => text.split("**").map((t, i) => (t ? `<hp:run charPrIDRef="${i % 2 ? H.bold(c) : c}"><hp:t>${esc(t)}</hp:t></hp:run>` : "")).join("") || `<hp:run charPrIDRef="${c}"/>`;
  const para = (text, c = cp(F), p = pp(), brk = 0) => `<hp:p id="2147483648" paraPrIDRef="${p}" styleIDRef="0" pageBreak="${brk ? 1 : 0}" columnBreak="0" merged="0">${runs(text, c)}</hp:p>`;
  const gap = (h) => para("", cp(Math.max(200, Math.round(h * air))), pp("LEFT", 0, 100));
  // 칸: 선은 '표' 부품과 같은 회색 얇은 선, 바깥 위아래만 굵게, 좌우 바깥은 없음
  const LINE = { thin: 'type="SOLID" width="0.12 mm" color="#808080"', thick: 'type="SOLID" width="0.5 mm" color="#404040"', navy: `type="SOLID" width="0.5 mm" color="${NAVY}"`, dash: 'type="DASH" width="0.12 mm" color="#404040"', none: 'type="NONE" width="0.12 mm" color="#000000"' };
  const bf0 = tx.match(/<hp:tc\b[^>]*borderFillIDRef="(\d+)"/)[1];
  const bf = (l, r, t, b, fill) => H.bfEdit(bf0, [l, r, t, b, fill].join(), (x) => {
    for (const [s, k] of [["left", l], ["right", r], ["top", t], ["bottom", b]]) x = x.replace(new RegExp(`<hh:${s}Border [^>]*/>`), `<hh:${s}Border ${LINE[k]}/>`);
    return fill ? x : x.replace(/<hc:fillBrush>[\s\S]*?<\/hc:fillBrush>/, "");
  });
  const W = +tx.match(/<hp:sz width="(\d+)"/)[1];
  const cell = (r, c, w, h, border, paras, o = {}) => ({ r, c, w, h, cs: o.cs, rs: o.rs,
    tc: `<hp:tc name="" header="0" hasMargin="1" protect="0" editable="0" dirty="0" borderFillIDRef="${border}"><hp:subList id="" textDirection="HORIZONTAL" lineWrap="BREAK" vertAlign="${o.top ? "TOP" : "CENTER"}" linkListIDRef="0" linkListNextIDRef="0" textWidth="0" textHeight="0" hasTextRef="0" hasNumRef="0">${paras}</hp:subList><hp:cellAddr colAddr="0" rowAddr="0"/><hp:cellSpan colSpan="1" rowSpan="1"/><hp:cellSz width="1" height="1"/><hp:cellMargin left="${o.m ?? 510}" right="${o.m ?? 510}" top="${o.v ?? 141}" bottom="${o.v ?? 141}"/></hp:tc>` });
  const fresh = (x) => x.replace(/(<hp:tbl\b[^>]*?\bid=")\d+/, `$1${1900000000 + Math.floor(Math.random() * 1e8)}`);
  const grid = (cells) => fresh(assembleTable(tx, cells));
  let small = F - 100;
  // 짧은 글이 칸 폭을 조금 넘으면 자간을 줄여 한 줄에
  const fit = (t, c, w) => { const lack = half(t) * H.height(c) / 2 - (w - 1100) * 0.96, em = [...t].length * H.height(c) / 100; return lack > 0 && lack <= em * 16 ? H.squeeze(c, -Math.ceil(lack / em), 0) : c; };
  const label = (t, w) => para(t, fit(t, cp(small, true), w), pp("CENTER", 0, 130));
  const table = (rows) => {
    const x = tx.replace(/charPrIDRef="(\d+)"/g, (_, c) => `charPrIDRef="${H.houseChar(c, thin, small)}"`), n = Math.max(...rows.map((r) => r.length));
    const h = Math.round(Math.min(1.9, 0.55 + 0.45 * air) * small * 1.9);   // 줄 높이도 쪽의 여유에 맞춘다
    return fresh(buildTable(x, rows.map((r) => [...r, ...Array(n - r.length).fill("")].map(plain)), H)).replace(/(<hp:cellSz width="\d+" height=")(\d+)/g, (_, a) => a + Math.max(1900, h))
      .replace(/(<hp:sz width="\d+" widthRelTo="\w+" height=")\d+/, (_, a) => a + Math.max(1900, h) * rows.length);
  };

  // ── 머리 상자와 제목
  const h = N.head, school = h.학교 || "○○학교", from = h.발신 || (/(학교|유치원)$/.test(school) ? school + "장" : school + " 학교장");
  const sideW = 12600, midW = W - sideW * 2, headK = Math.min(1.25, 0.7 + 0.3 * air), topH = Math.round(4900 * headK);
  const left = [h.교훈 && para(h.교훈, cp(900), pp("CENTER", 0, 130)), para(school, fit(school, cp(half(school) > 20 ? 950 : 1200, true), sideW), pp("CENTER", 0, 130))].filter(Boolean).join("");
  const info = [h.번호 || "제    호", h.담당 && `담당 ${h.담당}`, h.문의 && `문의 ${h.문의}`].filter(Boolean).map((t) => para(t, fit(t, cp(950), sideW), pp("CENTER", 0, 130))).join("");
  const tl = 1650, tw = half(N.title) * tl / 2 > W - 2400 ? Math.max(1300, Math.floor((W - 2400) * 2 / half(N.title))) : tl;
  const out = [grid([
    cell(0, 0, sideW, topH, bf("none", "none", "navy", "thin"), left),
    cell(0, 1, midW, topH, bf("none", "none", "navy", "thin"), para("가 정 통 신 문", tcp(2300, NAVY), pp("CENTER", 0, 100))),
    cell(0, 2, sideW, topH, bf("none", "none", "navy", "thin"), info),
    cell(1, 0, W, Math.round(3300 * headK), bf("none", "none", "thin", "navy", 1), para(N.title, tcp(tw), pp("CENTER", 0, 130)), { cs: 3 }),
  ]), gap(700)];
  // ── 안내 글
  let prev = "";
  for (const b of N.body) {
    if (b.k === "head") { if (prev) out.push(gap(500)); out.push(para(b.pre + b.text, cp(F, true), H.keepNext(pp("LEFT", -half(b.pre) * F / 2)))); }
    else if (b.k === "text") { if (prev && prev !== "text") out.push(gap(500)); out.push(para(b.text, cp(F), pp("JUSTIFY", F))); }
    else if (b.k === "note") out.push(para("  ※ " + b.text, cp(small), pp("JUSTIFY", -Math.round(small * 2.5))));
    else if (b.k === "item") { if (b.fresh) out.push(gap(500)); out.push(para(b.pre + b.text, cp(F), pp("JUSTIFY", -half(b.pre) * F / 2))); }
    else { out.push(gap(200), table(b.rows), gap(300)); }
    prev = b.k;
  }
  out.push(gap(1000), para(h.날짜 || "20○○.  ○.  ○.", cp(F + 100), pp("CENTER")), gap(400));
  const sender = (c1, c2) => `<hp:run charPrIDRef="${c1}"><hp:t>${esc(from)}</hp:t></hp:run><hp:run charPrIDRef="${c2}"><hp:t>  (직인 생략)</hp:t></hp:run>`;
  out.push(para("", cp(1200), pp("CENTER", 0, 130)).replace(/<hp:run [^>]*\/>/, sender(tcp(1800), cp(1000))));

  // ── 회신서
  const R = only === "body" ? null : N.reply;
  if (only === "reply") out.length = 0;
  if (R) {
    [LS, air, F, tall] = STEPS[replyStep]; small = F - 100;
    if (!apart) {
      const cw = 9000, sw = (W - cw) / 2, tiny = para("", cp(200), pp("CENTER", 0, 100)), none = bf("none", "none", "none", "none"), dash = bf("none", "none", "none", "dash");
      out.push(gap(500), grid([
        cell(0, 0, sw, 600, dash, tiny, { m: 0, v: 0 }), cell(0, 1, cw, 600, none, para("자 르 는  선", cp(900), pp("CENTER", 0, 100)), { rs: 2, m: 0, v: 0 }), cell(0, 2, sw, 600, dash, tiny, { m: 0, v: 0 }),
        cell(1, 0, sw, 600, none, tiny, { m: 0, v: 0 }), cell(1, 2, sw, 600, none, tiny, { m: 0, v: 0 }),
      ]), gap(500));
    }
    out.push(para(R.title, tcp(apart ? 1800 : 1600), pp("CENTER", 0, 130), apart && !only), gap(500));
    const C = [Math.round(9200 * small / 1100), 0, Math.round(8800 * small / 1100), 0]; C[1] = Math.round((W - C[0] - C[2]) * 0.58); C[3] = W - C[0] - C[1] - C[2];
    const rowH = Math.max(2300, Math.round(2700 * (0.5 + 0.5 * Math.min(1, air)) * tall));   // 손으로 쓰는 칸이라 너무 낮추지 않는다
    const value = (t, al = "LEFT") => para(t, cp(small), pp(al, 0, 130));
    let g = [];
    const flush = () => {
      if (!g.length) return;
      const cells = [], last = g.length - 1;
      g.forEach((row, r) => {
        const t = r ? "thin" : "thick", b = r === last ? "thick" : "thin", hh = row.h || rowH;
        if (row.pair) { let x = 0; row.pair.forEach(([v, isLabel, al], c) => { cells.push(cell(r, c, C[c], hh, bf(x ? "thin" : "none", c < 3 ? "thin" : "none", t, b, isLabel), isLabel ? label(v, C[c]) : para(v, fit(v, cp(small), C[c]), pp(al || "LEFT", 0, 130)))); x++; }); }
        else cells.push(cell(r, 0, C[0], hh, bf("none", "thin", t, b, 1), label(row.label, C[0])), cell(r, 1, W - C[0], hh, bf("thin", "none", t, b), row.value || value(""), { cs: 3, m: 800 }));
      });
      // assembleTable은 첫 줄 칸으로 전체 폭을, 모든 줄로 열 수를 센다. 네 칸짜리 줄이 없으면 두 칸 표로 낸다
      if (!g.some((x) => x.pair)) cells.forEach((x) => { x.cs = 1; });
      out.push(grid(cells), gap(400)); g = [];
    };
    // 답이 한 줄에 다 안 들어가면 들어가는 만큼 채우고 다음 줄로
    const boxes = (o) => {
      const rows = [];
      for (const x of o.map((v) => "□ " + v)) { const one = rows.length ? rows.at(-1) + "      " + x : x; if (rows.length && half(one) * small / 2 < W - C[0] - 1700) rows[rows.length - 1] = one; else rows.push(x); }
      return rows.map((x) => value(x)).join("");
    };
    const pick = (l, o) => { const v = boxes(o); return { label: l, value: v, h: Math.max(rowH, (v.match(/<hp:p\b/g).length) * small * 1.36 + 700) }; };
    g.push({ pair: /유치원$/.test(school) ? [["반", 1], ["(              )반", 0, "CENTER"], ["유아 이름", 1], ["", 0]] : [["학년·반·번호", 1], ["(    )학년  (    )반  (    )번", 0, "CENTER"], ["학생 이름", 1], ["", 0]] });
    for (const r of R.rows) {
      if (r.k === "pick") g.push(pick(r.label, r.options));
      else if (r.k === "blank") g.push(r.labels.length === 2 ? { pair: [[r.labels[0], 1], ["", 0], [r.labels[1], 1], ["", 0]] } : { label: r.labels[0] });
      else if (r.k === "big") g.push({ label: r.labels[0], h: Math.round(rowH * 2.2) });
      else if (r.k === "table") { flush(); out.push(table(r.rows), gap(400)); }
      else if (r.k === "text") { flush(); out.push(para(r.text, cp(small), pp("JUSTIFY", small))); }
      else {
        flush();
        const what = r.kind === "민감정보" ? "민감정보(건강 등)" : "개인정보";
        out.push(gap(200), para(`${what} 수집·이용 동의`, cp(small, true), H.keepNext(pp("LEFT"))));
        const cw = [Math.round(W * 0.38), Math.round(W * 0.36), 0]; cw[2] = W - cw[0] - cw[1];
        const lines = Math.max(...r.cells.map((t, c) => Math.ceil(half(t) * small * 0.523 / (cw[c] - 1300))));
        out.push(grid(["수집 항목", "수집·이용 목적", "보유·이용 기간"].flatMap((t, c) => [
          cell(0, c, cw[c], Math.round(2100 * Math.min(1.4, tall)), bf(c ? "thin" : "none", c < 2 ? "thin" : "none", "thick", "thin", 1), label(t, cw[c])),
          cell(1, c, cw[c], Math.round((lines * small * 1.36 + 700) * Math.min(1.4, tall)), bf(c ? "thin" : "none", c < 2 ? "thin" : "none", "thin", "thick"), value(r.cells[c], "CENTER")),
        ])));
        out.push(para(`※ 동의를 거부할 권리가 있습니다. 거부하면 ${r.refuse}.`, cp(small - 100), pp("JUSTIFY", -Math.round((small - 100) * 1.5), Math.min(LS, 150))));
        g.push(pick("동의 여부", ["동의함", "동의하지 않음"])); flush();
      }
    }
    flush();
    const year = (h.날짜 || "").match(/^\d{4}/)?.[0] || "20○○";
    out.push(gap(200), para(`${year}년      월      일`, cp(F), pp("CENTER")), gap(200));
    for (const s of R.sign) out.push(para(`${s} 이름:                    (서명 또는 인)`, cp(F), pp("RIGHT", 0, Math.max(150, LS))));
    out.push(gap(300), para(`${from} 귀하`, cp(1400, true), pp("LEFT", 0, 130)));
  }

  // ── 바탕 문서에 끼우기(여백은 한 장 보고서와 같게)
  const secPr = (P[0].xml.match(/<hp:run charPrIDRef="\d+"><hp:secPr\b[\s\S]*?<\/hp:secPr>(?:<hp:ctrl>(?:(?!<\/hp:ctrl>)[\s\S])*?<\/hp:ctrl>)*/) || [""])[0]
    .replace(/<hp:ctrl>(?:(?!<\/hp:ctrl>)[\s\S])*?<\/hp:ctrl>/g, (c) => (/<hp:colPr\b/.test(c) ? c : ""))
    .replace(/(<hp:margin header=")\d+(" footer=")\d+("[^>]*? top=")\d+(" bottom=")\d+/, "$11417$21417$32834$42834");
  if (!secPr) throw new Error("바탕 문서의 쪽 설정을 찾지 못함");
  out[0] = out[0].replace(/^(<hp:p\b[^>]*>)/, `$1${secPr}</hp:run>`);
  zip.file(S, addCellLinesegs(sec.slice(0, P[0].s) + out.join("") + sec.slice(P.at(-1).e), H.xml));
  zip.file("Contents/header.xml", H.xml);
  if (zip.file("Preview/PrvText.txt")) zip.file("Preview/PrvText.txt", `${N.title}\r\n${N.body.map((b) => (b.rows ? "" : plain(b.text))).join("\r\n")}`.slice(0, 1000));
  zip.file("mimetype", await zip.file("mimetype").async("string"), { compression: "STORE" });
  const buffer = await zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE", mimeType: "application/hwp+zip" });
  const issues = await validateHwpx(buffer);
  if (issues.length) throw new Error("만든 파일이 HWPX 구조 검사를 통과하지 못함\n- " + issues.slice(0, 5).join("\n- "));
  return buffer;
}

/** 쪽마다 마지막 글이 본문 높이의 몇 배까지 내려오는지 → [0.93, 0.88] */
export const pageFill = (L) => Array.from({ length: L.total }, (_, i) => Math.max(0, ...L.paras.filter((p) => p.table || p.text.trim()).flatMap((p) => p.segs.filter((s) => s.page === i + 1).map((s) => (s.y + s.h) / L.body))));

/** 원고 → { buffer, title, pages, apart, warnings }. 한 쪽을 넘지 않으면서 가장 넉넉한 간격을 한글로 재어 고른다.
 *  회신서까지 한 쪽에 들어가면 자르는 선으로, 안 들어가면 회신서를 다음 쪽에 두고 두 쪽을 저마다 채운다 */
export async function generateNotice(markdown, { sourcePath, count = countPages, countOne, measure = count === countPages ? measureInHangul : null } = {}) {
  const N = parseNotice(markdown), warnings = N.warnings, last = STEPS.length - 1, loose = STEPS.findIndex((x) => x[0] === TIGHT[0][0]);
  if (sourcePath) {
    const own = [N.title, ...N.body.map((b) => (b.rows ? b.rows.flat().join(" ") : b.text))].join("\n"), stray = strayNumbers(own, await readReport(sourcePath));
    if (stray.length) warnings.push(`원본에 없는 숫자: ${stray.slice(0, 12).join(", ")}. 회신 기한처럼 새로 정한 값이 아니면 원본과 맞출 것`);
  }
  // 한 쪽에 들어가는 가장 넉넉한 단계. 없으면 -1과 가장 촘촘할 때의 쪽수
  const best = async (opts) => {
    // 한 부씩 바로 셀 수 있으면(서버용) 반씩 좁혀 간다: 18단계를 다 만들지 않아도 된다. 단계가 촘촘할수록 쪽수는 늘지 않는다
    if (countOne) {
      const at = async (step) => { const buffer = await draw(N, { step, ...opts }); return { step, buffer, pages: await countOne(buffer) }; };
      let lo = 0, hi = last, hit = await at(last);
      if (hit.pages > 1) return { k: -1, pages: hit.pages, buffer: hit.buffer };
      while (lo < hi) { const m = (lo + hi) >> 1, x = await at(m); if (x.pages <= 1) { hi = m; hit = x; } else lo = m + 1; }
      return { k: hit.step, pages: 1, buffer: hit.buffer };
    }
    const made = [];
    for (let step = 0; step <= last; step++) made.push(await draw(N, { step, ...opts }));
    const n = await count(made, { goal: 1, timeoutMs: 90000 });
    if (!n.length) throw new Error("쪽수를 받지 못함");
    const k = n.findIndex((v) => v <= 1);
    return { k, pages: k < 0 ? n.at(-1) : 1, buffer: made[k < 0 ? last : k] };
  };
  let r;
  try {
    r = { ...(await best({ apart: false })), apart: false };
    if (r.k < 0 && N.reply) {
      const a = await best({ only: "body", apart: true }), b = await best({ only: "reply", apart: true });
      r = { pages: a.pages + b.pages, apart: true, buffer: await draw(N, { step: a.k < 0 ? loose : a.k, replyStep: b.k < 0 ? loose : b.k, apart: true }) };
      if (r.pages > 2) warnings.push(`${r.pages}쪽임. 안내 한 쪽과 회신서 한 쪽이 읽기 좋으니 ${a.k < 0 ? "안내 글" : "회신서"}을 줄일 것`.replace("회신서을", "회신서를"));
      else warnings.push("한 쪽에 다 들어가지 않아 회신서를 둘째 쪽에 따로 둠(자르는 선 없음)");
    } else if (r.k < 0) warnings.push(`${r.pages}쪽임. 가정통신문은 한 쪽이 읽기 좋으니 내용을 줄일 것`);
  } catch (e) {
    r = { buffer: await draw(N, { step: loose + 1, apart: false }), pages: null, apart: false };
    warnings.push(`쪽수를 확인하지 못함(${e.message}). 한글에서 열어 확인할 것`);
  }
  if (countOne && r.k === 0) warnings.push("가장 넓은 간격으로도 한 쪽에 들어감. 아래가 빌 수 있으니 준비물·유의 사항처럼 학부모가 궁금해할 내용을 더할지 볼 것");
  if (measure && r.pages) try {
    const L = await readLayout(await measure(r.buffer));
    if (r.pages !== L.total) { warnings.push(`한글에서 ${L.total}쪽으로 나옴. 모양을 확인할 것`); r.pages = L.total; }
    warnings.push(...layoutNotes(L));
    pageFill(L).forEach((v, i) => { if (v < 0.8) warnings.push(`${i + 1}쪽: 간격을 넓혀도 아래가 빔(${Math.round(v * 100)}%까지 참). 준비물·유의 사항처럼 학부모가 궁금해할 내용을 더할지 볼 것`); });
  } catch (e) { warnings.push(`모양을 점검하지 못함(${e.message})`); }
  return { buffer: r.buffer, title: N.title, pages: r.pages, apart: r.apart, warnings };
}
