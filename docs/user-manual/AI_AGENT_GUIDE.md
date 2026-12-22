# AI Agent Guide

## 작업 시작과 공통 보고서

사용자가 구조설계 작업을 요청하면 도구명을 다시 물을 필요 없이 `list_sstructures_tools` → `describe_sstructures_tool({name:"get_agent_start_context"})` → 안내된 읽기 채널로 시작 정보를 조회한다. 현재 프로젝트 지침과 진행 기록도 확인한다. 작업 범위 안에서 WebMCP를 우선 사용하고, 화면·캡처·미노출 UI에는 브라우저 도구, 필요한 데스크톱 작업에는 호스트가 제공하는 컴퓨터 도구를 사용한다. 도구가 없거나 권한·입력 검증이 실패하면 우회하지 않는다.

보고서는 완료된 검토에서 `plan_report_export` → `start_report_export` → `export_report_pdf`로 생성한다. 복원한 보고서는 `open_report_artifact`로 이어간다. 공통 PDF는 내장 글꼴·A4·고정 줄바꿈·템플릿 버전을 사용하며, 에이전트가 임의 제작한 양식은 보충 설명으로 구분한다. 입력·결과·폰트·템플릿 해시와 KDS 근거·미검토를 보존한다. 상세도 PDF는 `export_design_drawings`의 별도 문서다.

사이트 안내는 프로젝트 작업을 돕는 문맥이며 AI의 영구 기억·상위 지침을 강제로 바꾸지 않는다. 기존 프로젝트 지침은 자동으로 덮어쓰지 않는다.


## 브라우저 연결 도구 (2026-09-15)

브라우저에는 `list_sstructures_tools`, `describe_sstructures_tool`, `read_sstructures_tool`, `execute_sstructures_tool` 4개만 등록합니다. 전체 기능은 검색·페이지 조회로 탐색하고 명세를 읽은 뒤 `invokeWith`에 표시된 도구에 `{name, arguments}`를 전달합니다. 아래 문서의 기존 기능 이름은 `name` 값이며 기능 삭제나 API 변경을 뜻하지 않습니다. 입력 해시·미리보기·승인·세션 검증은 그대로 적용됩니다.

예: `describe_sstructures_tool({name:"get_project_context"})` 조회 후 `read_sstructures_tool({name:"get_project_context",arguments:{}})` 호출. 등록 요청 완료와 실제 에이전트 응답 확인은 구분합니다. 설정 한도 오류가 남아 있으면 작업을 저장한 뒤 수정된 페이지를 새로 열고 브라우저 도구 목록을 다시 조회합니다.

aiReadable: true
stableInterfaceFirst: true

이 문서는 AI agent, browser automation, computer-use controller가 S-Structures를 제어할 때 우선 읽어야 하는 빠른 참조다. 화면 텍스트보다 API method, action 이름, `data-agent-id`를 우선한다.

## Global Objects

| object | 역할 |
| --- | --- |
| `window.SStructuresAgent` | 모델 읽기, 해석, action 실행, 보고서 생성 |
| `window.SStructuresAgentCommandBridge` | DOM event, postMessage, URL hash 기반 명령 실행 |
| `#sstructuresAgentApi` | hidden response node. 마지막 command 결과가 JSON으로 기록됨 |
| `[data-agent-id]` | 화면 제어용 stable selector |

## First Calls

