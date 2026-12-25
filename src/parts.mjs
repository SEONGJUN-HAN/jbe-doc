// 깔끔 보고서(부품 조합) — 실제 공문서에서 뽑은 부품을 복제해 마크다운을 채운다.
// kordoc을 쓰지 않는다(의존: jszip뿐).
// 엔진·내장 서식의 원본은 src/parts/다. 공문만들기 HTML판에는 scripts/sync-parts.mjs로 내보낸다.
import { bodyEnd, flow } from "./flow.mjs";
import JSZip from "jszip";
import { lintMarkdown, loneHeads } from "./lint.mjs";
import { validateHwpx } from "./validate.mjs";
import { fillTemplate, parseMd, TIGHT } from "./parts/engine.mjs";
import { countPages, measureInHangul } from "./hangul.mjs";
import { chapterPages, layoutNotes, readLayout, readToc } from "./layout.mjs";
import { readReport, strayNumbers } from "./read.mjs";
import { loadPhotos, splitPhotos } from "./photo.mjs";
import { checkFiles, evidenceNotes, evidenceTable, splitEvidence } from "./evidence.mjs";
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
## 붙임 1. 제목 (맨 뒤. 새 쪽에서 시작하니 한 쪽을 채울 만큼 씀)
  - 서식(신청서·기록 카드·점검표): "#### 작성 방법" 2~3줄 → 빈칸 표 → "#### 확인" 아래 확인·서명 표(예: 작성일 | 작성자 | 확인자, 빈 줄 하나)
  - 자료(시간표·명단·안내): 표 → "#### 운영 방법"이나 "#### 준비물" 4~6줄
  - 적는 칸의 너비와 줄 높이는 도구가 쪽에 맞춰 늘리니 빈 줄을 일부러 더하지 않음. 채울 내용이 적으면 붙임으로 두지 말고 본문 표로 넣음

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

▸ 사진(활동 사진, 시설 전·후, 사진대지): 설명 | 날짜·장소 @ 사진 파일 절대 경로. 한 줄이 한 장
:::사진 2칸
집합 연수 | 2027. 4. 15.(목)
찾아가는 컨설팅 | 2027. 6. 3.(목)
:::
- 파일이 있으면 줄 끝에 " @ C:\\폴더\\사진.jpg". 없으면 그 자리는 빈칸으로 두어 한글에서 넣는다. jpg·png만(휴대전화 heic는 바꿔 저장)
- 머리에 "1칸"~"3칸"(한 줄에 놓을 수, 기본 2칸), "세로"(세로로 찍은 사진), "6장"(설명 없는 빈칸을 그 수만큼)
- 여러 장이면 "## 붙임 1. 활동 사진" 아래에 둔다. 설명은 짧은 명사형. 사진을 보지 않았으면 내용을 짐작해 쓰지 않는다
- 학생 얼굴이 나온 사진은 동의를 받았는지 사용자에게 확인한다

[한 장 보고서] generate_jbe_onepage. 부품과 문법은 위와 같고 표지·목차 없이 A4 한 쪽에 맞춘다.
쓰임은 두 가지다. 어느 쪽인지 말이 없으면, 완성된 보고서가 있으면 (가), 없으면 (나)로 본다.
(가) 요약 보고 — 정식 보고서를 만든 뒤 한 쪽으로 줄일 때
  - 원본이 파일이면 read_jbe_report로 먼저 읽고(사용자가 한글에서 고친 내용까지 반영됨), 만들 때 source_path에 같은 파일을 넣어 숫자를 대조한다
  - 제목은 원본 제목 뒤에 "(요약)". 장 3~5개로 다시 묶되 원본의 장 순서를 따른다
  - 남길 것: 목적, 핵심 과제, 일정, 예산 합계, 요청 사항. 뺄 것: 근거 법령 나열, 세부 운영 방법, 서식, 붙임
  - 부품 상자·표는 합쳐 2~3개. 원본의 상자를 모두 옮기지 말고 전체가 보이는 것(추진과제·절차 시기·예산)을 고른다
(나) 간이 보고 — 간단한 사안을 처음부터 한 쪽으로 알릴 때
  - 장 2~4개: 보고 내용(무슨 일인지)·조치 사항(또는 검토 의견)·향후 계획. 결정이 필요하면 마지막 장을 "결정 요청 사항"으로 둔다
  - 부품 상자·표는 없거나 1개. 사안이 작으면 반 쪽이어도 된다. 빈 곳을 채우려고 배경이나 기대 효과를 지어내지 않는다
  - 첫 줄 목적(>)은 "~을 보고하고자 함"처럼 결론이 드러나게 쓴다
