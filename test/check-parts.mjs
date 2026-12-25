// 깔끔 보고서(부품 조합) 점검: MCP 서버를 실제로 띄워 모든 부품·앞 쪽 종류·잘못된 입력을 시험한다.
import { readFileSync, rmSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import JSZip from "jszip";
import { parse } from "kordoc";
import { splitTopParas, textOf } from "../src/parts/engine.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const out = join(here, "out", "parts");
rmSync(out, { recursive: true, force: true }); mkdirSync(out, { recursive: true });
const md = readFileSync(join(here, "부품시험문서.md"), "utf8");
const client = new Client({ name: "check", version: "0" });
await client.connect(new StdioClientTransport({ command: process.execPath, args: [join(here, "..", "src", "server.mjs")], env: { ...process.env, JBE_NO_HANGUL: "1" } }));
let fail = 0;
const ok = (name, cond, more = "") => { console.log(`${cond ? "✓" : "✗"} ${name}${cond ? "" : "  " + more}`); if (!cond) fail++; };
const call = async (args) => { const r = await client.callTool({ name: "generate_jbe_parts_report", arguments: args }); return { err: !!r.isError, text: r.content[0].text }; };

const names = (await client.listTools()).tools.map((t) => t.name);
ok("도구 9개", names.sort().join() === ["copy_jbe_note", "edit_jbe_report", "generate_jbe_letter", "generate_jbe_notice", "generate_jbe_onepage", "generate_jbe_parts_report", "list_jbe_parts", "read_jbe_report", "view_in_hangul"].join(), names.join());

// 작성법에 실린 부품 예시가 실제로 만들어지는지
const guide = (await client.callTool({ name: "list_jbe_parts", arguments: {} })).content[0].text;
const boxes = (guide.slice(guide.indexOf("[부품 상자]")).match(/^:::\S[\s\S]*?^:::$/gm) || []);
ok("작성법 부품 15개", boxes.length === 15, String(boxes.length));
const g = await call({ markdown: `# 작성법 시험\n> 부품을 확인하고자 함\n## 부품\n${boxes.join("\n\n")}\n`, output_path: join(out, "작성법.hwpx"), front: "없음" });
ok("작성법 예시 생성", !g.err && !/부품이 없어/.test(g.text), g.text);

for (const front of ["표지목차", "표지", "목차", "없음"]) {
  const f = join(out, `${front}.hwpx`);
  const r = await call({ markdown: md, output_path: f, front, org: "시험기관", date: "2027. 3." });
  ok(`${front} 생성`, !r.err && !/부품이 없어|건너뜀/.test(r.text), r.text);
  if (r.err) continue;
  const p = await parse(readFileSync(f));
  const t = (p.markdown || "").replace(/\s/g, "");
  const miss = ["추진배경", "찾아가는컨설팅", "2,000", "함께성장하는행정실", "연수신청서", "60'"].filter((w) => !t.includes(w));
  ok(`${front} 내용`, p.success && !miss.length, "없음: " + miss.join(", "));
  ok(`${front} 표지 기관명`, t.includes("시험기관") === front.includes("표지"));
}
{
  const z = await JSZip.loadAsync(readFileSync(join(out, "없음.hwpx")));
  const h = await z.file("Contents/header.xml").async("string");
  const P = splitTopParas(await z.file("Contents/section0.xml").async("string"));
  const kept = (p) => { const id = p.xml.match(/paraPrIDRef="(\d+)"/)[1]; return /keepWithNext="1"/.test(h.match(new RegExp(`<hh:paraPr id="${id}"[\\s\\S]*?</hh:paraPr>`))[0]); };
  const loose = [];
  for (const w of ["추진 방향", "연수 당일 시간 계획", "월별 일정", "운영 절차"]) {
    let i = P.findIndex((p) => !/<hp:tbl/.test(p.xml) && textOf(p.xml).trim().endsWith(w));
    if (i < 0) { loose.push(w + "(없음)"); continue; }
    for (; !/<hp:tbl/.test(P[i].xml); i++) if (!kept(P[i])) { loose.push(w); break; }
    if (kept(P[i]) && !loose.includes(w)) loose.push(w + "(상자까지 묶임)");
  }
  ok("제목과 상자 묶기", !loose.length, loose.join(", "));
}
// 문서 안 통일: 모든 부품을 넣은 문서에서 상자·표의 글꼴·크기·선·칠·폭·화살표 색이 정한 값뿐인지
{
  const f = join(out, "통일성.hwpx");
  const two = readFileSync(join(here, "통일성시험문서.md"), "utf8") + "\n" + md.replace(/^#\s.*$|^>.*$/gm, "");
  const r = await call({ markdown: two, output_path: f, front: "없음" });
  ok("통일성 문서 생성", !r.err && !/부품이 없어|건너뜀/.test(r.text), r.text);
  const z = await JSZip.loadAsync(readFileSync(f));
  const h = await z.file("Contents/header.xml").async("string");
  const get = (t, id) => (h.match(new RegExp(`<hh:${t} id="${id}"[\\s\\S]*?</hh:${t}>`)) || [""])[0];
  const faces = h.match(/<hh:fontface lang="HANGUL"[\s\S]*?<\/hh:fontface>/)[0];
  const tables = splitTopParas(await z.file("Contents/section0.xml").async("string")).filter((p) => /<hp:tbl/.test(p.xml));
  const seen = { 글꼴: new Set(), 크기: new Set(), 선: new Set(), 칠: new Set(), 폭: new Set(), 화살표: new Set() };
  let heads = 0, boxesN = 0;
  tables.forEach((p, i) => {
    const w = +p.xml.match(/<hp:sz width="(\d+)"/)[1];
    const first = textOf(p.xml).trim();
    if (i === 0) return;                                            // 문서 제목 띠
    if (/rowCnt="1" colCnt="2"/.test(p.xml)) { heads++; return; }   // 장·절 제목 띠
    if (/^붙임/.test(first)) return;
    boxesN++;
    seen.폭.add(Math.abs(w - 47796) <= 10 ? "기준" : w + " " + first.slice(0, 10));
    for (const c of p.xml.matchAll(/<hp:tc\b[\s\S]*?<\/hp:tc>/g)) {
      for (const m of c[0].matchAll(/<hp:run charPrIDRef="(\d+)"><hp:t>([^<]+)/g)) {
        if (!m[2].trim()) continue;
        const cp = get("charPr", m[1]);
        seen.글꼴.add(faces.match(new RegExp(`<hh:font id="${cp.match(/fontRef hangul="(\d+)"/)[1]}" face="([^"]+)"`))[1]);
        seen.크기.add(+cp.match(/height="(\d+)"/)[1] / 100);
        if (/^\s*[▶▼▲]\s*$/.test(m[2])) seen.화살표.add(cp.match(/textColor="([^"]+)"/)[1]);
      }
      const b = get("borderFill", c[0].match(/borderFillIDRef="(\d+)"/)[1]);
      for (const e of b.matchAll(/<hh:(?:left|right|top|bottom)Border type="(?!NONE)(\w+)" width="([^"]+)" color="([^"]+)"/g)) seen.선.add(e.slice(1).join(" "));
      const fill = b.match(/faceColor="(#[^"]+)"/); if (fill) seen.칠.add(fill[1]);
    }
  });
  const only = (k, allow) => { const x = [...seen[k]].filter((v) => !allow.includes(v)); ok(`통일: ${k}`, seen[k].size > 0 && !x.length, "벗어남 " + x.join(", ")); };
  only("글꼴", ["휴먼명조"]); only("크기", [11, 12]); only("폭", ["기준"]); only("화살표", ["#0C1F76"]);
  only("선", ["SOLID 0.12 mm #808080", "DASH 0.12 mm #808080", "SOLID 0.5 mm #404040", "DOUBLE_SLIM 0.5 mm #404040"]);
  only("칠", ["#ECF2FA", "#0C1F76", "#F7FAF1", "#F2F2F2", "#FFFFFF", "#6B79AE", "#CAD2E6"]);
  ok("부품을 빠짐없이 셈", boxesN >= 20 && heads >= 10, `${boxesN}, ${heads}`);
}
const head = "# 제목\n## 장\n";
const bad = join(out, "bad.hwpx");
const e1 = await call({ markdown: head + ":::절차\n가 | 나\n", output_path: bad }); ok("안 닫은 상자 거절", e1.err && /닫지 않음/.test(e1.text), e1.text);
const e2 = await call({ markdown: head + ":::순서도\n가\n:::\n", output_path: bad }); ok("모르는 부품 거절", e2.err && /모르는 부품/.test(e2.text), e2.text);
const e3 = await call({ markdown: md, output_path: join(out, "없음.hwpx") }); ok("덮어쓰기 막음", e3.err && /이미 있습니다/.test(e3.text), e3.text);
const e4 = await call({ markdown: md, output_path: join(out, "없음.hwpx"), overwrite: true, front: "없음" }); ok("덮어쓰기 허용", !e4.err, e4.text);
await client.close();
process.exit(fail ? 1 : 0);
