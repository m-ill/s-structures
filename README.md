# S-Structures

[**🚀 웹앱 바로 실행**](https://m-ill.github.io/s-structures/index.html) · [**📘 사용 설명서**](https://m-ill.github.io/s-structures/help.html) · [**📊 OpenSees 검증보고서**](https://m-ill.github.io/s-structures/reports/opensees/index.html) · [**🗺️ 인터랙티브 개발맵**](https://m-ill.github.io/s-structures/docs/user-manual/development-map.html) · [**3D 선택과 해석 결과 연동**](docs/user-manual/VIEWER_INTEGRATION.md)

S-Structures는 브라우저에서 3D 골조와 전단벽·슬래브를 모델링하고 해석 결과를 검토하는 **개발 공개판**입니다. 탄성해석 6종의 입력 조건과 결과를 단비 구조계산도우미 양식으로 출력할 수 있습니다.

- [PC 주차장 설계 검토](docs/elastic/GARAGE_WORKFLOW.md)는 **일반구조설계 → 프로젝트 설계 → PC 주차장**에서 시작합니다. 층별 거치와 합성, PC 부재·중공판·PHC 말뚝기초를 검토하고 구조도부터 단비 계산서 한 권으로 저장합니다. [검증 범위와 한계](docs/checks/GARAGE_WORKFLOW.md)를 확인하세요.
- [골조 한 건의 프로젝트 설계](docs/elastic/PROJECT_WORKFLOW.md)는 **일반구조설계 → 프로젝트 설계**에서 시작합니다. 하중 산정부터 원안 해석, 기존 배근·연결 상세의 보완과 재해석까지 한 개정으로 대조합니다. 도면이 맨 앞에 오는 단비 계산서와 재현용 사본을 저장할 수 있습니다. 미확인 항목과 발행 보류를 표시합니다.
- [단면·배근 자동 검토](docs/elastic/PROJECT_DESIGN.md)는 **일반구조설계 → 단면·배근**에서 시작합니다. 현재 골조를 다시 해석해 변경안과 원본을 비교하고 단비 계산서를 저장합니다. [실제자료 대조 결과와 한계](docs/checks/PROJECT_DESIGN.md)를 확인하세요.
- [40 MPa 기둥 재배근 C40](https://m-ill.github.io/s-structures/docs/checks/rc40.html)에서 홀수·짝수 단의 배치와 부재별 18조합을 비교하세요. 정밀 지그를 가정한 주축 전단·비틀림 초과는 4,800행에서 0행으로 줄었습니다. 양축 비례 확대 시험에서 734행이 초과하고 1.4배 초과 686쌍이 남아 설계는 보류했습니다. [근거와 시공 조건](docs/elastic/RC40.md) · [단비 계산서 부록 11–18쪽](https://m-ill.github.io/s-structures/reports/rc39/rc39-field.pdf#page=11)
- [3층 RC 시공오차 검토 C39](https://m-ill.github.io/s-structures/src/ui/rc39/index.html)에서 접합부 18곳의 조립 조건과 정착, 전단·비틀림, 전면기초 하부근을 확인하세요. 직접 2차해석의 기본 18조합에서 1.4배 초과는 690건에서 686건으로 줄었습니다. [판정 근거와 보류 항목](docs/elastic/RC39.md) · [18곳의 배근 3D 비교](https://m-ill.github.io/s-structures/docs/checks/rc39-joints.html) · [단비 계산서 18쪽 열기](https://m-ill.github.io/s-structures/reports/rc39/rc39-danb.pdf)
- [3층 RC 접합부 검토 C38](https://m-ill.github.io/s-structures/src/ui/rc38/index.html)에서 재배근한 18곳과 직접 2차해석의 692건을 추적할 수 있습니다. 골재 20 mm 가정의 공칭 간격 미달은 0곳이고, 기본 18조합의 1.4배 초과는 690건 남았습니다. 시공 여유와 기준 해석 등 [설계 보류 사유](docs/elastic/RC38.md)를 [단비 계산서 13쪽](https://m-ill.github.io/s-structures/verification/evidence/rc38/rc38-danb.pdf)에서 확인하세요. [부록 포함 18쪽 열람·인쇄](https://m-ill.github.io/s-structures/docs/checks/rc38-complete.html)에는 추가 배근안 5개와 접합부 전단력의 한계, 미채택한 688건 안을 실었습니다.
- [3층 RC 검산실 J37](https://m-ill.github.io/s-structures/src/ui/rc37/index.html)에서 KDS 1.4배 적용 범위와 접합부 18곳의 배근을 확인할 수 있습니다. 100조건에서 지지면 초과는 4건에서 0건으로 줄었고, 기본 18조합의 전 길이 초과 692건은 남았습니다. [단비 계산서 11쪽](https://m-ill.github.io/s-structures/verification/evidence/rc37/rc37-danb.pdf)과 [검산 및 설계 보류 사유](docs/elastic/RC37.md)를 함께 확인하세요.
- [3층 RC 골조 검산 R36](https://m-ill.github.io/s-structures/src/ui/rc36/index.html)에서 횡구속·장주효과, 연결철근 정착과 기둥 전단, 기존 692건의 초과 위치를 비교하고 상세 CSV를 받을 수 있습니다. [외부 해석 대조와 설계 보류 사유](docs/elastic/RC36.md)와 [단비 계산서 8쪽](https://m-ill.github.io/s-structures/verification/evidence/rc36/rc36-danb.pdf)을 확인하세요.
- [배근 보완 검산 FIT36](docs/elastic/RC36-fit.md)에서 2층 기둥 후프 보강과 1층 철근 간섭, ALT4 기각 사유를 확인할 수 있습니다. [단비 별책 4쪽](verification/evidence/rc36/fit-danb.pdf)과 [692건 비교표](verification/evidence/rc36/trace-692.csv)를 제공합니다. 원안과 두 비교안 모두 설계 이관은 보류합니다.
- [3층 RC 횡구속 검토 실행](https://m-ill.github.io/s-structures/src/ui/rc35/index.html)에서 모델 4종을 각각 100개 하중 조건으로 비교할 수 있습니다. [단부·접합부·기초 검토표](https://m-ill.github.io/s-structures/reports/rc35/index.html)에서 재해석 없이 부재와 조합을 검색하고 결과를 CSV로 받을 수 있습니다. [검산 범위](docs/elastic/RC35.md)와 [R35 단비 계산서 11쪽](https://m-ill.github.io/s-structures/verification/evidence/rc35/r35-danb.pdf)을 함께 확인하세요.
- [3층 RC 탄성설계 예제](docs/elastic/RC31.md)에서 배근·접합부·기초 상세, NG 보완, 재해석과 계산서 출력을 확인하세요.
- [탄성해석과 단비 계산서 사용법](docs/elastic/README.md)에서 하중조합, 결과표, 단위와 AI 조회 예시를 확인하세요.
- [Phase 21 검증 기록](docs/releases/PHASE21_VALIDATION.md)에서 복원한 3층 모델, 브라우저별 시험, Node.js 24 회귀 검사 범위를 확인하세요. 과거 입력 원본과의 일치 여부는 확인되지 않았습니다.

**해석 완료와 설계 적합성은 별개입니다.** 엔지니어가 입력과 가정, 결과의 근거와 미검토 항목을 확인한 뒤 설계에 반영할지 결정합니다.

---

## ✨ 왜 S-Structures인가요?

1. **브라우저와 로컬에서 실행하는 구조해석**
   - 공개 웹앱은 별도 설치 없이 엽니다. 로컬 서버와 CLI에는 Node.js 24가 필요합니다.
   - 자체 Rust 크레이트([자세히 보기](native/phase8-solver/README.md))를 약 290 KB의 WebAssembly 파일로 컴파일해 희소 선형대수(`p10` AMD+LDLᵀ), 3D 유한회전 비선형 요소(`p11`), 24×24 셸 배치 연산(`p12`)에 사용합니다. 실행 환경에 따라 JavaScript 경로도 사용합니다.
2. **벽체 2D 유한요소 · 개구부 자동 메시 · 비선형 MVLEM 전단벽까지 일관 지원**
   - QM6 막과 MITC4 판을 결합한 24×24 셸 요소를 사용합니다. 아래 Node.js 시험에서는 배치 계산의 결과가 JavaScript와 일치했습니다.
   - 문·창문 개구부가 있는 전단벽을 자동 호환 메시로 분할하고, `Pier`/`Spandrel` 단면력(`P-V-M`)을 응력 적분과 자유물체 평형 2가지 경로로 교차검증해 RC 벽체 검토까지 연결합니다.
   - 2절점 12DOF **비선형 MVLEM 전단벽 요소**(다중 수직 콘크리트·철근 섬유 + 비선형 전단 스프링)로 RC 전단벽의 균열 → 항복 → Pushover 포락선과 반복 지진 NLTH 소산 에너지까지 해석합니다.
3. **AI 도구로 해석하고 대안 비교하기**
   - [WebMCP](docs/WEBMCP.md)는 브라우저에 도구 4개를 등록해 기능 100개를 조회합니다. 로컬에서는 CLI와 표준 Stdio MCP 서버의 도구 13개를 사용할 수 있습니다.
   - AI는 단면 대안별 물량·변위·검토비(D/C)를 비교하고, 반복 한도 안에서 단면을 바꿔 수렴 여부와 중단 사유를 보고합니다. **로컬 서버**에서는 계산 근거와 해시를 담은 Engineering Receipt와 변경 제안을 브라우저로 보내 검토할 수 있습니다. GitHub Pages에서는 서버 전용 기능인 제안 전송·승인(SSE)을 제공하지 않습니다.
4. **계산 근거와 결과 확인**
   - 특이 행렬, 부적합한 요소 형상, 개구부 겹침과 비수렴을 검사합니다. 변경 전 모델의 결과를 재사용하거나 변경된 Receipt를 적용하려 할 때 입력과 기록을 대조합니다.
   - 계산 근거가 있는 부재 검토는 **ⓘ**로 적용식·지배 하중조합·소요량·내력·검토비를 확인합니다. 탄성 계산서는 HTML로 저장하거나 A4 PDF로 인쇄할 수 있습니다.

---

## 🚀 이전 버전 대비 주요 업데이트

### 1. Rust/WebAssembly 수치 엔진

아래는 희소 솔버, 2차 자동미분(Jet), 셸 강성 계산을 비교한 기존 시험 기록입니다. 실행 시간은 모델, 장비와 사용하는 커널에 따라 달라집니다.

| 영역 | 비교 기준 (JS / 구 WASM) | 비교한 구현 (Rust/WASM) | 시험 결과 |
|---|---:|---:|---|
| **1,200 DOF SPD 순열 + 희소 분해** | `1,184 ms` (JS) | **`6.0 ms`** (Rust `p10` AMD + `LDLᵀ`) | **약 198배 향상** (잔차 `4.8×10⁻¹⁴`) |
| **동일 패턴 수치 재분해 (`refactor`)** | `1,184 ms` (전체 재분해) | **`4.2 ms`** (영속 핸들 재사용) | **약 280배 향상** |
| **다중 하중(32 RHS) 일반 희소 LU** | `72.23 ms` (채널별 재분해) | **`3.63 ms`** (1회 분해 블록 소거) | **19.9배 향상** |
| **셸 24×24 강성 배치 (1,000 요소)** | `148.5 ms` (JS QM6/MITC4) | **`10.2 ms`** (Rust `p12` 배치 커널) | **14.5배 향상** (84/84 비트 일치) |
| **3D Corotational 비선형 전역 해석** | `49.0 s` (JS Jet 객체 할당) | **`6.14 s`** (Rust `p11` 스택 2차 AD) | **8.0배 향상** |
| **비선형 Pushover / NLTH 제품 경로** | `13 s` / `2 s` | **`6.65 s`** / **`0.64 s`** | **2.0배 / 3.1배 향상** |
| **대형 판(5:1, 16×80, 4,131 DOF)** | 메모리 한도 초과 | **`1.79 s`** (잔차 `4.8×10⁻¹²`) | **안정 해석 통과** |
| **대형 모달 해석 (`analyzeDynamics`)** | `ndof × ndof` dense K 할당 | **직접 CSC 희소 조립 (dense 0건)** | **메모리 병목 제거** (`f64` 일치) |

### 2. 벽체 2D 자동 메시 · Pier `P-V-M` 적분 · 비선형 MVLEM 전단벽 신설
- **개구부 포함 벽체 자동 호환 메시** ([`wallOpeningMesh.js`](src/solver/shell/wallOpeningMesh.js)): 문·창문 개구부와 층 경계에 맞춰 공유 절점 사각 메시를 자동 생성하고 `Pier`·`Spandrel` 영역을 자동 라벨링.
- **Pier/Spandrel 단면력 이중 검증 적분** ([`wallSectionCut.js`](src/solver/shell/wallSectionCut.js)): 2D 셸 해석 결과로부터 응력 적분과 자유물체 절점력 평형(`~10⁻¹⁴`) 두 경로로 `P, V, M`을 산출하고 RC 벽체 어댑터([`wallPierAdapter.js`](src/design/rc/wallPierAdapter.js))로 연결.
- **비선형 MVLEM 전단벽 요소** ([`mvlemWall3d.js`](src/nonlinear/elements/mvlemWall3d.js)): 다중 수직 콘크리트·철근 섬유 + 비선형 전단 스프링(FD 접선 오차 `2.76×10⁻¹⁰`, 롤백 비트 일치)을 기존 Pushover·NLTH 파이프라인에 통합.

### 3. Native-AI Agent 플랫폼 신설 (WebMCP → Headless + Live Sync)
- **Headless CLI** ([`tools/sstructures-agent.mjs`](tools/sstructures-agent.mjs)) & **Zero-Dependency Stdio MCP 서버** ([`tools/sstructures-mcp.mjs`](tools/sstructures-mcp.mjs), 13개 도구).
- **다중 대안 분기 비교** ([`branchSession.js`](src/agentHarness/branchSession.js)), **엔진 내장 자동 설계 수렴 루프** ([`goalLoop.js`](src/agentHarness/goalLoop.js)), **Engineering Receipt** ([`receipt.js`](src/agentHarness/receipt.js)), **라이브 브라우저 SSE 승인 브리지** ([`agentSession.mjs`](server/routes/agentSession.mjs)).

---

## 🧭 처음 오신 분을 위한 3가지 시작 방법

### 방법 1. 브라우저에서 해석하고 단비 계산서 출력하기

1. [웹앱](https://m-ill.github.io/s-structures/index.html)을 엽니다. 처음 방문하면 기본 골조 예제가 열립니다. 자동저장한 모델을 복원했다면 현재 프로젝트를 확인하세요. 시작 중 파일을 불러오지 못하면 **다시 시도**를 누릅니다.
2. **일반구조설계 → ⚙ 해석 케이스 설정 열기**를 선택합니다. `Ctrl+K`로 **해석 케이스**를 찾아도 됩니다. 목록이 비어 있으면 해석 종류를 고르고 **케이스 추가**를 누릅니다.
3. 단위, 지점과 연결, 하중조합, 해석법을 확인하고 해당 케이스의 **실행**을 누릅니다. **전체 탄성해석**은 1차 정적·Direct 2차·고유진동·선형 좌굴·응답스펙트럼·선형 시간이력을 연속 실행합니다.
4. **해석 케이스** 창을 아래로 스크롤해 **상세 결과 보기**에서 결과와 경고를 확인합니다. 정적해석은 하중조합과 1차·2차 구분을 확인하고 변형도, 휨모멘트도(**M**), 지점 반력을 살펴봅니다.
5. **해석 케이스**로 돌아와 **탄성 계산서**를 엽니다. 정적해석은 **해석 기록과 하중조합**에서 조합 하나를 선택해야 저장할 수 있습니다. 기본 예제의 1차 정적해석에서는 `KDS22-ST-01 · 1차 · EL-STATIC`을 선택해 보세요.
6. 미리보기를 확인한 뒤 **인쇄 · PDF** 또는 **HTML 저장**을 선택합니다. 별도 설계 검토는 **설계요약**에서 확인합니다.

### 방법 2. 내 PC에서 로컬 서버 실행하기

Node.js 24가 있으면 npm 패키지를 추가로 설치할 필요가 없습니다. 다음 두 방법 중 하나를 선택합니다.

**실행본 ZIP**을 쓰려면 [배포 묶음](docs/PUBLICATION.md) 중 `phase21-development-preview`(최대 8 MiB)를 받습니다. 압축을 풀고 안쪽의 `s-structures-runtime.zip`도 새 폴더에 풉니다. 그 폴더의 터미널에서 `node server/main.mjs 5173`을 실행합니다. CLI와 MCP가 들어 있어 소스 ZIP은 따로 받을 필요가 없습니다.

**Git으로 부분 복제**하려면 아래 명령을 실행합니다. 과거 대형 계산서 원본 10개는 기본 다운로드에서 제외됩니다.

```sh
git clone --depth 1 --filter=blob:none --sparse https://github.com/m-ill/s-structures.git
cd s-structures
git sparse-checkout set src server assets docs/user-manual docs/elastic
node server/main.mjs 5173
```

서버 창을 열어 둔 채 [로컬 앱](http://127.0.0.1:5173/index.html)을 엽니다. 추가 명령은 같은 폴더에서 새 터미널로 실행합니다. 서버를 종료하려면 서버 창에서 `Ctrl+C`를 누릅니다. Windows의 `S-Structures_외부접속_실행.bat`는 외부 공개용이므로 로컬 실행에는 사용하지 않습니다.

### 방법 3. 로컬 AI 에이전트(Claude Code · Codex · Antigravity)에 MCP로 연결하기
방법 2에서 Git으로 부분 복제했다면 `git sparse-checkout add tools`를 실행합니다. 실행본 ZIP에서는 이 단계를 건너뜁니다.

MCP 설정 파일에 아래 서버를 추가하면 AI 에이전트가 S-Structures의 Rust/WASM 엔진을 직접 도구로 사용할 수 있습니다.

```json
{
  "mcpServers": {
    "s-structures": {
      "command": "node",
      "args": ["/절대경로/s-structures/tools/sstructures-mcp.mjs"]
    }
  }
}
```

터미널에서 기능 조회와 예제 해석을 실행할 수 있습니다.
```sh
node tools/sstructures-agent.mjs capabilities
node tools/sstructures-agent.mjs solve --sample
node tools/sstructures-agent.mjs modal --sample
```

---

## 🧱 벽체 2D 자동 메시 · Pier 검토 · 비선형 MVLEM 사용법

### 1. 개구부 있는 전단벽 자동 메시 생성 및 Pier `P-V-M` · RC 검토 (CLI / MCP)
문·창문이 있는 벽체 사양을 `wall-request.json`으로 저장합니다.

```json
{
  "panelSpec": {
    "id": "W1",
    "width": 7.0,
    "height": 3.0,
    "thickness": 0.2,
    "maxElementSize": 0.5,
    "plane": "XZ",
    "storyLevels": [1.5],
    "loads": { "axial": 200, "lateral": 10 },
    "openings": [
      { "id": "D1", "kind": "door", "x0": 1.0, "x1": 2.0, "z0": 0.0, "z1": 2.0 },
      { "id": "W1", "kind": "window", "x0": 3.0, "x1": 4.0, "z0": 0.5, "z1": 2.0 }
    ]
  },
  "cuts": [{ "zCut": 0.0 }, { "zCut": 1.5 }]
}
```

아래 명령으로 자동 메시 분할 결과와 벽체 해석·단면력 적분·평형 검증·RC 검토 결과를 각각 JSON으로 확인합니다. 위 예제에서는 메시 수렴 검토가 필요해 3건 모두 `NOT_CHECKED`이며 `designTransferAllowed`는 `false`입니다.

```sh
# 1) 개구부 포함 호환 메시 + Pier/Spandrel 라벨링만 생성
node tools/sstructures-agent.mjs mesh-wall --input wall-request.json

# 2) 자동 메시 + 3D 탄성해석 + Pier P-V-M 적분 + RC 벽체 검토까지 일괄 실행
node tools/sstructures-agent.mjs review-wall --input wall-request.json
```

> **AI 에이전트(MCP)에 요청하는 예시**
> *“위 입력 파일의 개구부, 하중, 단위를 확인한 뒤 `sstructures_review_wall_piers`로 Pier별 P-V-M과 RC 검토 결과, 미검토 항목을 정리해 줘.”*

### 2. 비선형 전단벽(MVLEM) Pushover · NLTH 해석 사용하기
벽체 부재 descriptor에 `origin: { type: 'wall' }`와 `nonlinear: { formulation: 'mvlem', ... }`을 지정하면 기존 Pushover(`runProductionPushover`) 및 비선형 시간이력(`runProductionNlth`) 파이프라인이 자동으로 MVLEM 2절점 12DOF 요소를 사용합니다.

```js
import { runProductionPushover } from './src/nonlinear/pushover/productionPushover.js';
import { runProductionNlth } from './src/nonlinear/dynamics/productionNlth.js';
```

- 수직 섬유(경계요소 철근 + 웨브 철근 + 콘크리트)와 수평 비선형 전단 스프링, 회전중심 높이 계수 `c`(기본 `0.4`)를 설정합니다.
- [해석 예제](tests/p13-m1-mvlem-wall-nonlinear.mjs)에서는 탄성 이론해, 유한차분 접선, 롤백, 푸시오버와 시간이력을 검사합니다. 아래 시험 파일은 소스 저장소에 있습니다. 방법 2의 부분 복제본에서는 `git sparse-checkout add tools tests`를 먼저 실행합니다.

```sh
node tests/p13-m1-mvlem-wall-nonlinear.mjs
```

### 3. 셸 24×24 Rust/WASM 배치 가속 확인하기
Node.js는 셸 WASM을 자동으로 불러옵니다. 아래 시험은 WASM을 활성화한 상태로 실행합니다. 별도 비교 실행에서는 `S_STRUCTURES_SHELL_WASM=0`으로 JavaScript 경로를 선택할 수 있습니다. 브라우저에서는 이 커널의 자동 초기화를 전제로 하지 않습니다.

```sh
# 셸 24×24 JS↔Rust 비트 일치 패리티 및 1,000요소 속도 실측
node tests/p12-m1-shell-wasm-parity.mjs

# 개구부 벽체 자동 메시 · Pier P-V-M 평형 · MCP E2E 검증
node tests/p12-m2-wall-opening-pier.mjs
```

<details>
<summary>제공되는 Native-AI MCP 도구 13종 전체 목록 보기</summary>

| MCP 도구 | 역할 |
|---|---|
| `sstructures_capabilities` | 엔진 버전, WASM SHA-256, `p10`/`p12` 가용 상태 조회 |
| `sstructures_inspect_model` | 모델 해시(`modelHash`) 산출 및 구조 유효성 사전 점검 |
| `sstructures_run_elastic` | 3D 탄성 정적해석(Rust `p10` `LDLᵀ` + `p12` 셸) 및 잔차·반력 요약 |
| `sstructures_elastic_result` | 1차·Direct 단일 조합 또는 저장된 고유진동·좌굴 케이스의 결과 표와 단비 계산서 한 쪽 조회 |
| `sstructures_elastic_response` | 방향별 응답스펙트럼 또는 선형 시간이력의 선택 응답과 검산 결과 조회 |
| `sstructures_run_modal` | 희소 모달 해석(고유주기·진동수·질량참여율·잔차) |
| `sstructures_run_design` | 강재/RC 부재 검토(지배조합·최대 D/C 비·OK/NG) |
| `sstructures_compare_branches` | 다중 단면/모델 대안 분기 평가 · 중량/변위/D/C 비교표 및 추천안 |
| `sstructures_run_goal_loop` | 목표 D/C 비에 맞춰 단면을 반복 검토하고 수렴 여부와 중단 사유 반환 |
| `sstructures_verify_receipt` | Engineering Receipt 위변조(`tampered`) 및 `stale` 검증 |
| `sstructures_publish_proposal` | 로컬 서버를 통해 브라우저에 제안과 Receipt 전송(SSE) |
| `sstructures_mesh_wall_panels` | 개구부 포함 벽체 패널 → 호환 사각 메시 및 `Pier`/`Spandrel` 자동 생성 |
| `sstructures_review_wall_piers` | 벽체 자동 메시 → 3D 셸 해석 → Pier `P-V-M` 평형 적분 → RC 벽체 검토 |

</details>

---

## 🧪 검증은 어떻게 했나요?

### 1. OpenSees 3.8.0과 대조한 이전 버전 기록

**일반구조설계 → OpenSees 검증**에서 공개 보고서를 엽니다. 이 기록의 S-Structures 버전은 `af1eadc`입니다. 51건 중 17건은 통과했고 3건은 일부만 대조했습니다. 28건은 원문값만 있으며 2건은 미검증, 1건은 대상 외입니다.

- **SB1 외팔보**는 길이 3 m인 외팔보의 자유단에 집중하중 1 kN을 적용해 끝 처짐을 비교합니다.
- **SP1 비선형 푸시오버**는 하중 단계별로 탄성 변위와 소성힌지 회전이 전체 변위에 기여하는 비중을 비교합니다.
- [**SB1 외팔보 보기**](https://m-ill.github.io/s-structures/reports/opensees/index.html#SB1) · [**SP1 단계별 변위 보기**](https://m-ill.github.io/s-structures/reports/opensees/index.html#SP1) · [**OpenSees 통합보고서 PDF**](https://m-ill.github.io/s-structures/reports/opensees/report.pdf) · [재실행 안내](verification/opensees/README.md)

### 2. 현재 개발판의 배포 검사와 회귀 시험

`main`의 같은 커밋에서 Ubuntu·Windows 공개 검증이 성공하고 프리뷰 검사와 Phase 21 결과 대조를 마치면 [GitHub Pages에 배포](https://github.com/m-ill/s-structures/actions/workflows/pages.yml)합니다. 아래 표에는 배포와 별도로 실행하는 검증도 포함합니다.

| 검증 게이트 | 확인 범위 |
|---|---|
| **공개 검증 CI** ([실행 목록](tools/run-public-validation.mjs)) | WebMCP 보안·통합, 공개 API, 스키마, 엔진 회귀 및 `tests/elastic-*.mjs` 전부 |
| **배포 프리뷰** ([실행 목록](tools/check-pages-preview.mjs)) | PDF 출력, Pages 자산, 화면·해석·에이전트 동작, Phase 21 증거 대조 |
| **아키텍처·모듈 경계** (`check-phase15`, `p20-m4`) | 순환 의존성, UI와 수치 코어의 경계, 공개 API 사용과 호환 정책 |
| **Rust/WASM 솔버 & 셸 커널** (`p8-m2`, `p9-m2`, `p12-m1`) | Zero-import WASM, `f64` 결정론, 셸 24×24 비트 일치, 메모리 `balanced: true` |
| **벽체 자동 메시 & 비선형 MVLEM** (`p12-m2`, `p13-m1`) | 자유물체 평형 `~10⁻¹⁴`, FD 접선 `2.76×10⁻¹⁰`, 롤백 비트 일치, Pushover/NLTH 수렴 |
| **AI 에이전트 통합 시험** (`tests/native-agent-*.mjs`) | CLI, Stdio MCP, 대안 비교, 반복 검토, 위변조(`422`)·권한(`403`)·동시 승인(`409`) 처리 |
| **[시험 레지스트리](verification/tests/taxonomy.json)** | 기본·장기 시험의 등록 목록입니다. 실제 실행 범위와 결과는 개별 실행 로그에서 확인합니다. |

**과거 원본 미확보** · Phase 17의 `p17-m0-source-lock.mjs`와 `p17-m2-terminal-gates.mjs`는 별도 보관 자료 `STRIX-verification-21`이 필요합니다. 이 자료가 없는 환경에서는 `npm test`가 실패합니다. 공개 배포 검사가 통과해도 이 두 시험은 미검증으로 남습니다.

---

## 🧩 주요 기능 한눈에 보기

| 영역 | 제공 기능 |
|---|---|
| **3D 구조 모델링** | 절점·부재, 재료·단면 라이브러리, 지점 구속·단부 해제, 층 복사, 하중·조합 편집, 개구부 벽체 자동 메시, DXF/DWG/포인트클라우드 |
| **탄성 · 동적 해석** | 1차 정적, Direct 2차, 고유진동, 선형 좌굴, 응답스펙트럼(CQC/SRSS), 선형 시간이력 |
| **확장 · 비선형 엔진** | 막(QM6)·판(MITC4)·셸(Rust 배치), 탄성지반, 강체격막, 탄성링크, 3D 유한회전(Corotational), 집중/섬유 소성힌지, **MVLEM 비선형 전단벽**, Pushover, NLTH |
| **결과 검토 · 설계** | 변형도, 부재력·반력, Pier/Spandrel `P-V-M` 적분, 하중조합 포락, 모드·시간 스텝, 평형 잔차, 강재·RC 검토 및 계산 근거 추적 |
| **보고서 · AI 협업** | 단비 탄성 계산서(HTML·인쇄·PDF), JSON 모델 저장, WebMCP, 로컬 CLI·Stdio MCP, 로컬 서버의 실시간 제안과 승인 |

---

<details>
<summary>개발 현황맵 · 실행물 빌드 · 참고 문서 더 보기</summary>

### 인터랙티브 개발맵
[![S-Structures 시스템 개요와 개발 현황 — 클릭하면 인터랙티브 개발맵이 열립니다](docs/images/development-map-overview.png)](https://m-ill.github.io/s-structures/docs/user-manual/development-map.html)

### 주요 문서 및 빌드 명령
- [OpenSees 검증 입력과 재실행 방법](verification/opensees/README.md)
- [구현 상태](docs/phase29/IMPLEMENTATION_STATUS.md) · [후속 계획](docs/phase30/README.md) · [폴더 구조와 운영 규칙](docs/WORKSPACE_LAYOUT.md)
- [RC 검토 실행 안내](docs/phase25/USAGE.md) · [WebMCP 안내](docs/WEBMCP.md) · [개발 공개판 정책](docs/releases/DEVELOPMENT_PREVIEW.md)
- **Rust/WASM 재빌드**는 `wasm32-unknown-unknown` 타깃이 필요합니다. 부분 복제본은 `git sparse-checkout add tools native/phase8-solver`를 실행한 뒤 `node tools/build-phase8-wasm.mjs`로 빌드합니다.
- **Windows 실행 폴더 내보내기**는 소스에서 `python tools/export-runtime.py <저장소 외부의 새 폴더>`를 실행합니다. 부분 복제본은 먼저 `git sparse-checkout add tools docs/elastic`을 실행합니다. 이 방식으로 만든 폴더에는 `Start-S-Structures.cmd`와 `npm start`가 포함됩니다.

</details>

---

## 📄 사용 범위와 라이선스

본 프로그램은 개발 공개판입니다. 수치 검증 통과와 실제 구조물의 설계 적합성 판단은 별개이며, 모델 가정·단위·경계조건·수렴·검토 기준과 결과의 차단 상태를 엔지니어가 직접 확인해야 합니다. 독립 검증과 실무 승인 절차를 대체하지 않습니다.

**© 2026 단국대학교 허석재 박사 · All rights reserved.**  
문의: mill@dankook.ac.kr · [LICENSE.txt](LICENSE.txt)

기존 독점적 라이선스를 유지합니다. 저장소 공개가 사용·복제·수정·재배포 권한을 부여하는 것은 아닙니다.
