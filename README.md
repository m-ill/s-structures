# S-Structures

> **설치 없이 브라우저에서 바로 여는 Rust/WebAssembly 기반 3D 구조해석 · KDS 설계 · Native-AI 에이전트 플랫폼**

웹 브라우저에서 3D 구조물을 모델링하고, **자체 Rust/WebAssembly 수치 엔진**으로 선형·모달·응답스펙트럼·비선형(Pushover / NLTH) 해석과 강재·RC 검토까지 한 번에 수행하는 구조해석 프로그램입니다.  
이제는 웹 화면을 넘어, **Claude Code · Codex · Antigravity 같은 로컬 AI 에이전트가 MCP/CLI로 직접 해석·대안 비교·자동 설계 최적화를 수행하고, 사람은 검증된 공학 영수증(Engineering Receipt)을 보고 승인만 하는 협업 워크플로우**까지 지원합니다.

[**🚀 웹앱 바로 실행**](https://m-ill.github.io/s-structures/index.html) · [**📘 사용 설명서**](https://m-ill.github.io/s-structures/help.html) · [**📊 OpenSees 검증보고서**](https://m-ill.github.io/s-structures/reports/opensees/index.html) · [**🗺️ 인터랙티브 개발맵**](https://m-ill.github.io/s-structures/docs/user-manual/development-map.html)

---

## ✨ 왜 S-Structures인가요?

1. **설치 0초, 브라우저 안에서 돌아가는 Rust/WASM 수치 엔진**
   - 별도 프로그램이나 npm 패키지 설치 없이 브라우저와 Node.js 24만으로 실행됩니다.
   - 외부 의존성이 전혀 없는 자체 Rust 크레이트([`native/phase8-solver`](native/phase8-solver/README.md))를 243 KB의 단일 WebAssembly 바이너리(`imports: 0`)로 컴파일해 `f64` 고정밀 희소 선형대수와 3D 유한회전 비선형 요소를 실행합니다.
2. **단순 채팅 연동(WebMCP)을 넘어선 Native-AI 에이전트 플랫폼**
   - 브라우저 탭 안의 WebMCP(94개 기능 카탈로그)는 물론, 브라우저 없이 동작하는 **Headless CLI**와 **표준 Stdio MCP 서버(9개 도구)**를 내장했습니다.
   - AI가 여러 단면 대안을 메모리에서 분기해 물량·변위·D/C 비를 한 번에 비교하고, NG 부재는 엔진 내부에서 자동 업사이즈 수렴 루프로 해결한 뒤, **평형 잔차와 해시가 봉인된 Engineering Receipt**와 함께 브라우저 화면으로 실시간 제안(SSE)을 보냅니다.
3. **계산 근거가 투명하게 열리는 구조설계 & PDF 보고서**
   - 강재·RC 부재 검토 결과의 **ⓘ** 버튼을 펼치면 적용식, 지배 하중조합, 소요량·내력·검토비(D/C)가 그대로 표시됩니다.
   - UI와 AI 에이전트가 동일한 내장 글꼴 A4 벡터 PDF 생성기를 사용하며, 입력·결과 해시를 남겨 재현성을 보장합니다.
4. **공학적 안전장치 (Fail-Closed)**
   - 특이 행렬, 비수렴, 모델 변경 후 오래된 결과(`stale`), 위변조된 Receipt는 조용히 넘기지 않고 즉시 차단합니다.

---

## 🚀 이전 버전 대비 주요 업데이트

### 1. Rust/WebAssembly 수치 엔진 대폭 업그레이드
기존 JavaScript 희소 솔버와 2차 자동미분(Jet) 병목을 자체 Rust/WASM 커널로 교체하고, 대형 모달 해석의 dense 행렬 할당을 제거했습니다.

| 영역 | 이전 버전 (JS / 구 WASM) | 현재 버전 (Rust/WASM 업그레이드) | 체감 변화 |
|---|---:|---:|---|
| **1,200 DOF SPD 순열 + 희소 분해** | `1,184 ms` (JS) | **`6.0 ms`** (Rust `p10` AMD + `LDLᵀ`) | **약 198배 향상** (잔차 `4.8×10⁻¹⁴`) |
| **동일 패턴 수치 재분해 (`refactor`)** | `1,184 ms` (전체 재분해) | **`4.2 ms`** (영속 핸들 재사용) | **약 280배 향상** |
| **다중 하중(32 RHS) 일반 희소 LU** | `72.23 ms` (채널별 재분해) | **`3.63 ms`** (1회 분해 블록 소거) | **19.9배 향상** |
| **3D Corotational 비선형 전역 해석** | `49.0 s` (JS Jet 객체 할당) | **`6.14 s`** (Rust 스택 기반 2차 AD) | **8.0배 향상** |
| **비선형 Pushover / NLTH 제품 경로** | `13 s` / `2 s` | **`6.65 s`** / **`0.64 s`** | **2.0배 / 3.1배 향상** |
| **대형 판(5:1, 16×80, 4,131 DOF)** | 메모리 한도 초과 | **`1.79 s`** (잔차 `4.8×10⁻¹²`) | **안정 해석 통과** |
| **대형 모달 해석 (`analyzeDynamics`)** | `ndof × ndof` dense K 할당 | **직접 CSC 희소 조립 (dense 0건)** | **메모리 병목 제거** (`f64` 일치) |

### 2. Native-AI Agent 플랫폼 신설 (WebMCP → Headless + Live Sync)
- **Headless CLI** ([`tools/sstructures-agent.mjs`](tools/sstructures-agent.mjs)): 터미널이나 자동화 스크립트에서 바로 `inspect`, `solve`, `modal`, `design`, `compare`, `goal-loop`, `verify-receipt`, `publish-proposal` 실행.
- **Zero-Dependency Stdio MCP 서버** ([`tools/sstructures-mcp.mjs`](tools/sstructures-mcp.mjs)): 외부 패키지 없이 Node.js 24만으로 동작하는 JSON-RPC 2.0 MCP 서버(9개 도구).
- **다중 대안 분기 & 비교** ([`branchSession.js`](src/agentHarness/branchSession.js)): 기준 모델을 건드리지 않고 여러 단면/배근 대안을 분기해 추정 중량·최대 변위·최대 D/C 비를 비교하고 최적안을 추천.
- **엔진 내장 자동 설계 수렴 루프** ([`goalLoop.js`](src/agentHarness/goalLoop.js)): LLM 토큰을 반복 소비하지 않고 엔진 내부에서 NG 부재만 자동 업사이즈해 목표 D/C 비 이하로 수렴.
- **Proof-Carrying Engineering Receipt** ([`receipt.js`](src/agentHarness/receipt.js)): `modelHash` · `wasmSha256` · 평형 잔차 · 설계 판정 · `receiptHash`를 묶어 위변조와 `stale` 적용을 원천 차단.
- **라이브 브라우저 SSE 승인 브리지** ([`agentSession.mjs`](server/routes/agentSession.mjs), [`agentProposalClient.js`](src/app/agentProposalClient.js)): Headless 에이전트가 보낸 제안과 Receipt를 브라우저 Revisions 화면에 실시간 표시하고, 권한 있는 엔지니어가 **승인(Apply) / 거절(Reject)**으로 최종 결정.

---

## 🧭 처음 오신 분을 위한 3가지 시작 방법

### 방법 1. 웹 브라우저에서 30초 만에 첫 해석 해보기
1. [**S-Structures 웹앱**](https://m-ill.github.io/s-structures/index.html)을 엽니다. (처음 열면 기본 3D 골조 모델이 준비되어 있습니다.)
2. 상단 **일반구조설계** 탭에서 **전체 탄성해석**을 누릅니다.
3. **조합**에서 하중조합을 고른 뒤 **변형**(휘어진 형상), **M**(휨모멘트도), **반력**(지점 반력)을 눌러 결과를 확인합니다.
4. **설계요약**을 열고 각 부재의 **ⓘ**를 펼쳐 적용식·소요량·내력·검토비 근거를 확인합니다.

### 방법 2. 내 PC에서 로컬 서버 실행하기 (npm install 불필요)
Node.js 24만 있으면 바로 실행됩니다.

```sh
git clone https://github.com/m-ill/s-structures.git
cd s-structures
node server/main.mjs 5173
```

브라우저에서 `http://127.0.0.1:5173/index.html`을 엽니다.

### 방법 3. 로컬 AI 에이전트(Claude Code · Codex · Antigravity)에 MCP로 연결하기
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

<details>
<summary>제공되는 Native-AI MCP 도구 9종 목록 보기</summary>

| MCP 도구 | 역할 |
|---|---|
| `sstructures_capabilities` | 엔진 버전, WASM SHA-256, `p10` 희소 솔버 가용 상태 조회 |
| `sstructures_inspect_model` | 모델 해시(`modelHash`) 산출 및 구조 유효성 사전 점검 |
| `sstructures_run_elastic` | 3D 탄성 정적해석(Rust `p10` `LDLᵀ`) 및 잔차·반력 요약 |
| `sstructures_run_modal` | 희소 모달 해석(고유주기·진동수·질량참여율·잔차) |
| `sstructures_run_design` | 강재/RC 부재 검토(지배조합·최대 D/C 비·OK/NG) |
| `sstructures_compare_branches` | 다중 단면/모델 대안 분기 평가 · 중량/변위/D/C 비교표 및 추천안 |
| `sstructures_run_goal_loop` | 목표 D/C 비 이하로 수렴할 때까지 엔진 내부 자동 업사이즈 루프 실행 |
| `sstructures_verify_receipt` | Engineering Receipt 위변조(`tampered`) 및 `stale` 검증 |
| `sstructures_publish_proposal` | 검증된 제안과 Receipt를 실행 중인 브라우저 서버(SSE)로 실시간 전송 |

</details>

---

## 🧪 검증은 어떻게 했나요?

S-Structures는 단순 단위 테스트를 넘어 **이론해 · OpenSees 교차검증 · 자동 회귀 게이트**의 3중 체계로 검증합니다.

### 1. OpenSees 3.8.0 동일 모델 교차검증
앱의 **일반구조설계 → OpenSees 검증** 또는 웹 보고서에서 두 프로그램의 동일 모델 결과를 직접 비교할 수 있습니다.
- **SB1 외팔보 (탄성 정적)**: 길이 3 m 고정 외팔보 자유단 1 kN 집중하중 → 두 프로그램 모두 끝 처짐 **−0.108 mm** 일치.
- **SP1 비선형 푸시오버**: 하중 단계별 탄성 변위와 소성힌지 회전이 전체 변위에 기여하는 비중까지 단계별 대조.
- **막 · 판(ShellMITC4) · 탄성지반 · P–Δ · 모달 · 응답스펙트럼 · 선형 시간이력**: 이론해 및 OpenSees 원출력 대조 기록을 저장소와 보고서에 함께 보존합니다.
- [**SB1 외팔보 보기**](https://m-ill.github.io/s-structures/reports/opensees/index.html#SB1) · [**SP1 단계별 변위 보기**](https://m-ill.github.io/s-structures/reports/opensees/index.html#SP1) · [**OpenSees 통합보고서 PDF**](https://m-ill.github.io/s-structures/reports/opensees/report.pdf) · [재실행 안내](verification/opensees/README.md)

### 2. 자동 회귀 · 수치 · 아키텍처 게이트
모든 주요 변경은 아래 자동 검증을 통과해야 반영됩니다.

| 검증 게이트 | 확인 범위 |
|---|---|
| **공개 검증 CI** (`tools/run-public-validation.mjs`) | WebMCP 보안·통합, 공개 API 계약, 스키마 검증, 엔진 핵심 회귀 (**13/13 PASS**) |
| **배포 프리뷰 게이트** (`tools/check-pages-preview.mjs`) | 벡터 PDF 출력, Pages 자산 무결성, 강재/RC UI·에이전트 워크플로우 (**16/16 PASS**) |
| **아키텍처·의존성 감사** (`tools/check-phase15-architecture.mjs`) | 순환 의존성 0, UI↔수치 코어 경계, 호환성 정책 게이트 (**15/15 PASS**) |
| **Rust/WASM 솔버 & 희소 백엔드** (`p8-m2`, `p9-m2`, `p9-m10`) | Zero-import WASM, `f64` 결정론, 메모리 장부 `balanced: true`, 잔차 `~10⁻¹⁶` |
| **Native-AI Agent E2E** (`tests/native-agent-*.mjs`) | CLI · Stdio MCP · 다중 분기 · 자동 수렴 루프 · Receipt 위변조(`422`) · 권한(`403`) · 동시 승인(`409`) |
| **전체 테스트 레지스트리** (`verification/tests/taxonomy.json`) | 단위·통합·E2E·자격 검증 총 **888개** 테스트 체계 관리 |

---

## 🧩 주요 기능 한눈에 보기

| 영역 | 제공 기능 |
|---|---|
| **3D 구조 모델링** | 절점·부재, 재료·단면 라이브러리, 지점 구속·단부 해제, 층 복사, 하중·조합 편집, DXF/DWG/포인트클라우드 가져오기 |
| **탄성 · 동적 해석** | 3D 프레임, P–Δ, 모달(희소 조립), 응답스펙트럼(CQC/SRSS), 고유치 좌굴, 선형 시간이력 |
| **확장 · 비선형 엔진** | 막·판·셸, 탄성지반, 강체격막, 탄성링크, 3D 유한회전(Corotational), 집중/섬유 소성힌지, Pushover, NLTH |
| **결과 검토 · 설계** | 변형도, 부재력·반력, 하중조합 포락, 모드·시간 스텝, 평형 잔차, 강재·RC 검토 및 지배조합 계산 근거 추적 |
| **보고서 · AI 협업** | 내장 글꼴 A4 벡터 PDF 계산서, JSON 모델 저장, WebMCP(94도구) + Headless CLI/Stdio MCP(9도구) + 라이브 브라우저 승인 |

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
