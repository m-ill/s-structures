# S-Structures

브라우저에서 구조 모델을 만들고 하중을 가한 뒤, 골조가 얼마나 변형되고 각 부재에 어떤 힘이 걸리는지 확인하는 구조해석 프로그램입니다.

**[S-Structures 바로 실행](https://m-ill.github.io/s-structures/index.html)** · [사용 설명서](https://m-ill.github.io/s-structures/help.html) · [OpenSees 검증보고서](https://m-ill.github.io/s-structures/reports/opensees/index.html)

## 첫 해석 따라 하기

1. **모델 확인** — 앱을 처음 열면 기본 골조가 보입니다. **모델링** 탭에서 절점과 부재, 지점과 하중을 확인합니다.
2. **해석 실행** — 상단 **일반구조설계** 탭에서 **전체 탄성해석**을 누릅니다.
3. **결과 읽기** — **조합**에서 하중조합을 고른 뒤 **변형**으로 휘어진 모양을, **M**으로 휨모멘트를, **반력**으로 지점이 받는 힘을 확인합니다.
4. **계산 근거 보기** — 같은 탭의 **설계요약**을 열고 부재 검토의 **ⓘ**를 펼칩니다. 적용식과 기록된 소요량·내력·검토비를 함께 볼 수 있습니다.

<!-- YouTube 사용 영상 공개 후 이 위치에 영상 제목과 링크를 추가합니다. -->

## 두 해석 프로그램의 결과 비교하기

앱의 **일반구조설계 → OpenSees 검증**에서 항목을 선택합니다. 처음에는 **SB1 외팔보**가 읽기 쉽습니다. 한쪽을 고정한 길이 3 m 보의 자유단에 1 kN을 아래로 가했을 때, 두 프로그램 모두 끝 처짐을 약 **−0.108 mm**로 계산합니다. 결과 행의 **ⓘ**를 열면 실제 대입식과 근거를 확인할 수 있습니다. **SP1**에서는 하중 단계를 바꿔 탄성변위와 힌지 회전이 전체 변위에 각각 얼마나 기여하는지도 볼 수 있습니다.

[SB1 외팔보 보기](https://m-ill.github.io/s-structures/reports/opensees/index.html#SB1) · [SP1 단계별 변위 보기](https://m-ill.github.io/s-structures/reports/opensees/index.html#SP1) · [통합보고서 PDF 내려받기](https://m-ill.github.io/s-structures/reports/opensees/report.pdf)

## 주요 기능

| 영역 | 제공 기능 |
|---|---|
| 구조 모델링 | 3D 절점·부재, 재료·단면 라이브러리, 구속·단부 해제, 층 복사, 하중·조합 편집 |
| 탄성해석 | 3D 프레임, P–Delta, 모달, 응답스펙트럼, 고유치 좌굴, 선형 시간이력 |
| 확장 엔진 | 막·판·셸, 탄성지반, 강체격막, 탄성링크, 비선형 힌지·pushover 등. 기능별 입력·실행·검증 상태를 별도로 표시 |
| 결과 검토 | 변형도, 부재력·반력, 하중조합 포락, 모드·시간 스텝, 평형·오차, 결과별 설계 전달 가능 상태 |
| 검토·보고서 | 강재·RC 검토, 지배조합·계산 근거 추적, 보고서·PDF, JSON 모델 저장, 도면·메모 작업 |
| 에이전트 연동 | 공통 입력·해석·제공 상세 검토·보완·출력 및 작업 상태를 제어하는 WebMCP 도구 |

## 로컬 실행

Node.js 24 기준입니다. 루트 앱 실행에는 별도의 npm 패키지 설치가 필요하지 않습니다.

```sh
git clone https://github.com/m-ill/s-structures.git
cd s-structures
node server/main.mjs 5173
```

`http://127.0.0.1:5173/index.html`을 엽니다. [Release의 실행 ZIP](https://github.com/m-ill/s-structures/releases/tag/phase20-boundaries-preview-20260908)을 풀어 같은 명령으로 실행할 수도 있습니다. 모델 저장·복원은 실행 버전의 스키마와 migration 경로를 따릅니다. 이전 ZIP으로 최신 상세 입력을 지원한다고 가정하지 마세요.

## 개발·검증 자료

| 자료 | 확인할 내용 |
|---|---|
| [OpenSees 검증 입력과 재실행 방법](verification/opensees/README.md) | 해석 모델, 단위, 원출력, 보고서 재생성 |
| [구현 상태](docs/phase29/IMPLEMENTATION_STATUS.md) · [후속 계획](docs/phase30/README.md) | 개발 단계별 구현 범위와 남은 작업 |
| [RC 검토 실행 안내](docs/phase25/USAGE.md) · [변경 및 검증 기록](docs/phase25/IMPLEMENTATION_STATUS.md) | 배근·접합·독립기초 검토와 보완 후 재해석 |
| [이전 벤치마크 대조](docs/verification/STRIX21_COMPARISON.md) · [검증 기록](verification/README.md) | 2026년 8월의 기준값 비교와 단계별 회귀 시험 |
| [개발 공개판 정책](docs/releases/DEVELOPMENT_PREVIEW.md) · [배포 커밋](https://m-ill.github.io/s-structures/SOURCE-IDENTITY.json) | 현재 실행 중인 버전과 배포 기준 |


<details>
<summary>개발맵과 실행물 구성</summary>

### 개발 현황

**[인터랙티브 개발맵 열기 →](https://m-ill.github.io/s-structures/docs/user-manual/development-map.html)**

[![S-Structures 시스템 개요와 개발 현황 — 클릭하면 인터랙티브 개발맵이 열립니다](docs/images/development-map-overview.png)](https://m-ill.github.io/s-structures/docs/user-manual/development-map.html)

모델링·탄성설계·비선형해석과 AI 공통 기반을 펼쳐서 **구현 범위·남은 개발·완료 기준·근거**를 확인할 수 있습니다. 2026-09-14 정리 기준으로 현재 기능 84항목·후속 32작업·AI 공통 기반 8항목을 담았습니다. 항목 수는 완료율이 아니며, 구현 확인과 공학적 검증 완료는 구분합니다.

### 실행물과 개발 자료 분리 (2026-09-13)

대용량 계산 근거 `reports/representative-building-calculation-packages/**/calculation-package.json`은 Git LFS로 보존합니다. 개발용 clone에서 해당 근거를 읽거나 전체 검증을 실행하려면 Git LFS 설치 후 `git lfs pull`을 실행하십시오. 웹 배포물과 로컬 실행물에는 이 과거 보고서 데이터가 포함되지 않습니다.

독립 실행물은 `python tools/export-runtime.py <새 출력 폴더>`로 만듭니다. Node.js가 필요하며 사용자 데이터는 별도입니다. 과거 Phase 문서는 [보관 영역](docs/archive/README.md), 현재 개발 상태는 [Phase29 완료 기록](docs/phase29/IMPLEMENTATION_STATUS.md)를 확인하십시오. 테스트·verification은 개발 근거로 유지하고 실행물에서는 제외합니다. [폴더 구조와 운영 규칙](docs/WORKSPACE_LAYOUT.md)을 참고하십시오.

</details>

<details>
<summary>에이전트 연동과 개발 검증 명령</summary>

### WebMCP로 모델 조회 및 해석

브라우저 등록은 고정 4개 도구(검색·명세·읽기·실행)로 구성하며 전체 기능을 필요할 때 조회합니다. 기능이 늘어도 등록 목록 크기가 함께 늘지 않습니다. [연결 방식과 화면 개선](docs/ux/WEBMCP_WORKBENCH_20260915.md).

지원 브라우저의 최상위 모델러가 `document.modelContext.registerTool`로 도구를 등록합니다. 에이전트가 현재 모델의 단위·케이스를 읽고 기존 제품 API로 해석을 실행한 뒤, 결과를 사용자 화면과 함께 확인합니다. [OpenAI Site tools 문서](https://learn.chatgpt.com/docs/webmcp)

| 도구 | 역할 |
|---|---|
| `get_project_context` | 모델 해시·단위·케이스·계산 대상 지원 상태 조회 |
| `inspect_model` | 해석을 실행하지 않고 모델 점검 |
| `select_entities` | 기존 절점 또는 부재를 화면에서 강조 |
| `validate_analysis` | 기존 케이스의 입력과 실행 경로 검증 |
| `plan_analysis` | 해석 계획·차단 조건 확인 |
| `start_analysis` | 해석 시작, 작업 ID 반환 |
| `get_analysis_status` | 진행 상태·오류·출처·모델 변경 여부 조회 |
| `get_result_slice` | 완료된 결과의 필요한 부분 조회 |
| `cancel_analysis` | 현재 세션에서 시작한 작업의 취소 요청 |

**사용 순서**

1. 지원 브라우저에서 [모델러](https://m-ill.github.io/s-structures/index.html)를 직접 엽니다.
2. UI의 **해석 케이스 → 추가**로 케이스를 만듭니다.
3. 에이전트가 `get_project_context`로 `caseId`·`modelHash`를 읽고 검증·계획합니다.
4. `start_analysis`에 고유 `requestId`를 전달하고, 반환된 `jobId`로 상태·결과를 조회합니다.

예시 요청: “현재 모델의 단위와 해석 케이스를 확인하고, 정적 케이스를 검증한 뒤 CPU로 해석해 결과와 경고를 설명해 줘.”

위 표는 기존 기본 도구 9개입니다. 도구 목록과 인수는 현재 런타임에 등록된 schema를 기준으로 확인합니다. RC 제공 상세·후보·출력 경로는 [Phase25 실행 안내](docs/phase25/USAGE.md)를 따릅니다. 입력 복제본과 해시로 실행을 묶고, 같은 요청 ID의 재시도는 기존 작업을 반환합니다. 모델이 바뀌면 결과에 `stale`을 표시합니다. typed 입력 변경은 검토·적용 계약을 따르며 임의 코드 실행은 노출하지 않습니다.

탄성설계 추가 도구와 app 호스트 사용법은 [M4 계약](docs/archive/phase19/M4_CONTRACT.md), 비선형 도구는 [M5~M10 계약](docs/archive/phase19/M5_M10_CANDIDATE.md)에 있습니다. 일반 브라우저 UI와 WebMCP 지원 여부는 별개입니다. API가 없는 브라우저에서는 일반 UI를 사용하며 iframe 안에서는 도구를 등록하지 않습니다. 브라우저·제품별 지원 조건과 호출 계약은 [WebMCP 안내](docs/WEBMCP.md)를 참고하세요.

### Phase25 선택 검증

```sh
node tools/run-phase25-tests.mjs --list
node tools/run-phase25-tests.mjs p25-m6-mixed-hook-webmcp
```

목록 조회는 해석을 실행하지 않습니다. 두 번째 명령은 작은 합성 접합의 WebMCP 보완·재해석 경로만 검사하며 실행별 로그와 소스 해시를 `verification/evidence/phase25/focused-*`에 저장합니다. 전체 수치 자격을 증명하는 명령은 아닙니다.

### 이전 공개 기준선 검증

```sh
node tools/run-public-validation.mjs validation-local-001
npm run test:p18
```

첫 명령은 존재하지 않는 출력 폴더에 시각·코드 식별자·런타임·종료코드·로그 SHA-256을 기록하며 같은 폴더를 덮어쓰지 않습니다. 추적 파일 변경이 없는 별도 checkout에서 실행하세요. 과거 증거 재생성 명령은 고정 경로에 파일을 쓸 수 있으므로 [공개·검증 안내](docs/PUBLICATION.md)를 먼저 확인하세요.

### 2026-09-15 보고서·에이전트 시작 안내

일반구조설계 검토 PDF는 내장 글꼴과 고정 A4 벡터 출력으로 통일했습니다. UI·WebMCP가 같은 생성기를 사용하며 템플릿·폰트·입력·결과 해시를 남깁니다. 에이전트는 `get_agent_start_context`에서 현재 모델·작업 절차·도구 선택·공통 보고서 규칙을 조회할 수 있습니다. 브라우저 등록은 4개, 기능 카탈로그는 94개입니다. [변경·검증 범위](docs/ux/REPORT_AGENT_PORTABILITY_20260915.md).

</details>

<details>
<summary>이전 공개판 검증 이력</summary>

## 검증 기록

| 검증 | 확인된 결과 | 확인 범위 |
|---|---|---|
| 초기 공개 GitHub Actions | Windows·Ubuntu 각각 **13/13** | WebMCP·명령 브리지·공개 API 계약·P17 프레임워크·P18/P18A 회귀 |
| P18 엔진 시험 | **10개 사례 · 86개 프로브**, 실패 0 | 잔여 엔진 경로의 내부 수치 시험. 공식 21개 전체 동일문제 비교와 별도 |
| P18A 추가 비교 | **SP1·P3S2·XV1 통과** | XV1은 공식 21개에 포함하지 않는 별도 교차비교 |
| 실제 WebMCP 브라우저 | 정적 샘플 실행·결과 조회·중복 요청 재사용 확인 | 8절점·8부재·3개 하중조합, 화면 최대 변위 4.733mm |
| 보완 회귀 | 수정 후 Phase 8·15 통과 | 커밋·범위·이전 실패와 수정 기록을 증거 패키지에 구분 |

2026-09-06 공개 병합 커밋은 [`fab4783`](https://github.com/m-ill/s-structures/commit/fab4783de045532beb35d46a648f1742e337c9c0)입니다. [해당 CI 실행](https://github.com/m-ill/s-structures/actions/runs/34008817393)과 [Release 증거](https://github.com/m-ill/s-structures/releases/tag/phase19-nonlinear-preview-20260907-r2)에서 확인할 수 있습니다. 테스트 실행 단위 수를 공인 벤치마크 합격 수로 계산하지 않으며, 최종 개발 커밋에서 `npm test` 전체 단일 실행 PASS를 주장하지 않습니다.

</details>

## 사용 범위와 라이선스

개발 프리뷰의 사용 범위입니다. 수치 시험 통과와 특정 구조물의 설계 적합성은 별도 판단이며 모델 가정·단위·경계조건·수렴·검토 기준과 결과의 차단 상태를 확인해야 합니다. 독립 검증과 실무 승인 절차를 대체하지 않습니다.

**© 2026 단국대학교 허석재 박사 · All rights reserved.**  
문의: mill@dankook.ac.kr · [LICENSE.txt](LICENSE.txt)

기존 독점적 라이선스를 유지합니다. 저장소 공개가 사용·복제·수정·재배포 권한을 부여하는 것은 아닙니다.
