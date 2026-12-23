// 실제 한글로 문서를 열어 쪽 그림(PNG)과 PDF를 뽑는다. 윈도우 + 한글이 있을 때만 된다.
// 원본은 건드리지 않게 임시 폴더에 복사해서 연다.
import { execFile, spawn } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, extname, join } from "node:path";
import { fileURLToPath } from "node:url";

const SCRIPT = join(dirname(fileURLToPath(import.meta.url)), "hangul.ps1");
const WHY = {
  nohwp: "한글(한컴오피스)이 설치돼 있지 않거나 자동화를 쓸 수 없습니다",
  nomodule: "한글 자동화 보안 모듈(FilePathCheckerModule)이 등록돼 있지 않습니다. 등록하지 않으면 한글이 접근 허용 창을 띄우고 멈춥니다. 등록 방법은 README 설치 3단계에 있습니다",
  open: "한글이 이 파일을 열지 못했습니다",
  pdf: "PDF로 저장하지 못했습니다",
  saved: "줄 배치를 읽지 못했습니다",
};

// MCP 클라이언트는 서버에 환경 변수를 일부만 넘긴다. TMP가 없으면 한글이 파일을 열지 못하고(2026-12-23 실측)
// 다른 값도 믿을 수 없으므로 빠진 윈도우 기본값을 채운다(이미 있는 값은 그대로 둠).
export function windowsEnv(env = process.env) {
  const have = new Set(Object.keys(env).map((k) => k.toUpperCase()));
  const get = (k) => env[Object.keys(env).find((x) => x.toUpperCase() === k)];
  const root = get("SYSTEMROOT") || get("WINDIR") || "C:\\Windows", drive = get("SYSTEMDRIVE") || root.slice(0, 2);
  const pf = `${drive}\\Program Files`, pf86 = `${pf} (x86)`;
  const tmp = get("TEMP") || get("TMP") || tmpdir();
  const std = {
    TMP: tmp, TEMP: tmp,
    SystemRoot: root, windir: root, SystemDrive: drive, ComSpec: `${root}\\System32\\cmd.exe`, OS: "Windows_NT", PATHEXT: ".COM;.EXE;.BAT;.CMD",
    ProgramData: `${drive}\\ProgramData`, ALLUSERSPROFILE: `${drive}\\ProgramData`, PUBLIC: `${drive}\\Users\\Public`,
    ProgramFiles: pf, "ProgramFiles(x86)": pf86, ProgramW6432: pf,
    CommonProgramFiles: `${pf}\\Common Files`, "CommonProgramFiles(x86)": `${pf86}\\Common Files`, CommonProgramW6432: `${pf}\\Common Files`,
  };
  const out = { ...env };
  for (const [k, v] of Object.entries(std)) if (!have.has(k.toUpperCase())) out[k] = v;
  return out;
}

// 시간이 넘었을 때: 이 도구가 띄운 자동화 한글만 끝낸다. 하나로 가려지지 않으면(다른 프로그램도 한글을 쓰는 중) 손대지 않는다
function stopOwnHwp(before, since, env) {
  const cmd = `$n=@(Get-CimInstance Win32_Process -Filter "Name='Hwp.exe'" | Where-Object { $_.CommandLine -match 'Automation' -and @(${before || "0"}) -notcontains $_.ProcessId -and $_.CreationDate -ge [DateTimeOffset]::FromUnixTimeMilliseconds(${since}).LocalDateTime }); if($n.Count -eq 1){Stop-Process -Id $n[0].ProcessId -Force;'stopped'}else{"left=$($n.Count)"}`;
  return new Promise((res) => execFile("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", cmd], { env, windowsHide: true, timeout: 10000 }, (e, so) => res(String(so || "").trim())));
}

