# jbe-doc — 전북교육청 개조식 보고서 MCP

마크다운을 개조식 계획서·보고서 HWPX(한글 문서)로 만드는 MCP 서버다. 실제 공문서에서 뽑은 제목 띠·표·절차 상자 같은 부품을 복제해 채운다.

> 공식 표준 서식이 아니다. 공개된 공문서의 관행을 따른 것이다.

이 도구 하나로 보고서를 만들고, 읽고(HWPX), 한글에서 확인한다. [kordoc](https://github.com/chrisryugj/kordoc)에서 시작했고 지금은 따로 돌아간다([kordoc과의 관계](#kordoc과의-관계)).
옛 한글 파일(HWP)이나 PDF를 읽을 일이 있으면 kordoc MCP를 보조로 함께 두기를 권한다(선택).

준비물: **Node.js 20 이상**(https://nodejs.org 에서 LTS 설치), **한글 2022**(휴먼명조·HY헤드라인M·맑은 고딕·휴먼엑스포 글꼴 포함).

## 설치

### 1단계. jbe-doc 설치·등록
```powershell
git clone https://github.com/SEONGJUN-HAN/jbe-doc.git
cd jbe-doc
npm install --omit=dev
```
git이 없으면 GitHub 화면의 **Code → Download ZIP**으로 받아 원하는 곳에 풀고, 그 폴더에서 `npm install --omit=dev`.
설치 폴더는 옮기지 않는다(옮기면 등록을 다시 해야 함).

- Claude Code (`<설치폴더>`는 실제 절대 경로로):
  ```powershell
  claude mcp add -s user jbe-doc -- node "<설치폴더>\src\server.mjs"
  ```
- Claude 데스크톱 앱: `claude_desktop_config.json`의 `mcpServers`에 추가 (경로의 `\`는 `\\`로)
  ```json
  "jbe-doc": { "command": "node", "args": ["C:\\...\\jbe-doc\\src\\server.mjs"] }
  ```
  설정을 고친 뒤 데스크톱 앱을 **완전히 종료**(트레이 아이콘 → 종료)했다가 다시 켠다.

### 2단계. 확인
- Claude Code: `claude mcp get jbe-doc` → `Connected`
- 대화에서 "깔끔 보고서 부품 목록 보여줘" → 부품과 작성법이 나오면 성공

### 3단계. 한글 자동화 보안 모듈 등록
한글이 "이 파일에 접근하도록 허용하시겠습니까?" 창을 띄우고 멈추지 않게 하는 한컴의 작은 파일(DLL)이다.
등록하지 않아도 보고서는 만들어지지만, **목차 쪽 번호·한 장 맞춤·모양 점검·한글로 보기는 되지 않는다.**

1. 이미 등록돼 있는지 본다(다른 한글 자동화 프로그램이 등록해 두었을 수 있다). `파일 있음: True`가 나오면 이 단계는 끝이다. 오류가 나거나 아무것도 안 나오면 2번으로 간다.
   ```powershell
   $k = Get-Item 'HKCU:\Software\HNC\HwpAutomation\Modules'; $k.GetValueNames() | ForEach-Object { "$_ → $($k.GetValue($_)) (파일 있음: $(Test-Path $k.GetValue($_)))" }
   ```
2. 한컴디벨로퍼의 [한글 오토메이션](https://developer.hancom.com/hwpautomation) 쪽 '보안 승인 모듈'에서 `보안모듈(Automation).zip`을 받아, 앞으로 옮기거나 지우지 않을 폴더에 푼다.
3. 파워셸에서 첫 줄의 폴더만 실제 경로로 고쳐 실행한다. 관리자 권한은 필요 없다.
   ```powershell
   $folder = 'C:\HwpModule'
   $dll = (Get-ChildItem $folder -Recurse -Filter 'FilePath*.dll' | Select-Object -First 1).FullName
   $key = 'HKCU:\Software\HNC\HwpAutomation\Modules'
   if (-not $dll) { 'DLL을 찾지 못함: 폴더를 확인하세요' } else {
     if (-not (Test-Path $key)) { New-Item $key -Force | Out-Null }
     New-ItemProperty $key -Name FilePathCheckerModule -Value $dll -Force | Out-Null
   }
   ```
4. 1번 명령으로 다시 확인한 뒤, Claude에게 만든 보고서를 "한글로 확인해 줘"라고 한다. 쪽 그림이 나오면 성공이다.

> 한컴은 한글 오토메이션을 **개인이 비상업적으로 쓸 때** 자유롭게 쓰도록 하고, 상업적으로 쓰려면 별도 승인을 받게 한다. 조건은 위 한컴 쪽에서 직접 확인한다.
> 이 저장소는 보안 모듈을 포함하지 않는다.

### 4단계. kordoc 추가 (선택)
없어도 보고서를 만드는 데는 지장이 없다. 이럴 때 있으면 좋다.
- 참고할 자료가 옛 한글 파일(HWP)·PDF·엑셀일 때(이름은 .hwpx인데 실제로는 HWP인 파일도 있다)
- 한글이 없는 PC에서 미리보기를 할 때(근사치)

```powershell
npm install -g kordoc
```
- Claude Code:
  ```powershell
  claude mcp add -s user kordoc -- kordoc-mcp
  ```
- Claude 데스크톱 앱: `%APPDATA%\Claude\claude_desktop_config.json`의 `mcpServers`에 추가
  ```json
  "kordoc": { "command": "cmd", "args": ["/c", "kordoc-mcp"] }
  ```

### AI에게 설치를 맡길 때
Claude Code에 아래를 그대로 붙여 넣는다.
```
https://github.com/SEONGJUN-HAN/jbe-doc 의 README '설치' 절차대로 jbe-doc을 설치하고(kordoc은 보조로 함께)
Claude Code(user 범위)와 Claude 데스크톱 앱 설정 양쪽에 MCP로 등록해 줘.
설치 폴더는 C:\Users\<내 계정>\jbe-doc 으로 하고, 데스크톱 설정 파일은 고치기 전에 백업해 줘.
한글 자동화 보안 모듈은 등록돼 있는지만 확인하고, 없으면 3단계를 내가 할 수 있게 안내해 줘.
끝나면 claude mcp get 으로 연결을 확인해 줘.
```

## 쓰는 법
Claude에게 "○○ 추진계획을 깔끔 보고서로 만들어 줘", "이 보고서를 한 장으로 요약해 줘"처럼 요청하면 된다. 도구는 일곱 개다.
- `list_jbe_parts` — 깔끔 보고서의 부품과 작성법
- `generate_jbe_parts_report` — 깔끔 보고서: 마크다운 → HWPX. 옵션: `front`(`표지목차` 기본 / `표지` / `목차` / `없음`),
  `org`(표지 기관명), `date`, `evidence_path`(숫자 출처표를 함께 저장), `overwrite`(기본 false — 같은 이름의 파일이 있으면 만들지 않음)

- `generate_jbe_onepage`, `read_jbe_report` — 한 장 보고서와 원본 읽기(아래)
- `edit_jbe_report`, `generate_jbe_letter` — 만든 보고서 고치기와 시행 공문(아래)
- `view_in_hangul` — 만든 문서를 이 PC의 **실제 한글**로 열어 쪽 그림을 보여준다(`pdf_path`를 주면 PDF도 저장). 원본은 복사본으로 열어 건드리지 않는다.
  윈도우·한글과, 한글 자동화 보안 모듈 등록(설치 3단계)이 필요하다. 없으면 이유를 알려 준다.

### 한 장 보고서

`generate_jbe_onepage` — 깔끔 보고서와 같은 부품·작성법으로 A4 한 쪽 요약본을 만든다(표지·목차 없음, 기호 ○ - ·).
쓰임은 둘: 완성된 보고서의 **요약 보고**(`read_jbe_report`로 원본을 읽고, `source_path`를 주면 원본에 없는 숫자를 알려 줌)와 간단한 사안의 **간이 보고**.
이 PC의 한글로 쪽수를 재며 줄 간격과 칸 높이를 문서 전체에 같은 비율로 좁힌다(엔진 `TIGHT`, 글자 크기는 그대로). 그래도 넘치면 줄이라고 알린다.
한글이 없으면 중간 간격으로 만들고 확인하지 못했다고 알린다. 점검: `npm run check:hangul`.

### 깔끔 보고서 (부품 조합)
실제 공문서에서 뽑은 제목 띠·장 제목·표와 상자 부품(참고·절차·비교·일정·예산·단계별 운영·체계도·시간계획·결론도출·피라미드·개요·비전체계도·추진과제·사진)을
복제해 채운다. 상자를 안 닫거나 이름이 틀리면 만들지 않고 고칠 줄을 알려 준다. 작성법은 `list_jbe_parts`, 예시는 `test/부품시험문서.md`, `test/통일성시험문서.md`.
출처가 다른 부품도 한 문서처럼 보이게 글꼴은 본문과 같은 휴먼명조(11, 참고·개요 상자만 12)로, 줄 간격·폭·선은 `표` 부품에 맞춘다(엔진 `houseStyle`).
사진 칸(`:::사진 2칸`)은 `설명 | 날짜 @ 사진 파일 경로`로 적는다. 사진은 바로 세우고 긴 변 1600화소로 줄여 넣으며, 촬영 위치 같은 사진 속 정보는 지운다(원본은 그대로). 경로를 안 적으면 빈칸으로 나온다. 시험은 `test/check-photo.mjs`.
새 부품은 다른 문서의 표를 떼어 오지 말고 이 재료(`chartKit`·`darkKit`·`lineGrid`)로 그린다. `check-parts`의 "통일" 항목이 벗어난 값을 잡는다.
표지에는 전북교육청 로고·표어가 들어간다. 학교 자체 문서나 개인 제안서는 `logo: false`로 뺀다.

### 목차 쪽 번호와 모양 점검
목차 쪽 번호는 **틀리느니 비운다**. 본문 첫 쪽을 1쪽으로 세고, 쪽 아래에 같은 번호를 찍는다. 넣는 조건(`src/layout.mjs`):
1. 한글이 배치한 줄 위치로 센 쪽과 한글이 알려 주는 문단별 쪽이 **모든 문단에서** 같다.
2. 목차의 장 제목이 본문에 하나씩만 있고 순서가 맞다.
3. 번호를 넣은 문서를 다시 열어도 쪽과 목차 글자가 그대로다.

하나라도 어긋나거나 한글이 없으면 점선만 두고 이유를 알린다. 어림한 값은 쓰지 않는다. `npm run check:toc`는 무작위 문서를 PDF로 뽑아 인쇄된 번호와 대조한다(파이썬과 pymupdf 필요, 몇 분 걸림).
만들 때와 `view_in_hangul`로 볼 때 한두 글자만 넘어간 줄, 거의 빈 쪽, 하나뿐인 번호도 알려 준다. 자동으로 고치지는 않는다.

### 숫자 출처표와 제안값
원고의 숫자 뒤에 `{출처: 가; 5쪽; 2023년}`, `{계산: 3,869-3,187}`, `{제안}`을 적으면 보고서에는 찍히지 않고, `evidence_path`에 출처표 HWPX로 모인다(`src/evidence.mjs`).
- 식은 다시 계산해 맞춰 보고, 자료 파일(hwpx·md·txt)을 적으면 그 숫자가 글에 있는지 본다. **뜻이 맞는지는 사람이 확인한다.**
- 출처를 적지 않은 숫자, 제안값, `○○` 빈칸을 따로 알려 준다. 도구가 근거를 짐작해 채우지 않는다.
- 표시를 잘못 적으면 본문에 찍히지 않도록 만들기를 멈추고 고칠 줄을 알려 준다. 점검: `test/check-evidence.mjs`.

### 고친 파일 이어받기와 딸린 문서
- `edit_jbe_report` — 한글에서 손본 보고서의 글·숫자만 바꾼다(`src/edit.mjs`). 글꼴·표·그림은 그대로 둔다. 하나라도 못 찾거나 여러 곳이면 **아무것도 바꾸지 않는다**.
  바꾼 뒤 옛 숫자가 남은 곳과 어긋난 합계를 알려 주고, 쪽이 밀렸으면 목차 쪽 번호를 한글로 두 번 확인해 고친다. `related_path`에 요약본을 주면 옛 글이 남았는지 알려 준다.
- `read_jbe_report`의 `compare_path` — 두 파일의 달라진 줄만 본다.
- `generate_jbe_notice` — 학부모에게 보내는 가정통신문(`src/notice.mjs`). 한 쪽을 거의 채우도록 간격을 한글로 재어 고른다. 회신서는 자르는 선 아래에 붙이고, 한 쪽에 안 들어가면 둘째 쪽에 따로 둔다.
  개인정보 동의는 네 가지 고지 사항을 모두 적어야 만들고, 주민등록번호 칸은 만들지 않는다.
- `copy_jbe_note` — 메신저 쪽지 글에 굵게·밑줄·색을 입혀 클립보드에 담는다(`src/note.mjs`). 쪽지 창에서 Ctrl+V로 붙여 넣는다. 보내지는 않는다. 서버용 판은 `generate_jbe_note`가 글과 RTF 파일을 주고, 워드로 열어 복사하면 색까지 붙는다.
- `generate_jbe_letter` — 시행 공문의 본문을 항목 기호와 `끝.` 표시에 맞춰 쓴다(`src/letter.mjs`). 붙여 넣을 글과 HWPX를 준다. 기관명·결재·문서번호는 업무관리시스템이 붙인다.
- 결과 보고서·회의 자료는 깔끔 보고서·한 장 보고서로 만든다. `source_path`에 계획서를 주면 계획서에 없는 숫자를 알려 준다. 실적은 자료가 없으면 `○○`로 비운다.

점검: `node test/check-followup.mjs`(한글까지 보려면 `--hangul`).

### 대화창에서 쓰기 (서버용 판)
전북AI 같은 웹 대화창의 챗봇에 연결하려면 `src/remote.mjs`를 서버에 띄운다(접속 키 필수, 만든 파일은 60분짜리 링크). 설치와 챗봇 프롬프트는 [docs/서버용.md](docs/서버용.md).

## 개발·업데이트
```powershell
npm install                           # 개발용 kordoc까지 설치
npm run check                         # 깔끔 보고서 + 자체 점검 코드 → test/out/
npm run check:hangul                  # 실제 한글로 쪽 그림·PDF 뽑기(윈도우 + 한글)
node test/validate.mjs test/out/*.hwpx  # hwpx 구조 검사
```

### 코드 구성
- `src/server.mjs` — MCP 서버(PC용). `src/remote.mjs`·`remote-worker.mjs` — 서버용 판, 점검은 `test/check-remote.mjs`.
- `src/parts.mjs` — 깔끔 보고서: 작성법, 입력 검사, 생성.
- `src/lint.mjs` — 표기법·문체 점검(날짜·요일·시각·물결표·외래어·개조식 끝맺음). `src/validate.mjs` — HWPX 구조 검사(XML 문법, 서식 번호, 표 칸 배치).
- `src/layout.mjs` — 한글이 배치한 결과 읽기: 목차 쪽 번호, 모양 점검.
- `src/hangul.mjs`·`hangul.ps1` — 한글 자동화. MCP 클라이언트는 환경 변수를 일부만 넘기는데 `TMP`가 없으면 한글이 파일을 못 연다 → `windowsEnv()`가 채운다.
  `hangul.ps1`은 윈도우 파워셸 5.1이 읽으므로 영문(ASCII)만 쓴다.
- `src/parts/` — 부품 엔진·내장 서식의 **원본**. 공문만들기 HTML판을 다시 빌드하기 전에
  `npm run sync-parts -- "<공문만들기 폴더>"`로 내보낸다(`--check`를 붙이면 같은지만 확인).
- 띠형·키워드형·번호형 프리셋은 0.5.0에서 뺐다. 필요하면 커밋 `33ff671`에 있다(지금 배포된 공문만들기 HTML판은 `0e988a7`에 고정).

## 알려진 한계
- 목차 쪽 번호는 만들 때 한 번 들어간다. 한글에서 내용을 고쳐 쪽이 밀리면 따라 바뀌지 않으므로 `view_in_hangul`로 다시 확인한다(틀린 줄을 알려 줌).
- 한글이 없거나 보안 모듈을 등록하지 않은 PC에서는 목차 쪽 번호를 비워 둔다.
- 목차는 장까지만 나온다. 붙임은 제목만 싣는다.
- kordoc 미리보기는 자간·장평과 '다음 문단과 함께'를 반영하지 않는다. 한글에서 확인한다.

## kordoc과의 관계
이 프로젝트는 chrisryugj 님의 [kordoc](https://github.com/chrisryugj/kordoc)에서 시작했다. 0.1 판은 kordoc이 만든 HWPX를 전북교육청 모양으로 다듬는 도구였다.
0.5.0부터는 보고서 만들기·읽기·점검이 모두 자체 코드로 돌아가며, 실행할 때 kordoc이 필요 없다(`check-own`이 kordoc을 막은 채 확인한다).
지금은 두 곳에서 kordoc의 도움을 받는다.
- 개발용 점검: 만든 파일을 kordoc으로도 읽고 검사해 서로 맞는지 본다.
- 쓰는 사람: HWP·PDF 읽기와 한글 없는 PC의 미리보기에 보조 도구로 권한다.

## 고지
- 이 저장소의 코드는 [MIT License](LICENSE)로 공개한다. 출처와 라이선스 문구를 남기면 자유롭게 쓰고, 고치고, 나눌 수 있다.
- **전북특별자치도교육청 로고와 표어 그림은 MIT에 들어가지 않는다.** 권리는 해당 기관에 있다. 기관 문서가 아니면 `logo: false`로 뺀다.
- kordoc: MIT License, Copyright (c) 2026 chrisryugj. 라이선스 전문은 [NOTICE](NOTICE)에 있다. 이 저장소는 kordoc의 소스를 포함하지 않고 개발용 점검에만 설치해 쓴다.
- 부품은 공개된 공문서와 사용 허락을 받은 양식에서 뽑았다. 원본 문서는 이 저장소에 포함하지 않는다.
