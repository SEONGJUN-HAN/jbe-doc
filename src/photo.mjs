// 사진 상자(:::사진)에 넣을 사진 파일 읽기. 똑바로 세우고 크기를 줄여 JPEG로 다시 저장한다(촬영 위치 같은 사진 속 정보도 함께 지워짐).
// 원본 사진은 읽기만 한다. 브라우저판은 이 파일의 loadPhotos 대신 화면에서 고른 사진을 넘긴다.
import { execFile } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, extname, isAbsolute, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseMd, photoSlots } from "./parts/engine.mjs";
import { windowsEnv } from "./hangul.mjs";

const MAX = 1600;   // 긴 변 화소. 반 쪽 폭 사진이면 인쇄해도 넉넉하다
const PATH = /(?:^|\s)@\s*(\S.*?)\s*$/;

/** 원고에서 사진 파일 위치를 떼어 낸다(줄 번호는 그대로) → { md, refs: [{ title, path }] }. refs는 사진 칸 순서 */
export function splitPhotos(md) {
  const refs = parseMd(md).filter((b) => b.t === "box" && b.kind === "사진").flatMap((b) => photoSlots(b).slots);
  let on = false;
  const out = md.split("\n").map((l) => {
    if (/^\s*:::/.test(l)) { on = parseMd(l)[0]?.kind === "사진"; return l; }
    return on && l.trim() ? l.replace(PATH, "").trimEnd() || "|" : l;
  });
  return { md: out.join("\n"), refs };
}

/** 사진 칸 순서대로 [{ bytes, w, h } | null]. 파일이 없거나 읽지 못하면 만들지 않는다 */
export async function loadPhotos(refs) {
  const want = refs.map((r, i) => ({ i, path: r.path })).filter((r) => r.path), out = refs.map(() => null);
  if (!want.length) return out;
  const bad = [];
  for (const { path } of want) {
    if (!isAbsolute(path)) bad.push(`절대 경로로 적을 것: ${path}`);
    else if (!existsSync(path)) bad.push(`파일이 없음: ${path}`);
    else if (!/^\.(jpe?g|png|bmp|gif|tiff?)$/i.test(extname(path))) bad.push(`읽을 수 없는 형식(jpg·png로 바꿔 저장할 것): ${path}`);
  }
  if (!bad.length) {
    const dir = mkdtempSync(join(tmpdir(), "jbe-photo-"));
    try {
      const job = join(dir, "job.json");
      writeFileSync(job, JSON.stringify(want.map((r, k) => ({ src: r.path, dst: join(dir, `${k}.jpg`), max: MAX }))), "utf8");
      const text = await new Promise((res, rej) => execFile("powershell.exe", ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", join(dirname(fileURLToPath(import.meta.url)), "photo.ps1"), "-Job", job],
        { env: windowsEnv(), windowsHide: true, timeout: 90000 }, (e, so) => (e ? rej(new Error("사진을 줄이지 못했습니다(윈도우가 필요함): " + e.message.split("\n")[0])) : res(so))));
      const lines = text.trim().split(/\r?\n/);
      want.forEach((r, k) => {
        const m = (lines[k] || "").match(/^ok (\d+) (\d+)/);
        if (m) out[r.i] = { bytes: new Uint8Array(readFileSync(join(dir, `${k}.jpg`))), w: +m[1], h: +m[2] };
        else bad.push(`사진으로 열리지 않음: ${basename(r.path)}`);
      });
    } finally { rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); }
  }
  if (bad.length) throw new Error("사진을 확인해 주세요\n- " + [...new Set(bad)].join("\n- "));
  return out;
}