두 쓰임 모두
- 장마다 항목 2~3줄, 한 항목은 되도록 한 줄. 본문에 ###은 쓰지 않는다
- 함께 나눠 줄 자료(질문지·점검표·명단)가 있으면 "## 붙임 1. 제목"으로 뒤에 둔다(2개까지). 붙임도 하나에 한 쪽으로 맞춘다
- 항목 기호는 "- " → ○, "  - " → -, "    - " → · 로 자동
- 원본·메모에 없는 내용은 더하지 않는다

[문장] 개조식 명사형(~함, ~임, ~ 추진). **굵게**는 몇 군데만. 날짜는 "2026. 10. 13.(화)".
자료에 없는 숫자·이름·사실은 지어내지 말고 "○○"로 비운다.

[숫자의 근거] 숫자 뒤에 적으면 보고서에는 찍히지 않고, 출처표(evidence_path)로 모인다. 자료를 보고 쓴 보고서라면 적는다.
- {출처: 자료; 쪽; 기준} — 예: 3,869건 {출처: 가; 5쪽; 2023년}. 그 줄에서 앞에 있는 숫자들에 붙는다(표·상자는 같은 칸 안만). 한 줄에 여러 개를 쓰면 저마다 바로 앞까지
- {계산: 식} — 바로 앞 숫자 하나. 예: 682건 {계산: 3,869-3,187}, 21.4% {계산: (3,869-3,187)/3,187}. 도구가 검산한다
- {제안} 또는 {제안: 이유} — 바로 앞 숫자 하나. 확인된 사실이 아니라 작성자가 제안한 목표값·기준
- 표나 상자 전체의 근거가 같으면 바로 다음 줄에 표시만 한 줄로 적는다
- 자료 이름은 아무 데나 한 줄로 풀이한다: {자료 가: 문서 제목(기관, 게시일)}. 파일이 있으면 {자료 가: 제목 @ C:\\폴더\\파일.hwpx}로 적어 숫자가 실제로 있는지 대조한다(hwpx·md·txt)
- 같은 숫자가 다시 나오면 한 번만 적어도 된다. 날짜·연도에는 적지 않는다
- 출처·쪽·기준을 모르면 비워 두거나 표시하지 않는다. 짐작으로 적지 않는다

[딸린 문서] 완성된 보고서에서 이어 쓸 때. 먼저 read_jbe_report로 지금 파일을 읽고(사용자가 한글에서 고친 내용까지 반영됨), 만들 때 source_path에 그 파일을 넣어 숫자를 대조한다
▸ 결과 보고서 — generate_jbe_parts_report. 제목은 계획서 제목의 "계획"을 "결과 보고"로
  - 장: 추진 개요 / 추진 내용 / 추진 성과 / 문제점과 개선 방안 / 향후 계획. 계획서의 과제 이름과 순서를 그대로 따른다
  - 계획과 견준다: "| 과제 | 계획 | 실적 | 비고 |" 표, 예산은 "| 구분 | 계획액 | 집행액 | 잔액 |" 표
  - 계획서에 있는 값은 "계획" 칸에만 옮긴다. **실적·집행액·참여 인원·만족도는 사용자가 준 자료에 있을 때만 적고, 없으면 "○○"로 비운 뒤 무엇이 필요한지 사용자에게 묻는다.** 계획한 일을 한 일로 바꿔 쓰지 않는다
▸ 회의 자료 — 한 쪽이면 generate_jbe_onepage, 길면 generate_jbe_parts_report(front "없음")
  - 장: 회의 개요(일시·장소·참석) / 보고 사항 / 협의 사항 / 협조 요청. 협의 사항은 정해야 할 것을 물음이나 안(1안·2안)으로 적는다. 결정된 것처럼 쓰지 않는다
