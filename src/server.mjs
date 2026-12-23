#!/usr/bin/env node
// jbe-doc MCP 서버: 전북교육청 개조식 보고서 프리셋으로 hwpx를 만든다.
import { existsSync, writeFileSync, mkdirSync } from "node:fs";
import { basename, dirname, isAbsolute } from "node:path";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { listPresets } from "./presets.mjs";
import { generateParts, PARTS_GUIDE, FRONTS } from "./parts.mjs";
import { viewInHangul } from "./hangul.mjs";

const server = new McpServer({ name: "jbe-doc", version: "0.4.0" }, {
  instructions:
    "전북특별자치도교육청 개조식 보고서(계획서)를 HWPX로 만든다. 도교육청이 실제로 게시한 모범 문서를 실측한 프리셋을 쓴다. " +
    "공식 표준 서식은 아니다(도교육청 문서 관행 실측). 만드는 길은 두 가지다. " +
    "(1) 깔끔 보고서 generate_jbe_parts_report: 절차·일정·예산·체계도·현행/개선 비교 같은 상자 부품이 필요하거나 모양을 따로 정하지 않은 계획서·보고서. 먼저 list_jbe_parts로 작성법을 본다. " +
    "(2) 프리셋 generate_jbe_report: 띠형·키워드형·번호형을 지정했을 때. 두 방식의 마크다운 규칙은 서로 다르니 섞지 않는다. 프리셋은 먼저 list_jbe_presets로 프리셋과 마크다운 작성법을 보고, " +
    "어떤 프리셋을 쓸지 불분명하면 사용자에게 묻는다. 만든 뒤에는 view_in_hangul로 실제 한글에서 본 모양을 직접 확인하고, 제목만 남은 쪽·넘친 칸·거의 빈 쪽이 있으면 원고를 고쳐 다시 만든다. " +
    "한글이 없는 PC면 kordoc의 render_document로 대신한다(근사치).",
});

const presets = listPresets();

server.registerTool("list_jbe_presets", {
  title: "전북교육청 보고서 프리셋 목록",
  description: "쓸 수 있는 전북교육청 개조식 보고서 프리셋과 각 프리셋의 마크다운 작성법·근거 문서를 보여준다.",
  inputSchema: {},
}, async () => ({
  content: [{ type: "text", text: presets.map((p) =>
    `■ ${p.id} — ${p.label}\n  ${p.description}\n  작성법: ${p.markdown.guide}\n  근거: ${p.source.doc} (${p.source.dept}, ${p.source.posted}) ${p.source.url}`).join("\n\n") +
    "\n\n공통: # 문서 제목, 제목 바로 아래 '> …하고자 함' 한 문장(보고 목적), ## 장(Ⅰ Ⅱ 자동 번호). 표는 GFM 파이프 표. 표지·목차(장, 선택하면 절까지)는 자동. 붙임은 목차에 넣지 않는다. " +
    "붙임·참고·서식은 '## 붙임 1. 제목', '## 참고 1. 제목', '## 서식 1. 제목'처럼 쓰면 새 쪽에서 라벨 상자로 시작하고 장 번호에서 빠진다(본문 뒤에 둔다)." }],
}));

server.registerTool("generate_jbe_report", {
  title: "전북교육청 개조식 보고서 만들기",
  description: "마크다운을 전북교육청 프리셋 서식의 HWPX로 만든다. 프리셋별 제목 단계(###·####)의 뜻이 다르니 list_jbe_presets의 작성법을 따른다. " +
    "'### 과제: 제목'은 과제 띠가 있는 프리셋(번호형)에서 과제 띠가 되고, 다른 프리셋에선 보통 절이 된다.",
  inputSchema: {
    preset: z.enum(presets.map((p) => p.id)).describe("프리셋 id"),
    markdown: z.string().describe("보고서 마크다운 전문"),
    output_path: z.string().describe("저장할 .hwpx 절대 경로"),
    dept: z.string().optional().describe("표지 부서명(예: 민주시민교육과). 【 】는 자동"),
    date: z.string().optional().describe("표지 날짜 'YYYY. M.' 또는 'YYYY. M. D.'. 없으면 오늘"),
    org: z.string().optional().describe("표지 기관명. 기본 전북특별자치도교육청 (학교면 학교명)"),
    toc_depth: z.enum(["장", "절"]).optional().describe("목차 깊이. '장'=장만(기본), '절'=장+절"),
    toc_pages: z.enum(["빈칸", "추정"]).optional().describe("목차 쪽 번호. '빈칸'=점선만 두고 한글에서 직접 입력(기본), '추정'=자동 추정(어긋날 수 있음)"),
  },
}, async ({ preset, markdown, output_path, dept, date, org, toc_depth, toc_pages }) => {
  if (!isAbsolute(output_path)) throw new Error("output_path는 절대 경로여야 합니다");
  const { generate } = await import("./engine.mjs");   // 프리셋 방식만 kordoc을 쓴다
  const { buffer, warnings } = await generate(markdown, preset, { dept, date, org, tocDepth: toc_depth, tocPages: toc_pages });
  mkdirSync(dirname(output_path), { recursive: true });
  writeFileSync(output_path, buffer);
  return {
    content: [{ type: "text", text: `저장: ${output_path} (${Math.round(buffer.length / 1024)}KB, 프리셋 ${preset})` +
      (warnings.length ? `\n경고: ${warnings.join(" / ")}` : "") +
      "\n다음: view_in_hangul(file_path=위 경로)로 실제 모양을 확인" }],
  };
});

