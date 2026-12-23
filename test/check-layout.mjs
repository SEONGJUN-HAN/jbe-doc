// 목차 쪽 번호·모양 점검의 판단만 시험한다(한글 불필요). 한글이 잰 값을 흉내 내고, 하나라도 틀리면 번호를 비우는지 본다.
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import JSZip from "jszip";
import { generateParts } from "../src/parts.mjs";
import { layoutNotes, readLayout, readToc, tocMistakes } from "../src/layout.mjs";
import { loneHeads } from "../src/lint.mjs";
import { splitTopParas, textOf } from "../src/parts/engine.mjs";

const here = dirname(fileURLToPath(import.meta.url));
let fail = 0;
const ok = (n, c, more = "") => { console.log(`${c ? "✓" : "✗"} ${n}${c ? "" : "  " + more}`); if (!c) fail++; };
const md = "# 시험 계획\n> 시험하고자 함\n## 추진 배경\n- 가나다\n## 추진 과제\n- 라마바\n## 기대 효과\n- 사아자\n";
const seg = (y, h = 1000, pos = 0) => `<hp:lineseg textpos="${pos}" vertpos="${y}" vertsize="${h}" textheight="${h}" baseline="850" spacing="600" horzpos="0" horzsize="40000" flags="393216"/>`;
const arr = (s) => `<hp:linesegarray>${s}</hp:linesegarray>`;

// 가짜 한글: 문단마다 한 줄, pageBreak와 '추진 과제' 장에서 새 쪽. change로 결과를 비튼다
const fake = (change = () => {}) => async (buffer) => {
  const zip = await JSZip.loadAsync(buffer);
  const n = "Contents/section0.xml", sec = await zip.file(n).async("string");
  const P = splitTopParas(sec).map((p) => ({ xml: p.xml.replace(/<hp:linesegarray>[\s\S]*?<\/hp:linesegarray>/g, ""), s: p.s, e: p.e })), places = [], xs = [];
  let page = 1, y = 0;
  const first = P.findIndex((p) => /<hp:newNum\b/.test(p.xml)), ch2 = P.findIndex((p) => textOf(p.xml).replace(/\s/g, "") === "Ⅱ추진과제");
  let base = 0;
  P.forEach((p, i) => {
    if (i && (/^<hp:p\b[^>]*pageBreak="1"/.test(p.xml) || i === ch2)) { page++; y = 0; }
    if (i === first) base = page - 1;
    const inner = p.xml.replace(/<hp:p\b[^>]*>(?:(?!<hp:p\b)[\s\S])*?<\/hp:p>/g, (q) => (q === p.xml ? q : q.replace(/<\/hp:p>$/, arr(seg(0)) + "</hp:p>")));
    xs.push(inner.replace(/<\/hp:p>$/, arr(seg(y)) + "</hp:p>"));
    places.push({ page, print: page - base });
    y += 1600;
  });
  const m = { total: page, places, xs, P };
  change(m);
  zip.file(n, sec.slice(0, P[0].s) + m.xs.join("") + sec.slice(P.at(-1).e));
  return { total: m.total, places: m.places, saved: await zip.generateAsync({ type: "nodebuffer" }) };
};
const toc = async (buffer) => readToc(await readLayout(await fake()(buffer))).rows.map((r) => r.page);

const good = await generateParts(md, { measure: fake() });
ok("모두 맞으면 번호를 넣음", good.tocPages?.join() === "1,2,2" && (await toc(good.buffer)).join() === "1,2,2", JSON.stringify([good.tocPages, good.warnings]));
const xml = await (await JSZip.loadAsync(good.buffer)).file("Contents/section0.xml").async("string");
ok("쪽 아래 번호와 본문 1쪽부터 세기", (xml.match(/<hp:pageNum\b/g) || []).length === 1 && (xml.match(/<hp:newNum num="1"/g) || []).length === 1);