▸ 시행 공문 — generate_jbe_letter. 문법이 다르다
  # 제목 (예: 2027년 학교 업무 간소화 추진계획 안내)
  수신: 관내 각급학교장
  - 관련: ○○과-○○(2027. 1. 5.)
  - 학교 업무 간소화 추진계획을 붙임과 같이 안내하오니, 기한까지 제출하여 주시기 바랍니다.
    - 제출 기한: 2027. 1. 29.(금)
    - 제출 방법: 업무관리시스템
  붙임: 추진계획 1부.
  - 항목 기호(1. 가. 1) 가))와 "끝."은 자동이니 쓰지 않는다. 하위는 공백 2칸씩. 표는 파이프 표
  - 받는 쪽이 할 일·기한·방법만 짧게. 자세한 내용은 붙임으로 돌린다
  - 문서번호·기한·담당자를 모르면 "○○"로 비운다

[가정통신문] generate_jbe_notice. 학부모에게 보내는 안내문. 회신서가 있으면 자르는 선 아래에 붙고, 한 쪽에 안 들어가면 둘째 쪽에 따로 놓인다. 문법이 다르다
  # 2027학년도 봄 현장체험학습 참가 안내
  학교: ○○초등학교
  번호: 제2027-15호
  담당: 3학년부
  문의: 063-000-0000
  날짜: 2027. 4. 5.
  학부모님, 안녕하십니까? 늘 학교 교육에 관심과 도움을 주셔서 감사합니다.
  3학년 현장체험학습을 다음과 같이 실시합니다. 참가 동의서를 **4. 12.(월)까지** 담임교사에게 보내 주시기 바랍니다.
  - 일시: 2027. 4. 23.(금) 09:00∼15:00
  - 장소: ○○박물관
  ※ 아침에 몸이 좋지 않으면 담임교사에게 알려 주시기 바랍니다.
  :::회신서 현장체험학습 참가 동의서
  선택: 참가 여부 | 참가함 | 참가하지 않음
  칸: 보호자 연락처 | 학생과의 관계
  큰칸: 학교에 알릴 내용
  개인정보: 보호자 연락처 | 체험학습 중 비상 연락 | 체험학습이 끝날 때까지 | 비상 연락을 받지 못할 수 있습니다
  서명: 보호자
  :::
- 맨 위 '학교:'~'날짜:' 줄은 머리 상자와 학교장 이름에 들어간다. '교훈:', '발신:'(학교장이 아닐 때)도 쓸 수 있다. 모르면 줄을 빼거나 ○○로 둔다
- 문장은 높임말(~합니다, ~바랍니다), 항목은 짧은 명사형. 인사말은 한두 문장. 행정 용어 대신 학부모가 바로 아는 말을 쓴다
- 갈래가 여럿이면 "## 항목 제목"으로 나눈다(번호 1. 2.와 가. 나.는 자동). 항목은 "- ", 하위는 공백 2칸, 표는 파이프 표
- 한 쪽을 거의 채우도록 글자·간격·회신서 칸은 도구가 맞춘다. 원고는 회신서가 있으면 문장과 항목을 합쳐 10∼15줄, 없으면 15∼22줄이 알맞다. 빈 줄이나 군말로 늘리지 않는다
- 무엇을, 언제까지, 어떻게 내는지를 앞 문장에 쓰고 굵게는 기한 한 곳만. 회신서가 필요 없는 안내면 상자를 뺀다
- 회신서의 학년·반·번호·이름 칸, 날짜, 학교장 귀하는 자동. 서명은 "서명: 학생, 보호자"처럼 바꾼다(기본 보호자)
- 꼭 필요한 것만 묻는다. 동의를 받아 개인정보를 모으면 "개인정보: 수집 항목 | 목적 | 보유 기간 | 거부하면 생기는 불이익"을 모두 적고, 건강·알레르기는 "민감정보:" 줄로 따로 받는다. 주민등록번호 칸은 만들지 않는다. 보유 기간·불이익을 모르면 사용자에게 묻는다
- 계획서가 있으면 read_jbe_report로 읽고 source_path에 넣는다. 참가비·날짜·장소는 계획서에 있는 것만 옮긴다

[메신저 쪽지·문자] 한글 문서가 아니다. JB메신저(JBEdu Messenger+) 쪽지는 copy_jbe_note로 강조까지 입혀 클립보드에 담고, 사용자에게 쪽지 창에서 Ctrl+V를 누르라고 알린다
  {빨강:[4. 12.(월)까지]} **현장체험학습 안전 점검표 제출 부탁드립니다**

  4. 23.(금) 체험학습을 앞두고 학급별 준비 상황을 확인하려고 합니다.

  - 대상: 3학년 담임 선생님
  - 할 일: {파랑:붙임 점검표를 작성해 이 쪽지에 회신}
  - 붙임: 안전 점검표 1부
  - 문의: 3학년부 ○○○(내선 ○○○)
