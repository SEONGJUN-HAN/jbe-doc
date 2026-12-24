// 서버용 판의 일꾼: 문서 하나를 만들고 끝난다. 오래 걸리거나 메모리를 많이 쓰면 remote.mjs가 이 일꾼만 멈춘다.
import { parentPort, workerData } from "node:worker_threads";
import { generateLetter } from "./letter.mjs";
import { generateOnePage, generateParts } from "./parts.mjs";

// 서버에는 한글이 없다. 목차 쪽 번호는 비워 두고(틀린 번호보다 빈칸이 낫다), 사진은 빈칸으로 둔다. 원고에 적힌 파일 위치는 열지 않는다
const safe = { files: false, photos: async (refs) => refs.map(() => null) };
const measure = async () => { throw new Error("서버에 한글이 없음"); };
// 한 장 보고서의 쪽수는 kordoc으로 어림한다. 넉넉한 간격부터 보다가 맞는 것이 나오면 멈춘다
const count = async (buffers, { goal }) => {
  const { renderHwpxToSvg } = await import("kordoc"), n = [];
  for (const b of buffers) { n.push((await renderHwpxToSvg(b, { reflow: true })).pageCount); if (n.at(-1) <= goal) break; }
  return n;
};
const make = {
  parts: ({ markdown, front, logo, org, date, evidence }) => generateParts(markdown, { front, logo, org, date, evidence, measure, ...safe }),
  onepage: ({ markdown, org, date }) => generateOnePage(markdown, { org, date, count, measure: null, ...safe }),
  letter: ({ markdown }) => generateLetter(markdown),
};
try {
  const r = await make[workerData.kind](workerData.args);
  parentPort.postMessage({ ok: true, r });
} catch (e) {
  // 원고를 고치라는 안내만 그대로 알리고, 프로그램 오류의 내용(파일 위치 등)은 내보내지 않는다
  const plain = e?.constructor === Error && /[가-힣]/.test(e.message) && !/[A-Za-z]:\\|\/(?:home|root|opt|srv|usr|var)\//.test(e.message);
  parentPort.postMessage({ ok: false, message: plain ? e.message : null, name: e?.name });
}
