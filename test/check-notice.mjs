// 가정통신문: 원고 해석, 번호, 회신서, 개인정보 동의, 쪽 나누기. --hangul: 실제 한글에서 쪽수까지
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import JSZip from "jszip";
import { generateNotice, pageFill, parseNotice, STEPS } from "../src/notice.mjs";
import { PARTS_GUIDE } from "../src/parts.mjs";
import { validateHwpx } from "../src/validate.mjs";

const here = dirname(fileURLToPath(import.meta.url)), hangul = process.argv.includes("--hangul"), out = join(here, "out", hangul ? "notice-h" : "notice");
rmSync(out, { recursive: true, force: true }); mkdirSync(out, { recursive: true });
let fail = 0;
const ok = (n, c, more = "") => { console.log(`${c ? "✓" : "✗"} ${n}${c ? "" : "  " + JSON.stringify(more)}`); if (!c) fail++; };
const bad = (n, md, w) => { let m = ""; try { parseNotice(md); } catch (e) { m = e.message; } ok(n, m.includes(w), m); };
const text = async (b) => [...(await (await JSZip.loadAsync(b)).file("Contents/section0.xml").async("string")).matchAll(/<hp:t>([^<]*)/g)].map((m) => m[1]).join("\n");
const xml = async (b) => (await JSZip.loadAsync(b)).file("Contents/section0.xml").async("string");

// 작성법에 적은 보기가 그대로 만들어져야 한다
const sample = PARTS_GUIDE.match(/\[가정통신문\][^\n]*\n([\s\S]*?\n  :::)\n/)[1].replace(/^ {2}/gm, "");
const long = `# 방과후학교 안내\n학교: ○○중학교\n날짜: 2027. 3. 8.\n학부모님, 안녕하십니까? A&B <시험> 안내입니다. 3. 15.(월)까지 내 주시기 바랍니다.\n## 개요\n- 기간: 한 학기\n  - 하나뿐인 하위\n- 문의: 교무실\n## 강좌\n| 강좌 | 요일 |\n|---|---|\n| 수학 | 월 |\n- 첫째\n- 둘째\n${"- 쪽을 채우는 시험용 항목입니다.\n".repeat(10)}:::회신서 신청서\n선택: 희망 | 함 | 안 함 | 아주 긴 답을 넣어 다음 줄로 넘기는 시험 | 그 밖에 다른 답을 하나 더 넣음\n칸: 강좌\n| 과목 | 희망 |\n|---|---|\n| 수학 | |\n개인정보: 이름 | 관리 | 1년 | 신청이 제한될 수 있습니다\n민감정보: 알레르기 | 안전 | 1년 | 지도를 받지 못할 수 있습니다\n서명: 학생, 보호자\n:::\n`;

