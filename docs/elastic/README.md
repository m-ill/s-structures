# 탄성해석과 단비 계산서

[3층 RC 골조 설계 예제](RC31.md)에서는 독립된 모델로 보·기둥 배근과 접합부, 기초를 검토하고 부족한 배근을 보완한 뒤 전 조합을 다시 해석합니다. 계산서에 남은 NG와 외부 확인 항목을 표시합니다. [KDS 상세 검산과 OpenSees 대조](RC34.md)에서는 보완 후보의 적용 한계와 부재별 결과를 설명합니다.

[3층 RC 횡구속과 확대모멘트](RC35.md)에서는 100가지 하중 조건의 직접 2차 해석과 횡이동 확대법을 비교합니다. 기둥별 유효길이, 초과 위치, 접합부와 기초의 시험 배근, 미확인 사항을 확인할 수 있습니다. [통합 검토표](https://m-ill.github.io/s-structures/reports/rc35/index.html)는 기준안의 692건과 R35의 같은 부재·조합을 대조하고 배치 변경에 따른 이격 하한, 기초 반력과 접촉압을 보여 줍니다.

**일반구조설계 → 해석 케이스**에서 모델, 단위, 지점과 연결, 하중조합, 질량원, 해석법을 먼저 확인합니다. 케이스를 실행하고 **탄성 계산서**를 엽니다. 기본 화면의 **탄성해석 계산서**와 도구 찾기에서도 같은 창을 열 수 있습니다. 현재 결과가 없으면 해석 설정으로 돌아가 해당 케이스를 실행합니다.

| 해석 | 확인하는 값 | 먼저 확인할 조건 |
|---|---|---|
| 1차 정적 | 부호 있는 절점 변위, 지점 반력, 구속 전달력, 부재 양단과 지정 부재의 단면력, 링크, 판·쉘 | 단일 조합, 전역·국부축과 부호, 비활성 부재, 전체 평형 |
| Direct 2차 | 수렴한 단계의 변위, 반력과 단면력, 기하강성에 의한 평형 기여분 | [강성, 수렴과 안정성](DIRECT.md), 지원하는 부재 유형 |
| 고유진동 | 고유주기와 진동수, 방향별 유효질량, 선택한 모드의 절점 성분 | 질량원, 선행하중과 강성 기준, 정규화, 무질량 자유도 |
| 선형 좌굴 | 양의 좌굴하중계수, 선행 압축 부재, 상대 모드 형상 | 선택한 선행하중 조합 전체에 동일한 배율을 적용합니다. 임의 비교 축력의 결과는 별도로 구분합니다. |
| 응답스펙트럼 | SRSS·CQC 조합, 방향별 질량 참여율, 밑면전단력 보정, 부재·링크·지점·절점 성분 | 모드 수, 감쇠, 주기와 가속도, 배율, 가진 방향 |
| 선형 시간이력 | 모드중첩·직접적분, 선택 시점의 부호 있는 응답 또는 성분별 절댓값 최대와 발생 시각 | 입력 기록 단위, 표본 간격과 적분 간격, 감쇠 방식, 에너지와 평형 잔차 |

응답스펙트럼 조합 크기와 서로 다른 시점·위치에서 발생한 극값을 동시 부재력으로 쓰면 안 됩니다. 시간이력에서 같은 단면과 시점의 응답을 비교하려면 부재 위치와 시점 번호를 함께 지정합니다. 정적 변위 표의 길이 단위와 AI 원시값의 단위가 다를 수 있습니다. 각 표 머리글과 `units`를 확인합니다.

계산서는 해석 결과 검토용입니다. 모든 출력에 `designTransferAllowed: false`를 유지합니다. 검정 가능한 조건과 단면·배근·연결부, 모델의 실제 적합성, 적용 기준과 최종 승인을 별도로 확인해야 합니다. 과거의 지점 반력·동적 응답이 현행 검증 정보를 포함하지 않으면 현재 입력으로 다시 실행합니다.

## 강체 바닥 배정

**실무 워크벤치 → 모델 검토 → 실무 편집기**에서 주 절점 하나와 같은 높이의 종속 절점 한 개 이상을 지정합니다. **다이어프램 미리보기**의 ID, 주 절점과 종속 절점을 확인하고 **검토한 편집 적용**을 누릅니다. 입력을 바꾸면 다시 미리 봐야 합니다. 배정 후에는 해석 케이스를 다시 실행합니다.

- 편집기에서 주 절점과 종속 절점을 따로 지정해도 해석에서는 모두 같은 강체 바닥에 포함됩니다. 서로 다른 높이, 빈 목록, 같은 절점의 중복, 없는 참조 및 두 강체 바닥에 걸친 배정은 해석 전에 차단합니다.
- AI 입력에서 `masterNodeId`를 따로 지정했다면 `nodeIds`에는 종속 절점만 넣습니다. 주 절점이 없으면 `nodeIds`가 전체 목록입니다. 명시한 목록이 층이나 높이보다 우선합니다. 목록이 없을 때는 `storyId`로 층을 찾고, 층 지정도 없을 때만 `z`로 찾습니다. `null`이나 공백은 높이 0을 뜻하지 않습니다.
- 구버전 편집기로 저장한 파일에 주 절점이 이미 빠져 있다면 파일만으로 원래 배정을 확인할 수 없습니다. 절점 목록과 표고 0으로 저장된 층을 검토한 뒤 다시 해석합니다. 선택 방식이 달라진 배정의 이전 결과는 재사용하지 않습니다.

## 골조의 전단변형과 기하강성

1. **일반구조설계 → 해석 절차 → 6 고급해석**에서 **전단변형 고려**를 확인합니다. 부재에 지정한 값이 전체 설정보다 우선합니다.
2. **기하강성**에서 기존식 또는 **전단변형 일관식 · Timoshenko**를 선택한 뒤 **모델 설정 적용**을 누릅니다. 적용하면 이전 결과가 무효가 됩니다. 필요한 케이스를 다시 실행합니다.
3. 계산서의 기하강성 방식과 적용 부재 수를 확인합니다. 전단변형이 꺼져 있거나 트러스만 있는 경우, 인장을 모두 제외한 경우에는 적용 개수가 0일 수 있습니다. 일관식을 선택해도 단면의 전단변형을 강제로 켜지 않습니다.

일관식은 전단변형을 켠 등단면 보·기둥의 Direct, 선형좌굴, 중력 선행 모달 및 응답스펙트럼에 적용합니다. 두 축의 유효 전단면적이 필요합니다. 변단면, 분포 탄성기초와 임의로 대체한 전단면적은 지원하지 않습니다. 좌굴은 압축 부재의 요소 수를 늘려 하중계수와 모드가 수렴하는지 확인해야 합니다. 세부 식과 한계는 [전단변형 기하강성](SHEAR_GEOMETRIC.md), [중력 선행해석](PRESTRESS.md)을 참조하세요.

기존 모델은 따로 바꾸지 않는 한 기존식을 유지합니다. 외부 입력에서는 `analysisSettings.elasticGeometricStiffness`에 `timoshenko-consistent-v1`을 지정합니다. 기존식으로 돌아갈 때는 그 키를 제거합니다. 해석별로 서로 다른 값을 지정할 수 없습니다.

## 단비 양식과 파일

표지의 **최대 절점 이동**은 각 절점에서 세 방향 변위를 합성한 크기 중 가장 큰 값입니다. 표지에는 이동량을 mm로 표시하고 절점 이름은 같은 쪽의 **해석 조건 → 최대 이동 절점**에서 확인합니다. 예를 들어 기본 골조의 `e6`는 절점 이름입니다. 부재 내부를 포함한 해석 전체 최대변위는 이보다 클 수 있습니다. Phase 21 복원 예제에서 Direct X의 절점 최대는 N311에서 9.379591 mm이고, 부재 내부를 포함하면 BX31에서 9.505956 mm입니다.

부재 위치는 유효 I단부터의 거리(m)입니다. 표에 수치를 인쇄할 때 부동소수점 계산에서 생긴 미세한 끝자리만 정리합니다. 한 부재에서 다른 두 위치가 같은 숫자로 보일 수 있다면 원래 정밀도를 유지합니다. 같은 위치의 좌측 단면은 −, 우측 단면은 +로 구분합니다. JSON은 원본 좌표를 보존합니다.

- 단비 데스크톱 1.8.0의 구조설계 도우미에서 쓰는 `rep3` A4 계산서의 표제, 요약 카드, 번호가 있는 절 제목, 표, 도형, 주석, 바닥글과 글꼴을 사용합니다. 탄성해석 항목은 이 양식 안에 배치했습니다. 버전은 `danb-structure-1.8.0-rep3`입니다.
- **HTML 저장**은 외부 리소스 없이 여는 단일 파일을 만듭니다. 나눔고딕 세 굵기는 계산서를 열 때 불러오며 앱 초기 화면에서 받지 않습니다. 글꼴과 라이선스는 [로컬 자산](../../assets/fonts/danb/)에 있습니다. PDF는 **인쇄 · PDF**에서 A4, 배율 100%, 브라우저 머리글·바닥글 끄기를 사용합니다.
- **해석 데이터 저장 (JSON)**은 보고서에 사용한 수치와 단위, 검토 항목, 해석 출처를 보관합니다. 동적 응답이 1,200행을 넘으면 화면의 **다음 범위**로 이동합니다. 저장과 인쇄 대상은 현재 범위입니다.
- **AI 도구 요청 보기**는 현재 선택을 조회할 수 있는 호출 예시를 제공합니다. 사용자가 열거나 저장한 자료를 다른 앱에 자동으로 전송하지 않습니다.

## 브라우저와 AI

[WebMCP](../WEBMCP.md)의 4개 등록 도구를 통해 전체 기능 카탈로그를 검색합니다. `describe_sstructures_tool`로 명세를 확인하고 그 응답의 `invokeWith`가 가리키는 도구에 `{name, arguments}`를 전달합니다.

1. `get_elastic_context`에서 `sessionId`, `modelId`, `modelInputHash`와 현재 `sources`를 읽습니다. `sources`는 실행된 정적·고유치 기록입니다. 동적 케이스와 질량원은 `dynamicCases`, `massSources`에 별도로 있습니다. 세 목록은 같은 `offset`을 쓰므로 각 총 개수를 확인합니다.
2. `sourceId`는 `available`이 참이고 지정한 케이스, 조합과 해석법이 일치할 때만 선택합니다. 첫 행을 자동 선택하거나 결과가 없을 때 다른 케이스로 대체하지 않습니다.
3. `read_elastic_result`에서 `channel`을 지정합니다. 표는 `offset` 0부터, `limit` 최대 25행입니다. `page.nextOffset`이 없으면 끝입니다.
4. `get_elastic_report_page`로 같은 `sourceId`와 선택 조건의 HTML 한 쪽을 읽습니다. `page`와 고유진동·좌굴의 `mode`는 1부터 시작합니다. 기본 모드는 1입니다.
5. `compute_elastic_response`는 현재 세션·모델·입력 식별자를 모두 요구합니다. `caseId`로 저장된 동적 조건을 선택하거나 `input.kind`와 수치를 직접 지정합니다. 시간이력의 `step`은 0부터 시작합니다. WebMCP 호출은 회당 최대 25행이며 큰 출력은 `limit`을 줄여 읽습니다.

| 결과 | 사용 가능한 `channel` |
|---|---|
| 1차·Direct | `summary`, `supports`, `nodes`, `members`, `stations`과 `memberId`, `shells`, `links`, `constraints`, `unilateral` |
| 고유진동·좌굴 | `summary`, `modes`, `shapes`와 선택할 `mode` |

실행 예시는 다음과 같습니다. 실제 `sourceId`는 현재 세션에서 가져옵니다.

```
{"name":"read_elastic_result","arguments":{"sourceId":"<현재 결과 ID>","channel":"shapes","mode":2,"offset":0,"limit":10}}
{"name":"get_elastic_report_page","arguments":{"sourceId":"<현재 결과 ID>","mode":2,"page":1}}
```

세션을 바꾸거나 프로젝트를 다시 열었으면 `sourceId`를 새로 조회합니다. 입력 변경, 해석 실패·취소 또는 더 최근 실행이 있으면 이전 결과는 사용할 수 없습니다. `documentHash`는 세션에 무관한 계산 자료와 선택 범위의 비교값입니다. 서명이나 설계 승인에 사용할 수 없습니다. 같은 모델이라도 상세 부재, 모드, 시점 또는 범위를 바꾸면 계산 자료가 달라집니다.

## 로컬 CLI와 stdio MCP

Node.js 24에서 별도 패키지를 설치하지 않고 실행합니다. 로컬 실행본에는 명령과 MCP 서버가 포함돼 있습니다. 정적 웹사이트에서는 브라우저 조회 도구를 사용합니다. 입력은 UTF-8 JSON 파일 하나에 `{"model": 실제_모델_객체, "options": 조회_옵션}` 구조로 넣습니다. 저장 프로젝트 전체를 쓰는 경우 편집용 메타데이터를 제거하고 현재 모델 객체를 선택합니다. 입력 JSON은 최대 32 MiB이며, 로컬 도구에서는 절점 600개, 부재 1,200개, 판·쉘 1,500개를 넘는 요청을 거절합니다. 해석 종류에 따라 더 작은 한도가 적용됩니다.

로컬 stdio MCP 서버는 계산과 조회 11종을 요청마다 별도 프로세스에서 실행합니다. 시작 시간이 조금 더 걸립니다. 기능 목록 조회와 제안서 전송은 본래 서버에서 처리합니다. 연동 프로그램은 응답의 `isError`와 `structuredContent.ok`를 함께 확인하세요.

- 서버는 계산 결과를 한 번 받고 계산 프로세스가 정상 종료한 뒤에만 성공으로 응답합니다. 비정상 종료, 잘린 응답, 중복 응답, 15분 초과는 해당 요청의 실패로 처리합니다. 이때 받은 수치나 계산서는 사용하지 마세요.
- 계산 프로세스가 종료돼도 서버는 후속 요청을 받을 수 있습니다. 실패한 요청은 자동으로 반복하지 않습니다. `structuredContent.code`와 종료 코드 `exitCode`, 종료 신호 `signal`이 있으면 기록하고, 원인을 확인한 뒤 새 요청을 보내세요.

아래 명령은 외팔보 예제의 입력 파일과 정적 계산서를 만듭니다. 이미 있는 파일은 덮어쓰지 않습니다.

```sh
node --input-type=module -e "import {writeFileSync} from 'node:fs'; import {createCantileverTipLoad} from './src/index.js'; const {model}=createCantileverTipLoad(); writeFileSync('elastic-request.json',JSON.stringify({model,options:{comboId:model.loadCombinations[0].id,method:'off',channel:'report'}}),{flag:'wx'})"
node tools/sstructures-agent.mjs elastic-result --input elastic-request.json
node tools/sstructures-agent.mjs elastic-report --input elastic-request.json --output elastic-sheet.html
```

| 명령 | stdio 도구 | `options` 예시 |
|---|---|---|
| `elastic-result` | `sstructures_elastic_result` | `{"method":"direct","comboId":"G","channel":"supports","limit":10}` |
| `elastic-result` | `sstructures_elastic_result` | `{"method":"modal","caseId":"EL-MODAL","channel":"shapes","mode":2}` |
| `elastic-result` | `sstructures_elastic_result` | `{"method":"buckling","caseId":"EL-BUCKLING","channel":"report","mode":1,"page":1}` |
| `elastic-response` | `sstructures_elastic_response` | `{"caseId":"EL-LTHA","input":{"step":3,"stationRatio":0.5,"limit":8}}` |
| `elastic-response` | `sstructures_elastic_response` | `{"input":{"kind":"responseSpectrum","modalModeCount":3,"spectrum":{"directions":["x"],"method":"CQC","dampingRatio":0.05,"scale":9.80665,"points":[{"period":0,"sa":0.2},{"period":2,"sa":0.1}]}}}` |
| `elastic-report` | 로컬 파일 저장 전용 | `{"method":"off","comboId":"G","memberId":"C1","channel":"report"}` 또는 저장된 동적 케이스의 `{"caseId":"EL-RSA"}` |

예시의 조합·케이스·부재 ID와 지진 입력은 실제 모델에 맞게 바꿉니다. `options.modelHash`에 `sstructures_inspect_model`의 해시를 전달하면 다른 입력의 실행을 막습니다. 로컬 도구는 요청 시 입력 모델을 복사해 다시 계산합니다. 현재 브라우저 안의 결과 핸들을 사용하지 않습니다.

### 앱과 로컬 도구의 대조

1. 앱에서 `get_elastic_context`의 `modelInputHash`와 현재 모델을 같은 시점에 읽습니다. JSON의 `options.modelInputHash`에 그 값을 넣으면 CLI와 stdio MCP가 계산 전에 일치 여부를 검사합니다. 정적·모드·좌굴·동적 조회와 HTML 저장 모두 지원합니다.
2. `modelHash`는 원래 모델 객체의 식별값입니다. `modelInputHash`는 해석 실행 상태를 제외하고 부재가 참조하는 재료·단면의 실제 버전과 속성을 포함합니다. 호스트가 별도 빌드나 설계기준 팩을 입력에 묶었다면, 그 결합을 재현하지 못한 로컬 요청은 `STALE_INPUT`으로 거절됩니다. 이때 식별값을 지우고 자동 재시도하지 않습니다.
3. `elastic-report`가 돌려주는 `modelInputHash`, `documentHash`, `sourceId`와 `template`을 함께 보관합니다. 같은 입력이어도 저장된 해석 케이스와 개별 조합, 조회 범위, 경고, 실행 환경의 부동소수점 연산에 따라 계산 자료 식별값이 달라질 수 있습니다. 세션의 조회 ID를 다른 환경에서 재사용하지 않습니다.
4. 로컬 정적 조회는 지정한 조합 하나를 계산합니다. `LOAD_CASE_UNUSED`가 발생하면 해당 해석 범위와 프로젝트 전체의 하중조합을 구분해 확인합니다. 동적 입력에 질량원이 필요한 경우 `options.input.massSourceId`를 명시합니다. 복원 3층 예제의 질량원은 `MS-D`입니다.

수치 비교 시 먼저 케이스·부재·방향·단위·조합·좌표축과 결과 범위를 맞춥니다. 0에 가까운 성분에서는 작은 수치 차이로 최대값의 기록 위치나 시점이 달라질 수 있습니다. 원시값을 보존하고 같은 위치와 시점을 지정해 비교합니다. 계산 자료 식별값의 불일치를 무시하거나 설계 적합성 판정으로 바꾸지 않습니다.

- 표와 계산서 페이지 조회는 동시에 요청할 수 없습니다. 전체 HTML을 저장할 때는 `page`, `offset`, `limit`을 생략합니다. 동적 결과가 문서 처리 범위를 넘으면 대상을 좁히거나 표별로 조회합니다. 파일 일부를 전체로 표시하지 않습니다.
- `ELASTIC_SOURCE_STALE`, `STALE_MODEL`, `STALE_INPUT`이면 현재 입력을 다시 확인합니다. `ELASTIC_REANALYSIS_REQUIRED`이면 기존 자료를 자동 보정하지 않고 새 해석을 실행합니다.
- `DYNAMIC_DIRECTIONAL_MASS_MISSING`, `DYNAMIC_NO_PARTICIPATING_MODE`, `DYNAMIC_PARTICIPATION_NEGLIGIBLE`이면 질량원, 방향, 모드 수와 구속을 확인합니다. SRSS의 `DYNAMIC_SRSS_CLOSE_MODES`는 두 모드의 진동수 차이가 낮은 진동수의 10% 이하일 때 내는 비교 권고입니다. 두 모드가 같은 방향에 기여하는지 살피며 완전히 겹치는 경우는 한쪽만 참여해도 안내합니다. 조합법을 자동 변경하거나 설계 통과 여부를 결정하지 않습니다.
- 좌굴의 `NO_COMPRESSIVE_PRELOAD`는 압축력이 없어 좌굴계수를 구할 수 없다는 뜻입니다. 고정 부분과 비례 부분으로 하중을 나눠 일부에만 배율을 적용하는 방식은 지원하지 않습니다.

## 단비에서 읽을 때

공용 진입점은 [src/elastic.js](../../src/elastic.js)입니다. 웹 호스트가 `createElasticAccess`를 설치해 세션, 해석 기록과 자원 한도를 관리합니다. `context() → read()`는 표를 읽고, `document() → elasticCaseReport()`는 정적·고유치 계산서를 만듭니다. `dynamicDocument() → dynamicElasticReport()`는 현재 입력으로 동적 범위를 계산합니다. `standaloneReport()`는 글꼴을 포함한 HTML을 만듭니다. 계산서마다 `template`, `sourceId`, `documentHash`를 함께 보관합니다. 외부의 임의 HTML은 실행하지 않습니다.

연동 시 단위와 좌표계, 성분별 부호, 예비 결과 여부, 조합법과 해석 기록을 그대로 전달합니다. 질량 정규화 모드와 좌굴 상대 형상은 변위 단위로 바꾸지 않습니다. `null`은 해당 값이 없거나 계산할 수 없다는 뜻입니다. 0으로 대체하지 않습니다. 브라우저의 개인 세션 식별자나 접근 토큰은 프로젝트 파일에 저장하지 않습니다.

## 지원 경계와 검증

[지점 반력과 구속력](SUPPORT_REACTIONS.md), [판·쉘 단면력](SHELL.md), [좌굴 기준하중](BUCKLING.md), [동적 해석과 한도](DYNAMICS.md), [층응답과 단면 합력](STORY.md), [화면과 모듈](MODULES.md)에 적용 조건과 재현 절차가 있습니다. 개별 기능의 검토 범위와 프로그램 전체의 설계 적합성은 구분해야 합니다.

```sh
node tools/elastic/run-tests.mjs
node tools/elastic/audit-modules.mjs --probe-ui --strict
node verification/harnesses/check-agent-contract.mjs
```

실제 화면은 설치된 브라우저와 Playwright 모듈로 검사합니다. `tools/elastic/verify-browser.mjs`는 복원한 Phase 21 3층 모델을 사용합니다. 과거 원본 입력 파일과 바이트 일치를 뜻하지 않습니다. `verify-case-center.mjs`는 기본 여섯 케이스, `verify-workspace.mjs`는 화면 크기와 메뉴, `verify-camera.mjs`는 불러오기·화면 맞춤·저장된 시점, `verify-load-display.mjs`는 입력 하중값 필터, 도면 수치 배치, 하중 목록과 편집 대상, `verify-design-windows.mjs`는 설계 연결, `verify-nonlinear-memo.mjs`는 비선형 화면과 메모를 확인합니다. 인수는 Playwright 모듈 파일, 브라우저 실행 파일, 새 출력 폴더 순서입니다. 검사기가 브라우저를 설치하지 않습니다.
