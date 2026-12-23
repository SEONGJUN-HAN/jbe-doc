// 프리셋 파일 읽기 (kordoc 없이 되는 부분)
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const PRESET_DIR = join(dirname(fileURLToPath(import.meta.url)), "..", "presets");
const readAll = () => readdirSync(PRESET_DIR).filter((f) => f.endsWith(".json")).sort()
  .map((f) => JSON.parse(readFileSync(join(PRESET_DIR, f), "utf8")));

export function listPresets() {
  return readAll().map((p) => ({ id: p.id, label: p.label, description: p.description, source: p.source, markdown: p.markdown }));
}

export function loadPreset(id) {
  const p = readAll().find((x) => x.id === id);
  if (!p) throw new Error(`프리셋 '${id}' 없음. 있는 것: ${listPresets().map((x) => x.id).join(", ")}`);
  return p;
}
