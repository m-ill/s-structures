# S-Structures

[탄성해석과 단비 계산서 사용법](docs/elastic/README.md)에서 1차·Direct, 고유진동, 좌굴, 응답스펙트럼, 선형 시간이력의 지원 범위와 AI 조회 예시를 확인할 수 있습니다. 해석 결과와 설계 승인 여부는 별도로 표시합니다.

[Phase 21 개발판 검증 기록](docs/releases/PHASE21_VALIDATION.md)에서 3층 복원 모델, 브라우저별 시험 범위, Node.js 24 회귀 결과와 설계 검토의 한계를 확인할 수 있습니다.

> **설치 없이 브라우저에서 바로 여는 Rust/WebAssembly 기반 3D 구조해석 · 벽체 2D/비선형 FEM · KDS 설계 · Native-AI 에이전트 플랫폼**

웹 브라우저에서 3D 골조와 전단벽·슬래브를 모델링하고, **자체 Rust/WebAssembly 수치 엔진**으로 선형·모달·응답스펙트럼·비선형(Pushover / NLTH / MVLEM 전단벽) 해석과 강재·RC 검토까지 한 번에 수행하는 구조해석 프로그램입니다.  
이제는 웹 화면을 넘어, **Claude Code · Codex · Antigravity 같은 로컬 AI 에이전트가 MCP/CLI로 직접 해석·개구부 벽체 자동 메시·Pier 설계·대안 비교·자동 설계 최적화를 수행하고, 사람은 검증된 공학 영수증(Engineering Receipt)을 보고 승인만 하는 협업 워크플로우**까지 지원합니다.

