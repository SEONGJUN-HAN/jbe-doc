// 사진 상자 점검: 칸 배치, 사진 돌리기·줄이기·정보 지우기, 비율, 잘못된 입력. --hangul이면 한글에서 목차 쪽까지 본다.
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import JSZip from "jszip";
import { generateOnePage, generateParts } from "../src/parts.mjs";
import { loadPhotos, splitPhotos } from "../src/photo.mjs";
import { splitTopParas, textOf } from "../src/parts/engine.mjs";
import { bmp, withExif } from "./사진만들기.mjs";

const out = join(dirname(fileURLToPath(import.meta.url)), "out", "photo"), dir = join(out, "사진 모음");
rmSync(out, { recursive: true, force: true }); mkdirSync(dir, { recursive: true });
let fail = 0;
const ok = (name, cond, more = "") => { console.log(`${cond ? "✓" : "✗"} ${name}${cond ? "" : "  " + more}`); if (!cond) fail++; };
const no = async () => { throw new Error("시험"); };
const wide = join(dir, "넓은 사진.bmp"), turned = join(dir, "돌린 사진.jpg"), fake = join(dir, "가짜.jpg");
writeFileSync(wide, bmp(2000, 1000));
const [w0] = await loadPhotos([{ path: wide }]);
ok("긴 변 1600으로 줄임", w0.w === 1600 && w0.h === 800, `${w0.w}×${w0.h}`);
writeFileSync(turned, withExif(Buffer.from(w0.bytes), 6, "SECRETPLACE"));
writeFileSync(fake, "사진 아님");
const [t0, n0] = await loadPhotos([{ path: turned }, { path: null }]);
ok("누운 사진 바로 세움", t0.w === 800 && t0.h === 1600 && n0 === null, `${t0.w}×${t0.h}`);
ok("사진 속 정보 지움", !Buffer.from(t0.bytes).includes("SECRETPLACE") && !Buffer.from(t0.bytes).includes("Exif"));

const sp = splitPhotos(`# 제목\n## 장\n:::사진 3칸\n가 | 2027. 1. 4.(월) @ ${wide}\n@ ${turned}\n나\n:::\n- 메일 a@b.kr`);
ok("원고에서 파일 위치 떼기", sp.refs.length === 3 && sp.refs[0].path === wide && sp.refs[1].path === turned && !sp.refs[2].path && !sp.md.includes("사진 모음") && sp.md.split("\n").length === 8 && sp.md.includes("a@b.kr"), sp.md);

const md = `# 사진 시험
> 사진을 확인하고자 함
## 추진 내용
- 내용을 적음
:::사진 2칸
집합 연수 | 2027. 4. 15.(목) @ ${wide}
찾아가는 컨설팅 @ ${turned}
빈칸으로 둘 곳
:::
## 마무리
- 내용을 적음
## 붙임 1. 사진대지
:::사진 3칸 4장 세로
:::
`;
const open = async (b) => { const z = await JSZip.loadAsync(b); return { z, sec: await z.file("Contents/section0.xml").async("string") }; };
const r = await generateParts(md, { measure: no });
{
  const { z, sec } = await open(r.buffer), P = splitTopParas(sec).map((p) => p.xml).filter((x) => /<hp:tbl/.test(x));
  const box = P.filter((x) => /집합 연수|빈칸으로/.test(textOf(x)) && /colCnt="3"/.test(x));
  const pics = [...sec.matchAll(/<hp:pic\b[\s\S]*?<\/hp:pic>/g)].map((m) => m[0]).filter((x) => /binaryItemIDRef="image[3-9]"/.test(x));
  ok("사진 한 줄마다 표 하나", box.length === 2, String(box.length));
  ok("사진 2장이 들어감", pics.length === 2 && Object.keys(z.files).filter((n) => /^BinData\/.*\.jpg$/.test(n)).length === 3, String(pics.length));
  const ratio = pics.map((x) => { const m = x.match(/<hp:sz width="(\d+)"[^>]*height="(\d+)"/); return m[1] / m[2]; });
  ok("비율 지킴", Math.abs(ratio[0] - 2) < 0.01 && Math.abs(ratio[1] - 0.5) < 0.01, ratio.join());
  const cells = [...sec.matchAll(/<hp:tc\b[\s\S]*?<\/hp:tc>/g)].map((m) => m[0]).filter((c) => /<hp:pic/.test(c));
  ok("칸보다 크지 않음", cells.every((c) => { const a = c.match(/<hp:sz width="(\d+)"[^>]*height="(\d+)"/), b = c.match(/<hp:cellSz width="(\d+)" height="(\d+)"/); return +a[1] < +b[1] && +a[2] < +b[2]; }));
  const form = P.filter((x) => /<hp:tbl/.test(x) && !textOf(x).trim() && /height="(1[5-9]|2\d)\d{3}"/.test(x));
  ok("설명 없는 빈칸 4장", form.length === 2 && /colCnt="5"/.test(form[0]), String(form.length));
  ok("파일 위치가 문서에 남지 않음", !sec.includes("사진 모음") && !sec.includes("@@"));
}
const one = await generateOnePage(md.replace(/## 붙임[\s\S]*/, ""), { count: async (b) => b.map((_, i) => (i < 4 ? 2 : 1)), measure: null });
{
  const h = async (b) => +(await open(b)).sec.match(/<hp:tc\b(?:(?!<\/hp:tc>)[\s\S])*?<hp:pic[\s\S]*?<hp:cellSz width="\d+" height="(\d+)"/)[1];
  const a = await h(one.buffer), b = await h(r.buffer);
  ok("한 장 보고서는 사진도 줄임", a < b * 0.65, `${a}/${b}`);
}
const err = async (m) => { try { await generateParts(m, { measure: no }); return ""; } catch (e) { return e.message; } };
const at = (p) => `# 제목\n## 장\n:::사진\n가 @ ${p}\n:::\n`;
ok("없는 파일 알림", /파일이 없음/.test(await err(at(join(dir, "없음.jpg")))));
const heic = join(dir, "휴대전화.heic"); writeFileSync(heic, "x");
ok("못 읽는 형식 알림", /jpg·png로/.test(await err(at(heic))));
ok("가짜 사진 알림", /사진으로 열리지 않음/.test(await err(at(fake))));
ok("상대 경로 알림", /절대 경로/.test(await err(at("a.jpg"))));
if (process.argv.includes("--hangul")) {
  const h = await generateParts(md, { org: "시험" });
  writeFileSync(join(out, "한글.hwpx"), h.buffer);
  ok("사진이 있어도 목차 쪽 번호를 확인함", h.tocPages?.length === 2, h.warnings.join(" / "));
}
process.exit(fail ? 1 : 0);
