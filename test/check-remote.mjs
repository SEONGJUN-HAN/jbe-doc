// 서버용 판 점검: 실제 HTTP로 띄워 MCP 접속, 접속 키, 내려받는 링크, 파일 위치 막기, 한도를 본다. 만든 문서는 test/out/remote에 둔다.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import JSZip from "jszip";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { createRemote, missingEdits, readKeys, REMOTE_GUIDE } from "../src/remote.mjs";
import { validateHwpx } from "../src/validate.mjs";

const here = dirname(fileURLToPath(import.meta.url)), out = join(here, "out", "remote"); mkdirSync(out, { recursive: true });
let fail = 0;
const ok = (n, c, more = "") => { console.log(`${c ? "✓" : "✗"} ${n}${c ? "" : "  " + more}`); if (!c) fail++; };
const KEY = "a".repeat(20) + "0123456789abcdef", KEY2 = "b".repeat(20) + "0123456789abcdef", logs = [];
const open = async (opt = {}) => {
  const port = 20000 + Math.floor(Math.random() * 20000), root = `http://127.0.0.1:${port}/doc`;
  const R = createRemote({ keys: readKeys(`시험:${KEY},둘째:${KEY2}`), publicUrl: root, log: (m) => logs.push(m), ...opt });
  await new Promise((r) => R.http.listen(port, "127.0.0.1", r));
  return { ...R, root, stop: () => { R.http.closeAllConnections(); R.http.close(); } };
};
const connect = async (root, key = KEY) => { const c = new Client({ name: "시험", version: "1" }); await c.connect(new StreamableHTTPClientTransport(new URL(root + "/mcp"), { requestInit: { headers: { authorization: "Bearer " + key } } })); return c; };
const call = async (c, name, args = {}) => { const r = await c.callTool({ name, arguments: args }); return { text: r.content.map((x) => x.text).join("\n"), bad: !!r.isError }; };
const url = (t) => [...t.matchAll(/\]\((http[^)]+)\)/g)].map((m) => m[1]);
const post = (root, body, head = {}) => fetch(root + "/mcp", { method: "POST", headers: { "content-type": "application/json", accept: "application/json, text/event-stream", ...head }, body });

ok("작성법에서 PC용 안내를 모두 뺌", !missingEdits.length && !/read_jbe|edit_jbe|view_in|_path|절대 경로|[A-Z]:\\/.test(REMOTE_GUIDE) && /:::사진/.test(REMOTE_GUIDE) && /시행 공문/.test(REMOTE_GUIDE), missingEdits.join());
const throws = (f) => { try { f(); return false; } catch { return true; } };
ok("키가 없거나 짧으면 열지 않음", throws(() => readKeys("")) && throws(() => readKeys("가:짧음")));

const S = await open(), c = await connect(S.root);
const names = (await c.listTools()).tools.map((t) => t.name).sort();
ok("도구 4개", names.join() === "generate_jbe_letter,generate_jbe_onepage,generate_jbe_parts_report,list_jbe_parts", names.join());
ok("주소 끝의 키로도 접속", (await fetch(S.root + "/mcp?key=" + KEY, { method: "POST", headers: { "content-type": "application/json", accept: "application/json, text/event-stream" }, body: '{"jsonrpc":"2.0","id":1,"method":"tools/list"}' })).status === 200);
ok("도구 설명 앞 160자에 작성법과 링크 안내", (await c.listTools()).tools.every((t) => t.name === "list_jbe_parts" ? /먼저 부른다/.test(t.description.slice(0, 160)) : /list_jbe_parts/.test(t.description.slice(0, 150)) && /링크는 그대로/.test(t.description.slice(0, 150))));
for (const [n, h] of [["키 없음", {}], ["틀린 키", { authorization: "Bearer " + "x".repeat(36) }]]) ok(`${n} 거절`, (await post(S.root, '{"jsonrpc":"2.0","id":1,"method":"tools/list"}', h)).status === 401);

const md = readFileSync(join(here, "부품시험문서.md"), "utf8"), one = readFileSync(join(here, "한장시험문서.md"), "utf8");
const letter = "# 학교 업무 간소화 추진계획 안내\n수신: 관내 각급학교장\n- 관련: ○○과-○○(2027. 1. 5.)\n- 추진계획을 붙임과 같이 안내하오니, 기한까지 제출하여 주시기 바랍니다.\n  - 제출 기한: 2027. 1. 29.(금)\n  - 제출 방법: 업무관리시스템\n붙임: 추진계획 1부.\n";
const t0 = Date.now(), [a, b, l] = await Promise.all([call(c, "generate_jbe_parts_report", { markdown: md, org: "시험기관", evidence: true }), call(c, "generate_jbe_onepage", { markdown: one }), call(c, "generate_jbe_letter", { markdown: letter })]);
console.log(`  (셋을 한꺼번에 ${Date.now() - t0}ms)`);
const get = async (t, name) => { const r = await fetch(url(t)[0]), buf = Buffer.from(await r.arrayBuffer()); writeFileSync(join(out, name), buf); return { r, buf }; };
for (const [n, x, f] of [["깔끔 보고서", a, "깔끔.hwpx"], ["한 장 보고서", b, "한장.hwpx"], ["시행 공문", l, "공문.hwpx"]]) {
  if (x.bad || !url(x.text).length) { ok(n, false, x.text); continue; }
  const { r, buf } = await get(x.text, f);
  ok(`${n} 만들고 내려받음`, r.status === 200 && !(await validateHwpx(buf)).length && /attachment/.test(r.headers.get("content-disposition")) && /%/.test(r.headers.get("content-disposition")));
}
ok("출처표 링크도 줌", url(a.text).length === 2 && /출처표/.test(a.text));
ok("목차 쪽 번호를 비웠다고 알림", /쪽 번호는 비어 있다/.test(a.text) && !/view_in_hangul|서버에 한글이 없음/.test(a.text), a.text);
ok("한 장 보고서 쪽수를 어림이라고 알림", /어림으로 1쪽/.test(b.text), b.text);
ok("공문 본문을 글로도 줌", /붙임 {2}추진계획 1부\. {2}끝\./.test(l.text), l.text);

