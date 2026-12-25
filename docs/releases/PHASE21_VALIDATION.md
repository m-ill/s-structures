# Phase 21 개발판 검증

**검증 단위는 실행 코드가 같은 Git 후보와 시험 입력이다.** Pages를 배포할 때는 그 시점의 커밋에서 다시 생성한 Windows·Ubuntu 전체 로그를 추가로 요구한다. 결과는 지정된 모델과 경로의 소프트웨어 검증에 한정된다. 구조안전 확인, 실무 계산서 승인, 외부 해석기 비교 2건과 독립 파일럿 5건은 미확립 상태다.

문서 안의 상대 링크는 소스 ZIP 또는 Git 저장소 기준이다. Pages와 실행본에서 원문을 읽을 때는 [저장소의 검증 기록](https://github.com/m-ill/s-structures/blob/main/docs/releases/PHASE21_VALIDATION.md)을 열고, 이전 버전의 경우 주소에서 `main`을 실행본의 `SOURCE-IDENTITY.json`에 있는 커밋으로 바꾼다.

## 기준과 버전

- [실행 후보](https://github.com/m-ill/s-structures/commit/f13313aafc3e5b5a8ed03337024905d9fea720af)와 [Windows·Ubuntu 사전 검증](https://github.com/m-ill/s-structures/actions/runs/51784935031)을 기준으로 삼았다. 배포 커밋은 실행 코드, 서버, 진입 파일, package.json, 자산, 시험 목록, 픽스처, 실행 스크립트와 검증 대상의 Git 객체를 대조한다.
- [현재 판정](../../verification/specs/phase21/release-gate.json)에서 검증별 결과와 증거 SHA-256을 확인할 수 있다. [기존 M6 기록](../../verification/evidence/phase21/m6/release-gate-931dce1.json)은 원래의 BLOCKED 상태로 보존했다.
- [시험 목록](../../verification/specs/phase21/tests.json)은 기존 124건의 제한 시간을 유지하고 18건을 추가했다. 실행 환경은 Node.js 24.16.0과 Python 3.12다. [GitHub의 Node.js 20 사용 중단 안내](https://github.blog/changelog/2025-09-19-deprecation-of-node-20-on-github-actions-runners/)에 따라 Actions와 내부 호출도 Node.js 24 호환 버전의 커밋으로 고정했다.

## 복원한 3층 모델

[기록된 모델 설명](../archive/phase21/PILOT_RETEST_REPORT.md)과 공개 검토 자료에 따라 [복원 입력 생성기](../../tools/p21/browser-pilot-input.mjs)로 만든 합성 시험 모델이다. 과거 Book의 SHA-256은 `703f4bb7…82af95fc`이며 원본 파일은 확보하지 못했다. 이번 Book의 SHA-256은 `d0fb7610030299965c351451a6b52be620b5b020d2d6ac427b2c8d88deedf64a`이다. 가져오기 후 inputHash는 `08823f53e1c500d7647233ab0e9e7d4998b3f168068de4f0eba1ab38cdba7330`다. 직전 공개 검증과 같은 복원 Book으로 다시 계산한 22건의 최대변위는 모두 직전 값과 일치했다. 원본 입력과의 바이트 일치나 실제 대지의 치수는 검증 대상에서 제외했다.

층당 36㎡, 층고 3.6 / 3.0 / 3.0 m, 고정 지점 6개, RC 기둥 18개와 보 21개, 층별 강체 다이어프램을 가정했다. 층·지붕 고정하중 8 / 6 kPa, 풍압 1 kPa, 지진계수 0.15와 질량·하중 배분은 시험용 가정이다. 자중은 명시 하중으로 한 번만 반영했다. 지반과 재료, 배근, 접합부, 적용 하중 및 법령은 별도 검토가 필요하다.

| 비교 항목 | 1차 최대변위 (mm) | 비교 최대변위 (mm) | 검산 방법 |
| --- | ---: | ---: | --- |
| D / 1.4D | 1.390754 | 1.947055 | 선형 배율 1.4 |
| MAX-EX-P | 9.425820 | 9.505956 | 같은 조합의 Direct X |
| MAX-EY-P | 7.641699 | 7.696129 | 같은 조합의 Direct Y |

위 표는 동일 조합에서 비교한 최대변위다. 화면의 증폭 값은 절점별 변위 성분 비율 중 최댓값이다. 예를 들어 X 방향의 1.116을 전체 최대변위 두 값의 비율로 사용하면 안 된다. 이전 기록의 7.689735 mm는 복원 모델의 MAX-EY-N과 일치한다. Direct Y의 기준은 MAX-EY-P이므로 7.641699 mm와 짝지었다.

20개 1차와 2개 Direct 해석 기록은 모두 보존했다. 검토에서는 각 조합을 한 번씩만 사용하고 해당 X/Y 조합은 Direct 결과를 선택했다. 예비검토 15,984건 중 OK 6건, NOT_CHECKED 13,332건, N_A 2,646건이다. 미검토 항목이 있어 전체 판정은 NOT_CHECKED이며 최종 설계 전달은 차단된다. 이 집계는 예전 검토 규칙의 결과와 직접 비교할 수 없다.

[별도 Node.js Worker 시험](../../verification/evidence/phase21/current/node-pilot.json)에서도 같은 입력을 사용했다. 파일 기반 시험 저장소에서 해석 22건을 다시 열고 세 보고서의 모든 조각을 복원 전후로 대조했다. 브라우저와 비교한 최대변위 차이의 최댓값은 4.337e-19 m로 허용치 1e-12 m 이내였다. 검토 수와 상태별 분포도 일치했다.

[이전 후보 `c5c77772`의 Windows 실행 8건](../../verification/evidence/phase21/diagnostics/windows-c5c77772-pilot.json)에는 중단된 실행도 포함했다. 첫 기본 설정 실행은 해석 22건과 HTML을 저장한 뒤 JSON 파일을 쓰기 전에 V8의 내부 검사에서 종료됐다(`0x80000003`). 기본 설정으로 다시 실행한 두 번은 모두 통과했다. 당시 배포한 `node-pilot.json`은 `--no-maglev`를 지정한 첫 번째 실행 결과다. 이전 후보 `105712fb`는 추가 옵션 없이 시험했다. 같은 옵션의 다음 실행은 해석 결과 10건을 쓴 뒤 `0xC0000005`로 종료됐다. 중단 원인은 확정하지 못했다.

같은 이전 후보의 Node.js 24.16.0에서 `--no-maglev --no-turbofan`을 함께 지정한 별도 프로세스 3개는 모두 저장, 복원, 세 보고서의 전체 조각 대조까지 통과했다. 아래의 중간 규모 모델 반복 시험과는 별개다. 이 Windows 검증 환경에 한정된 관측이며 이후 실행의 안정성을 보장하지 않는다. [Node.js의 V8 옵션 안내](https://nodejs.org/download/release/v24.16.0/docs/api/cli.html#v8-options)에 따라 다른 런타임에서는 지원 여부를 먼저 확인한다.

이전 후보 `27b7b858`의 첫 Windows Node.js 실행은 22개 결과와 저장본을 복원한 뒤 보고서 조각을 다시 읽는 과정에서 `analysisCases` 조회 오류로 종료됐다. [실패와 후속 실행 기록](../../verification/evidence/phase21/diagnostics/windows-27b7b858-pilot.json)을 남겼다. 같은 실행 코드와 입력으로 새 프로세스에서 기본 설정 두 번, `--no-maglev` 두 번을 실행했다. 네 번 모두 복원 전후 HTML·JSON·CSV 조각을 끝까지 읽고 해시를 검증했다. 그 후보의 배포 검증에는 첫 기본 설정 재실행 기록을 사용했다. 진단 출력을 추가한 별도 실행도 완료했으나 배포 검증 자료로 사용하지 않았다. 재현되지 않은 최초 오류의 원인은 확인되지 않았다. 이 작업은 아래의 중간 규모 모델 연속 시험과 구분한다.

[RC35 중간 후보 b6a4fe47의 중단과 재실행 기록](../../verification/evidence/phase21/diagnostics/windows-b6a4fe47.json)을 보존했다. Windows에서 CPU를 지정하지 않은 수치 대조는 44.84초 뒤, 복원 모델의 Node.js Worker 시험은 해석 2건을 마친 뒤 각각 `0xC0000005`로 종료됐다. 같은 실행 파일과 입력에서 측정 프로세스에 논리 프로세서 16~23을 지정한 재실행은 수치 대조와 해석 22건 복원, 세 보고서의 전체 조각 검증을 마쳤다. CPU 지정과 중단 원인의 인과관계는 확립되지 않았다. 실패한 후보를 배포 검증에 재사용하지 않았다.

## 실제 브라우저에서 확인한 절차

- Chrome과 Edge를 각각 일반 화면 조작과 기본 WebMCP 호출 두 경로로 실행했다. 각 세션은 빈 프로필에서 출발했다. UI는 모델 열기, 분석 실행, 결과 선택, 검토와 다운로드를 화면에서 수행했다. 저장과 복원에는 제품의 브리지 API를 사용했다. WebMCP는 Chromium CDP가 제공하는 실제 등록·호출 경로를 사용했다. 네 세션의 요약에 있는 `codexInternalBrowser: NOT_RUN`은 이 실행기에 내장 브라우저가 포함되지 않았다는 표시다. 내장 브라우저 시험과 근거 파일을 별도로 검증했다.
- 네 세션 모두 같은 입력에서 절점 변위, 반력, 부재력 66개 묶음과 해석 조합, 단위, 자격, 검토 상태를 대조했다. 저장 후 문서를 다시 열고 비어 있는 결과 목록에서 시작해 22개 기록과 검토 결과를 복원했다. [비교값](../../verification/evidence/phase21/current/projection.json)과 [세션별 원본 해시](../../verification/evidence/phase21/current/pilot-summary.json)를 남겼다.
- HTML, JSON, CSV 파일은 각각 원본의 바이트 길이와 SHA-256으로 확인했다. 두 WebMCP 세션에서 전체 조각을 순서대로 읽었다. CSV와 JSON의 검토 행은 세션마다 15,984건, 합계 63,936건을 대조했다. 실행 시각과 작업 ID가 들어가는 파일은 같은 세션의 복원 전후에 비교했다. 과거의 불완전한 원본 파일에 이번 결과를 소급 적용하지 않았다.
- [내장 브라우저 기록](../../verification/evidence/phase21/current/native-iab.json)도 같은 커밋 `f13313aa`에서 수집했다. WebMCP로 저장과 복원을 요청했을 때 작업을 접수하기까지 각각 5,918 ms, 27 ms가 걸렸다. 두 작업의 완료와 동일 요청의 재조회도 확인했다. 새 문서에서 337,136,326바이트 저장본의 해시와 해석 22건의 변위가 일치했다. 세 파일의 메타데이터와 처음·끝 12,000자씩을 대조했다. 별도 IndexedDB 시험에서 저장 도중 중단, 기존 세대 유지, 덮어쓰기, 손상 감지와 임시 자원 해제 등 8개 조건을 확인했다. 저장 전후의 설계 검토 ID와 최신 상태가 같았고 이전 문서에서만 유효한 작업 핸들은 새 문서의 목록에서 사라졌다.
- 자동 예비검토 PDF는 예상 최소 1,336쪽이 400쪽 상한을 넘어 `PDF_PAGE_LIMIT`으로 차단됐다. [7쪽 검증 기록](../../verification/evidence/phase21/current/pilot-report.pdf)은 실제 화면을 넣어 별도로 작성했다. [캡처 검수 기록](../../verification/evidence/phase21/current/capture-qa.json)에 세션당 19개 화면의 기대값·관측값·출처와 총 7쪽의 렌더링 해시를 기록했다. 원본 화면, 원시 측정, 대용량 보고서와 개인 환경 경로는 Git에 일괄 게시하지 않는다.
- [단비 양식의 탄성해석 계산서](../elastic/README.md)는 이 예비검토 PDF와 별개다. 선택한 케이스의 결과와 단위, 검산, 검토 제한을 표시하고 글꼴을 포함한 HTML로 저장할 수 있다.
- [3층 RC 설계 예제](../elastic/RC34.md)는 별도 하중·배근·접합부·기초를 가진 예제로 위의 복원 입력 22건과 구분한다. 초기안, 보완안, 상세 후보를 각각 21조합으로 해석한다. 상세 후보의 기본 강도 18조합에서 부재 단부의 1.4배 초과는 0건이다. 위치별 확대 NG는 692건이다. 추가로 작용점이 바뀐 지진 16조합에서 단부 초과 8건을 확인했다. 필수 미검토 999건 중 927건에 수치를 보충했다. 설계 이관은 차단한다. [RC35 횡구속 검토](../elastic/RC35.md)에서는 4개 모델을 각각 100개 하중 조건으로 비교했다. R35 시험안에서 단부 1.4배 초과는 직접해와 주 확대법 모두 0건이다. 기둥 단부 5% 초과는 각 8건과 50건이며 두 방법이 초과한 위치는 겹치지 않는다. 기초 시험안과 접합부 형상은 미채택 상태다.

## 수정 내용과 검증 중 발견한 문제

현재 문서의 설계 검토 목록을 열 때 내보내기 기록이나 임시 핸들에 의존해 복원한 검토를 찾을 수 없는 문제가 있었다. 이제 문서가 보유한 검토 ID와 입력·원본 해석의 최신 여부만 읽는다. 새로고침 전 세션의 핸들을 복구하지 않는다. Chrome·Edge 각각의 WebMCP 세션에서도 새 문서에서 복원과 동시에 검토를 찾되 이전 작업 핸들이 없는지 시험했다.

1. Direct 해석은 값이 0인 항의 불필요한 연산을 건너뛰고 동일한 접선 강성을 재사용한다. 안정성 평가와 결과 해시 계산이 길어질 때 진행 알림과 취소 요청을 처리한다. 취소된 결과가 뒤늦게 등록되거나 실패한 작업의 임시 예약이 남는지 확인한다.
2. 예비검토에서는 최대 20개의 작은 결과를 조합할 수 있다. 부재 합계 2,400개와 측정 지점 합계 50,400개의 기존 총량, 한 결과의 부재 300개 및 지점 6,300개 상한을 지킨다. 실무 설계와 후보 탐색은 기존 8건 제한을 유지한다.
3. 작은 저장본에는 v2를 유지하고, 한 항목의 직렬화 크기가 UTF-16 코드 단위 8,388,608개를 넘을 때 v3로 분할한다. v1과 v2도 읽을 수 있다. 각 조각과 전체 목록을 확인하고 재조회에 성공한 경우에만 저장 완료를 반환한다.
4. 한 번의 동기 WebMCP 요청은 내장 브라우저에서 저장 도중 20초 응답 한도에 걸렸다. [시작과 상태 조회를 분리한 두 기능](../WEBMCP.md)을 추가했다. 복원이나 해제 도중 변경된 모델과 새 해석을 덮어쓰지 않도록 보완했다. 당시에는 기존 94개 기능의 이름·입력 형식·권한을 유지하면서 96개 기능을 검사했다. 이번 내장 브라우저에서 조회한 전체 목록은 100개다. 카탈로그 수를 이전 값으로 고정했던 Phase 19 시험도 수정했다.
5. 처음 측정한 취소 지연은 Windows 타이머가 일찍 깨어나 99.4046 ms였다. 단조 시계를 다시 확인하여 실제 100 ms가 지난 다음 요청한다. 유휴 Node Worker는 종료 요청에 응답한 뒤 포트를 닫고 정상 종료한다. 진행 중인 비상 종료와 취소 제한 시간은 유지한다.
6. 새 지점 반력 검산에서 중형 Direct 해석의 초기 해가 하중이 없는 다이어프램 방향의 국부 잔차 기준을 넘었다. 전체 잔차 기준만 통과한 해를 그대로 쓰지 않는다. 정책과 메모리 한도가 허용할 때 같은 방정식을 희소 LDLᵀ로 한 번 다시 푼 후 원래 하중과 구속조건으로 재검산한다. 허용하지 않거나 재검산에 실패하면 결과를 차단한다. [보완 시험](../../tests/elastic-support-reactions.mjs)은 재계산 성공·금지·자원 부족과 두 번째 검산 실패를 확인한다.

### 단비 계산서의 좌표와 변위

[계산서 표지](../elastic/README.md)의 최대 절점 이동은 절점마다 세 방향 이동을 합성한 값 중 최댓값이다. 이 모델의 Direct X에서 절점 최댓값은 N311의 9.379591 mm이고, 부재 내부까지 포함한 최댓값은 BX31의 9.505956 mm다. 표지와 해석 결과의 두 값은 집계 범위가 다르다. 계산서로 전달한 24개 절점의 변위와 회전 144개를 같은 조합의 해석 원자료와 비교해 모두 일치함을 확인했다.

기본 골조 예제의 1차 정적해석에서 하중조합 `KDS22-ST-01`의 최대 이동량은 0.1130807 mm이고 절점 이름은 `e6`다. 이전 표지에서 두 항목을 복사하면 지수 표기처럼 이어질 수 있었다. 이동량은 표지에 단독으로 표시하고 절점 이름은 같은 쪽의 **최대 이동 절점** 행에 두었다. 저장한 HTML과 7쪽 PDF, 해석 JSON에서 이동량과 절점 이름을 대조했다. 이 기본 골조는 위의 3층 복원 모델과 구분한다.

[인쇄 표기 시험](../../tests/elastic-report-access.mjs)은 2.9999999999999996 m를 3 m로 줄여도 되는 경우와 서로 다른 단면을 구분해야 하는 경우를 나눈다. 같은 부재에서 표기값이 겹치면 원래 좌표를 표시하고, 같은 좌표의 좌우 단면은 −와 +로 구분한다. [직전 배포본](https://github.com/m-ill/s-structures/commit/0942496583cca5acb544efa1bd4daa0020435240)과 이번 표지 수정본에서 M-FIRST, M-DIRECT 결과 해시는 각각 같았다. 두 버전에서 복원 3층 모델을 Chrome과 Edge의 화면과 WebMCP로 각각 실행했다. 실행 식별자를 제외한 22건의 절점 변위·지점 반력·부재력 66개 묶음도 일치했다.

### 강체 바닥 편집과 해석 결과

[편집기](../../tests/elastic-diaphragm-editor.mjs)는 주 절점 하나와 종속 절점 목록을 구분한다. 기존 해석 경로는 주 절점을 누락해 주 절점 하나와 종속 절점 하나인 강체 바닥을 만들지 못했다. 높이가 비어 있어도 표고 0을 선택할 수 있었다. [층과 절점 선택](../../tests/elastic-diaphragm-source.mjs)을 통일하고, 불완전하거나 중복된 배정을 일반 검증을 끈 경우에도 차단했다. 새 해석은 실제로 선택한 절점과 그 배치를 기준으로 구속조건을 검증한다.

[독립 검산 예제](../../tests/elastic-diaphragm-solver.mjs)는 높이 4 m인 동일 기둥 두 개의 한쪽에 수평하중 20 kN만 가한다. 수평하중 방향은 두 기둥을 잇는 축과 같다. 구버전에서는 한쪽만 0.975610 mm 변위가 발생했다. 고친 뒤에는 두 기둥 모두 0.487805 mm, 각 지점에서 수평 반력 크기 10 kN과 모멘트 크기 40 kN·m를 확인했다. 별도로 각 기둥의 축압축력 100 kN을 고려한 Direct 해와 지붕 질량이 다른 두 기둥의 고유값도 독립식과 대조했다. [Chrome·Edge 조작 시험](../../tools/elastic/verify-diaphragm.mjs)은 주 절점 배정부터 실행과 되돌리기까지 확인한다.

[파일 호환성](../../tests/elastic-diaphragm-book.mjs)은 기존 저장 형식의 비활성 필드에만 종전 숫자 표현을 적용한다. 주 절점을 따로 지정했거나 표고·층 참조 또는 반강체를 사용하는 새 파일은 정규화한 모델 전체를 v3 서명에 담는다. 이미 소실된 주 절점이나 잘못 저장된 표고 0은 자동으로 추론하지 않는다. 구버전 사용자는 기존 배정을 확인하고 다시 계산해야 한다.

## 중간 규모 시험

별도 [고정 모델](../../tests/fixtures/p21-medium.js)은 절점 125개, 부재 260개, 전체 자유도 750개, 강체 다이어프램 4개, 하중 200개, 조합 DW 한 개다. CPU f64에서 정적 1차와 Direct를 연속 실행한다. 진행 알림은 계획 시작부터 두 작업 완료와 반환까지의 최대 간격이다. 진행할 때마다 퍼센트가 단조 증가하고 실제 안정성 평가와 반복 계산이 있는지 확인한다. 사후 검산과 해제는 그 시간에서 제외한다.

장비는 Windows 10 x64 19045, Intel Core i9-13900K, 논리 프로세서 32개다. 아래 브라우저 시험은 Playwright 1.66.1의 실제 Chromium 엔진과 설치된 Chrome 및 Edge 실행 파일을 사용했다. 두 브라우저를 순차 실행했다. 이 절의 성능 한도는 고정한 시험 모델과 장비에서의 조건이다.

### Node.js

- [변경 전 단일 진단](../../verification/evidence/phase21/current/medium-node-baseline.json)에서 진행 알림 최대 간격은 105,455.6 ms였다. 이 기록은 수치 비교에만 사용했다. 강체 바닥의 절점 선택, 지점 반력과 솔버 진단이 바뀌어 두 개정판의 전체 결과 해시는 다르다. [이전 버전](https://github.com/m-ill/s-structures/commit/c66c08e9dc3d026d3851b114831b97e39b3e89f3)과 [수정한 해석기](https://github.com/m-ill/s-structures/commit/8be7d74e9b660f84b861227c62087f0db1210574)를 같은 입력으로 다시 실행해 각 버전의 결과 해시를 따로 고정했다. 현재 후보의 모든 반복은 수정한 해석기의 전체 결과 해시와 물리 결과 해시를 모두 충족해야 한다. 이전 실행 시각과 식별자, 계측 시간만 전체 결과 비교에서 제외한다.
- [현재 실행 후보의 추가 대조](../../verification/evidence/phase21/current/medium-current-comparison.json)에서 기존 기준 결과와 현재 해석기를 다시 실행했다. 이전 두 원본 기록의 해시와 수치 대조를 그대로 유지하고 현재 소스의 식별값, 실행 기록과 독립 계산 결과를 추가로 검사한다.
- [수치 대조](../../verification/evidence/phase21/current/medium-comparison.json)에서 1차와 최종 Direct의 변위·회전 750개, 부재 단부력 3,120개, 단면력 32,760개는 각각 일치했다. 1차 지점 반력 150개의 최대 절대차는 8.882e-16였고 최종 Direct의 반력은 일치했다. 교체한 Direct 초기 해의 변위·회전 차이는 최대 1.969e-13, 단부력 차이는 최대 2.129e-7였다. 비교 단위는 m, rad, kN, kN·m이다. 하중 4단계의 반복 수는 2, 3, 3, 3이며 임계하중계수는 673.231689453125로 동일했다.
- [독립 검산](../../tools/p21/check-medium-frame.py)은 제품 모듈을 사용하지 않고 이 고정 격자의 강성을 다시 조립해 전체 하중에서 반복 계산한다. 최종 Direct의 최대 병진변위 차이는 1.157e-17 m였다. 이 검산은 해당 예제에 한정되며 외부 상용 해석기 비교를 대신하지 않는다.
- Windows x64 Node.js 24.16.0과 V8 13.6.233.17-node.49에서 `--no-maglev`를 지정한 새 프로세스 3개를 순차 실행했다. 각 프로세스는 예열 3회와 본측정 5회, 실제 계산 취소와 복구 3회를 수행했다. Worker 33개가 모두 종료 응답 후 코드 0으로 종료했고 제품이 관리하는 메모리는 매번 0바이트로 돌아왔다. 1차와 Direct 연속 실행의 프로세스별 중앙값은 9.12초, 9.35초, 9.29초다. 최장 진행 간격은 589.4 ms, 최대 RSS는 1,175,232,512바이트, 취소 후 Worker가 멈추기까지 걸린 최장 시간은 121.2 ms였다.
- 추가 옵션이 없는 새 프로세스 3개에서 같은 절차를 재실행했다. Worker 33개가 모두 코드 0으로 종료됐고 취소 후 복구 9건을 통과했다. 1차와 Direct 연속 실행의 프로세스별 중앙값은 9.28초, 9.26초, 9.29초다. 최장 진행 간격은 572.4 ms, 최대 RSS는 1,024,155,648바이트, 취소 후 Worker가 멈추기까지 걸린 최장 시간은 120.5 ms였다.

#### Windows 기본 설정의 중단 기록과 재검증

[표지 수정 후보 72d85d90의 기본 설정 실행](../../verification/evidence/phase21/diagnostics/windows-72d85d90.json)에서는 첫 번째 프로세스가 통과했으나 두 번째 프로세스가 예열 3회를 마친 후 `0xC0000005`로 종료됐다. 취소 시험을 시작하기 전에 중단됐으므로 취소 처리만으로는 설명할 수 없다. 이 후보의 실행은 실패로 기록했다.

[분리 시험](../../tests/p21-current-worker-disposal.mjs)에서 정적·모달 해석의 Worker를 응답 전에 종료 코드 0과 17로 각각 종료했다. 새 버전은 진행 중인 요청을 실패로 정리하고 불완전한 결과를 저장하지 않는다. 사용자가 다음 해석을 요청하면 새 Worker에서 실행한다. [결과 직렬화 시험](../../tests/p21-current-publication.mjs)에서는 12,000단계 중첩과 취소를 검증했다. Node.js는 내장 모듈로 같은 표준 해시를 계산한다. 브라우저 경로와 [별도의 비교 코드](../../tests/p25-m7-hash-memory.mjs)로 표시 순서와 UTF-8 바이트도 대조했다.

[추가 시험을 중단한 후보 1df96728](../../verification/evidence/phase21/diagnostics/windows-1df96728.json)은 정식 Windows 6회와 두 브라우저의 장기 시험을 통과했다. 별도 기본 설정 시험은 12회 성공 후 13번째 프로세스에서 중단했다. 첫 본측정의 M-FIRST 입력 전송부터 수신까지 3,977.9 ms가 걸려 1,000 ms 기준을 넘었다. 19개 결과 해시는 일치했고 Worker 11개 모두 코드 0으로 끝났지만 검증기가 코드 1로 종료됐다. 이 시리즈는 실패로 보존했다.

이후 [해석 Worker](../../src/compute/runtime/analysisWorker.js)는 요청을 수락하기 전에 해석기를 한꺼번에 불러오던 동작을 없앴다. 시작 시 정적으로 불러오는 로컬 JavaScript 파일은 진입 파일을 포함해 492개에서 10개로 줄었다. 입력 수신을 알린 뒤 지정한 해석기만 불러오고, 메모리와 입력 검증을 거쳐 계산한다. 모듈 준비 시간은 여전히 진행 간격 측정에 들어간다. 임의로 반복하는 진행 알림을 추가하지 않았다. 모듈을 불러오지 못하면 그 해석을 실패로 처리하고 다음 명시적 요청에서 새 Worker를 만든다.

[후보 0f179abb의 비교 설정 실행](../../verification/evidence/phase21/diagnostics/windows-0f179abb.json)은 `--no-maglev`를 사용한 첫 프로세스에서 4회를 마치고 다섯 번째 M-DIRECT 결과 수신 직후 `0xC0000005`로 종료됐다. 별도 진단 실행에서도 첫 M-FIRST 결과를 받은 뒤 같은 코드로 종료됐다. 이 진단의 Node.js 실행 파일과 일치하는 디버그 심볼은 중단 위치를 [V8의 메모리 회수](https://v8.dev/blog/orinoco-parallel-scavenger) 함수 `v8::internal::Scavenger::Process`로 식별했다. 중단 위치만으로 실제 원인을 알 수 없으며, 정식 시험의 중단 위치가 이와 동일한지도 확인되지 않았다.

[해석 저장 시험](../../tests/p21-current-publication.mjs)으로 작업 상태가 저장 도중 원본 변경에 영향받는 문제를 재현했다. 내장 해석 화면에서는 작업 상태와 결과 목록이 같은 검증용 복사본을 사용하도록 바꿨다. [실제 Worker 시험](../../tests/p21-current-progress-worker.mjs)에서 결과 전체 복사 횟수가 2회에서 1회로 줄었음을 확인했다. 해시 계산과 결과 저장 중 취소하면 기존 성공 결과를 유지한다. 호출자가 돌려받은 결과를 수정해도 저장된 값은 바뀌지 않는다. 외부 저장 연동 함수에 전달한 결과를 수정해도 실패한 해석이 완료로 바뀌거나 실패 사유와 상세 결과가 사라지지 않는지 확인했다.

[후보 fd10d307](../../verification/evidence/phase21/diagnostics/windows-fd10d307.json)은 정식 Windows 6회를 통과한 뒤 기본 설정의 추가 시험 18번째 프로세스에서 `0xC0000005`로 종료됐다. 예열 3회를 마친 첫 본측정의 M-FIRST 원본 결과 확인이 마지막 진행 기록이었다. 이 기록으로 중단 명령이나 원인을 알 수는 없다. 17회 성공, 1회 실패, 12회 미실행으로 남겼다.

이후 [저장 단계](../../src/compute/product/analysisProductService.js)에서 원본과 검증용 복사본이 함께 남는 시간을 줄였다. 검증이 끝날 때까지 메모리 예산에 대기 중인 결과를 포함한다. [표준 JSON 기록](../../tests/p25-m7-hash-memory.mjs)에서는 각 기록에 전용 UTF-8 버퍼를 재사용하고, [비교용 투영](../../tests/p19-m1-product-parity.mjs)과 [구속식 행렬의 입력 검사](../../tests/p8-m1-domain.mjs)에서 임시 배열 생성을 줄였다. 구조 계산식과 검증 기준은 유지했다.

[로컬 stdio MCP](../../docs/elastic/README.md)는 계산·조회 11종을 별도 프로세스로 실행한다. 유효한 응답 하나와 정상 종료를 모두 확인한 뒤 답한다. [격리 시험](../../tests/native-agent-mcp-cli.mjs)에서 계산 결과를 보낸 뒤 비정상 종료해도 해당 요청은 실패로 전달하고, 같은 세션에서 다음 요청을 처리했다. 측정 프로그램 자체의 비정상 종료를 성공으로 바꾸거나 이전 계산을 자동 재시도하는 기능은 없다.

[이전 엔진을 재실행하던 중단 기록](../../verification/evidence/phase21/diagnostics/windows-baseline-b583a440.json)은 독립 수치 비교의 첫 시도다. 비교 프로그램이 이전 엔진 `c66c08e9`의 M-DIRECT 진행을 기록한 후 `0xC0000005`로 종료됐다. 그때 풀린 1,155개 파일은 이전 엔진의 Git 아카이브와 모두 일치했고 새 엔진은 아직 시작하지 않았다. 첫 실행은 결과 파일이 없고 비교 실패로 기록했다. 두 번째 실행에서는 비교 프로그램만 Windows 논리 프로세서 16~23에 배정했다. 같은 두 Git 버전과 Node.js 24.16.0, `--no-maglev` 옵션으로 처음부터 계산해 해석값 대조를 완료했다. 두 시도 모두 성능 검증 횟수에 포함하지 않았다.

[후보 688834f9의 Windows 기록](../../verification/evidence/phase21/diagnostics/windows-688834f9.json)은 `--no-maglev` 설정의 첫 프로세스가 예열 3회 후 `0xC0000005`로 종료돼 실패했다. 마지막 진행 기록은 M-DIRECT 원본 결과 확인이다. 이후 디버거를 연결한 별도 실행 3회는 해석과 취소·복구를 완료했으나 진행 간격을 초과해 모두 실패했다. 별도로 진단용 출력을 추가하고 프로세서 배정을 바꿔 본 7회 중 특정 논리 프로세서 쌍의 하나 이상이 포함된 4회에서 종료가 발생했다. 나머지 3회는 완료됐다. 배정 외의 실행 조건에도 차이가 있으며 하드웨어나 소프트웨어의 원인을 확정할 수 없다. 진단 실행은 합격 건수에서 제외했다.

이후 [결과 비교](../../src/core/workflowResultProjection.js)는 내부에서 복사하고 동결한 결과에 한해 변경 없는 부분을 읽기 전용으로 공유한다. 시간 필드를 제외하는 객체와 그 상위 경로를 복사하고 입력·모델·설정·해석 케이스는 기존처럼 별도로 복제한다. `issues` 같은 추가 속성이 있는 배열은 그 배열에만 기존 투영을 사용한다. 공개 반환값은 독립된 복사본으로 유지한다. [실제 입력 형태를 반영한 시험](../../tests/p21-current-publication.mjs)으로 원본과 비교용 결과의 해시, 시간 필드, 배열의 빈칸과 추가 속성, 외부 변경의 영향을 대조했다.

이번 후보에서 Windows 수치 대조, 설정별 시험과 Node.js Worker 저장·복원은 각 측정 프로세스에 한해 논리 프로세서 16~23을 지정했다. V8 기본 설정과 `--no-maglev` 설정을 분리했다. 브라우저의 CPU 범위는 제한하지 않았다. Node.js 측정과 Chrome·Edge 장기 측정은 순차로 수행했고 일부 구간에 다른 논리 프로세서로 별도 RC35 계산을 진행했다. 시간 차이를 버전 효과만으로 해석할 수 없다.

이전 `fe5d0eaf` 후보의 정식 시험과 별도로 동일한 Windows PC에서 기본 설정의 새 프로세스 30개를 3개씩 10개 묶음으로 순서대로 실행했다. 각 묶음은 `node tools/p21/qualify-windows.mjs <새 폴더> --default`로 시작했다. 첫 실패 시 중단하도록 정하고 재시도하지 않았다. [추가 측정 기록](../../verification/evidence/phase21/diagnostics/windows-fe5d0eaf-extended.json)에서 해석 2종 연속 실행 240회, 취소·복구 90회, Worker 330개의 정상 종료를 확인했다. 이전 비정상 종료는 이번에 재현되지 않았다. 전체 프로세스 종료의 원인과 수정 사항의 인과관계는 확인되지 않았다.

[이전 후보 e862645d의 원본 로그](../../verification/evidence/phase21/diagnostics/windows-e862645d.json)에서 기본 설정의 두 번째 프로세스가 8회 연속 계산과 첫 번째 취소·복구를 마친 뒤 두 번째 취소·복구 도중 `0xC0000005`로 종료했다. 이 실행과 디버거를 사용한 진단은 합격 표본에서 제외했다. 디버거를 붙인 진단에서는 비정상 종료가 재현되지 않았고 일부 진행 간격이 1초를 넘었다.

별도 [회귀시험](../../tests/p21-current-worker-disposal.mjs)에서 자원 해제 전에 작업 종료를 알리는 순서 오류를 재현했다. Worker는 자원 정리를 마친 후 종료 결과를 내보내고, 정리에 실패하면 다음 요청을 받지 않는다. 계측 도구는 실행 중인 서비스에서 결과를 읽고 Worker가 종료된 다음에 두 해시를 검산한다. 검산 직전과 직후의 프로세스 메모리 최고치를 모두 확인한다. 두 설정별 3개 프로세스는 모두 이 변경을 포함한 새 후보에서 처음부터 실행했다. 이 변경과 네이티브 예외 사이의 인과관계는 확인되지 않았다.

[별도 하중조합 편집 시험](../../verification/evidence/phase21/diagnostics/windows-setup-editor-20261222.json)에서도 수정 중인 작업본으로 전체 탄성해석 시험을 돌릴 때 한 차례 `0xC0000005`가 발생했다. Windows에서 해당 시험을 Node.js 24.16.0과 24.24.0으로 각각 새 프로세스 10개에서 재실행했다. 20회 모두 통과했고 전체 탄성해석 42건도 다시 통과했다. 이 기록은 개발 중 진단이며 위 중형 골조의 정식 6회 측정에 합산하지 않았다. 두 예외의 관계도 확인되지 않았다.

#### 이전 시험 이력

이전 측정 도구를 사용한 Windows Node.js 24.16.0 기본 설정에서 `0xC0000005`로 프로세스가 간헐적으로 종료됐다. 유휴 Worker 종료 처리를 보완한 뒤에도 발생했다. `7622917a`에서 3회 연속 성공한 후 `dbab6244`의 추가 시험에서 0~3번 회차를 마친 뒤 다시 종료됐다. 이 실패를 성공 표본에서 제외하고 이력으로 남겼다. 디버거를 사용한 초기 관측은 최장 진행 간격 1,276 ms로 한도를 초과했다. 이후 디버거를 붙인 3회와 진행 이벤트 기록을 추가한 3회에서는 비정상 종료가 재현되지 않았다. 이들 진단도 본측정에 포함하지 않았다.

새 측정 도구는 매회 Worker 하위 클래스를 교체하는 방식을 없앴다. 실제 Worker의 생성·응답·종료를 직접 관측하고, 검산할 때 큰 문자열 두 개를 동시에 보관하지 않는다. [별도 실행기](../../tools/p21/qualify-windows.mjs)는 실행 조건, 종료 코드와 마지막 완료 회차를 기록한다. 한 회라도 실패하거나 결과 파일이 없으면 재시도 없이 실패한다. [관측 근거](../../verification/evidence/phase21/current/windows-series.json)에 실행별 로그와 결과 해시를 남겼다. 두 실행 조건과 실제 검증 항목을 독립적으로 대조한다.

이전 네이티브 종료의 정확한 원인은 확인하지 못했다. 고정 프로필의 옵션은 해당 시험에서만 사용하며 일반 앱과 GitHub 회귀 시험에 강제하지 않는다. 이는 GitHub Actions의 Node.js 20 사용 중단 경고 및 다운로드 액션의 `Buffer()` 경고와 별개다.

### Chrome과 Edge

각 브라우저에서 10회 예열과 30회 측정 후 세 단계에서 별도로 취소했다. 계산 계약 준비, 결과 복구와 설계 감사, 최종 결과 해시 단계에서 100 ms 이상 기다려 취소를 요청하고 실제 Worker 응답 및 종료, 미완료 결과 미등록, 같은 Worker에서의 새 해석 성공을 확인했다.

[이전 후보 `cf16d8fd`의 Edge 기록](../../verification/evidence/phase21/diagnostics/edge-cf16d8fd.json)에서 진행 간격이 본측정 30회 중 11회에 걸쳐 1,000 ms 한계를 초과했다. 최대 1,198.8 ms였다. 같은 컴퓨터에서 별도 계산이 진행 중이었다. 단일 원인을 확정하지 않았고 새 후보의 측정에서도 같은 상한을 적용했다.

| 측정 항목 | Chrome 159.0.8154.113 | Edge 159.0.4402.78 | 상한과 단위 |
| --- | ---: | ---: | ---: |
| 진행 알림 최장 간격 | 527.9 | 513.9 | 1,000 ms |
| 회차별 프레임 간격 p95 중 최댓값 | 26.7 | 28.1 | 100 ms |
| 결과 표시 시간 p95 | 63.0 | 60.4 | 500 ms |
| 실제 Worker 최장 취소 응답 | 217.0 | 224.3 | 2,000 ms |
| 최장 취소 완료 | 218.7 | 225.8 | 5,000 ms |
| 관리 데이터 최고치 | 158.8 | 158.8 | 256 MiB |
| 프로세스 작업 집합 합계 최고치 | 1235.1 | 1140.5 | 1,536 MiB |
| 렌더러별 최고치의 합 | 959.8 | 854.5 | 1,536 MiB |
| 결과 유지 시 잔류 힙 기울기 | -5188.7 | -3188.0 | 32,768 B/회 |
| 해제 후 잔류 힙 기울기 | -5756.0 | -3828.0 | 32,768 B/회 |

진행 간격과 프레임 지연은 본측정 및 취소·복구를 대상으로 한다. 표시 지연은 준비된 뷰에서 260개 부재를 읽어 시험 페이지에 표시하고 다음 두 프레임까지 측정했다. 프레임 p95는 회차별 95백분위수의 최댓값이다. 순간 최대 프레임 간격은 Chrome 605.8 ms, Edge 631.5 ms였다. 제품이 관리하는 데이터, 브라우저 작업 집합, 렌더러별 최고치와 V8 사용량은 서로 다른 관측값이다. 작업 집합 합계는 200 ms 간격으로 표본을 채취했고 공유 페이지가 중복 계상될 수 있다. 수집 대상 렌더러와 Worker에는 누락이 없었다. 이번 시험은 관리 데이터 256 MiB, Worker 입장 추정치 512 MiB, 프로세스 합계는 1.5 GiB와 최소 여유 메모리의 60% 중 작은 값을 적용했다. 이 수치는 제품의 일반 건물 규모 상한을 나타내지 않는다.

정리 후 잔류 힙은 모든 활성 Worker와 렌더러에서 명시적으로 가비지 컬렉션을 수행한 뒤 합산했다. 결과가 살아 있는 시점과 해제 후 시점을 각각 측정했다. 처음과 마지막 다섯 회 평균의 증가는 16 MiB와 시작 평균의 10% 중 큰 값을 넘지 않아야 한다. 선형 회귀 기울기의 상한은 회당 32,768바이트다. 이전 Chrome 단기 탐색은 62,902바이트로 이를 넘었다. 기존 한도를 유지하고 장기 절차로 측정했다. JS와 WASM의 초기화 차이를 구분하기 위해 두 버전의 첫 실행과 재사용 상태를 각각 독립 프로세스에서 관찰했다. 동일한 상태끼리 1차 결과를 대조하여 변위, 단면 좌표와 단면력이 일치하고 반력 최대 절대차가 1e-12 이내임을 확인했다. 측정 본편의 매회 결과와 취소 후 복원값은 수정 버전의 해당 해시로 확인했다.

## 배포와 복구

[단비 계산서 추가 후 첫 배포](https://github.com/m-ill/s-structures/actions/runs/51017661809)는 경량 패키지 시험에 새 파일이 빠져 중단됐다. [패키지 시험을 수정한 뒤](https://github.com/m-ill/s-structures/commit/718bc887128111c07fe086e1c4eb079c20b8fa98) [다음 배포](https://github.com/m-ill/s-structures/actions/runs/51019773954)에서 실행 소스가 이전 근거와 달라져 `CANDIDATE_CHANGED:src`로 중단됐다. 이번에는 변경된 실행 소스로 두 브라우저와 Windows 측정, 저장과 복원 및 GitHub 회귀 시험을 다시 실행했다. 기존 실행 후보의 통과 기록은 새 후보의 근거로 재사용하지 않았다.

[이전 배포 시도](https://github.com/m-ill/s-structures/actions/runs/50716758207)는 검증 작업을 마친 다음 패키지를 만드는 단계에서 중단됐다. Git이 배포 대상에서 제외되는 과거 계산서의 LFS 원본을 읽으려 했다. 같은 실행의 외부 다운로드 액션에서도 `Buffer()` 경고가 발생했다.

현재 검증과 배포는 Git LFS 자동 다운로드를 끄고 필요한 경로만 가져온다. 과거 계산서 10개(총 675,065,295바이트)는 Git에 그대로 보관한다. Git이 압축을 준비하면서 제외한 파일까지 읽지 않도록 깨끗한 체크아웃의 파일 속성과 경로 목록을 사용한다. 별도 시험에서 원격 연결을 막은 부분 복제본으로 사이트와 ZIP을 만들고 시험 목록의 파일이 모두 있는지 확인했다. 검증 로그를 받을 때는 [크기 제한이 있는 도구](../../tools/p21/download-regression.py)로 두 ZIP의 예상 크기를 먼저 확인하고 개별 크기와 해시를 검증한다. [용량·손상·경로 시험](../../tests/p21-download-regression.py)은 외부 연결 없이 실행한다.

- [공개 회귀](../../.github/workflows/verify.yml)는 기본 58건(탄성해석 관련 43건 포함), Phase 19 92건, Phase 21 142건을 Windows·Ubuntu에서 실행한다. 별도 [Phase 20 경계 회귀](https://github.com/m-ill/s-structures/actions/runs/51784935045)도 두 환경에서 각각 112건을 통과했다. 중복 시험이 있어 서로 다른 시험의 합계로 계산하지 않는다.
- [RC31 전용 시험](https://github.com/m-ill/s-structures/actions/runs/51784934932)은 두 환경에서 각각 14개 시험 파일을 실행했다. 보완안 채택·거부 조건, 부재·접합부·기초와 직접 2차 해석을 검사했다. 1차 독립 경로, 강체 다이어프램, 기초 이격 경계값과 보 단부의 투영 겹침 검사, RC34의 횡보강·접합부·기초와 2차 초과 구간의 계산서 연결도 포함한다. [이번 보완 결과와 한계](../elastic/RC35.md)는 별도로 정리했다. RC35는 네 모델의 골조 400개 조건, 두 방법의 기둥 단부 판정, R35 정밀 단면·접합부와 기초 이격 및 단비 계산서도 검사했다.
- **Phase 17 원본 미확보**. 별도 `npm test`의 [원본 목록 고정](../../tests/p17-m0-source-lock.mjs)과 [최종 판정 조건](../../tests/p17-m2-terminal-gates.mjs)에는 과거 `STRIX-verification-21` 원본 묶음이 필요하다. 이 자료를 확보하지 못해 두 건은 검증하지 못했다. Phase 21의 복원 파일을 대체 자료로 사용하지 않았다. 위 GitHub 시험이 통과해도 저장소 전체 시험이 통과했다는 뜻은 아니다.
- [Pages 배포](../../.github/workflows/pages.yml)는 같은 저장소에서 현재 main 커밋으로 성공한 검증 결과만 받는다. 운영체제별 회귀 실행용 ZIP 해시는 각각 보존하고, 같은 Git 커밋·트리와 정규화한 시험 목록을 대조한다. 사전 검증 기록은 실행 후보의 근거로 남긴다. 배포 시에는 해당 커밋의 새 결과, 시험별 원본 로그, 3개 ZIP의 내부 목록과 실제 소스가 모두 일치해야 한다. 배포 직전 main이 전진했는지도 확인한다.
- [첫 경량 배포](https://github.com/m-ill/s-structures/actions/runs/50726366870)는 성공했지만, [공식 배포 액션 v5.0.1](https://github.com/actions/deploy-pages/releases/tag/v5.0.1)이 Node.js 내장 `punycode`를 호출해 `DEP0040`을 남겼다. 마지막 게시 단계는 [GitHub Pages 배포 API](https://docs.github.com/en/rest/pages/pages#create-a-github-pages-deployment)로 전환했다. 권한이 있는 작업에서는 소스와 사이트를 다시 받지 않는다. 같은 실행의 업로드 ID, 현재 커밋과 [GitHub Actions의 OIDC](https://docs.github.com/en/actions/reference/security/oidc#methods-for-requesting-the-oidc-token)로 한 번만 게시를 요청하고 `succeed` 응답까지 확인한다. 대기 중 시간 초과나 중단이 발생하면 생성한 배포의 취소를 요청한다. [오프라인 시험](../../tests/p21-pages-deployment.py)은 워크플로의 실제 게시 코드에 모의 응답을 제공한다.
- [다운로드 묶음](../PUBLICATION.md)은 실행본과 검증 자료를 담은 `phase21-development-preview`와 선택 사항인 `phase21-preview-source`로 나눈다. 두 묶음의 보존 기간은 30일이다. [개발판 정책](DEVELOPMENT_PREVIEW.md)의 미해결 제한을 함께 확인한다. 경량 묶음의 제외 파일 목록은 같은 접두 경로와 사유를 묶어 저장한다. 원래 경로·사유 목록을 복원한 SHA-256과 전체 경로 수를 대조한다. 실행본에는 원시 솔버 출력과 선택형 소스 ZIP이 들어가지 않는다.
- [로컬 복구 시험](../../verification/evidence/phase21/current/rollback.json)은 같은 주소와 독립 브라우저 저장소를 사용해 기존 실행본, 새 실행본, 기존 실행본, 새 실행본 순서로 열었다. 기존 v2와 새 작은 v2는 양쪽에서 읽혔다. 이전 버전은 모르는 v3에 `CHECKPOINT_HASH_MISMATCH`를 반환했다. 그 상태에서 같은 프로젝트에 쓰지 않고 새 버전으로 돌아오니 전체 키와 값의 해시, 모델, 기록과 긴 보고서가 보존됐다. 실제 서버나 사용자 저장소의 버전을 바꾸지 않았다. 실제 복귀를 준비한다면 새 버전에서 입력과 보고서를 먼저 내보낸다.

## 재현 절차

앱 실행에는 [최소 설치 절차](../../README.md)만 필요하다. 현재 배포판의 검증을 재현하려면 개발용으로 별도 폴더를 만들어 다음과 같이 부분 복제한다. 이 절차는 과거 계산서와 Phase 25 검증 보관 자료를 제외한다. 전체 Git 이력은 필요 없다.

```sh
git clone --depth 1 --filter=blob:none --sparse https://github.com/m-ill/s-structures.git s-structures-check
cd s-structures-check
git sparse-checkout set --no-cone '/*' '!/output/' '!/reports/representative-building-calculation-packages/' '!/verification/evidence/phase25/'
```

다음 세 명령은 깨끗한 배포 커밋에서 실행한다. `tools/p21/release-evidence.mjs`가 실행 후보와의 파일 관계를 대조한다. 새 출력 폴더를 사용하고 원시 자료는 Git이 무시하는 경로에 둔다.

```sh
node tools/check-pages-preview.mjs
node tools/check-p21-release-gate.mjs
node tools/run-p19-validation.mjs tmp/p21/recheck --manifest=verification/specs/phase21/tests.json --sparse
```

장기 측정 또는 복구 시험까지 재현하려면 측정 후보 `f13313aa`와 비교용 `c66c08e9`, `8be7d74e`의 Git 객체가 필요하다. 세 버전의 해석 소스와 시험 입력은 로컬에서 읽는다. 과거 대형 계산서와 Git LFS 자료가 필요하지 않다. 측정 후보를 체크아웃한 별도 폴더에서 다음 명령을 실행한다.

Windows x64의 Node.js 24.16.0, Python 3.12, 설치된 Chrome과 Edge, Playwright 1.66.1이 측정 환경이다. Playwright는 `tmp/p21` 아래에 설치한다. 브라우저 장기 측정과 Node 측정을 동시에 실행하지 않는다. 다음 명령은 측정 후보에서 사용한다. 측정용 Python 프로세스에만 `0xff0000`을 지정해 자식 프로세스가 같은 CPU 범위를 사용했다. 같은 장비에서 재현하려면 별도 PowerShell에서 `(Get-Process -Id $PID).ProcessorAffinity = [IntPtr]0xff0000`을 먼저 적용한 뒤 수치 대조, Node.js 반복 시험과 Node.js 저장·복원을 수행한다. 이 값을 다른 장비에 그대로 적용하지 않는다. 브라우저 명령은 CPU를 지정하지 않은 별도 셸에서 실행한다.

```sh
node --no-maglev tools/p21/medium-node-compare.mjs tmp/p21/comparison-new --head
node tools/p21/qualify-windows.mjs tmp/p21/controlled-new
node tools/p21/qualify-windows.mjs tmp/p21/default-new --default
node tools/p21/medium-browser.mjs --browser chrome --long --candidate HEAD --out tmp/p21/layers/chrome-new
node tools/p21/medium-browser.mjs --browser edge --long --candidate HEAD --out tmp/p21/layers/edge-new
node tools/p21/browser-pilot.mjs --reconstruction --channel chrome,msedge --parallel --full-chunks --out tmp/p21/combo/browser-new
node tools/p21/browser-pilot-verify.mjs tmp/p21/combo/browser-new --both-channels --full-chunks
```

다음 명령은 현재 검증 도구가 포함된 배포 커밋에서 사용한다. `tmp/p21/win-linux`에는 동일한 배포 커밋의 두 `phase21-*-latest` 다운로드 폴더, `tmp/p21/preview`에는 압축을 푼 배포 산출물을 둔다. Pages 대조는 사이트가 해당 버전을 제공할 때 실행한다.

```sh
node tools/p21/verify-browser-traces.mjs tmp/p21/layers/chrome-new tmp/p21/layers/edge-new
# Windows 저장·복원 시험의 Node.js 옵션. 위에서 지정한 프로세서 범위에서 실행한다.
node tools/run-p21-pilot.mjs tmp/p21/combo/browser-new/input-book.json tmp/p21/node-pilot-new
# Windows 별도 진단용. 위와 다른 새 폴더에 쓴다.
node --no-maglev --no-turbofan tools/run-p21-pilot.mjs tmp/p21/combo/browser-new/input-book.json tmp/p21/node-pilot-baseline
node tools/p21/rehearse-rollback.mjs f13313aafc3e5b5a8ed03337024905d9fea720af tmp/p21/rollback-new.json
node tools/check-p21-release-gate.mjs --ci tmp/p21/win-linux
python tools/p21/verify-publication.py --preview-only tmp/p21/preview
# 별도 소스 ZIP까지 같은 폴더에 둔 경우
python tools/p21/verify-publication.py tmp/p21/preview
python tools/build-pages.py tmp/p21/site
python tools/p21/verify-pages.py tmp/p21/site
```

판정 파일을 새로 만들 때는 측정 커밋에서 모든 근거를 준비한 다음 `node tools/p21/prepare-gate.mjs <동일 커밋의 CI 자료 폴더> <새 파일 경로>`로 검사한다. 이 도구는 검사가 모두 통과해야 새 파일을 만들며 기존 판정 기록을 덮어쓰지 않는다. 측정 후 도구를 추가한 경우 해당 도구를 측정 커밋의 별도 작업 폴더에 두고 검사한다.

검증 PDF를 만들려면 [생성기](../../tools/p21/pilot-report.py), ReportLab, 저장소의 SStructuresSans 글꼴, 네 세션의 원본과 대응하는 측정 자료가 필요하다. `--ci <폴더>`로 같은 후보의 공개 검증 ZIP 6개가 있는 폴더를 지정한다. 원본 화면은 해시 목록만으로 복구할 수 없다. 내장 브라우저 관측에는 해당 호스트의 실제 WebMCP 연결이 필요하다.

### RC34 후속 Windows 배포 전 시험

위 측정이 끝난 뒤 Windows x64의 Node.js 24.16.0에서 배포 전 시험을 반복하는 동안 뷰어 선택 시험의 V8 스택 프레임 검사 중단과 다른 시험의 프로세스 접근 위반을 관측했다. 재현 위치가 달라 근본 원인은 확정하지 못했다. [시험 실행기](../../tools/check-pages-preview.mjs)는 이 버전의 Windows에서만 27개의 자식 프로세스를 인터프리터로 실행하고 V8의 보조 스레드를 제한한다. 실패 시 즉시 중단한다. 변경한 옵션으로 같은 시험을 세 차례 연속 실행한 뒤 저장소 실행기로 한 번 더 확인했다. 앱·브라우저와 Phase 21의 기본 설정 및 통제 설정 측정에는 이 변경을 적용하지 않는다.