const twice = (a, b) => { let n = 0; return (buf) => (n++ ? b : a)(buf); };
const bad = {
  "한 문단만 쪽이 달라도": fake((m) => { m.places[m.places.length - 1].page++; }),
  "전체 쪽수가 달라도": fake((m) => { m.total++; }),
  "문단 수가 달라도": fake((m) => { m.places.pop(); }),
  "인쇄 번호가 달라도": fake((m) => { const i = m.P.findIndex((p) => textOf(p.xml).includes("기대 효과") && /^<hp:p[\s\S]*Ⅲ/.test(p.xml) && !/<hp:tab\b/.test(p.xml)); m.places[i].print++; }),
  "본문 장 제목이 달라도": fake((m) => { const i = m.P.findIndex((p) => textOf(p.xml).replace(/\s/g, "") === "Ⅱ추진과제"); m.xs[i] = m.xs[i].replace("추진 과제", "추진 계획"); }),
  "번호를 넣은 뒤 쪽이 밀려도": twice(fake(), fake((m) => { const k = m.P.findIndex((p) => textOf(p.xml).replace(/\s/g, "") === "Ⅰ추진배경"); for (let i = k; i < m.places.length; i++) { m.places[i].page++; m.places[i].print++; } m.xs[k] = m.xs[k].replace(/vertpos="\d+"(?=[^>]*>(?:(?!vertpos)[\s\S])*$)/, 'vertpos="0"'); m.total++; })),
  "두 번째 확인이 실패해도": twice(fake(), async () => { throw new Error("한글이 멈춤"); }),
  "한글이 없어도": async () => { throw new Error("한글 없음"); },
};
const why = {"한 문단만 쪽이 달라도": "의 쪽이 다름", "전체 쪽수가 달라도": "전체 쪽수", "문단 수가 달라도": "문단 수", "인쇄 번호가 달라도": "인쇄 번호가", "본문 장 제목이 달라도": "하나로 찾지", "번호를 넣은 뒤 쪽이 밀려도": "쪽이 달라짐", "두 번째 확인이 실패해도": "한글이 멈춤", "한글이 없어도": "한글 없음"};
for (const [n, measure] of Object.entries(bad)) {
  const r = await generateParts(md, { measure });
  ok(`${n} 비워 두고 알림`, r.tocPages === null && (await toc(r.buffer)).every((p) => p === null) && r.warnings.some((w) => /목차 쪽 번호를 비워 둠/.test(w) && w.includes(why[n])), JSON.stringify([r.tocPages, r.warnings]));
}
// 번호가 든 파일을 고쳐 쪽이 밀린 경우
{
  const L = await readLayout(await fake()(good.buffer));
  ok("맞는 목차는 조용함", !tocMistakes(L).length, tocMistakes(L).join());
  const z = await JSZip.loadAsync(good.buffer); z.file("Contents/section0.xml", xml.replace(/(기대 효과<hp:tab[^>]*>)2/, "$15"));
  const w = tocMistakes(await readLayout(await fake()(await z.generateAsync({ type: "nodebuffer" }))));
  ok("틀린 목차를 짚음", w.length === 1 && /기대 효과' 5 → 2/.test(w[0]), w.join());
}
// 모양 점검
{
  const tail = async (text, pos) => layoutNotes(await readLayout(await fake((m) => {
    const i = m.P.findIndex((p) => textOf(p.xml).includes("QQ"));
    m.xs[i] = m.xs[i].replace(/<hp:linesegarray>[\s\S]*?<\/hp:linesegarray>/, (s) => arr(s.match(/<hp:lineseg [^>]*>/)[0] + seg(+s.match(/vertpos="(\d+)"/)[1] + 1, 1000, pos)));
  })((await generateParts(md.replace("- 라마바", "- " + text), { measure: fake() })).buffer)));
  const lead = 5;   // 본문 줄 앞의 들여쓰기와 번호 글자
  const full = splitTopParas(await (await JSZip.loadAsync((await generateParts(md.replace("- 라마바", "- QQ 가나다라 확인함"), { measure: fake() })).buffer)).file("Contents/section0.xml").async("string")).map((p) => textOf(p.xml)).find((t) => t.includes("QQ"));
  const a = await tail("QQ 가나다라 확인함", full.length - 1), b = await tail("QQ 가나다라 확인함", full.length - lead);
  ok("한 글자만 넘어간 줄을 알림", a.some((w) => /'함'만 남음/.test(w)), a.join());
  ok("넉넉한 마지막 줄은 조용함", !b.some((w) => /만 남음/.test(w)), b.join());
}
ok("하나뿐인 번호", loneHeads("# 가\n## 나\n### 하나\n- 라\n## 다\n### 둘\n#### 혼자\n### 셋\n").length === 2);
ok("둘 이상이면 조용함", !loneHeads("# 가\n## 나\n### 하나\n### 둘\n#### 1\n#### 2\n:::참고\n### 상자 안\n:::\n").length);
{
  const pics = async (o) => ((await (await JSZip.loadAsync((await generateParts(md, { measure: fake(), ...o })).buffer)).file("Contents/section0.xml").async("string")).match(/<hp:pic\b/g) || []).length;
  const files = async (o) => Object.keys((await JSZip.loadAsync((await generateParts(md, { measure: fake(), ...o })).buffer)).files).filter((n) => /^BinData\/./.test(n)).length;
  ok("표지 로고: 기본은 넣고 false면 그림이 없음", (await pics({})) === 2 && (await pics({ logo: false })) === 0 && (await files({ logo: false })) === 0, `${await pics({})} ${await pics({ logo: false })} ${await files({ logo: false })}`);
}
console.log(fail ? `실패 ${fail}` : "모두 통과");
process.exit(fail ? 1 : 0);