// 원고에 서버 안의 파일 위치를 적어도 열지 않는다
const secret = join(out, "비밀.txt"); writeFileSync(secret, "비밀 숫자 98765");
const spy = await call(c, "generate_jbe_parts_report", { markdown: `# 시험\n> 확인하고자 함\n## 장\n- 값은 98,765건 {출처: 가; 1쪽; 2026년}\n{자료 가: 비밀 @ ${secret}}\n:::사진 2칸\n가 @ ${join(here, "없는 사진.jpg")}\n나\n:::\n` });
ok("파일 위치를 열지 않음", !spy.bad && !/대조|찾지 못한|파일이 없음/.test(spy.text), spy.text);
if (!spy.bad) { const z = await JSZip.loadAsync((await get(spy.text, "사진칸.hwpx")).buf), sec = await z.file("Contents/section0.xml").async("string"); ok("사진은 빈칸, 위치는 찍히지 않음", !/없는 사진|비밀 @/.test(sec) && !Object.keys(z.files).some((f) => /BinData\/.*\.jpg/.test(f) && /photo/.test(f))); }

const wrong = await call(c, "generate_jbe_parts_report", { markdown: "# 제목\n## 장\n:::참고\n- 안 닫음\n" });
ok("형식이 틀리면 고칠 줄을 알려 줌", wrong.bad && /닫지 않음/.test(wrong.text) && !url(wrong.text).length, wrong.text);
const evil = await call(c, "generate_jbe_letter", { markdown: letter.replace("학교 업무", "../..\\\\<b>학교\u202e 업무") });
ok("파일 이름의 위험한 글자를 뺌", !evil.bad && !/\.\.%2F|%5C|%3C|%E2%80%AE/i.test(url(evil.text)[0]), url(evil.text)[0]);
const big = await call(c, "generate_jbe_letter", { markdown: "가".repeat(60001) }).catch((e) => ({ bad: true, text: e.message }));
ok("너무 긴 원고 거절", big.bad);
ok("너무 큰 요청 거절", (await post(S.root, JSON.stringify({ x: "a".repeat(1100000) }), { authorization: "Bearer " + KEY }).catch(() => ({ status: 413 }))).status === 413);
ok("도구를 묶어 부르면 거절", (await post(S.root, JSON.stringify([1, 2].map((id) => ({ jsonrpc: "2.0", id, method: "tools/call", params: { name: "list_jbe_parts", arguments: {} } }))), { authorization: "Bearer " + KEY })).status === 400);
const u = url(l.text)[0];
ok("링크를 짐작할 수 없음", (await fetch(u.replace(/\/f\/[0-9a-f]{48}/, "/f/" + "0".repeat(48)))).status === 404 && (await fetch(S.root + "/f/")).status === 404);
ok("기록에 원고·파일 이름이 없음", logs.length > 3 && !logs.some((x) => /간소화|hwpx|98,?765|비밀/.test(x)), logs.join(" / "));
S.stop();

const T = await open({ keepMs: 400, perMinute: 3 }), d = await connect(T.root), r1 = await call(d, "generate_jbe_letter", { markdown: letter }), u1 = url(r1.text)[0];
const first = (await fetch(u1)).status; await new Promise((r) => setTimeout(r, 900));
ok("시간이 지나면 지움", first === 200 && (await fetch(u1)).status === 404 && T.stats().files === 0 && T.stats().stored === 0, `${first} ${JSON.stringify(T.stats())}`);
await call(d, "list_jbe_parts"); await call(d, "list_jbe_parts");
ok("너무 잦으면 막고, 다른 키는 그대로", await call(d, "list_jbe_parts").then(() => false, (e) => /잦습니다|429/.test(e.message)) && !(await call(await connect(T.root, KEY2), "list_jbe_parts")).bad);
T.stop();
const Q = await open({ timeoutMs: 1 }), q = await call(await connect(Q.root), "generate_jbe_letter", { markdown: letter });
ok("오래 걸리면 멈추고 자리를 비움", q.bad && /오래 걸려/.test(q.text) && Q.stats().running === 0, q.text);
Q.stop();
console.log(fail ? `${fail}개 틀림` : "모두 통과");
process.exit(fail ? 1 : 0);