[**🚀 웹앱 바로 실행**](https://m-ill.github.io/s-structures/index.html) · [**📘 사용 설명서**](https://m-ill.github.io/s-structures/help.html) · [**📊 OpenSees 검증보고서**](https://m-ill.github.io/s-structures/reports/opensees/index.html) · [**🗺️ 인터랙티브 개발맵**](https://m-ill.github.io/s-structures/docs/user-manual/development-map.html) · [**3D 선택과 해석 결과 연동**](docs/user-manual/VIEWER_INTEGRATION.md)

---

## ✨ 왜 S-Structures인가요?

1. **설치 0초, 브라우저 안에서 돌아가는 Rust/WASM 수치 엔진**
   - 별도 프로그램이나 npm 패키지 설치 없이 브라우저와 Node.js 24만으로 실행됩니다.
   - 외부 의존성이 전혀 없는 자체 Rust 크레이트([`native/phase8-solver`](native/phase8-solver/README.md))를 290 KB의 단일 WebAssembly 바이너리(`imports: 0`)로 컴파일해 `f64` 고정밀 희소 선형대수(`p10` AMD+LDLᵀ), 3D 유한회전 비선형 요소(`p11`), 24×24 셸 배치 커널(`p12`)을 실행합니다.
2. **벽체 2D 유한요소 · 개구부 자동 메시 · 비선형 MVLEM 전단벽까지 일관 지원**
   - QM6 막 + MITC4 판 24×24 셸 요소를 Rust/WASM 배치 커널로 **14.5배** 가속(JS와 비트 완전 일치).
   - 문·창문 개구부가 있는 전단벽을 자동 호환 메시로 분할하고, `Pier`/`Spandrel` 단면력(`P-V-M`)을 응력 적분과 자유물체 평형 2가지 경로로 교차검증해 RC 벽체 검토까지 연결합니다.
   - 2절점 12DOF **비선형 MVLEM 전단벽 요소**(다중 수직 콘크리트·철근 섬유 + 비선형 전단 스프링)로 RC 전단벽의 균열 → 항복 → Pushover 포락선과 반복 지진 NLTH 소산 에너지까지 해석합니다.
3. **단순 채팅 연동(WebMCP)을 넘어선 Native-AI 에이전트 플랫폼**
   - 브라우저 탭 안의 WebMCP(100개 기능 카탈로그)는 물론, 브라우저 없이 동작하는 **Headless CLI**와 **표준 Stdio MCP 서버(13개 도구)**를 내장했습니다.
   - AI가 여러 단면 대안을 메모리에서 분기해 물량·변위·D/C 비를 비교하고, NG 부재는 엔진 내부 자동 수렴 루프로 해결한 뒤, **평형 잔차와 해시가 봉인된 Engineering Receipt**와 함께 브라우저 화면으로 실시간 제안(SSE)을 보냅니다.
4. **공학적 안전장치 (Fail-Closed) & 투명한 계산 근거**
   - 특이 행렬, 부적격 야코비안, 개구부 겹침, 비수렴, `stale` 모델, 위변조된 Receipt는 조용히 넘기지 않고 즉시 차단합니다.
   - 모든 부재 검토의 **ⓘ** 버튼을 펼치면 적용식·지배 하중조합·소요량·내력·검토비(D/C)가 그대로 열리며, 내장 글꼴 A4 벡터 PDF 계산서로 출력됩니다.

---

## 🚀 이전 버전 대비 주요 업데이트

### 1. Rust/WebAssembly 수치 엔진 대폭 업그레이드
기존 JavaScript 희소 솔버, 2차 자동미분(Jet), 24×24 셸 강성 계산 병목을 자체 Rust/WASM 커널로 교체하고, 대형 모달 해석의 dense 행렬 할당을 제거했습니다.

| 영역 | 이전 버전 (JS / 구 WASM) | 현재 버전 (Rust/WASM 업그레이드) | 체감 변화 |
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

### 방법 1. 웹 브라우저에서 30초 만에 첫 해석 해보기
1. [**S-Structures 웹앱**](https://m-ill.github.io/s-structures/index.html)을 엽니다. (처음 열면 기본 3D 골조 모델이 준비되어 있습니다.)
2. 상단 **일반구조설계** 탭에서 **전체 탄성해석**을 누릅니다.
3. **조합**에서 하중조합을 고른 뒤 **변형**(휘어진 형상), **M**(휨모멘트도), **반력**(지점 반력)을 눌러 결과를 확인합니다.
4. **설계요약**을 열고 각 부재의 **ⓘ**를 펼쳐 적용식·소요량·내력·검토비 근거를 확인합니다.

### 방법 2. 내 PC에서 로컬 서버 실행하기 (npm install 불필요)
Node.js 24에서 실행됩니다. 아래 명령은 실행에 필요한 폴더만 가져옵니다. Git LFS에 보관한 과거 계산서 원본 10개는 기본 다운로드에서 제외합니다. [실행본 ZIP과 검증 자료](docs/PUBLICATION.md)도 받을 수 있습니다.

```sh
git clone --depth 1 --filter=blob:none --sparse https://github.com/m-ill/s-structures.git
cd s-structures
git sparse-checkout set src server assets docs/user-manual
node server/main.mjs 5173
```

브라우저에서 `http://127.0.0.1:5173/index.html`을 엽니다.

### 방법 3. 로컬 AI 에이전트(Claude Code · Codex · Antigravity)에 MCP로 연결하기
방법 2로 복제한 뒤 MCP나 CLI도 사용할 때만 저장소 폴더에서 `git sparse-checkout add tools`를 실행합니다. 서버 실행에는 이 단계가 필요 없습니다.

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

터미널 CLI로도 바로 시험해 볼 수 있습니다:
```sh
node tools/sstructures-agent.mjs capabilities
node tools/sstructures-agent.mjs solve --sample
node tools/sstructures-agent.mjs modal --sample
```

---

## 🧱 벽체 2D 자동 메시 · Pier 검토 · 비선형 MVLEM 사용법

### 1. 개구부 있는 전단벽 자동 메시 생성 및 Pier `P-V-M` · RC 검토 (CLI / MCP)
문·창문이 있는 벽체 사양 JSON 파일(`wall-request.json`)을 만듭니다:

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

터미널에서 아래 명령을 실행하면 **자동 메시 분할 → Rust `p12` 셸 조립 + `p10` `LDLᵀ` 해석 → Pier/Spandrel `P-V-M` 적분 및 평형 검증 → RC 벽체 검토**까지 한 번에 JSON으로 반환됩니다:

```sh
# 1) 개구부 포함 호환 메시 + Pier/Spandrel 라벨링만 생성
node tools/sstructures-agent.mjs mesh-wall --input wall-request.json

# 2) 자동 메시 + 3D 탄성해석 + Pier P-V-M 적분 + RC 벽체 검토까지 일괄 실행
node tools/sstructures-agent.mjs review-wall --input wall-request.json
```

> **AI 에이전트(MCP)에게 자연어로 시키는 예시:**  
> *"폭 7m, 높이 3m, 두께 200mm RC 벽체에 문 1개와 창문 2개를 뚫고 축력 200 kN, 횡하중 10 kN을 가해서 `sstructures_review_wall_piers`로 Pier별 P-V-M과 RC 검토 결과를 정리해 줘."*

### 2. 비선형 전단벽(MVLEM) Pushover · NLTH 해석 사용하기
벽체 부재 descriptor에 `origin: { type: 'wall' }`와 `nonlinear: { formulation: 'mvlem', ... }`을 지정하면 기존 Pushover(`runProductionPushover`) 및 비선형 시간이력(`runProductionNlth`) 파이프라인이 자동으로 MVLEM 2절점 12DOF 요소를 사용합니다.

```js
import { runProductionPushover } from './src/nonlinear/pushover/productionPushover.js';
import { runProductionNlth } from './src/nonlinear/dynamics/productionNlth.js';
```

- 수직 섬유(경계요소 철근 + 웨브 철근 + 콘크리트)와 수평 비선형 전단 스프링, 회전중심 높이 계수 `c`(기본 `0.4`)를 설정합니다.
- 전체 구성 예시와 검증 시나리오(탄성 해석해 · FD 접선 검증 · 롤백 · 31스텝 Pushover · 120스텝 반복 NLTH)는 [`tests/p13-m1-mvlem-wall-nonlinear.mjs`](tests/p13-m1-mvlem-wall-nonlinear.mjs)에서 바로 실행·참고할 수 있습니다:

```sh
node tests/p13-m1-mvlem-wall-nonlinear.mjs
```

### 3. 셸 24×24 Rust/WASM 배치 가속 확인하기
Node 환경에서는 자동 활성화되며, 브라우저에서도 별도 설정 없이 동작합니다(JS 기준선과 비교하려면 `S_STRUCTURES_SHELL_WASM=0`으로 끌 수 있습니다).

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
| `sstructures_run_goal_loop` | 목표 D/C 비 이하로 수렴할 때까지 엔진 내부 자동 업사이즈 루프 실행 |
| `sstructures_verify_receipt` | Engineering Receipt 위변조(`tampered`) 및 `stale` 검증 |
| `sstructures_publish_proposal` | 검증된 제안과 Receipt를 실행 중인 브라우저 서버(SSE)로 실시간 전송 |
| `sstructures_mesh_wall_panels` | 개구부 포함 벽체 패널 → 호환 사각 메시 및 `Pier`/`Spandrel` 자동 생성 |
| `sstructures_review_wall_piers` | 벽체 자동 메시 → 3D 셸 해석 → Pier `P-V-M` 평형 적분 → RC 벽체 검토 |

</details>

---

## 🧪 검증은 어떻게 했나요?

S-Structures는 **이론해 · OpenSees 교차검증 · 자동 회귀 게이트**의 3중 체계로 검증합니다.

### 1. OpenSees 3.8.0 동일 모델 교차검증
앱의 **일반구조설계 → OpenSees 검증** 또는 웹 보고서에서 두 프로그램의 동일 모델 결과를 직접 비교할 수 있습니다.
- **SB1 외팔보 (탄성 정적)**: 길이 3 m 고정 외팔보 자유단 1 kN 집중하중 → 두 프로그램 모두 끝 처짐 **−0.108 mm** 일치.
- **SP1 비선형 푸시오버**: 하중 단계별 탄성 변위와 소성힌지 회전이 전체 변위에 기여하는 비중까지 단계별 대조.
- **막 · 판(ShellMITC4) · 탄성지반 · P–Δ · 모달 · 응답스펙트럼 · 선형 시간이력**: 이론해 및 OpenSees 원출력 대조 기록을 저장소와 보고서에 함께 보존합니다.
- [**SB1 외팔보 보기**](https://m-ill.github.io/s-structures/reports/opensees/index.html#SB1) · [**SP1 단계별 변위 보기**](https://m-ill.github.io/s-structures/reports/opensees/index.html#SP1) · [**OpenSees 통합보고서 PDF**](https://m-ill.github.io/s-structures/reports/opensees/report.pdf) · [재실행 안내](verification/opensees/README.md)

### 2. 자동 회귀 · 수치 · 아키텍처 게이트
모든 주요 변경은 아래 자동 검증과 GitHub Actions(Ubuntu · Windows)를 통과해야 반영됩니다.

| 검증 게이트 | 확인 범위 |
|---|---|
| **공개 검증 CI** (`tools/run-public-validation.mjs`) | WebMCP 보안·통합, 공개 API 계약, 스키마 검증, 엔진 핵심 회귀와 `tests/elastic-*.mjs` 전체 |
| **배포 프리뷰 게이트** (`tools/check-pages-preview.mjs`) | 벡터 PDF 출력, Pages 자산 무결성, 강재/RC UI·에이전트 워크플로우 (**16/16 PASS**) |
| **아키텍처·모듈 경계 감사** (`check-phase15`, `p20-m4`) | 순환 의존성 0, UI↔수치 코어 경계(**15/15 PASS**), 모듈 경계(**22/22 PASS**) |
| **Rust/WASM 솔버 & 셸 커널** (`p8-m2`, `p9-m2`, `p12-m1`) | Zero-import WASM, `f64` 결정론, 셸 24×24 비트 일치, 메모리 `balanced: true` |
| **벽체 자동 메시 & 비선형 MVLEM** (`p12-m2`, `p13-m1`) | 자유물체 평형 `~10⁻¹⁴`, FD 접선 `2.76×10⁻¹⁰`, 롤백 비트 일치, Pushover/NLTH 수렴 |
| **Native-AI Agent E2E** (`tests/native-agent-*.mjs`) | CLI · Stdio MCP(11도구) · 다중 분기 · 자동 수렴 · 위변조(`422`) · 권한(`403`) · 동시 승인(`409`) |
| **전체 테스트 레지스트리** (`verification/tests/taxonomy.json`) | 단위·통합·E2E·자격 검증 총 **891개** 테스트 체계 관리 |

---

## 🧩 주요 기능 한눈에 보기

| 영역 | 제공 기능 |
|---|---|
| **3D 구조 모델링** | 절점·부재, 재료·단면 라이브러리, 지점 구속·단부 해제, 층 복사, 하중·조합 편집, 개구부 벽체 자동 메시, DXF/DWG/포인트클라우드 |
| **탄성 · 동적 해석** | 3D 프레임, P–Δ, 모달(희소 조립), 응답스펙트럼(CQC/SRSS), 고유치 좌굴, 선형 시간이력 |
| **확장 · 비선형 엔진** | 막(QM6)·판(MITC4)·셸(Rust 배치), 탄성지반, 강체격막, 탄성링크, 3D 유한회전(Corotational), 집중/섬유 소성힌지, **MVLEM 비선형 전단벽**, Pushover, NLTH |
| **결과 검토 · 설계** | 변형도, 부재력·반력, Pier/Spandrel `P-V-M` 적분, 하중조합 포락, 모드·시간 스텝, 평형 잔차, 강재·RC 검토 및 계산 근거 추적 |
| **보고서 · AI 협업** | 내장 글꼴 A4 벡터 PDF 계산서, JSON 모델 저장, WebMCP(94도구) + Headless CLI/Stdio MCP(11도구) + 라이브 브라우저 SSE 승인 |

---

<details>
<summary>개발 현황맵 · 실행물 빌드 · 참고 문서 더 보기</summary>

### 인터랙티브 개발맵
[![S-Structures 시스템 개요와 개발 현황 — 클릭하면 인터랙티브 개발맵이 열립니다](docs/images/development-map-overview.png)](https://m-ill.github.io/s-structures/docs/user-manual/development-map.html)

### 주요 문서 및 빌드 명령
- [OpenSees 검증 입력과 재실행 방법](verification/opensees/README.md)
- [구현 상태](docs/phase29/IMPLEMENTATION_STATUS.md) · [후속 계획](docs/phase30/README.md) · [폴더 구조와 운영 규칙](docs/WORKSPACE_LAYOUT.md)
- [RC 검토 실행 안내](docs/phase25/USAGE.md) · [WebMCP 안내](docs/WEBMCP.md) · [개발 공개판 정책](docs/releases/DEVELOPMENT_PREVIEW.md)
- **Rust/WASM 재빌드** (`wasm32-unknown-unknown` 타깃 필요): `node tools/build-phase8-wasm.mjs`
- **독립 실행물 내보내기**: `python tools/export-runtime.py <새 출력 폴더>`

</details>

---

## 📄 사용 범위와 라이선스

본 프로그램은 개발 공개판입니다. 수치 검증 통과와 실제 구조물의 설계 적합성 판단은 별개이며, 모델 가정·단위·경계조건·수렴·검토 기준과 결과의 차단 상태를 엔지니어가 직접 확인해야 합니다. 독립 검증과 실무 승인 절차를 대체하지 않습니다.

**© 2026 단국대학교 허석재 박사 · All rights reserved.**  
문의: mill@dankook.ac.kr · [LICENSE.txt](LICENSE.txt)

기존 독점적 라이선스를 유지합니다. 저장소 공개가 사용·복제·수정·재배포 권한을 부여하는 것은 아닙니다.