Phase 19 M2 로컬 개발판에서는 `getDesignInputContext`, `previewDesignInputChanges`, `applyDesignInputChanges`, `undoDesignInputChanges`를 in-page Agent 메서드로 제공한다. UI의 **탄성해석 → 설계 입력 변경**과 같은 서비스를 사용하며 숨은 해석 실행은 없다. 타입별 예제·단위·승인·이력 한도는 [M2 계약 (GitHub 외부 링크 ↗)](https://github.com/m-ill/s-structures/blob/4121c4e51b360190d7bd260a14e765c0693040c0/docs/archive/phase19/M2_CONTRACT.md)에 있다. WebMCP v2 도구는 M4에서 연결했으며 [M4 계약 (GitHub 외부 링크 ↗)](https://github.com/m-ill/s-structures/blob/4121c4e51b360190d7bd260a14e765c0693040c0/docs/archive/phase19/M4_CONTRACT.md)을 따른다.

agent는 항상 아래 순서로 현재 상태를 읽는다.

```js
const caps = window.SStructuresAgent.getCapabilities();
const snapshot = window.SStructuresAgent.getSnapshot();
const screen = window.SStructuresAgent.getScreenState();
```

필수 확인값:

| field | 의미 |
| --- | --- |
| `caps.readApis` | 호출 가능한 읽기 API |
| `caps.executeActions` | 실행 가능한 action |
| `caps.uiContract.controls` | stable UI control 목록 |
| `snapshot.model` | node/member/load/combination 개수 |
| `snapshot.analysis?.ok` | 저장된 현재 해석의 성공 여부. 결과가 없으면 analysis는 null |
| `screen.nativeUi.activeMode` | 현재 상단 작업 탭 |

`caps.qaCommands` exposes the Phase 3 local QA commands. AI agents should read it before reporting Phase 3 readiness.

## Read APIs

| method | 반환 목적 |
| --- | --- |
| `getModel()` | 현재 schema-versioned model |
| `getSnapshot()` | 모델, 해석, 결과, agent 상태 요약 |
| `getScreenState()` | 현재 화면/리본/모달/컨트롤 상태 |
| `getResults()` | 현재 해석 결과 |
| `getResultView()` | 결과 panel/view-model |
| `getResultVisuals(options)` | 노드/부재 결과 시각화 데이터 |
| `getReport(options)` | 준비된 기본 HTML 보고서 조회 |
| `getDetailedReport(options)` | 준비된 상세 HTML 보고서 조회 |
| `getCalculationPackage(options)` | 준비된 계산서 패키지 HTML 조회 |
| `getDesignBasisInput(options)` | 설계기준 입력 상태와 preview |
| `getDesignBasisLoadEstimation(options)` | 자동 하중 산정 결과 |
| `getKdsLoadStandardAudit(options)` | KDS-style 조합 audit |
| `getMemberDesignTraceReport(options)` | 부재별 설계 trace |
| `getServiceabilityDriftReport(options)` | 층간변위 검토 |
| `getRuntimeDiagnostics()` | 원본 index runtime adapter 진단 |

## Phase 19 Result Preparation

Phase 19 M1부터 설계·보고서 계산형 `get*`는 준비된 결과를 읽는다. 결과가 없으면 `RESULT_REQUIRED`, 입력이나 해석 실행이 바뀌면 `STALE_INPUT`이다. `getSnapshot()`은 재해석을 실행하지 않는다.

```js
// 현재 개발 버전의 명시적 legacy 보고서 준비 경로
const agent = window.SStructuresAgent;
agent.runAnalysis();
agent.prepareResultView('getDetailedReport', { title: 'Review' });
const report = agent.getDetailedReport({ title: 'Review' });
```

조회와 준비에는 동일한 options를 사용한다. `prepareResultView`는 등록된 view만 지원하며 WebMCP v1 도구로 공개되지 않는다. 새 입력 식별·결과 API와 전체 준비 대상은 [M0~M1 계약 (GitHub 외부 링크 ↗)](https://github.com/m-ill/s-structures/blob/4121c4e51b360190d7bd260a14e765c0693040c0/docs/archive/phase19/M0_M1_CONTRACT.md)을 참고한다. M3에서 제품 실행 기록과 설계 서비스를 직접 연결했다.

## QA Commands

AI agents should read `window.SStructuresAgent.getCapabilities().qaCommands` before reporting Phase 3 readiness. The canonical commands are also stored in `docs/user-manual/agent-contract.json`.

For Phase 4 pre-beta documentation and release checks, use:

| command | purpose |
| --- | --- |
| `npm.cmd run check:agent-contract` | verify `agent-contract.json` matches current code |
| `npm.cmd run test:m109` | verify manual coverage map and agent contract |
| `npm.cmd run test:m110` | verify onboarding samples and tutorial links |
| `npm.cmd run test:m108` | verify release folder and zip creation |

## Phase 4 Shell Routes

| route | purpose |
| --- | --- |
| `#/local/modeler` | standalone local modeler entry |
| `#/projects` | project list after login |
| `#/p/:projectId/modeler` | native modeler host with server revision save |
| `#/p/:projectId/revisions` | revision list |
| `#/p/:projectId/library` | project material/section library shell view |
| `#/p/:projectId/import/:jobId` | import review overlay and confirmation |
| `#/p/:projectId/report` | project report shell |

| command key | purpose |
| --- | --- |
| `phase3Full` | run the full P3-M0 to P3-M20 gate |
| `phase3List` | list the exact milestone/test mapping |
| `phase3M6ToM20` | rerun the requested P3-M6 restart-to-launch range |
| `phase3RunnerContract` | verify the runner mapping contract |
| `phase3PlanAlignment` | verify the 14-document plan alignment contract |
| `phase3DocReferences` | verify referenced local files in Phase 3 docs exist |
| `phase3ServerRoutes` | verify server route declarations match the Phase 3 endpoint contract |

## Execute Actions

대표 action은 아래와 같이 묶어 사용한다.

| group | actions |
| --- | --- |
| 공통 해석 | `getAnalysisCapabilities`, `validateAnalysisRun`, `planAnalysisRun`, `startAnalysisRun`, `getAnalysisRunStatus`, `getAnalysisRunResult`, `getAnalysisResultSlice`, `getAnalysisRunReport`, `exportAnalysisTelemetry` |
| 레거시 동기 해석 | `runAnalysis`, `runPushover` - 호환 전용, GPU·설계전달 불가 |
| 화면 모드 | `setNativeMode`, `setNativeResultScale`, `setNativePDeltaEnabled`, `setNativePDeltaStep` |
| native 모델링 | `nativeClearPage`, `nativeDrawMember`, `nativeAddColumn`, `nativeSetSupport`, `nativeAddUdl`, `nativeAddNodalLoad`, `nativeMoveNode`, `nativeSelectMember`, `nativeDeleteElement` |
| 생산성 모델링 | `createGridFrame`, `copyStory`, `autoAssignMemberRoles`, `applyLoadTemplate`, `generateFloorMass` |
| 하중/조합 | `setDesignBasisInput`, `applyDesignBasisLoads`, `applyKdsLoadCombinations`, `applyKdsRuleBasedLoadCombinations` |
| 보고서 | `openNativeDetailedReport`, `openNativeCalculationPackage`, `openNativeDesignReport`, `runNativeValidation` |
| 예비 비선형 UI | `setPushoverOption`, `setPushoverPanelOpen`, `runNativePushoverReport` |
| 저장 | `loadNativeExample`, `exportNativeBook`, `importNativeBook`, `saveNativeAutosave`, `restoreNativeAutosave` |

## Direct API Pattern

```js
window.SStructuresAgent.execute('setNativeMode', { mode: 'modeling' });

window.SStructuresAgent.execute('createGridFrame', {
  baysX: 2,
  baysY: 1,
  stories: 2,
  bayX: 5,
  bayY: 4,
  storyH: 3,
  baseSupport: 'fixed'
});

window.SStructuresAgent.execute('autoAssignMemberRoles');
window.SStructuresAgent.execute('generateFloorMass', { massPerFloor: 18 });

window.SStructuresAgent.execute('applyLoadTemplate', {
  template: 'gravityUdl',
  case: 'D',
  w: 5
});

window.SStructuresAgent.execute('applyLoadTemplate', {
  template: 'windX',
  case: 'WX',
  total: 12
});

window.SStructuresAgent.execute('applyKdsRuleBasedLoadCombinations', {
  replace: true,
  includeService: true
});

const after = window.SStructuresAgent.runAnalysis();
```

## Command Bridge Pattern

DOM event:

```js
document.dispatchEvent(new CustomEvent('sstructures:agent-command', {
  detail: {
    id: 'run-analysis-1',
    method: 'runAnalysis'
  }
}));

const response = JSON.parse(document.getElementById('sstructuresAgentApi').textContent);
```

Execute action through bridge:

```js
document.dispatchEvent(new CustomEvent('sstructures:agent-command', {
  detail: {
    id: 'add-column-1',
    method: 'execute',
    action: 'nativeAddColumn',
    payload: {
      base: [0, 0, 0],
      height: 3,
      support: 'fixed'
    }
  }
}));
```

postMessage:

```js
window.postMessage({
  type: 'sstructures:agent-command',
  command: {
    id: 'screen-state-1',
    method: 'getScreenState'
  }
});
```

URL hash:

```text
#sstructures-command=%7B%22id%22%3A%22cap%22%2C%22method%22%3A%22getCapabilities%22%7D
```

## Recommended Elastic Workflow For AI

1. `getCapabilities()`로 현재 기능 확인.
2. `setNativeMode({ mode: 'modeling' })`.
3. 기존 모델을 쓸지, `nativeClearPage` 후 새 모델을 만들지 결정.
4. `createGridFrame` 또는 native action으로 모델 생성.
5. `autoAssignMemberRoles`.
6. `setDesignBasisInput`으로 값 preview.
7. `applyDesignBasisLoads`로 하중 생성.
8. `applyKdsRuleBasedLoadCombinations`.
9. `runAnalysis`.
10. `getResults`, `getServiceabilityDriftReport`, `getMemberDesignTraceReport`.
11. `getCalculationPackage`.
12. `snapshot.analysis.ok`, validation errors, report audit를 확인.

## Output Interpretation

| status | 처리 |
| --- | --- |
| `analysis.ok === true` | 해석 수치 계산은 성공. 보고서 검토로 넘어감 |
| validation error 존재 | 모델 입력을 먼저 수정 |
| `qualityAudit.ok === false` | 계산서의 누락 항목을 사용자에게 보고 |
| drift status `WARN` 또는 `NG` | 층간변위 제한, 조합, 횡하중 입력 재검토 |
| design status `NG` | 단면/재료/하중/조합 또는 설계식 trace 확인 |

## Do Not Assume

AI agent는 아래 항목을 자동으로 확정하지 않는다.

| 항목 | 이유 |
| --- | --- |
| 최종 인허가용 설계 적합성 | 현재 보고서는 preliminary calculation aid |
| 세부 KDS 풍/지진 절차 완료 | 현재는 KDS-style preset/rule/audit 수준 |
| 접합부/기초 최종 설계 | 현재는 예비 검토와 force trace 중심 |
| 정식 비선형 수렴 결과 | pushover는 preliminary |
| 도면 이미지 자동 모델링 | 향후 agentic vision import 대상 |

## Phase 19 M3 탄성 실행과 설계 검토

`SStructuresAgent.planElasticWorkflow/runElasticWorkflow`로 기존 탄성 케이스를 실행한 다음, `planDesignReview/startDesignReview`에 완료된 1차 또는 Direct P–Delta run ID와 정확한 조합 ID를 전달한다. `getDesignReview`는 계산 없이 기록만 조회하며 `createDesignReviewReport`가 같은 snapshot의 HTML·JSON·CSV를 만든다. 입력 변경 후 stale 결과의 새 보고서 생성·내보내기는 차단된다. 모든 결과는 예비 검토이며 최종 설계전달은 허용하지 않는다.

[M3 API와 호출 예제 (GitHub 외부 링크 ↗)](https://github.com/m-ill/s-structures/blob/4121c4e51b360190d7bd260a14e765c0693040c0/docs/archive/phase19/M3_CONTRACT.md) · [34개 고정 회귀와 브라우저 증거 (GitHub 외부 링크 ↗)](https://github.com/m-ill/s-structures/blob/4121c4e51b360190d7bd260a14e765c0693040c0/verification/evidence/phase19/m3/README.md). 이 메서드는 in-page Agent API이며 신규 WebMCP 도구는 M4에서 등록했다. 자동 PDF는 실제 transport·figure·qualification이 모두 준비되어야 한다.

## Phase 19 M4 WebMCP v2

현재 직접 모델러와 app 호스트는 v1 9개 + 신규 18개 도구를 제공한다. `get_workflow_context` → typed preview/apply → `plan/start/get_elastic_workflow` → `plan/start_design_review` → `plan/start_report_export` → `get_report_artifact` 순서로 사용한다. 반환된 세션 handle과 실제 run/조합 ID를 전달하고, 입력 변경 후 새 identity를 읽는다. UI 패널은 도구가 생성한 같은 검토를 표시한다.

[도구 스키마·한도·호스트 결속 (GitHub 외부 링크 ↗)](https://github.com/m-ill/s-structures/blob/4121c4e51b360190d7bd260a14e765c0693040c0/docs/archive/phase19/M4_CONTRACT.md) · [39개 고정 회귀와 실제 브라우저 증거 (GitHub 외부 링크 ↗)](https://github.com/m-ill/s-structures/blob/4121c4e51b360190d7bd260a14e765c0693040c0/verification/evidence/phase19/m4/README.md). report start는 세션 artifact 생성이며 외부 발송·임의 파일 저장·자동 PDF 생성 도구가 아니다. 비선형 계산은 노출하지 않는다.

## 비선형 후보 workflow

[Phase 19 비선형 호출 계약 (GitHub 외부 링크 ↗)](https://github.com/m-ill/s-structures/blob/4121c4e51b360190d7bd260a14e765c0693040c0/docs/archive/phase19/M5_M10_CANDIDATE.md)을 따른다. modelHash를 갱신하고 preview/apply 후 공통 plan/start/status 도구를 사용한다. 자동 힌지는 assumed이고 성공 결과도 candidate다. retry와 checkpoint resume은 별도 동작이며 build 미결속이면 checkpoint를 재개하지 않는다.