- 강조 표시: {빨강:…}, {파랑:…}, {초록:…}(색과 함께 굵게), {회색:…}(덜 중요한 덧붙임), **굵게**, __밑줄__
- 색은 뜻을 정해 쓴다: 빨강은 기한·바뀐 내용·꼭 지킬 것, 파랑은 할 일·장소·일시. 한 쪽지에 두 가지 색, 2∼3곳까지. 문장 전체가 아니라 꼭 봐야 할 낱말에만. 첫 줄은 기한에 빨강, 제목에 굵게
- 쪽지 창에는 제목 칸이 없고, 받은쪽지 목록에는 첫 줄만 보인다. 첫 줄 하나로 무엇을 언제까지인지 알게 쓴다. 예: [4. 12.(월)까지] 현장체험학습 안전 점검표 제출 부탁드립니다
- 창이 좁다(한 줄에 한글 30자 안팎). 한 줄에 한 가지만 짧게 쓰고, 문장 가운데에서 줄을 바꾸지 않는다. 덩어리 사이는 빈 줄 하나. 보통은 10줄 안쪽
- 순서: 첫 줄 → 빈 줄 → 한두 문장으로 부탁하는 까닭 → 빈 줄 → "- 대상: / - 할 일: / - 기한: / - 방법: / - 붙임: / - 문의:" 가운데 필요한 것만
- 내용이 많으면(회의·연수 안내처럼 알릴 것이 세 갈래 이상) 25줄 안쪽으로 쓰고 굵은 소제목 2∼3개로 나눈다: **1. 협의회** / **2. 함께 정할 내용** / **3. 미리 해 주실 일**. 소제목마다 "- " 줄 2∼4개, 소제목 앞에 빈 줄 하나. 붙임·문의는 맨 끝. 색은 4곳까지(회신 기한은 첫 줄과 할 일 줄에 두 번 적어도 됨), 덧붙이는 말은 {회색:※ …}. 이보다 길면 붙임 파일로 돌린다
- 표와 # 제목은 쓰지 않는다. 공백으로 칸을 맞추지 않는다
- 보내는 사람 이름은 창에 자동으로 나오니 "○○ 드림"은 쓰지 않는다. 꼬리글을 쓰는 사람도 있으니 서명은 부탁할 때만
- 붙임 파일은 "- 붙임: 안전 점검표 1부"처럼 이름만 적고, 파일은 쪽지에 직접 첨부하라고 알린다(70MB 미만 90일 보관, 그보다 큰 것은 3일)
- 종류: 제출 요청, 회의·연수 안내(일시·장소·준비물), 기한 다시 알림("이미 내셨다면 이 쪽지는 넘기셔도 됩니다."), 고침 알림(무엇이 어떻게 바뀌었는지 첫 줄에)
- 받은 사람은 함께 받은 사람 목록을 볼 수 있다. 제출하지 않은 사람 이름, 학생 이름·상담·건강 이야기는 여러 명에게 보내는 쪽지에 넣지 않는다
- 학부모 문자는 서식이 없다. 도구를 부르지 말고 강조 표시 없는 글을 코드 블록에 담아 대화에 적는다. 3∼4줄로, 맨 앞에 학교 이름을 적는다. 예: [○○초] 4. 23.(금) 현장체험학습 안내
- 날짜·장소·담당을 모르면 "○○"로 두고, 무엇을 채워야 하는지 글 아래에 따로 알린다. 보내는 일은 사용자가 한다

