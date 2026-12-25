#!/usr/bin/env node
// jbe-doc 서버용 판: 대화창(전북AI 등)에서 인터넷 주소로 부르는 MCP. 만든 파일은 잠시 메모리에만 두고 내려받는 링크로 준다.
// 설정(환경 변수): JBE_KEYS "이름:키,이름:키"(필수, 키는 32자 이상) · JBE_PUBLIC_URL 밖에서 보는 주소(필수) · JBE_PORT 8790 · JBE_HOST 127.0.0.1 · JBE_WORKERS 2 · JBE_KEEP_MIN 60
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { createServer } from "node:http";
import { pathToFileURL } from "node:url";
import { Worker } from "node:worker_threads";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { z } from "zod";
import { FRONTS, PARTS_GUIDE } from "./parts.mjs";

const MAX_MD = 60000, MAX_BODY = 1024 * 1024;

// PC용 작성법에서 이 PC의 파일을 다루는 말을 뺀다. 찾지 못하면 시험(check-remote)이 알려 준다
const EDITS = [
  [/ @ 사진 파일 절대 경로\. 한 줄이 한 장/, ". 한 줄이 한 장"],
  [/^- 파일이 있으면 줄 끝에 " @ .*\n/m, "- 사진은 빈칸으로 나온다. 받은 파일을 한글에서 열어 칸에 넣도록 사용자에게 알린다\n"],
  [/^  - 원본이 파일이면 read_jbe_report로.*\n/m, "  - 원본은 사용자가 대화에 올린 파일이나 앞서 만든 원고다. 숫자는 원본에 있는 것만 옮긴다\n"],
  [/출처표\(evidence_path\)로/, "출처표(evidence: true)로"],
  [/ 파일이 있으면 \{자료 가: 제목 @ .*$/m, ""],
  [/먼저 read_jbe_report로 지금 파일을 읽고.*$/m, "숫자는 원본에 있는 것만 옮긴다"],
  [/^- 계획서가 있으면 read_jbe_report로 읽고 source_path에.*\n/m, "- 계획서를 받았으면 참가비·날짜·장소는 거기 있는 것만 옮긴다\n"],
  // 서버는 사용자 PC의 클립보드에 담을 수 없고, 웹에서 복사하면 메신저에 색이 빠진다. 워드로 열어 복사하면 그대로 붙는다
  [/^(\[메신저 쪽지·문자\]).*copy_jbe_note로.*$/m, "$1 보고서가 아니다. JB메신저(JBEdu Messenger+) 쪽지는 generate_jbe_note로 만든다. 받은 글과 링크, 붙이는 방법을 그대로 보인다"],
  [/\n\[고친 파일 이어받기\][\s\S]*$/, "\n[고치기] 사용자가 고쳐 달라고 하면 앞서 쓴 원고를 고쳐 다시 만든다. 사용자가 한글에서 손본 파일은 이어받을 수 없으니, 바꿀 곳을 글로 알려 준다\n"],
];
export const missingEdits = EDITS.filter(([re]) => !re.test(PARTS_GUIDE)).map(([re]) => String(re));
export const REMOTE_GUIDE = EDITS.reduce((s, [re, to]) => s.replace(re, (_, a) => to.replace("$1", () => a)), PARTS_GUIDE);

const INSTRUCTIONS = "전북특별자치도교육청 관행에 맞춘 개조식 보고서·시행 공문 본문·가정통신문을 한글 파일(HWPX)로 만들고 내려받는 링크를 준다. 공식 표준 서식은 아니다. " +
  "먼저 list_jbe_parts로 작성법을 보고, 그대로 원고를 써서 generate_jbe_parts_report(표지·목차가 있는 보고서)·generate_jbe_onepage(한 쪽 보고서)·generate_jbe_letter(시행 공문 본문)·generate_jbe_notice(가정통신문)를 부른다. 메신저 쪽지는 generate_jbe_note로 만들고, 학부모 문자는 도구 없이 글만 쓴다. " +
  "받은 링크는 글자 하나 바꾸지 말고 그대로 사용자에게 보인다. 자료에 없는 숫자·이름·사실은 지어내지 말고 ○○로 비운다. 주민등록번호·연락처·학생 이름 같은 개인정보와 비공개 내용은 원고에 넣지 않는다.";

const sha = (s) => createHash("sha256").update(s).digest();
export function readKeys(text) {
  const keys = (text || "").split(",").map((x) => x.trim()).filter(Boolean).map((x) => { const i = x.indexOf(":"); return { name: i > 0 ? x.slice(0, i).trim() : "이름 없음", key: x.slice(i + 1).trim() }; });
  if (!keys.length) throw new Error("JBE_KEYS가 비어 있습니다. 접속 키 없이는 열지 않습니다");
  for (const k of keys) if (k.key.length < 32) throw new Error(`'${k.name}' 키가 짧습니다. 32자 이상으로 만드세요`);
  return keys.map((k) => ({ name: k.name, hash: sha(k.key) }));
}
const fileName = (md, tail = "", ext = ".hwpx") => ((md.match(/^#\s+(.+)$/m)?.[1] || "문서").replace(/\*\*|\{[^}]*\}/g, "").replace(/[\\/:*?"<>|\u0000-\u001f\u200e\u200f\u202a-\u202e]/g, " ").replace(/\s+/g, " ").trim().slice(0, 60).replace(/[. ]+$/, "") || "문서") + tail + ext;

export function createRemote({ keys, publicUrl, workers = 2, keepMs = 3600e3, perMinute = 30, timeoutMs = 60000, maxStore = 200 * 1024 * 1024, log = () => {} }) {
  const base = new URL(publicUrl), prefix = base.pathname.replace(/\/+$/, "");
  if (!/^https?:$/.test(base.protocol)) throw new Error("JBE_PUBLIC_URL은 https:// 주소여야 합니다");
  const files = new Map(), hits = new Map();
  let stored = 0, running = 0; const queue = [], alive = new Set();

  const drop = (id) => { const f = files.get(id); if (f) { stored -= f.data.length; files.delete(id); } };
  const sweep = setInterval(() => { const now = Date.now(); for (const [id, f] of files) if (f.until <= now) drop(id); }, Math.min(60000, keepMs)); sweep.unref();
  function keep(data, name) {
    data = Buffer.from(data);
    while (files.size && stored + data.length > maxStore) drop(files.keys().next().value);   // 자리가 없으면 오래된 것부터 지운다
    const id = randomBytes(24).toString("hex");
    files.set(id, { data, name, until: Date.now() + keepMs }); stored += data.length;
    return `${base.origin}${prefix}/f/${id}/${encodeURIComponent(name).replace(/[()']/g, (c) => "%" + c.charCodeAt(0).toString(16))}`;
  }

  const next = () => { while (running < workers && queue.length) queue.shift()(); };
  const run = (kind, args) => new Promise((done, fail) => {
    if (queue.length >= 20) return fail(new Error("지금 요청이 많습니다. 잠시 뒤에 다시 하세요"));
    queue.push(() => {
      running++;
      const w = new Worker(new URL("./remote-worker.mjs", import.meta.url), { workerData: { kind, args }, env: {}, resourceLimits: { maxOldGenerationSizeMb: 512 } });
      alive.add(w);
      let over = false;
      const end = (f, v) => { if (over) return; over = true; clearTimeout(t); running--; alive.delete(w); w.terminate(); f(v); next(); };
      const t = setTimeout(() => end(fail, new Error("만드는 데 너무 오래 걸려 멈췄습니다. 원고를 줄여 다시 하세요")), timeoutMs);
      w.on("message", (m) => (m.ok ? end(done, m.r) : end(fail, new Error(m.message || `만들지 못했습니다(${m.name || "오류"}). 원고를 단순하게 고쳐 다시 하세요`))));
      w.on("error", (e) => end(fail, new Error(`만들지 못했습니다(${e.code || e.name}). 원고를 줄여 다시 하세요`)));
      w.on("exit", () => end(fail, new Error("만들지 못했습니다. 다시 하세요")));
    });
    next();
  });

  const mins = Math.round(keepMs / 60000);
  const HIDE = /^(목차 쪽 번호를 비워 둠|모양을 점검하지 못함|숫자 \d+개에 출처 표시가 없음)/;
  const tell = (warnings) => { const w = warnings.filter((x) => !HIDE.test(x)).map((x) => x.replace("(org로 지정)", "(org에 기관명을 넣어 다시 만들 수 있음)")); return w.length ? `\n확인할 점:\n- ${w.join("\n- ")}` : ""; };
  const link = (url, name) => `[${name.replace(/[[\]]/g, " ")} 내려받기](${url})`;
  const after = `\n링크는 ${mins}분 동안만 열린다. 위 링크를 그대로 사용자에게 보여 줄 것.`;
  const text = (t) => ({ content: [{ type: "text", text: t }] });

  function tools(who) {
    const s = new McpServer({ name: "jbe-doc", version: "0.13.0" }, { instructions: INSTRUCTIONS });
    const job = (kind, answer) => async (args) => {
      const t0 = Date.now();
      try { const r = await run(kind, args); log(`${who} ${kind} 만듦 ${Date.now() - t0}ms`); return text(answer(r, args)); }
      catch (e) { log(`${who} ${kind} 못 만듦 ${Date.now() - t0}ms`); return { ...text(e.message), isError: true }; }
    };
    // 전북AI는 도구 설명을 앞 160자쯤만 챗봇에 넘긴다. 꼭 지킬 말(먼저 볼 것, 링크 그대로)은 맨 앞에 둔다
    const markdown = z.string().max(MAX_MD), org = z.string().max(60).optional(), date = z.string().max(30).optional();
    s.registerTool("list_jbe_parts", { title: "보고서·공문 작성법", description: "문서를 만들기 전에 대화마다 한 번 먼저 부른다. 보고서에 쓰는 부품 상자와 원고 작성법, 시행 공문·가정통신문·메신저 쪽지 작성법을 보여준다.", inputSchema: {}, annotations: { readOnlyHint: true } }, async () => text(REMOTE_GUIDE));
    s.registerTool("generate_jbe_parts_report", {
      title: "깔끔 보고서 만들기", annotations: { destructiveHint: false, openWorldHint: false },
      description: "표지·목차가 있는 개조식 보고서·계획서를 한글 파일로 만들고 링크를 준다. 먼저 list_jbe_parts로 작성법을 보고 원고를 쓴다. 받은 링크는 그대로 보인다. 원고(마크다운)를 실제 공문서에서 뽑은 부품으로 조립한다. 형식이 틀리면 만들지 않고 고칠 줄을 알려 주니 고쳐서 다시 부른다.",
      inputSchema: {
        markdown: markdown.describe("보고서 원고 전문(list_jbe_parts 작성법)"),
        front: z.enum(FRONTS).optional().describe("앞 쪽. 기본 '표지목차'"),
        org: org.describe("표지 기관명(예: ○○중학교). 모르면 사용자에게 묻는다"),
        date: date.describe("표지 날짜 'YYYY. M.' 또는 'YYYY. M. D.'. 없으면 이번 달"),
        logo: z.boolean().optional().describe("표지에 전북교육청 로고·표어를 넣을지. 기본 true. 학교 자체 문서나 개인 제안서면 false"),
        evidence: z.boolean().optional().describe("숫자 출처표도 함께 만들지. 원고에 {출처}·{계산}·{제안}을 적었을 때만 true"),
      },
    }, job("parts", (r, a) => "만들었습니다.\n" + link(keep(r.buffer, fileName(a.markdown)), fileName(a.markdown)) +
      (r.evidence ? "\n" + link(keep(r.evidence, fileName(a.markdown, "(출처표)")), fileName(a.markdown, "(출처표)")) : "") + after +
      ((a.front || "표지목차").includes("목차") ? "\n목차의 쪽 번호는 비어 있다. 한글에서 내용을 다 고친 뒤 마지막에 적도록 사용자에게 알릴 것." : "") + tell(r.warnings)));
    s.registerTool("generate_jbe_onepage", {
      title: "한 장 보고서 만들기", annotations: { destructiveHint: false, openWorldHint: false },
      description: "A4 한 쪽짜리 보고서를 한글 파일로 만들고 링크를 준다. 먼저 list_jbe_parts로 작성법을 보고 원고를 쓴다. 받은 링크는 그대로 보인다. 정식 보고서의 요약본이나 간단한 사안의 간이 보고에 쓴다. 표지·목차가 없다. 넘치면 알려 주니 내용을 줄여 다시 부른다. 작성법은 list_jbe_parts의 [한 장 보고서].",
      inputSchema: { markdown: markdown.describe("한 장 보고서 원고 전문"), org: org.describe("제목 아래에 적을 기관·부서명. 없으면 적지 않음"), date: date.describe("제목 아래에 적을 날짜 'YYYY. M. D.'. 없으면 적지 않음") },
    }, job("onepage", (r, a) => "만들었습니다.\n" + link(keep(r.buffer, fileName(a.markdown)), fileName(a.markdown)) + after +
      (r.pages ? `\n쪽수는 어림으로 ${r.pages}쪽이다. 한글에서 열어 쪽수를 확인하도록 사용자에게 알릴 것.` : "") + tell(r.warnings)));
    s.registerTool("generate_jbe_letter", {
      title: "시행 공문 본문 만들기", annotations: { destructiveHint: false, openWorldHint: false },
      description: "시행 공문 본문을 글과 한글 파일 링크로 준다. 먼저 list_jbe_parts의 [딸린 문서]에서 작성법을 본다. 받은 링크는 그대로 보인다. 수신·제목·본문·붙임을 항목 기호(1. 가. 1))와 '끝.' 표시에 맞춰 쓴다. 기관명·결재·문서번호는 업무관리시스템이 붙이므로 넣지 않는다.",
      inputSchema: { markdown: markdown.describe("공문 원고(# 제목 / 수신: / - 항목 / 붙임: )") },
    }, job("letter", (r, a) => `제목: ${r.title}\n\n[붙여 넣을 본문]\n${r.text}\n\n` + link(keep(r.buffer, fileName(a.markdown, "(공문)")), fileName(a.markdown, "(공문)")) + after + tell(r.warnings)));
    s.registerTool("generate_jbe_notice", {
      title: "가정통신문 만들기", annotations: { destructiveHint: false, openWorldHint: false },
      description: "학부모에게 보내는 가정통신문을 한글 파일로 만들고 링크를 준다. 먼저 list_jbe_parts의 [가정통신문]에서 작성법을 본다. 받은 링크는 그대로 보인다. 머리 상자·제목·안내 글·날짜·학교장과, 필요하면 자르는 선 아래 회신서(참가 동의·신청·의견 조사)를 넣는다. 한 쪽을 거의 채우도록 간격을 맞춘다. 문법이 보고서와 다르다.",
      inputSchema: { markdown: markdown.describe("가정통신문 원고(# 제목 / 학교: / 담당: / 문장 / - 항목 / :::회신서 … :::)") },
    }, job("notice", (r, a) => "만들었습니다.\n" + link(keep(r.buffer, fileName(a.markdown, "(가정통신문)")), fileName(a.markdown, "(가정통신문)")) + after +
      (r.pages ? `\n쪽수는 어림으로 ${r.pages}쪽이다. 한글에서 열어 쪽수를 확인하도록 사용자에게 알릴 것.` : "") + tell(r.warnings)));
    s.registerTool("generate_jbe_note", {
      title: "메신저 쪽지 만들기", annotations: { destructiveHint: false, openWorldHint: false },
      description: "JB메신저 쪽지를 글과 워드 파일 링크로 준다. 먼저 list_jbe_parts의 [메신저 쪽지·문자]에서 작성법을 본다. 받은 링크는 그대로 보인다. 파일에는 굵게·색이 들어 있어 워드로 열어 복사하면 쪽지 창에 색까지 붙는다. 쪽지를 보내지는 않는다.",
      inputSchema: { text: z.string().max(5000).describe("쪽지 글. **굵게**, __밑줄__, {빨강:글}, {파랑:글}, {초록:글}, {회색:글}") },
    }, job("note", (r) => { const name = fileName("# " + r.text.split("\n")[0], "(쪽지)", ".rtf"); return `[쪽지 글] 코드 블록에 담아 보일 것\n\`\`\`\n${r.text}\n\`\`\`\n\n${link(keep(r.buffer, name), name)}${after}` +
      "\n붙이는 방법도 함께 알릴 것: 색까지 넣으려면 받은 파일을 워드로 열어 Ctrl+A, Ctrl+C 한 뒤 쪽지 창에 Ctrl+V. 한글로 열어 복사하면 모양이 깨진다. 색이 필요 없거나 워드가 없으면 위 글을 복사해 붙인다." + tell(r.warnings); }));
    return s;
  }

  const who = (req) => {
    const h = req.headers, raw = (/^Bearer\s+(\S+)$/i.exec(h.authorization || "") || [])[1] || h["x-api-key"] || new URL(req.url, "http://x").searchParams.get("key");   // 헤더를 넣을 수 없는 대화창은 주소 끝의 ?key=
    if (typeof raw !== "string" || !raw) return null;
    const got = sha(raw); let hit = null;
    for (const k of keys) if (timingSafeEqual(k.hash, got)) hit = k;
    return hit?.name ?? null;
  };
  const busy = (name) => { const now = Date.now(), a = (hits.get(name) || []).filter((t) => t > now - 60000); a.push(now); hits.set(name, a.slice(-perMinute - 1)); return a.length > perMinute; };
  const reply = (res, code, body, head = {}) => { res.writeHead(code, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...head }); res.end(JSON.stringify(body)); };
  const rpcError = (res, code, message, head) => reply(res, code, { jsonrpc: "2.0", error: { code: -32000, message }, id: null }, head);

  const http = createServer(async (req, res) => {
    try {
      let path = (req.url || "/").split("?")[0];
      if (prefix && path.startsWith(prefix + "/")) path = path.slice(prefix.length);   // 앞단이 경로를 떼지 않고 넘겨도 되게
      const m = path.match(/^\/f\/([0-9a-f]{48})(?:\/|$)/);
      if (m) {
        const f = files.get(m[1]);
        if (!/^(GET|HEAD)$/.test(req.method)) return reply(res, 405, { error: "GET만 됩니다" }, { allow: "GET, HEAD" });
        if (!f || f.until <= Date.now()) { res.writeHead(404, { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" }); return res.end("링크가 만료되었거나 없는 파일입니다. 대화창에서 다시 만들어 달라고 하세요."); }
        res.writeHead(200, { "content-type": f.name.endsWith(".rtf") ? "application/rtf" : "application/hwp+zip", "content-length": f.data.length, "content-disposition": `attachment; filename="report${f.name.endsWith(".rtf") ? ".rtf" : ".hwpx"}"; filename*=UTF-8''${encodeURIComponent(f.name).replace(/[()'*]/g, (c) => "%" + c.charCodeAt(0).toString(16))}`, "cache-control": "no-store", "x-content-type-options": "nosniff", "x-robots-tag": "noindex", "referrer-policy": "no-referrer" });
        return res.end(req.method === "HEAD" ? undefined : f.data);
      }
      if (path === "/health") return reply(res, 200, { ok: true });
      if (path !== "/mcp") return reply(res, 404, { error: "없는 주소" });
      const name = who(req);
      if (!name) return rpcError(res, 401, "접속 키가 없거나 틀렸습니다", { "www-authenticate": "Bearer" });
      if (req.method !== "POST") return rpcError(res, 405, "POST만 됩니다", { allow: "POST" });
      if (+(req.headers["content-length"] || 0) > MAX_BODY) return rpcError(res, 413, "요청이 너무 큽니다", { connection: "close" });
      const parts = []; let size = 0;
      for await (const c of req) { size += c.length; if (size > MAX_BODY) return rpcError(res, 413, "요청이 너무 큽니다", { connection: "close" }); parts.push(c); }
      let body; try { body = JSON.parse(Buffer.concat(parts).toString("utf8")); } catch { return rpcError(res, 400, "JSON이 아닙니다"); }
      const calls = (Array.isArray(body) ? body : [body]).filter((b) => b?.method === "tools/call").length;
      if (calls > 1) return rpcError(res, 400, "도구는 한 번에 하나씩 부르세요");
      if (calls && busy(name)) return rpcError(res, 429, "요청이 너무 잦습니다. 1분 뒤에 다시 하세요", { "retry-after": "60" });
      const s = tools(name), t = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
      res.on("close", () => { t.close(); s.close(); });
      await s.connect(t);
      await t.handleRequest(req, res, body);
    } catch (e) { log(`오류 ${e?.name}`); if (!res.headersSent) rpcError(res, 500, "서버 오류"); else res.end(); }
  });
  http.requestTimeout = 30000; http.headersTimeout = 10000;
  http.on("close", () => { clearInterval(sweep); for (const w of alive) w.terminate(); files.clear(); });
  return { http, stats: () => ({ files: files.size, stored, running, waiting: queue.length }) };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const e = process.env;
    if (!e.JBE_PUBLIC_URL) throw new Error("JBE_PUBLIC_URL(밖에서 보는 주소)을 정하세요");
    const port = +(e.JBE_PORT || 8790), host = e.JBE_HOST || "127.0.0.1";
    // 기록에는 시각·키 이름·도구·걸린 시간만 남긴다. 원고와 파일 이름은 남기지 않는다
    const { http } = createRemote({ keys: readKeys(e.JBE_KEYS), publicUrl: e.JBE_PUBLIC_URL, workers: +(e.JBE_WORKERS || 2), keepMs: +(e.JBE_KEEP_MIN || 60) * 60000, log: (m) => console.log(new Date().toISOString(), m) });
    http.listen(port, host, () => console.log(`jbe-doc 서버용 판: http://${host}:${port}/mcp`));
    for (const sig of ["SIGINT", "SIGTERM"]) process.on(sig, () => { http.close(() => process.exit(0)); http.closeAllConnections(); });
  } catch (err) { console.error("열지 못함: " + err.message); process.exit(1); }
}
