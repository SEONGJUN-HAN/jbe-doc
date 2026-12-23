// 실제 한글로 확인하는 도구 시험(윈도우 + 한글 필요). npm run check:hangul → test/out/hangul/
import { readFileSync, writeFileSync, mkdirSync, rmSync, existsSync } from "node:fs";
import { createHash } from "node:crypto";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { execFileSync } from "node:child_process";
import { viewInHangul } from "../src/hangul.mjs";
import { generateParts } from "../src/parts.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const out = join(here, "out", "hangul"); rmSync(out, { recursive: true, force: true }); mkdirSync(out, { recursive: true });
const f = join(out, "한글 확인.hwpx"), pdf = join(out, "한글 확인.pdf");
writeFileSync(f, (await generateParts(readFileSync(join(here, "부품시험문서.md"), "utf8"), { org: "시험기관", date: "2027. 3." })).buffer);
const hash = () => createHash("sha256").update(readFileSync(f)).digest("hex"), h0 = hash();
let fail = 0;
const ok = (name, cond, more = "") => { console.log(`${cond ? "✓" : "✗"} ${name}${cond ? "" : "  " + more}`); if (!cond) fail++; };
const client = new Client({ name: "check-hangul", version: "0" });
await client.connect(new StdioClientTransport({ command: process.execPath, args: [join(here, "..", "src", "server.mjs")] }));
const call = (a) => client.callTool({ name: "view_in_hangul", arguments: a });
const r = await call({ file_path: f, pdf_path: pdf });
ok("쪽 그림", !r.isError && r.content.filter((c) => c.type === "image").length === 7, r.content[0].text);
r.content.filter((c) => c.type === "image").forEach((c, i) => writeFileSync(join(out, `${i + 1}.png`), Buffer.from(c.data, "base64")));
console.log("  " + r.content[0].text.replace(/\n/g, " / "));
const r2 = await call({ file_path: f });
const pics = (x) => x.content.filter((c) => c.type === "image").map((c) => c.data);
ok("쪽마다 온전히 그려짐(두 번 뽑아 같음, 빈 쪽 없음)", pics(r).length === pics(r2).length && pics(r).every((d, i) => d === pics(r2)[i] && d.length > 9000), pics(r).map((d, i) => d.length + (d === pics(r2)[i] ? "" : "≠")).join(" "));
ok("PDF 저장", existsSync(pdf) && readFileSync(pdf).subarray(0, 4).toString() === "%PDF");
ok("원본 그대로", hash() === h0);
const again = await call({ file_path: f, pdf_path: pdf }); ok("PDF 덮어쓰기 막음", again.isError && /이미 있습니다/.test(again.content[0].text));
const none = await call({ file_path: join(out, "없는파일.hwpx") }); ok("없는 파일 안내", none.isError && /파일이 없습니다/.test(none.content[0].text));
await client.close();
// 시간이 넘으면 알리고, 띄운 한글이 남지 않는지(일부러 아주 짧게 준다)
const hwps = () => execFileSync("powershell.exe", ["-NoProfile", "-Command", "@(Get-Process Hwp -ErrorAction SilentlyContinue).Id -join ','"], { encoding: "utf8" }).trim();
const before = hwps();
let msg = ""; try { await viewInHangul(f, { count: 1, timeoutMs: 2000 }); } catch (e) { msg = e.message; }
const left = hwps();
ok("시간 초과 알림", /멈췄습니다/.test(msg), msg);
ok("띄운 한글 정리", left === before, `전 [${before}] 뒤 [${left}] ${msg}`);
process.exit(fail ? 1 : 0);
