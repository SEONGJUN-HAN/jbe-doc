// 깔끔 보고서(부품 조합) — 실제 공문서에서 뽑은 부품을 복제해 마크다운을 채운다.
// kordoc을 쓰지 않는다(의존: jszip뿐).
// 엔진·내장 서식의 원본은 src/parts/다. 공문만들기 HTML판에는 scripts/sync-parts.mjs로 내보낸다.
import JSZip from "jszip";
import { lintMarkdown } from "./lint.mjs";
import { validateHwpx } from "./validate.mjs";
import { fillTemplate, parseMd } from "./parts/engine.mjs";
import { PRESET_FILES, PRESET_BLOCKS, PRESET_FRONT } from "./parts/preset.mjs";

export const FRONTS = ["표지목차", "표지", "목차", "없음"];

export const PARTS_GUIDE = `깔끔 보고서 — 실제 공문서에서 뽑은 부품으로 만드는 개조식 계획서·보고서

[뼈대]
# 문서 제목 (첫 줄)
> 목적 한 문장, "~하고자 함"으로 끝냄 (제목 바로 아래 → 개요 상자)
## 장 제목 (3~6개, Ⅰ Ⅱ 번호는 자동이니 쓰지 않음)
### 절 제목 (1. 2. 번호 띠 자동. 장 하나에 갈래가 여럿일 때만, 아니면 생략)
#### 큰 항목 (가. 나. 자동)
- 내용 항목, 하위는 공백 2칸씩 더 들여 "  - ", "    - "
※ 참고·출처 한 줄
| 표 | GFM 파이프 표. 합계 행은 "계" |
## 붙임 1. 제목 (맨 뒤. 제목만 두지 말고 서식이면 빈칸 표, 자료면 표와 요약을 채움)

[부품 상자] ":::이름"으로 열고 ":::" 한 줄로 닫는다. 내용에 맞을 때만 골라 쓴다.

▸ 묶어 보일 참고 내용
:::참고 < 참 고 >
- 내용
:::

▸ 사업·과제 개요 요약 3~6줄: 항목 이름 | 내용
:::개요
목적 | 행정실 업무 경감
대상 | 관내 학교 행정실
일정 | 2027. 3.~12.
예산 | ○○천원
:::

▸ 전체 그림(보고서에 한 번): 층 이름 | 글. 과제 층은 "이름 : 세부, 세부"를 2~4개 나란히(짧은 낱말로)
:::비전체계도
비전 | 함께 성장하는 ○○교육
목표 | 기초학력 보장 | 학습 결손 예방
과제 | 진단 강화 : 진단검사, 이력 관리 | 지원 확대 : 학습 도움반, 학습 상담
:::

▸ 과제별 세부 내용 한눈에: 과제명 | 세부 | 세부. 번호(1, 1-1)는 자동
:::추진과제
맞춤형 연수 운영 | 집합 연수 | 찾아가는 컨설팅
사례 나눔 | 활용 사례 수합 | 사례집 공유
:::

▸ 흐르는 절차 2~6단계: 단계 이름 | 내용 | 내용
:::절차
수요 조사 | 학교별 희망 조사
집합 연수 | 연수 2회
:::

▸ 누가(또는 무엇을) 언제 하는지까지 보이는 절차: 이름 | 내용 | 시기. 머리말은 "시기" 또는 "담당"
:::절차 시기
교육지원청 | 계획 안내 | 3월
학교 | 신청서 제출 | 4월
:::

▸ 현행과 개선. "---" 위가 현행, 아래가 개선
:::비교
- 현행 내용
---
- 개선 내용
:::

▸ 월별 추진 일정: 과제 | 달 ("3~6월", "5, 7월", "연중"). 학년도 계획이면 "3~2월", 아니면 생략
:::일정 3~2월
수요 조사 | 3월
연수 운영 | 4~5월
:::

▸ 구분 | 산출 근거 | 금액(천원 단위 숫자). 합계는 자동이니 쓰지 않음
:::예산
운영비 | 강사수당 300천원×2회 | 600
:::

▸ 시기별 2~8단계: 시기 | 단계 | 내용 | 내용
:::단계별 운영
3월 | 준비 | 계획 수립
4~5월 | 운영 | 연수 2회
:::

▸ 첫 줄이 위 상자, 다음 줄부터 아래 상자 2~6개: 이름 | 내용 | 내용
:::체계도
함께 성장하는 ○○교육
학생 | 기초학력 보장
교원 | 수업 연수
:::

▸ 당일 시간표: 시작~끝 | 주요 내용 | 비고. 소요 시간은 자동
:::시간계획
13:00~13:30 | 등록 및 안내 | 행정실
:::

▸ 위 상자 2~6개: 제목 | 내용. "---" 아래 한 줄이 결론
:::결론도출
현황 분석 | 독서량 감소
설문 결과 | 독서 시간 부족
---
학교 단위 독서 시간 확보
:::

▸ 3~6단, 첫 줄이 꼭대기: 단 이름 | 설명
:::피라미드
비전 | 함께 성장하는 학교
목표 | 기초학력 보장
과제 | 맞춤형 지원
:::

[문장] 개조식 명사형(~함, ~임, ~ 추진). **굵게**는 몇 군데만. 날짜는 "2026. 10. 13.(화)".
자료에 없는 숫자·이름·사실은 지어내지 말고 "○○"로 비운다.`;

