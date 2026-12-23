// 표기법·문체 점검(참고용). 마크다운 원고를 줄마다 보고 고칠 곳을 알려 준다. 자동으로 바꾸지는 않는다.
const DAYS = "일월화수목금토";

// 날짜가 실제로 있는지, 요일이 맞는지
function checkDate(y, m, d, day) {
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return "없는 날짜";
  const real = DAYS[dt.getUTCDay()];
  return day && day !== real ? `요일이 다름 → (${real})` : null;
}

const WORDS = {
  컨텐츠: "콘텐츠", 메세지: "메시지", 워크샵: "워크숍", 스케쥴: "스케줄", 컨셉: "콘셉트", 어플리케이션: "애플리케이션", 리더쉽: "리더십", 악세사리: "액세서리",
  학부형: "학부모", 장애자: "장애인", 편부모: "한부모", 몇일: "며칠", 할께: "할게", 됬: "됐",
};

// 날짜 앞 연도: 네 자리. 뒤 글자까지 보고 판정하는 규칙은 함수로 둔다(null이면 문제없음)
const RULES = [
  { re: /(?<![\d-])(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?![\d-])/g, say: (m) => `날짜는 온점으로 → ${+m[1]}. ${+m[2]}. ${+m[3]}.` },
  { re: /(?<![\d.])(\d{4})\.(\s*)(\d{1,2})\.(\s*)(\d{1,2})(\.?)(?!\d)/g, say: (m) => {
    const bad = m[2] !== " " || m[4] !== " " || !m[6] || /^0/.test(m[3]) || /^0/.test(m[5]);
    return bad ? `날짜 표기 → ${m[1]}. ${+m[3]}. ${+m[5]}.` : null;
  } },
  { re: /(?<![\d.])(\d{4})\.\s*(\d{1,2})\.\s*(\d{1,2})\.?\s*(?:\(([일월화수목금토])\))?/g, say: (m) => checkDate(+m[1], +m[2], +m[3], m[4]) },
  // 기간의 끝 날짜: 연도·달을 생략하면 앞 날짜를 따른다
  { re: /(?<![\d.])(\d{4})\.\s*(\d{1,2})\.\s*\d{1,2}\.?\s*(?:\([일월화수목금토]\))?\s*[∼~～]\s*(?!\d{4}\.)(?:(\d{1,2})\.\s*)?(\d{1,2})\.\s*\(([일월화수목금토])\)/g,
    say: (m) => checkDate(+m[1], +(m[3] || m[2]), +m[4], m[5]) },
  { re: /(오전|오후)\s*(\d{1,2})시(?!간)(?:\s*(\d{1,2})분)?/g, say: (m) => {
    const h = (+m[2] % 12) + (m[1] === "오후" ? 12 : 0);
    return `시각은 24시각제로 → ${String(h).padStart(2, "0")}:${String(m[3] || 0).padStart(2, "0")}`;
  } },
  { re: /(?<![\d:])(\d):([0-5]\d)(?![\d:])/g, say: (m) => `시각은 두 자리로 → 0${m[1]}:${m[2]}` },
  { re: /(?<![\d:])\d{1,2}:\d{2}\s*[-–—]\s*\d{1,2}:\d{2}(?![\d:])|\d{1,2}\.\s*\d{1,2}\.\s*[-–—]\s*\d{1,2}\.\s*\d{1,2}\./g, say: () => "기간·시각 범위는 물결표(∼)로" },
  { re: /(?<=[\d.)일월년시분])[ \t]+[∼~～][ \t]*(?=\d)|(?<=[\d.)일월년시분])[∼~～][ \t]+(?=\d)/g, say: () => "물결표 앞뒤는 붙여 씀" },
  { re: /(?<![가-힣\d])(?<!\d\s)(?<![(（|]\s*)년(도|간|말|초|차)(?![가-힣])/g, say: (m) => `낱말 첫머리는 '연' → 연${m[1]}` },
  { re: new RegExp(Object.keys(WORDS).join("|"), "g"), say: (m, line) => (WORDS[m[0]].startsWith(m[0]) && line.startsWith(WORDS[m[0]], m.index) ? null : `→ ${WORDS[m[0]]}`) },
  { re: /[—―]/g, say: () => "줄표는 공문서에 잘 쓰지 않음. 쉼표·괄호로" },
  { re: /[가-힣]*(?:습니다|입니다|합니다|하였다|했다|한다|이다)\.?(?=\s*(?:\*\*)?\s*$)/g, say: () => "개조식은 명사형으로 끝냄(~함, ~임, ~ 추진)" },
  { re: /^(?:[^*]*\*\*[^*]+\*\*){3,}/g, say: () => "한 줄에 굵은 글씨가 3곳 이상. 핵심 한 곳만", quote: false },
];

/** 고칠 곳 목록: ["12행 \"2026-3-1\": 날짜는 …"] */
export function lintMarkdown(md, limit = 30) {
  const found = [];
  md.split("\n").forEach((line, i) => {
    const seen = new Set();
    for (const r of RULES) for (const m of line.matchAll(r.re)) {
      const why = r.say(m, line);
      const msg = why && `${i + 1}행${r.quote === false ? "" : ` "${m[0].trim()}"`}: ${why}`;
      if (msg && !seen.has(msg)) { seen.add(msg); found.push(msg); }
    }
  });
  const lead = md.split("\n").findIndex((l) => /^>\s*\S/.test(l));
  if (lead >= 0 && !/자\s*함\.?\s*$/.test(md.split("\n")[lead].replace(/\*\*/g, ""))) found.push(`${lead + 1}행: 목적 문장은 '~하고자 함'으로 끝냄`);
  return found.length > limit ? [...found.slice(0, limit), `그 밖에 ${found.length - limit}건 더 있음`] : found;
}

/** 하나뿐인 절·큰 항목: 번호가 '1'이나 '가'만 나온다 */
export function loneHeads(md) {
  const out = [];
  let chap = null, sub = null, box = false;
  const end = (g, mark) => { if (g && g.kids.length === 1) out.push(`${g.kids[0].n}행 '${g.kids[0].t}': 같은 단계가 하나뿐이라 번호가 '${mark}'만 나옴. 제목을 없애거나 둘 이상으로 나눌 것`); };
  md.split("\n").forEach((l, i) => {
    if (/^\s*:::/.test(l)) { box = !/^\s*:::\s*$/.test(l); return; }
    const m = !box && l.match(/^(#{2,4})\s+(.+)$/);
    if (!m) return;
    const kid = { n: i + 1, t: m[2].trim() };
    if (m[1].length <= 3) { end(sub, "가."); sub = { kids: [] }; }
    if (m[1].length === 2) { end(chap, "1"); chap = { kids: [] }; }
    if (m[1].length === 3) chap?.kids.push(kid);
    if (m[1].length === 4) sub?.kids.push(kid);
  });
  end(sub, "가."); end(chap, "1");
  return out;
}