function run(env, timeoutMs, base) {
  return new Promise((resolve, reject) => {
    const ps = spawn("powershell.exe", ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", SCRIPT], { env: { ...base, ...env }, windowsHide: true });
    const since = Date.now() - 1000;
    let out = "", err = "", late = false;
    const timer = setTimeout(async () => {
      late = true;
      ps.kill();
      await new Promise((r) => setTimeout(r, 1500));   // 뒤늦게 뜨는 한글까지 기다렸다 본다
      const r = await stopOwnHwp((out.match(/^before=([\d,]*)/m) || [])[1], since, windowsEnv());
      reject(new Error(`한글이 ${timeoutMs / 1000}초 안에 끝나지 않아 멈췄습니다` + (/left=[2-9]/.test(r) ? ". 남은 한글 프로세스가 있으니 작업 관리자에서 확인하세요" : "")));
    }, timeoutMs);
    ps.stdout.on("data", (d) => (out += d));
    ps.stderr.on("data", (d) => (err += d));
    ps.on("error", (e) => { clearTimeout(timer); reject(e); });
    ps.on("close", (code) => {
      clearTimeout(timer);
      if (late) return;
      const bad = (out.match(/^error=(\w+)/m) || [])[1];
      if (bad) return reject(new Error(WHY[bad] || `쪽 그림을 만들지 못했습니다(${bad})`));
      if (code) return reject(new Error("한글 자동화 실패: " + err.trim().slice(0, 400)));
      resolve(out);
    });
  });
}

/** 여유 있는 것부터 넣은 HWPX들의 쪽수. 한글을 한 번만 켜고, goal쪽 이하가 나오면 거기서 멈춘다 → [2, 2, 1] */
export async function countPages(buffers, { goal = 1, timeoutMs = 45000, baseEnv = windowsEnv() } = {}) {
  if (process.platform !== "win32") throw new Error("한글로 확인하기는 윈도우에서만 됩니다");
  const dir = mkdtempSync(join(tmpdir(), "jbe-one-"));
  try {
    buffers.forEach((b, i) => writeFileSync(join(dir, i + ".hwpx"), b));
    const out = await run({ JBE_MODE: "count", JBE_GOAL: String(goal), JBE_FILE: dir }, timeoutMs, baseEnv);
    return [...out.matchAll(/^count=(\d+)/gm)].map((m) => +m[1]);
  } finally {
    rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
}

const placesOf = (out) => [...out.matchAll(/^place=(\d+),(\d+),(\d+)/gm)].map((m) => ({ page: +m[2], print: +m[3] }));

/** 한글이 실제로 배치한 결과: { total, places: [{ page, print }](문단 순서), saved: 한글이 저장한 HWPX } */
export async function measureInHangul(buffer, { timeoutMs = 60000, baseEnv = windowsEnv() } = {}) {
  if (process.platform !== "win32") throw new Error("한글로 확인하기는 윈도우에서만 됩니다");
  const dir = mkdtempSync(join(tmpdir(), "jbe-measure-"));
  try {
    const f = join(dir, "doc.hwpx");
    writeFileSync(f, buffer);
    const out = await run({ JBE_MODE: "measure", JBE_FILE: f, JBE_OUT: dir }, timeoutMs, baseEnv);
    return { total: +(out.match(/^pages=(\d+)/m) || [])[1], places: placesOf(out), saved: readFileSync(join(dir, "saved.hwpx")) };
  } finally {
    rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
}

/** { total, pages: [{ page, png(Buffer) }], pdf: 저장한 경로|null, measured: measureInHangul과 같은 모양|null } */
export async function viewInHangul(file, { from = 1, count = 8, dpi = 80, pdfPath = null, timeoutMs = 45000, baseEnv = windowsEnv() } = {}) {
  if (process.platform !== "win32") throw new Error("한글로 확인하기는 윈도우에서만 됩니다");
  if (!existsSync(file)) throw new Error("파일이 없습니다: " + file);
  const dir = mkdtempSync(join(tmpdir(), "jbe-doc-"));
  try {
    const copy = join(dir, "doc" + extname(file).toLowerCase());
    copyFileSync(file, copy);
    const out = await run({ JBE_MODE: "view", JBE_FILE: copy, JBE_OUT: dir, JBE_FROM: String(from), JBE_COUNT: String(count), JBE_DPI: String(dpi), JBE_PDF: pdfPath ? "1" : "0" }, timeoutMs, baseEnv);
    const total = +(out.match(/^pages=(\d+)/m) || [])[1];
    const pages = [...out.matchAll(/^image=(\d+)/gm)].map((m) => ({ page: +m[1], png: readFileSync(join(dir, m[1] + ".png")) }));
    if (pdfPath) { mkdirSync(dirname(pdfPath), { recursive: true }); copyFileSync(join(dir, "out.pdf"), pdfPath); }
    const saved = join(dir, "saved.hwpx");
    return { total, pages, pdf: pdfPath, measured: existsSync(saved) ? { total, places: placesOf(out), saved: readFileSync(saved) } : null };
  } finally {
    rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
}