// 엔진은 모르는 상자 이름을 본문 글자로 흘리고, 안 닫힌 상자는 뒤 내용을 모두 삼킨다 → 만들기 전에 막는다
export function checkMarkdown(md) {
  const errors = [];
  let open = null;
  md.split("\n").forEach((line, i) => {
    if (!/^\s*:::/.test(line)) return;
    const n = i + 1;
    if (/^\s*:::\s*$/.test(line)) {
      if (!open) errors.push(`${n}행: 여는 줄 없이 ':::'로 닫음`);
      open = null;
      return;
    }
    if (open) errors.push(`${open.n}행 '${open.line}' 상자를 ':::'로 닫지 않음(${n}행에서 새 상자 시작)`);
    if (parseMd(line)[0]?.t !== "box") errors.push(`${n}행: 모르는 부품 '${line.trim()}'`);
    open = { n, line: line.trim() };
  });
  if (open) errors.push(`${open.n}행 '${open.line}' 상자를 ':::'로 닫지 않음`);
  if (!/^#\s+\S/m.test(md)) errors.push("'# 문서 제목' 줄이 없음");
  if (!/^##\s+(?!붙\s*임)\S/m.test(md)) errors.push("'## 장 제목'이 하나도 없음");
  return errors;
}

/** 마크다운 → { buffer, warnings }. front: 표지목차|표지|목차|없음 */
export async function generateParts(markdown, { front = "표지목차", org, date } = {}) {
  const md = markdown.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n").replace(/\u00A0/g, " ").replace(/[\u200B\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "").trim() + "\n";
  const errors = checkMarkdown(md);
  if (errors.length) throw new Error("마크다운을 고쳐 주세요\n- " + errors.join("\n- "));

  const dec = (k) => new Uint8Array(Buffer.from(PRESET_FILES[k], "base64"));
  const blocks = {};
  for (const [role, [file, idx]] of Object.entries(PRESET_BLOCKS)) blocks[role] = { bytes: dec(file), idx };
  const f = { org, date };
  if (front.includes("표지")) f.cover = dec(PRESET_FRONT.cover);
  if (front.includes("목차")) f.toc = dec(PRESET_FRONT.toc);

  const r = await fillTemplate(JSZip, dec("base"), md, { blocks, front: f });
  const buffer = Buffer.from(r.bytes);
  const issues = await validateHwpx(buffer);
  if (issues.length) throw new Error("만든 파일이 HWPX 구조 검사를 통과하지 못함\n- " + issues.slice(0, 10).join("\n- "));

  const warnings = [...r.warnings];
  if (f.cover && !org) warnings.push("표지 기관명을 비워 둠(org로 지정)");
  if (f.toc) warnings.push("목차 쪽 번호는 비어 있음. 한글에서 마지막에 입력");
  warnings.push(...lintMarkdown(md));
  return { buffer, warnings };
}