server.registerTool("list_jbe_parts", {
  title: "깔끔 보고서 부품과 작성법",
  description: "깔끔 보고서(부품 조합)에서 쓸 수 있는 부품(참고·절차·비교·일정·예산·단계별 운영·체계도·시간계획·결론도출·피라미드)과 마크다운 작성법을 보여준다. generate_jbe_parts_report를 쓰기 전에 본다.",
  inputSchema: {},
  annotations: { readOnlyHint: true },
}, async () => ({ content: [{ type: "text", text: PARTS_GUIDE }] }));

server.registerTool("generate_jbe_parts_report", {
  title: "깔끔 보고서 만들기(부품 조합)",
  description: "마크다운을 실제 공문서에서 뽑은 부품(제목 띠·장 제목·표·절차·일정표·예산표·체계도 등)으로 조립해 개조식 계획서·보고서 HWPX를 만든다. " +
    "작성법은 list_jbe_parts를 따른다. 상자를 안 닫았거나 이름이 틀리면 만들지 않고 고칠 줄을 알려 준다.",
  inputSchema: {
    markdown: z.string().describe("보고서 마크다운 전문(list_jbe_parts 작성법)"),
    output_path: z.string().describe("저장할 .hwpx 절대 경로"),
    front: z.enum(FRONTS).optional().describe("앞 쪽. 기본 '표지목차'. 표지에는 전북교육청 로고·표어가 들어간다"),
    org: z.string().optional().describe("표지 기관명(예: 군산금강중학교). 모르면 사용자에게 묻는다"),
    date: z.string().optional().describe("표지 날짜 'YYYY. M.' 또는 'YYYY. M. D.'. 없으면 이번 달"),
    overwrite: z.boolean().optional().describe("같은 이름의 파일을 덮어쓸지. 기본 false(사용자가 한글에서 고친 파일 보호)"),
  },
}, async ({ markdown, output_path, front, org, date, overwrite }) => {
  if (!isAbsolute(output_path)) throw new Error("output_path는 절대 경로여야 합니다");
  if (!/\.hwpx$/i.test(output_path)) throw new Error("output_path는 .hwpx로 끝나야 합니다");
  const taken = () => new Error("같은 이름의 파일이 이미 있습니다. 다른 이름을 쓰거나, 덮어써도 되면 overwrite: true로 다시 부르세요: " + output_path);
  if (!overwrite && existsSync(output_path)) throw taken();
  const { buffer, warnings } = await generateParts(markdown, { front, org, date });
  mkdirSync(dirname(output_path), { recursive: true });
  try { writeFileSync(output_path, buffer, { flag: overwrite ? "w" : "wx" }); } catch (e) {
    if (e.code === "EEXIST") throw taken();
    if (e.code === "EBUSY" || e.code === "EPERM") throw new Error("파일에 쓸 수 없습니다. 한글에서 열려 있으면 닫고 다시 하세요: " + output_path);
    throw e;
  }
  return {
    content: [{ type: "text", text: `저장: ${output_path} (${Math.round(buffer.length / 1024)}KB, 구조 검사 통과)` +
      (warnings.length ? `\n확인할 점:\n- ${warnings.join("\n- ")}` : "") +
      "\n다음: view_in_hangul(file_path=위 경로)로 실제 모양을 확인" }],
  };
});

server.registerTool("view_in_hangul", {
  title: "한글로 모양 확인",
  description: "한글 문서(.hwpx·.hwp)를 이 PC의 실제 한글로 열어 쪽 그림을 보여준다. 인쇄 모양과 같다. pdf_path를 주면 PDF로도 저장한다. " +
    "원본은 고치지 않는다(복사본으로 엶). 윈도우와 한글이 필요하다.",
  inputSchema: {
    file_path: z.string().describe("확인할 .hwpx/.hwp 절대 경로"),
    from_page: z.number().int().min(1).optional().describe("시작 쪽. 기본 1"),
    page_count: z.number().int().min(1).max(12).optional().describe("볼 쪽 수. 기본 8"),
    dpi: z.number().int().min(50).max(150).optional().describe("그림 해상도. 기본 80. 작은 글자를 볼 때만 올린다"),
    pdf_path: z.string().optional().describe("PDF를 저장할 절대 경로(.pdf). 사용자가 PDF를 원할 때만"),
    overwrite: z.boolean().optional().describe("같은 이름의 PDF를 덮어쓸지. 기본 false"),
  },
}, async ({ file_path, from_page, page_count, dpi, pdf_path, overwrite }) => {
  if (!isAbsolute(file_path) || !/\.hwpx?$/i.test(file_path)) throw new Error("file_path는 .hwpx나 .hwp 파일의 절대 경로여야 합니다");
  if (pdf_path && (!isAbsolute(pdf_path) || !/\.pdf$/i.test(pdf_path))) throw new Error("pdf_path는 .pdf로 끝나는 절대 경로여야 합니다");
  if (pdf_path && !overwrite && existsSync(pdf_path)) throw new Error("같은 이름의 PDF가 이미 있습니다. 다른 이름을 쓰거나 overwrite: true로 다시 부르세요: " + pdf_path);
  const r = await viewInHangul(file_path, { from: from_page, count: page_count, dpi, pdfPath: pdf_path });
  const nos = r.pages.map((p) => p.page);
  return {
    content: [
      { type: "text", text: `${basename(file_path)}: 모두 ${r.total}쪽` + (nos.length ? `, ${nos[0]}~${nos.at(-1)}쪽 그림` : `. ${from_page}쪽은 없음`) + (r.pdf ? `\nPDF 저장: ${r.pdf}` : "") },
      ...r.pages.map((p) => ({ type: "image", data: p.png.toString("base64"), mimeType: "image/png" })),
    ],
  };
});

await server.connect(new StdioServerTransport());
