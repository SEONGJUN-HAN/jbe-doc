// 만든 HWPX가 한글에서 열릴 구조인지 본다: 꾸러미 구성, XML 문법, 서식·그림 번호 참조, 표 칸 배치.
import JSZip from "jszip";

const REQUIRED = ["mimetype", "version.xml", "META-INF/container.xml", "Contents/content.hpf", "Contents/header.xml", "Contents/section0.xml"];

// XML 문법: 태그 짝, 겹친 속성, 풀지 않은 &·<, 쓸 수 없는 제어 문자. 문제 없으면 null
export function xmlError(x) {
  if (/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/.test(x)) return "쓸 수 없는 제어 문자";
  const re = /<\?[\s\S]*?\?>|<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>|<(\/?)([\w:.-]+)((?:\s+[\w:.-]+\s*=\s*(?:"[^"<]*"|'[^'<]*'))*)\s*(\/?)>/g;
  const badText = (t) => /</.test(t) || /&(?!(?:amp|lt|gt|quot|apos|#\d+|#x[\da-fA-F]+);)/.test(t);
  const stack = [];
  let last = 0, roots = 0, m;
  const at = () => ` (${last}번째 글자 근처)`;
  while ((m = re.exec(x))) {
    const text = x.slice(last, m.index);
    if (badText(text)) return "풀지 않은 < 또는 &" + at();
    if (!stack.length && text.replace(/^\uFEFF/, "").trim()) return "맨 바깥에 글자가 있음" + at();
    last = re.lastIndex;
    if (!m[2]) continue;
    if (m[1]) { const o = stack.pop(); if (o !== m[2]) return `태그 짝이 안 맞음 <${o}> … </${m[2]}>` + at(); continue; }
    if (badText(m[3])) return "속성에 풀지 않은 &" + at();
    const names = [...m[3].matchAll(/([\w:.-]+)\s*=\s*(?:"[^"]*"|'[^']*')/g)].map((a) => a[1]);
    if (new Set(names).size !== names.length) return `속성이 겹침 <${m[2]}>` + at();
    if (!stack.length) roots++;
    if (!m[4]) stack.push(m[2]);
  }
  if (x.slice(last).trim()) return "끝에 읽지 못한 내용" + at();
  if (stack.length) return `닫지 않은 태그 <${stack.pop()}>`;
  return roots === 1 ? null : "맨 바깥 요소가 하나가 아님";
}

// 표마다 칸이 rowCnt×colCnt 격자를 빈틈·겹침 없이 채우는지 (겹친 표도 따로 본다)
export function tableErrors(sec) {
  const errs = [], stack = [];
  const re = /<hp:tbl\b[^>]*>|<\/hp:tbl>|<hp:cellAddr\b[^>]*>|<hp:cellSpan\b[^>]*>/g;
  const num = (t, k) => +((t.match(new RegExp(`\\b${k}="(\\d+)"`)) || [])[1] ?? NaN);
  let m, no = 0;
  while ((m = re.exec(sec))) {
    const t = m[0];
    if (t.startsWith("<hp:tbl")) stack.push({ no: ++no, R: num(t, "rowCnt"), C: num(t, "colCnt"), cells: [] });
    else if (t.startsWith("<hp:cellAddr")) stack.at(-1)?.cells.push({ r: num(t, "rowAddr"), c: num(t, "colAddr"), rs: 1, cs: 1 });
    else if (t.startsWith("<hp:cellSpan")) Object.assign(stack.at(-1)?.cells.at(-1) || {}, { rs: num(t, "rowSpan"), cs: num(t, "colSpan") });
    else {
      const T = stack.pop();
      if (!T) continue;
      const g = new Set();
      let bad = "";
      for (const k of T.cells) for (let r = k.r; r < k.r + k.rs; r++) for (let c = k.c; c < k.c + k.cs; c++) {
        if (r >= T.R || c >= T.C) bad ||= "칸이 표 밖으로 나감";
        else if (g.has(r + "," + c)) bad ||= "칸이 겹침";
        g.add(r + "," + c);
      }
      if (!bad && g.size !== T.R * T.C) bad = "빈 칸 자리가 있음";
      if (bad) errs.push(`${T.no}번째 표: ${bad}`);
    }
  }
  return errs;
}

/** 문제 목록(없으면 빈 배열) */
export async function validateHwpx(bytes) {
  let zip;
  try { zip = await JSZip.loadAsync(bytes); } catch (e) { return ["ZIP으로 열리지 않음: " + e.message]; }
  const all = Object.keys(zip.files), names = new Set(all.filter((n) => !zip.files[n].dir));
  const issues = REQUIRED.filter((n) => !names.has(n)).map((n) => "필수 파일 없음: " + n);
  if (issues.length) return issues;
  if (all[0] !== "mimetype") issues.push("mimetype이 맨 앞이 아님");
  if ((await zip.file("mimetype").async("string")).trim() !== "application/hwp+zip") issues.push("mimetype 내용이 다름");

  const xml = {};
  for (const n of names) if (/\.(xml|hpf|rdf)$/.test(n)) {
    xml[n] = await zip.file(n).async("string");
    const e = xmlError(xml[n]);
    if (e) issues.push(`${n}: ${e}`);
  }
  const header = xml["Contents/header.xml"], hpf = xml["Contents/content.hpf"];
  const secs = Object.keys(xml).filter((n) => /^Contents\/section\d+\.xml$/.test(n));
  const cnt = header.match(/\bsecCnt="(\d+)"/);
  if (cnt && +cnt[1] !== secs.length) issues.push(`secCnt=${cnt[1]}인데 구역 파일은 ${secs.length}개`);

  const items = new Set();
  for (const [t] of hpf.matchAll(/<opf:item\b[^>]*>/g)) {
    const id = (t.match(/\bid="([^"]*)"/) || [])[1], href = (t.match(/\bhref="([^"]*)"/) || [])[1];
    items.add(id);
    if (href && !names.has(href) && !names.has("Contents/" + href)) issues.push("목록에 있는 파일이 없음: " + href);
  }
  // 본문이 가리키는 번호가 header에 실제로 있는지, 개수 표시가 맞는지
  for (const [tag, list, ref] of [["charPr", "charProperties", "charPrIDRef"], ["paraPr", "paraProperties", "paraPrIDRef"], ["borderFill", "borderFills", "borderFillIDRef"], ["style", "styles", "styleIDRef"]]) {
    const L = header.match(new RegExp(`<hh:${list}\\b[^>]*\\bitemCnt="(\\d+)"[^>]*>([\\s\\S]*?)</hh:${list}>`));
    if (!L) { issues.push(`header에 ${list} 없음`); continue; }
    const ids = [...L[2].matchAll(new RegExp(`<hh:${tag}\\b[^>]*?\\bid="(\\d+)"`, "g"))].map((m) => m[1]), set = new Set(ids);
    if (+L[1] !== ids.length) issues.push(`${list} 개수 표시 ${L[1]} ≠ 실제 ${ids.length}`);
    if (set.size !== ids.length) issues.push(`${list}에 겹친 번호`);
    const miss = new Set();
    for (const n of secs) for (const m of xml[n].matchAll(new RegExp(`\\b${ref}="(\\d+)"`, "g"))) if (!set.has(m[1])) miss.add(m[1]);
    if (miss.size) issues.push(`없는 ${tag} 번호를 씀: ${[...miss].slice(0, 5).join(", ")}`);
  }
  for (const n of secs) {
    for (const m of xml[n].matchAll(/\bbinaryItemIDRef="([^"]*)"/g)) if (!items.has(m[1])) issues.push("없는 그림을 씀: " + m[1]);
    issues.push(...tableErrors(xml[n]).map((e) => `${n} ${e}`));
  }
  return issues;
}