if (hangul) {
  const { measureInHangul } = await import("../src/hangul.mjs"), { readLayout } = await import("../src/layout.mjs");
  // 쪽을 채웠는지: 마지막 줄의 아래끝이 본문 높이의 몇 %인지
  const fill = async (b) => pageFill(await readLayout(await measureInHangul(b)));
  const a = await generateNotice(sample), b = await generateNotice(long);
  writeFileSync(join(out, "한쪽.hwpx"), a.buffer); writeFileSync(join(out, "두쪽.hwpx"), b.buffer);
  ok("작성법 보기가 한글에서 한 쪽", a.pages === 1 && !a.apart, a);
  ok("긴 것은 회신서를 둘째 쪽에", b.pages === 2 && b.apart, [b.pages, b.apart, b.warnings]);
  for (const [n, x] of [["한 쪽", a], ["두 쪽", b]]) { const f = await fill(x.buffer); ok(`${n}짜리가 쪽을 85% 넘게 채움(${f.map((v) => Math.round(v * 100)).join(", ")}%)`, f.every((v) => v > 0.85 && v <= 1.001), f); }
} else {
  const one = await generateNotice(sample, { count: async () => [1] }), t = await text(one.buffer);
  ok("머리 상자·제목·학교장", ["가 정 통 신 문", "○○초등학교", "제2027-15호", "담당 3학년부", "○○초등학교장", "○○초등학교장 귀하"].every((x) => t.includes(x)), t);
  ok("번호 자동, 기한 굵게", t.includes("1. 일시: ") && t.includes("2. 장소") && t.includes("4. 12.(월)까지") && !t.includes("**"));
  ok("자르는 선과 회신서", t.includes("자 르 는  선") && t.includes("□ 참가함      □ 참가하지 않음") && t.includes("동의를 거부할 권리") && t.includes("보호자 이름:"));
  ok("구조 검사", !(await validateHwpx(one.buffer)).length);
  let calls = 0;
  const two = await generateNotice(long, { count: async (bs) => (calls++, calls === 1 ? bs.map(() => 2) : bs.map((_, i) => (i < 5 ? 2 : 1))) }), x = await xml(two.buffer), t2 = await text(two.buffer);
  ok("한 쪽에 안 들어가면 새 쪽에, 자르는 선 없음", two.apart && two.pages === 2 && calls === 3 && (x.match(/pageBreak="1" columnBreak/g) || []).length === 1 && !t2.includes("자 르 는"));
  ok("항목 제목이 둘이면 1. 가. 순서, 하나뿐인 하위는 기호 없음", t2.includes("1. 개요") && t2.includes("  가. 기간") && t2.includes("    하나뿐인 하위") && t2.includes("  나. 문의") && t2.includes("2. 강좌"), t2);
  ok("동의 상자가 따로 둘", t2.includes("개인정보 수집·이용 동의") && t2.includes("민감정보(건강 등) 수집·이용 동의") && (t2.match(/□ 동의함/g) || []).length === 2);
  ok("특수 글자", x.includes("A&amp;B &lt;시험&gt;"));
  const ids = [...x.matchAll(/<hp:tbl\b[^>]*?\bid="(\d+)"/g)].map((m) => m[1]);
  ok("표 번호가 겹치지 않음", new Set(ids).size === ids.length);
  const over = await generateNotice(long, { count: async (bs) => bs.map(() => 3) });
  ok("넘치면 알림", over.warnings.some((w) => /6쪽임/.test(w)), over.warnings);
  // 한 쪽에 들어가는 것 가운데 가장 넉넉한 단계를 고른다: 줄 간격이 단계대로인지
  const sp = async (b) => new Set([...(await (await JSZip.loadAsync(b)).file("Contents/header.xml").async("string")).matchAll(/lineSpacing type="PERCENT" value="(\d+)"/g)].map((m) => +m[1]));
  for (const k of [0, 5, STEPS.length - 1]) { const g = await generateNotice(sample, { count: async (bs) => bs.map((_, i) => (i < k ? 2 : 1)) }); ok(`${k}단계에서 들어가면 그 간격`, g.pages === 1 && (await sp(g.buffer)).has(STEPS[k][0])); }
  ok("날짜로 시작하는 줄은 번호로 보지 않음", (() => { try { parseNotice(sample.replace("- 장소", "- 2027. 4. 5.(월)까지 접수\n- 4. 23.(금) 출발\n- 장소")); } catch { return false; } try { parseNotice(sample.replace("- 장소", "- 1. 장소")); return false; } catch { return true; } })());
  // 한 부씩 세며 반씩 좁히는 방식(서버용)이 모든 단계를 다 본 것과 같은 문서를 고른다
  const { renderHwpxToSvg } = await import("kordoc"), guess = async (b) => (await renderHwpxToSvg(b, { reflow: true })).pageCount;
  const body = async (b) => (await JSZip.loadAsync(b)).file("Contents/section0.xml").async("string").then((x) => x.replace(/\b(?:id|instid|zOrder)="\d+"/g, ""));   // 만들 때마다 바뀌는 번호는 빼고 견준다
  for (const more of [0, 4, 14]) {
    const md = sample.replace("- 장소", Array.from({ length: more }, (_, i) => `- 준비 ${i + 1}: 도시락과 물을 챙겨 주시기 바랍니다\n`).join("") + "- 장소");
    const all = await generateNotice(md, { count: async (bs) => Promise.all(bs.map(guess)) }), half = await generateNotice(md, { measure: null, countOne: guess });
    ok(`반씩 좁혀도 같은 문서(${more}줄 더함, ${half.pages}쪽)`, all.pages === half.pages && all.apart === half.apart && await body(all.buffer) === await body(half.buffer));
  }
  ok("단계는 갈수록 촘촘함", STEPS.every((x, i) => !i || x.every((v, j) => v <= STEPS[i - 1][j])), STEPS);
  const no = await generateNotice(sample, { count: async () => { throw new Error("한글 없음"); } });
  ok("한글이 없으면 확인 못 했다고 알림", no.pages === null && no.warnings.some((w) => /확인하지 못함/.test(w)));
  const kid = await text((await generateNotice("# 안내\n학교: ○○유치원\n안녕하십니까?\n:::회신서 동의서\n선택: 참가 | 함 | 안 함\n:::", { count: async () => [1] })).buffer);
  ok("유치원은 반과 유아 이름", kid.includes("유아 이름") && kid.includes("○○유치원장") && !kid.includes("학년"));

  const w = (r) => parseNotice(`# 안내\n안녕하십니까?\n:::회신서 신청서\n${r}\n:::`).warnings.join("\n");
  ok("건강 칸은 따로 동의하라고 알림", w("칸: 알레르기").includes("민감정보") && !w("칸: 알레르기\n민감정보: 알레르기 | 안전 | 1년 | 없습니다").includes("건강에 관한"));
  ok("연락처 칸이면 동의가 필요한지 물음", w("칸: 보호자 연락처").includes("개인정보를 받는 칸"));
  ok("보호자 서명 없는 동의", w("개인정보: 이름 | 관리 | 1년 | 없습니다\n서명: 학생").includes("14세"));
  ok("언제까지가 없으면 알림", w("칸: 의견").includes("언제까지"));
  bad("주민등록번호는 막음", "# 안내\n안녕하십니까?\n:::회신서 신청서\n칸: 주민등록번호\n:::", "제24조의2");
  bad("동의 네 가지를 다 적어야 함", "# 안내\n안녕하십니까?\n:::회신서 신청서\n개인정보: 이름 | 관리 | 1년\n:::", "네 가지");
  bad("닫지 않은 상자", "# 안내\n안녕하십니까?\n:::회신서 신청서\n칸: 가", "닫지 않음");
  bad("모르는 상자", "# 안내\n안녕하십니까?\n:::참고\n글\n:::", "회신서 제목");
  bad("회신서 뒤 글", "# 안내\n안녕하십니까?\n:::회신서 신청서\n칸: 가\n:::\n뒤 글", "맨 끝");
  bad("제목 없음", "안녕하십니까?", "# 제목");
  bad("기호를 직접 쓰면 알림", "# 안내\n안녕하십니까?\n- 가. 일시", "자동");
}
console.log(fail ? `실패 ${fail}` : "모두 통과");
process.exit(fail ? 1 : 0);
