# Phase 21 개발판 검증

**검증 단위는 실행 코드가 같은 Git 후보와 시험 입력이다.** Pages를 배포할 때는 그 시점의 커밋에서 다시 생성한 Windows·Ubuntu 전체 로그를 추가로 요구한다. 결과는 지정된 모델과 경로의 소프트웨어 검증에 한정된다. 구조안전 확인, 실무 계산서 승인, 외부 해석기 비교 2건과 독립 파일럿 5건은 미확립 상태다.

문서 안의 상대 링크는 소스 ZIP 또는 Git 저장소 기준이다. Pages와 실행본에서 원문을 읽을 때는 [저장소의 검증 기록](https://github.com/m-ill/s-structures/blob/main/docs/releases/PHASE21_VALIDATION.md)을 열고, 이전 버전의 경우 주소에서 `main`을 실행본의 `SOURCE-IDENTITY.json`에 있는 커밋으로 바꾼다.

## 기준과 버전

- [실행 후보](https://github.com/m-ill/s-structures/commit/7622917a8754414f9f27f10e5f7c1f75a7847889)와 [Windows·Ubuntu 사전 검증](https://github.com/m-ill/s-structures/actions/runs/50708597847)을 기준으로 삼았다. 배포 커밋은 실행 코드, 서버, 진입 파일, package.json, 자산, 시험 목록, 픽스처, 실행 스크립트와 검증 대상의 Git 객체를 대조한다.
- [현재 판정](../../verification/specs/phase21/release-gate.json)에서 검증별 결과와 증거 SHA-256을 확인할 수 있다. [기존 M6 기록](../../verification/evidence/phase21/m6/release-gate-931dce1.json)은 원래의 BLOCKED 상태로 보존했다.
- [시험 목록](../../verification/specs/phase21/tests.json)은 기존 124건의 제한 시간을 유지하고 18건을 추가했다. 실행 환경은 Node.js 24.16.0과 Python 3.12다. [GitHub의 Node.js 20 사용 중단 안내](https://github.blog/changelog/2025-09-19-deprecation-of-node-20-on-github-actions-runners/)에 따라 Actions와 내부 호출도 Node.js 24 호환 버전의 커밋으로 고정했다.

## 복원한 3층 모델

[기록된 모델 설명](../archive/phase21/PILOT_RETEST_REPORT.md)과 공개 검토 자료에 따라 [복원 입력 생성기](../../tools/p21/browser-pilot-input.mjs)로 만든 합성 시험 모델이다. 과거 Book의 SHA-256은 `703f4bb7…82af95fc`이며 원본 파일은 확보하지 못했다. 이번 Book의 SHA-256은 `d0fb7610030299965c351451a6b52be620b5b020d2d6ac427b2c8d88deedf64a`이다. 가져오기 후 inputHash는 `d8ef47ee6dfde9ce9d74286424dc5f30889aca65f14f04719ae8386be1284344`다. 이전 입력과의 바이트 일치나 실제 대지의 치수는 검증 대상에서 제외했다.

층당 36㎡, 층고 3.6 / 3.0 / 3.0 m, 고정 지점 6개, RC 기둥 18개와 보 21개, 층별 강체 다이어프램을 가정했다. 층·지붕 고정하중 8 / 6 kPa, 풍압 1 kPa, 지진계수 0.15와 질량·하중 배분은 시험용 가정이다. 자중은 명시 하중으로 한 번만 반영했다. 지반과 재료, 배근, 접합부, 적용 하중 및 법령은 별도 검토가 필요하다.

| 비교 항목 | 1차 최대변위 (mm) | 비교 최대변위 (mm) | 검산 방법 |
| --- | ---: | ---: | --- |
| D / 1.4D | 1.390754 | 1.947055 | 선형 배율 1.4 |
| MAX-EX-P | 9.425820 | 9.505956 | 같은 조합의 Direct X |
| MAX-EY-P | 7.641699 | 7.696129 | 같은 조합의 Direct Y |

위 표는 동일 조합에서 비교한 최대변위다. 화면의 증폭 값은 절점별 변위 성분 비율 중 최댓값이다. 예를 들어 X 방향의 1.116을 전체 최대변위 두 값의 비율로 사용하면 안 된다. 이전 기록의 7.689735 mm는 복원 모델의 MAX-EY-N과 일치한다. Direct Y의 기준은 MAX-EY-P이므로 7.641699 mm와 짝지었다.

20개 1차와 2개 Direct 해석 기록은 모두 보존했다. 검토에서는 각 조합을 한 번씩만 사용하고 해당 X/Y 조합은 Direct 결과를 선택했다. 예비검토 15,984건 중 OK 6건, NOT_CHECKED 13,332건, N_A 2,646건이다. 미검토 항목이 있어 전체 판정은 NOT_CHECKED이며 최종 설계 전달은 차단된다. 이 집계는 예전 검토 규칙의 결과와 직접 비교할 수 없다.

[별도 Node.js Worker 시험](../../verification/evidence/phase21/current/node-pilot.json)에서도 같은 입력을 사용했다. 초기 시험 도구는 검토 요약을 잘못된 경로에서 읽어 저장 기록에서 누락했다. 결과 객체에서 요약을 읽고 항목 수와 상태별 합계를 검산하도록 수정한 후 처음부터 다시 실행했다. 파일 기반 시험 저장소에서 해석 22건을 다시 열고 세 보고서의 모든 조각을 복원 전후로 대조했다. 브라우저와 비교한 최대변위의 가장 큰 차이는 4.34 × 10⁻¹⁹ m로, 이 시험의 허용치 10⁻¹² m 이내였다. 검토 수와 상태별 분포도 일치했다.

## 실제 브라우저에서 확인한 절차

- Chrome과 Edge를 각각 일반 화면 조작과 기본 WebMCP 호출 두 경로로 실행했다. 각 세션은 빈 프로필에서 출발했다. UI는 모델 열기, 분석 실행, 결과 선택, 검토와 다운로드를 화면에서 수행했다. 저장과 복원에는 제품의 브리지 API를 사용했다. WebMCP는 Chromium CDP가 제공하는 실제 등록·호출 경로를 사용했다. 네 세션의 요약에 있는 `codexInternalBrowser: NOT_RUN`은 이 실행기에 내장 브라우저가 포함되지 않았다는 표시다. 내장 브라우저 시험과 근거 파일을 별도로 검증했다.
- 네 세션 모두 같은 입력에서 절점 변위, 반력, 부재력 66개 묶음과 해석 조합, 단위, 자격, 검토 상태를 대조했다. 저장 후 문서를 다시 열고 비어 있는 결과 목록에서 시작해 22개 기록과 검토 결과를 복원했다. [비교값](../../verification/evidence/phase21/current/projection.json)과 [세션별 원본 해시](../../verification/evidence/phase21/current/pilot-summary.json)를 남겼다.
- HTML, JSON, CSV 파일은 각각 원본의 바이트 길이와 SHA-256으로 확인했다. 두 WebMCP 세션에서 전체 조각을 순서대로 읽었다. CSV와 JSON의 검토 행은 세션마다 15,984건, 합계 63,936건을 대조했다. 실행 시각과 작업 ID가 들어가는 파일은 같은 세션의 복원 전후에 비교했다. 과거의 불완전한 원본 파일에 이번 결과를 소급 적용하지 않았다.
- [내장 브라우저 기록](../../verification/evidence/phase21/current/native-iab.json)은 `277a8e9c`에서 수행했다. 측정 후보까지 바뀐 파일은 `tests/p19-m5-nonlinear-contract.mjs` 하나다. 실행 코드와 자산은 동일하다. WebMCP 저장 시작 응답 5,990 ms와 복원 시작 응답 39 ms는 작업 접수까지의 시간이다. 두 작업의 완료와 동일 요청의 재조회도 확인했다. 새 문서에서 337,078,750바이트 저장본의 해시와 해석 22건의 변위가 일치했다. 세 파일의 메타데이터와 처음·끝 12,000자씩을 대조했다. 별도 IndexedDB 시험에서 저장 도중 중단, 기존 세대 유지, 덮어쓰기, 손상 감지와 임시 자원 해제 등 8개 조건을 확인했다.
- 자동 예비검토 PDF는 예상 최소 1,336쪽이 400쪽 상한을 넘어 `PDF_PAGE_LIMIT`으로 차단됐다. [7쪽 검증 기록](../../verification/evidence/phase21/current/pilot-report.pdf)은 실제 화면을 넣어 별도로 작성했다. [캡처 검수 기록](../../verification/evidence/phase21/current/capture-qa.json)에 세션당 19개 화면의 기대값·관측값·출처와 총 7쪽의 렌더링 해시를 기록했다. 원본 화면, 원시 측정, 대용량 보고서와 개인 환경 경로는 Git에 일괄 게시하지 않는다.

## 수정 내용과 검증 중 발견한 문제

1. Direct 해석은 값이 0인 항의 불필요한 연산을 건너뛰고 동일한 접선 강성을 재사용한다. 안정성 평가와 결과 해시 계산이 길어질 때 진행 알림과 취소 요청을 처리한다. 취소된 결과가 뒤늦게 등록되거나 실패한 작업의 임시 예약이 남는지 확인한다.
2. 예비검토에서는 최대 20개의 작은 결과를 조합할 수 있다. 부재 합계 2,400개와 측정 지점 합계 50,400개의 기존 총량, 한 결과의 부재 300개 및 지점 6,300개 상한을 지킨다. 실무 설계와 후보 탐색은 기존 8건 제한을 유지한다.
3. 작은 저장본에는 v2를 유지하고, 한 항목의 직렬화 크기가 UTF-16 코드 단위 8,388,608개를 넘을 때 v3로 분할한다. v1과 v2도 읽을 수 있다. 각 조각과 전체 목록을 확인하고 재조회에 성공한 경우에만 저장 완료를 반환한다.
4. 한 번의 동기 WebMCP 요청은 내장 브라우저에서 저장 도중 20초 응답 한도에 걸렸다. [시작과 상태 조회를 분리한 두 기능](../WEBMCP.md)을 추가했다. 복원이나 해제 도중 변경된 모델과 새 해석을 덮어쓰지 않도록 보완했다. 이전 94개 기능의 이름·입력 형식·권한을 유지하고 96개 기능을 검사한다. 카탈로그 수를 이전 값으로 고정했던 Phase 19 시험도 수정했다.
5. 처음 측정한 취소 지연은 Windows 타이머가 일찍 깨어나 99.4046 ms였다. 단조 시계를 다시 확인하여 실제 100 ms가 지난 다음 요청한다. 유휴 Node Worker는 종료 요청에 응답한 뒤 포트를 닫고 정상 종료한다. 진행 중인 비상 종료와 취소 제한 시간은 유지한다.

## 중간 규모 시험

별도 [고정 모델](../../tests/fixtures/p21-medium.js)은 절점 125개, 부재 260개, 전체 자유도 750개, 강체 다이어프램 4개, 하중 200개, 조합 DW 한 개다. CPU f64에서 정적 1차와 Direct를 연속 실행한다. 진행 알림은 계획 시작부터 두 작업 완료와 반환까지의 최대 간격이다. 진행할 때마다 퍼센트가 단조 증가하고 실제 안정성 평가와 반복 계산이 있는지 확인한다. 사후 검산과 해제는 그 시간에서 제외한다.

장비는 Windows 10 x64 19045, Intel Core i9-13900K, 논리 프로세서 32개다. 아래 브라우저 시험은 Playwright 1.66.1의 실제 Chromium 엔진과 설치된 Chrome 및 Edge 실행 파일을 사용했다. 두 브라우저를 순차 실행했다. 이 절의 성능 한도는 고정한 시험 모델과 장비에서의 조건이다.

### Node.js

- [변경 전 단일 진단](../../verification/evidence/phase21/current/medium-node-baseline.json)에서는 진행 알림 최대 간격 105,455.6 ms가 기준을 초과했다. 이전 후보와 현재 후보의 1차 및 Direct 전체 계산 결과 해시와 물리 결과 해시가 일치한다. 이전 실행 시각과 식별자, 계측 시간은 비교에서 제외했다. 옵션과 표본 수가 달라 단일 진단을 속도 향상 배율이나 반복 합격 표본에 포함하지 않았다.
- Node.js 24.16.0, V8 13.6.233.17-node.49에서 `--no-maglev`를 지정한 새 프로세스 3개를 순차 실행했다. 각 프로세스는 예열 3회와 본측정 5회, 실제 계산 취소와 복구 3회를 수행했다. Worker 33개가 모두 종료 응답 후 코드 0으로 종료했고 제품이 관리하는 메모리는 매번 0바이트로 돌아왔다. 1차와 Direct 연속 실행 중앙값은 각각 10.94초, 10.89초, 10.98초다. 최장 진행 간격은 477.6 ms, 최대 RSS는 1,569,800,192바이트, 최장 실제 취소 종료 시간은 97.1 ms 이내였다.
- 별도 시험에서 Node.js 24.16.0의 Windows 기본 설정 프로세스가 간헐적으로 `0xC0000005`로 종료됐다. 한 번은 유휴 Worker 종료 처리를 보완한 뒤에도 재발했다. 디버거를 연결한 초기 관측에서 결과와 취소는 정상이고 최대 진행 간격은 1,276 ms여서 성능 통과 표본에서 제외했다. 원인을 특정 V8 구성요소로 단정하지 않는다. 성능 검증의 실행 옵션을 명시적으로 고정했으며 GitHub의 일반 회귀와 앱에는 이 옵션을 강제하지 않는다.

- 추가 옵션 없이 새 프로세스 3개에서 같은 절차를 재실행했다. 총 33개 Worker가 코드 0으로 종료됐고, 9건의 취소 후 복구에 성공했다. 중앙값은 10.90초, 10.88초, 10.96초이고 최장 진행 간격 477.8 ms, 최대 RSS 1,460,588,544바이트, 최장 Worker 취소 종료 시간 98.2 ms였다. 이번 재시험에서 비정상 종료는 재현되지 않았다. 두 실행 조건의 원시 기록은 따로 보존하고 각각 검증한다.

### Chrome과 Edge

각 브라우저에서 10회 예열과 30회 측정 후 세 단계에서 별도로 취소했다. 계산 계약 준비, 결과 복구와 설계 감사, 최종 결과 해시 단계에서 100 ms 이상 기다려 취소를 요청하고 실제 Worker 응답 및 종료, 미완료 결과 미등록, 같은 Worker에서의 새 해석 성공을 확인했다.

| 측정 항목 | Chrome 159.0.8154.112 | Edge 159.0.4402.72 | 상한과 단위 |
| --- | ---: | ---: | ---: |
| 진행 알림 최장 간격 | 646.8 | 690.5 | 1,000 ms |
| 회차별 프레임 간격 p95 중 최댓값 | 25.3 | 25.1 | 100 ms |
| 결과 표시 시간 p95 | 66.8 | 55.8 | 500 ms |
| 실제 Worker 최장 취소 응답 | 237.6 | 259.1 | 2,000 ms |
| 최장 취소 완료 | 239.5 | 261.1 | 5,000 ms |
| 관리 데이터 최고치 | 158.6 | 158.6 | 256 MiB |
| 프로세스 작업 집합 합계 최고치 | 1325.1 | 1287.9 | 1,536 MiB |
| 렌더러별 최고치의 합 | 1046.9 | 976.3 | 1,536 MiB |
| 결과 유지 시 잔류 힙 기울기 | -4227.2 | -6431.5 | 32,768 B/회 |
| 해제 후 잔류 힙 기울기 | -4812.5 | -6373.7 | 32,768 B/회 |

진행 간격과 프레임 지연은 본측정 및 취소·복구를 대상으로 한다. 표시 지연은 준비된 뷰에서 260개 부재를 읽어 시험 페이지에 표시하고 다음 두 프레임까지 측정했다. 프레임 p95는 회차별 95백분위수의 최댓값이다. 순간 최대 프레임 간격은 Chrome 580.5 ms, Edge 604.9 ms였다. 제품이 관리하는 데이터, 브라우저 작업 집합, 렌더러별 최고치와 V8 사용량은 서로 다른 관측값이다. 작업 집합 합계는 200 ms 간격으로 표본을 채취했고 공유 페이지가 중복 계상될 수 있다. Chrome에서는 조회 중 보조 프로세스 2개의 종료를 확인했다. 수집 대상 렌더러나 Worker의 누락은 없었다. 이번 시험은 관리 데이터 256 MiB, Worker 입장 추정치 512 MiB, 프로세스 합계는 1.5 GiB와 최소 여유 메모리의 60% 중 작은 값을 적용했다. 이 수치는 제품의 일반 건물 규모 상한을 나타내지 않는다.

정리 후 잔류 힙은 모든 활성 Worker와 렌더러에서 명시적으로 가비지 컬렉션을 수행한 뒤 합산했다. 결과가 살아 있는 시점과 해제 후 시점을 각각 측정했다. 처음과 마지막 다섯 회 평균의 증가는 16 MiB와 시작 평균의 10% 중 큰 값을 넘지 않아야 한다. 선형 회귀 기울기의 상한은 회당 32,768바이트다. 이전 Chrome 단기 탐색은 62,902바이트로 이를 넘었다. 기존 한도를 유지하고 장기 절차로 측정했다. JS와 WASM의 초기화 차이에 따른 반올림을 구분하기 위해 최초와 재사용 상태의 1차 결과는 변경 전 같은 실행 조건과 각각 비교했다. Direct 해시도 변경 전과 대조했다.

## 배포와 복구

- [공개 회귀](../../.github/workflows/verify.yml)는 기본 13건, Phase 19 92건, Phase 21 142건을 Windows·Ubuntu에서 실행한다. 별도 [Phase 20 경계 회귀](https://github.com/m-ill/s-structures/actions/runs/50710490484)도 두 환경에서 각각 112건을 통과했다. 중복 시험이 있어 서로 다른 시험의 합계로 계산하지 않는다.
- [Pages 배포](../../.github/workflows/pages.yml)는 같은 저장소에서 현재 main 커밋으로 성공한 검증 결과만 받는다. 운영체제별 회귀 실행용 ZIP 해시는 각각 보존하고, 같은 Git 커밋·트리와 정규화한 시험 목록을 대조한다. 사전 검증 기록은 실행 후보의 근거로 남긴다. 배포 시에는 해당 커밋의 새 결과, 시험별 원본 로그, 3개 ZIP의 내부 목록과 실제 소스가 모두 일치해야 한다. 배포 직전 main이 전진했는지도 확인한다.
- 다운로드용 `phase21-development-preview`는 GitHub Actions 배포 실행의 보관 파일이다. 소스, 로컬 실행본, 검증 자료, 파일 목록과 SHA-256을 담으며 워크플로 보존 기간은 30일이다. [개발판 정책](DEVELOPMENT_PREVIEW.md)의 미해결 제한을 함께 확인한다.
- [로컬 복구 시험](../../verification/evidence/phase21/current/rollback.json)은 같은 주소와 독립 브라우저 저장소를 사용해 기존 실행본, 새 실행본, 기존 실행본, 새 실행본 순서로 열었다. 기존 v2와 새 작은 v2는 양쪽에서 읽혔다. 이전 버전은 모르는 v3에 `CHECKPOINT_HASH_MISMATCH`를 반환했다. 그 상태에서 같은 프로젝트에 쓰지 않고 새 버전으로 돌아오니 전체 키와 값의 해시, 모델, 기록과 긴 보고서가 보존됐다. 실제 서버나 사용자 저장소의 버전을 바꾸지 않았다. 실제 복귀를 준비한다면 새 버전에서 입력과 보고서를 먼저 내보낸다.

## 재현 절차

전체 Git 이력이 있는 깨끗한 체크아웃에서 실행한다. 단계별 측정을 다시 하려면 별도 폴더에서 위 실행 후보를 체크아웃하고, 현재 배포 도구와 근거를 검증할 때는 배포 커밋을 사용한다. 후보와 배포 커밋의 파일 관계는 `tools/p21/release-evidence.mjs`가 대조한다. 새 출력 디렉터리를 사용한다. 원시 자료는 Git이 무시하는 경로에 둔다.

```sh
node tools/check-pages-preview.mjs
node tools/check-p21-release-gate.mjs
node tools/run-p19-validation.mjs tmp/p21/recheck --manifest=verification/specs/phase21/tests.json
```

Windows x64의 Node.js 24.16.0, Python 3.12, 설치된 Chrome과 Edge, Playwright 1.66.1이 측정 환경이다. Playwright는 `tmp/p21` 아래에 설치한다. 브라우저 장기 측정과 Node 측정을 동시에 실행하지 않는다. 다음 명령은 측정 후보에서 사용한다.

```sh
node --no-maglev tools/p21/medium-node.mjs tmp/p21/node-1.json
node --no-maglev tools/p21/medium-node.mjs tmp/p21/node-2.json
node --no-maglev tools/p21/medium-node.mjs tmp/p21/node-3.json
node tools/p21/medium-node.mjs tmp/p21/default-1.json
node tools/p21/medium-node.mjs tmp/p21/default-2.json
node tools/p21/medium-node.mjs tmp/p21/default-3.json
node tools/p21/medium-browser.mjs --browser chrome --long --candidate HEAD --out tmp/p21/layers/chrome-new
node tools/p21/medium-browser.mjs --browser edge --long --candidate HEAD --out tmp/p21/layers/edge-new
node tools/p21/browser-pilot.mjs --reconstruction --channel chrome,msedge --parallel --full-chunks --out tmp/p21/combo/browser-new
node tools/p21/browser-pilot-verify.mjs tmp/p21/combo/browser-new --both-channels --full-chunks
```

다음 명령은 현재 검증 도구가 포함된 배포 커밋에서 사용한다. `tmp/p21/win-linux`에는 동일한 배포 커밋의 두 `phase21-*-latest` 다운로드 폴더, `tmp/p21/preview`에는 압축을 푼 배포 산출물을 둔다. Pages 대조는 사이트가 해당 버전을 제공할 때 실행한다.

```sh
node tools/p21/verify-browser-traces.mjs tmp/p21/layers/chrome-new tmp/p21/layers/edge-new
node tools/run-p21-pilot.mjs tmp/p21/combo/browser-new/input-book.json tmp/p21/node-pilot-new
node tools/p21/rehearse-rollback.mjs 7622917a8754414f9f27f10e5f7c1f75a7847889 tmp/p21/rollback-new.json
node tools/check-p21-release-gate.mjs --ci tmp/p21/win-linux
python tools/p21/verify-publication.py tmp/p21/preview
python tools/build-pages.py tmp/p21/site
python tools/p21/verify-pages.py tmp/p21/site
```

판정 파일을 새로 만들 때는 측정 커밋에서 모든 근거를 준비한 다음 `node tools/p21/prepare-gate.mjs <동일 커밋의 CI 자료 폴더> <새 파일 경로>`로 검사한다. 이 도구는 검사가 모두 통과해야 새 파일을 만들며 기존 판정 기록을 덮어쓰지 않는다. 측정 후 도구를 추가한 경우 해당 도구를 측정 커밋의 별도 작업 폴더에 두고 검사한다.

검증 PDF는 [생성기](../../tools/p21/pilot-report.py)와 ReportLab, 저장소의 SStructuresSans 글꼴, 네 세션의 원본과 대응하는 측정 자료가 필요하다. 원본 이미지는 검수에 사용한 실제 화면이며 해시 목록만으로 복구할 수 없다. 내장 브라우저 관측은 개별 호스트의 실제 WebMCP 연결이 필요하다.