[고친 파일 이어받기] 사용자가 한글에서 손본 보고서의 수치·글을 바꿀 때는 새로 만들지 말고 edit_jbe_report를 쓴다(손본 모양이 그대로 남음).
- 무엇을 고쳤는지 보려면 read_jbe_report에 compare_path(처음 만든 파일)를 넣는다
- 원본을 고쳤으면 related_path에 요약본을 넣어 옛 숫자가 남았는지 보고, 남았으면 요약본도 같은 방법으로 고친다
- 장을 더하거나 구성을 바꿀 때는 글을 읽어 원고를 다시 쓰고 새 이름으로 만든다. 사용자가 한글에서 바꾼 모양은 사라진다고 알린다`;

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

// 근거 표시를 떼어 낸다. 잘못 적은 표시가 보고서에 찍히지 않게, 읽지 못하면 만들지 않는다
// files: false면 원고에 적힌 파일 위치를 열지 않는다(서버용. 남이 보낸 원고로 서버 안의 파일을 읽지 못하게)
async function takeEvidence(markdown, load = loadPhotos, files = true) {
  const ph = splitPhotos(cleanMd(markdown)), ev = splitEvidence(ph.md);
  if (ev.errors.length) throw new Error("근거 표시를 고쳐 주세요\n- " + ev.errors.slice(0, 12).join("\n- "));
  const problems = files ? await checkFiles(ev) : [];
  return { ev, photos: await load(ph.refs), notes: [...evidenceNotes(ev), ...problems] };
}

/** 마크다운 → { buffer, warnings, tocPages, evidence }. front: 표지목차|표지|목차|없음. logo: 표지의 교육청 로고·표어.
 *  목차 쪽 번호는 한글로 두 번 확인해 모두 맞을 때만 넣는다. 틀린 번호보다 빈칸이 낫다 */
export async function generateParts(markdown, { front = "표지목차", org, date, logo = true, evidence = false, sourcePath, measure = measureInHangul, photos: load, files, fill = true, tuck = true, snug = true } = {}) {
  const f = { org, date, logo };
  if (front.includes("표지")) f.cover = dec(PRESET_FRONT.cover);
  if (front.includes("목차")) f.toc = dec(PRESET_FRONT.toc);
  const { ev, notes, photos } = await takeEvidence(markdown, load, files), src = ev.md;
  const stray = sourcePath ? strayNumbers(src, await readReport(sourcePath)) : [];
  const opts = { front: f, photos, fill, tuck };
  let r = await build(src, opts);
  const pulled = snug ? await pullEnd(r, (lineSpacing) => build(src, { ...opts, lineSpacing })) : null, plain = r;
  if (pulled) { r = pulled.r; opts.lineSpacing = pulled.lineSpacing; }
  let L = null, tocPages = null, why = "";
  try {
    L = await readLayout(await measure(r.buffer));
    // 한글로 재 보니 셈한 쪽수와 다르면 좁힌 보람이 없는 것이니 원래 간격으로 되돌린다
    if (pulled && L.total !== pulled.total) { r = plain; delete opts.lineSpacing; L = await readLayout(await measure(r.buffer)); }
    if (f.toc) {
      const titles = parseMd(r.md).filter((b) => b.t === "chapter").map((b) => b.text.replace(/\*\*/g, ""));
      const got = chapterPages(L, titles);
      if (got.pages) {
        // 번호를 넣은 문서를 다시 열어, 쪽이 하나도 밀리지 않았고 목차에 적힌 글자까지 맞는지 본다
        const r2 = await build(src, { ...opts, front: { ...f, pages: got.pages } });
        const L2 = await readLayout(await measure(r2.buffer));
        const again = chapterPages(L2, titles);
        const same = again.pages && again.pages.join() === got.pages.join() && L2.total === L.total && readToc(L2).rows.map((x) => x.page).join() === got.pages.join();
        if (same) { r = r2; L = L2; tocPages = got.pages; } else why = again.why || "번호를 넣으니 쪽이 달라짐";
      } else why = got.why;
    }
  } catch (e) { why = e.message; }
  const warnings = [...r.warnings];
  if (f.cover && !org) warnings.push("표지 기관명을 비워 둠(org로 지정)");
  if (f.toc && !tocPages) warnings.push(`목차 쪽 번호를 비워 둠. 정확히 확인하지 못했음(${why}). 한글에서 마지막에 직접 입력`);
  if (!L) warnings.push(`모양을 점검하지 못함(${why})`);
  else warnings.push(...layoutNotes(L));
  warnings.push(...loneHeads(r.md), ...lintMarkdown(r.md), ...notes);
  if (stray.length) warnings.push(`원본에 없는 숫자 ${stray.length}개: ${stray.slice(0, 15).join(", ")}${stray.length > 15 ? " 등" : ""}. 새로 받은 실적이나 계산한 값인지, 짐작으로 적지 않았는지 확인`);
  const title = parseMd(r.md).find((b) => b.t === "title")?.text || "보고서";
  return { buffer: r.buffer, warnings, tocPages, evidence: evidence ? (await build(evidenceTable(ev, title), {})).buffer : null };
}

// 본문 마지막 쪽에 몇 줄만 넘어갔으면(4분의 1 미만) 본문의 줄 간격을 조금씩 좁혀 앞쪽으로 당긴다. 가장 덜 좁힌 것을 쓰고, 안 되면 그대로 둔다
const SNUG = [157, 154, 151, 148, 145];
async function pullEnd(r, make) {
  const a = bodyEnd(await flow(r.buffer));
  if (a.pages < 2 || a.fill >= 0.25) return null;
  for (const lineSpacing of SNUG) {
    const t = await make(lineSpacing), E = await flow(t.buffer);
    if (bodyEnd(E).page < a.page) return { r: t, lineSpacing, total: E.total };
  }
  return null;
}

/** 한 장 보고서 → { buffer, warnings, pages }. 실제 한글로 쪽수를 재며 한 쪽에 들어가는 가장 여유 있는 간격을 고른다. pages: null이면 못 잼 */
export async function generateOnePage(markdown, { org, date, sourcePath, count = countPages, measure = count === countPages ? measureInHangul : null, photos: load, files } = {}) {
  const { ev, notes: proof, photos } = await takeEvidence(markdown, load, files), md = ev.md;
  const stray = sourcePath ? strayNumbers(md, await readReport(sourcePath)) : [];
  const check = stray.length ? [`원본에 없는 숫자: ${stray.slice(0, 12).join(", ")}. 잘못 옮겼는지 원본과 맞춰 볼 것(합계처럼 새로 계산한 값이면 그대로 둠)`] : [];
  // 붙임은 새 쪽에서 시작하므로, 전체가 1+붙임 수 쪽이면 본문도 붙임도 저마다 한 쪽이다
  const goal = 1 + parseMd(md).filter((b) => b.t === "attach").length;
  if (goal > 3) throw new Error("한 장 보고서의 붙임은 2개까지입니다. 더 필요하면 generate_jbe_parts_report를 쓰세요");
  const make = (tight) => build(md, { onePage: { tight, org, date }, photos });
  const finish = (r, pages, more = []) => ({ buffer: r.buffer, pages, warnings: [...r.warnings, ...check, ...more, ...lintMarkdown(md), ...(ev.tagged ? proof : [])] });
  const tries = [];
  for (let k = 0; k < TIGHT.length; k++) tries.push(await make(k));
  let n;
  try { n = await count(tries.map((t) => t.buffer), { goal }); if (!n.length) throw new Error("쪽수를 받지 못함"); } catch (e) {
    return finish(tries[2], null, [`한 쪽에 들어가는지 확인하지 못함(${e.message}). 한글에서 쪽수를 확인하고, 넘치면 내용을 줄이세요`]);
  }
  const k = n.findIndex((v) => v <= goal);
  if (k >= 0) {
    let notes = [];
    if (measure) try { notes = layoutNotes(await readLayout(await measure(tries[k].buffer))); } catch (e) { notes = [`모양을 점검하지 못함(${e.message})`]; }
    return finish(tries[k], n[k], notes);
  }
  return finish(tries.at(-1), n.at(-1), [`가장 촘촘히 해도 ${n.at(-1)}쪽임(목표 ${goal}쪽). 항목이나 부품을 줄여 다시 만드세요`]);
}

const dec = (k) => new Uint8Array(Buffer.from(PRESET_FILES[k], "base64"));
const cleanMd = (markdown) => markdown.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n").replace(/\u00A0/g, " ").replace(/[\u200B\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "").trim() + "\n";

async function build(md, opts) {
  const errors = checkMarkdown(md);
  if (errors.length) throw new Error("마크다운을 고쳐 주세요\n- " + errors.join("\n- "));
  const blocks = {};
  for (const [role, [file, idx]] of Object.entries(PRESET_BLOCKS)) blocks[role] = { bytes: dec(file), idx };
  const r = await fillTemplate(JSZip, dec("base"), md, { blocks, ...opts });
  const buffer = Buffer.from(r.bytes);
  const issues = await validateHwpx(buffer);
  if (issues.length) throw new Error("만든 파일이 HWPX 구조 검사를 통과하지 못함\n- " + issues.slice(0, 10).join("\n- "));
  return { buffer, warnings: [...r.warnings], md };
}
