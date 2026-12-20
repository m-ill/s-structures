# 3D 선택과 해석 결과 연동

같은 출처의 웹 화면에서 `window.SStructuresAgent`를 사용한다. 아래 예제는 웹앱 시작 모델의 보 `e13`과 절점 `e2`를 사용한다. 다른 모델에서는 먼저 선택과 모델을 조회해 실제 ID를 확인한다. 이 인터페이스는 임의 출처의 메시지나 외부 스크립트 실행을 허용하지 않는다.

## 선택과 프로젝트 전환

```js
const a = window.SStructuresAgent
window.addEventListener('selectionChanged', event => {
  const { sessionId, modelId, selectionRevision, source, requestId, items } = event.detail
  console.log(sessionId, modelId, selectionRevision, source, requestId, items)
})
window.addEventListener('modelChanged', event => {
  const { inputHash, affectedMemberIds, affectedNodeIds } = event.detail
  console.log(inputHash, affectedMemberIds, affectedNodeIds)
})

const { sessionId, modelId, inputHash } = a.getSelection()
const selected = a.selectByIds({
  sessionId, modelId, inputHash, source: 'beam', requestId: 'pick-1',
  kind: 'frame', ids: ['e13']
})
```

- 단일 부재는 `{kind:'frame', id:'e13', from:'e2', to:'e4'}` 형식이다. 기존 `getViewerState().selection`에는 호환용 `type:'member'`와 `id`가 남는다. 다중 선택은 `getSelection().items` 전체를 읽는다.
- `a.selectByIds({items:[{kind:'node',id:'e2'},{kind:'frame',id:'e13'}]})`처럼 종류를 섞을 수 있다. `load`, `wall`, `plate`, `slab`, `panel`, `shell`도 각각 구분한다. 같은 화면 위치에 면이 겹치면 종류와 ID를 직접 지정한다.
- 클릭, 선택 명령과 `a.clearSelection()`은 동일한 이벤트를 발생시킨다. 같은 부재를 다시 선택해도 순번이 증가한다. `source`와 `requestId`로 자신의 명령을 구분하고 이벤트를 그대로 되돌려 보내지 않는다. 두 값에는 영숫자와 `_ . : -`를 128자까지 쓴다.
- `sessionId`는 열린 페이지에, `modelId`는 현재 프로젝트에 속한다. 같은 내용을 다시 열어도 모델 ID가 바뀐다. 비동기 응답을 적용하기 전에 두 ID와 현재 입력 해시를 비교한다. 잘못된 선택은 `ENTITY_NOT_FOUND`, 이전 프로젝트는 `PROJECT_CHANGED`, 이전 입력은 `STALE_INPUT` 오류를 낸다. 대상이 일부만 유효해도 선택을 바꾸지 않는다.
- 결과창에서 없는 부재를 요청하면 `MEMBER_NOT_FOUND`를 반환하고 그래프를 비운다. 초기 표시 부재는 `displayedMemberId`로 확인한다. 초기 자동 표시는 명시적 선택과 구분된다.

## 단면과 현재 결과

```js
const edit = a.previewDesignInputChanges({
  sessionId, modelId, inputHash, requestId: 'section-1', units: a.getModel().units,
  commands: [{ type: 'member-assignment', memberIds: ['e13'], secId: 'h200' }]
})
if (!edit.ok) throw new Error(edit.code)
// 변경 목록과 영향 부재를 검토한 후 적용한다.
const receipt = a.applyDesignInputChanges(edit)
if (!receipt.ok) throw new Error(receipt.code)
a.runAnalysis()
```

공용 단면표를 그대로 두고 대상 부재의 참조를 바꾼다. `a.undoDesignInputChanges({expectedRequestId:'section-1'})`로 취소할 수 있다. 적용과 취소 직후에는 열린 속성창도 갱신되며 재해석 전까지 `getDisplayedResult()`는 `null`을, `getResults()`는 `RESULT_REQUIRED` 오류를 반환한다. 해석 케이스의 입력을 변경한 경우에도 이전 수치를 화면에서 지운다.

```js
const command = a.execute('setNativeCombo', { sessionId, modelId, comboId: 'SLS1' })
const shown = command.nativeControlResult
const forces = a.getMemberForces({
  sessionId, modelId, analysisRunId: shown.analysisRunId, comboId: shown.comboId, resultId: shown.resultId,
  inputHash: shown.inputHash, modelInputHash: shown.modelInputHash,
  memberId: 'e13', offset: 0, limit: 25
})
if (!forces.ok) throw new Error(forces.code)
console.table(forces.stations)
```

`getDisplayedResult()`로 같은 표시 정보를 다시 읽을 수 있다. `inputHash`는 해당 실행의 입력, `modelInputHash`는 현재 모델 입력이다. 기존 기본 화면의 결과는 `analysisRunId`가 `null`일 수 있다. 조합 변경을 취소하거나 존재하지 않는 조합을 요청하면 이전 표시를 유지한다.

- 부재와 조합 ID는 각각 전달한다. 점이나 `@`가 들어 있는 ID를 경로로 분해하지 않는다. 한 번에 1개에서 100개까지 조회하며 `total`과 `truncated`를 확인한다.
- 한 행의 `N, Vy, Vz, Tq, My, Mz`는 같은 조합과 같은 위치의 단면력이다. `x`는 유연부 I단부터의 거리(m), `t`는 유연부 길이 비율, `side`는 불연속점의 좌우를 나타낸다. 힘은 kN, 모멘트는 kN·m이고 축력은 인장 양(+)이다. 부재의 실제 `localAxes`와 I→J 방향을 사용한다. 단부 저항력과 단면력의 부호는 다를 수 있다.
- 포락 `ENV`는 화면 표시용이다. 성분별 최대가 서로 다른 조합에서 나올 수 있어 동시 부재력 조회에서는 `SINGLE_COMBINATION_REQUIRED`를 반환한다.
- `sourceDesignTransferAllowed`는 원본 실행의 자격이다. 조회한 표와 임시 레이어는 참고용이며 설계에 넘길 때는 별도 전송 검증이 필요하다.

## 임시 표시와 카메라

```js
const layer = a.showLayer({
  owner: 'beam', id: 'check', ...a.getDisplayedResult(),
  items: [
    { kind: 'segment', memberId: 'e13', from: 0.2, to: 0.8, color: '#007e79' },
    { kind: 'text', memberId: 'e13', t: 0.5, text: '검토 구간' },
    { kind: 'arrow', nodeId: 'e2', direction: [0,0,-1], length: 1, magnitude: 8, unit: 'kN' }
  ],
  legend: [{ color: '#007e79', label: '보강 검토' }]
})
if (!layer.ok) throw new Error(layer.code)
a.setModelOnlyMode({ enabled: true })
a.fitToSelection()
```

`member`, `node`, `polygon`도 사용할 수 있다. 다각형 `points`는 모델 좌표의 [x,y,z] 배열이다. 색은 `#RGB` 또는 `#RRGGBB`로 쓴다. 구간은 I단 0에서 J단 1 사이이며 화살표의 표시 길이 `length`와 하중 `magnitude`는 독립이다.

같은 `owner`와 `id`로 갱신하고 `a.clearLayer({owner:'beam',id:'check'})`로 제거한다. 결과에 종속된 표시는 실행·조합이 달라지면 지워진다. 모델 입력이나 프로젝트가 바뀌면 이전 표시도 사라진다. 모델에만 연결할 경우에는 실행 정보 대신 `sessionId`, `modelId`, `inputHash`를 지정한다. `getLayerState()`는 현재 목록과 카메라를 반환한다.

메뉴에서 **모델만 보기**를 선택할 수도 있다. 드래그로 회전하고 Shift 클릭으로 선택을 추가·해제한다. `a.setViewerSlice({enabled:true,zMin:0,zMax:3,hiddenMemberIds:['e15']})`로 범위를 정한다. 원본 골조까지 절단하거나 숨겨야 하면 모델 전용 보기에서 확인한다. 일반 화면에서는 임시 표시만 절단된다. `a.fitToModel({includeDraft:true})`로 전체를 맞추고 **전체 도구**로 복귀한다.

## 형상 변경안

```js
const current = a.getSelection()
const draft = a.previewGeometryPatch({
  requestId: 'slope-1', units: a.getModel().units,
  sessionId: current.sessionId, modelId: current.modelId, inputHash: current.inputHash,
  changes: [{ collection: 'nodes', op: 'update', id: 'e2', patch: { z: 3.25 } }]
})
if (!draft.ok) throw new Error(draft.code)
console.log(draft.idMap, draft.impact, draft.warnings)
```

1. 미리보기에는 원본을 변경하지 않고 현재 유효한 초안 하나를 표시한다. 다른 도구의 레이어에 `draftId:draft.id`를 지정하면 초안 교체·폐기 때 함께 제거된다. 다음 초안이 잘못되거나 표시 한도를 넘으면 이전 유효한 초안을 유지한다. `a.discardGeometryPatch({id:draft.id})`로 폐기한다.
2. 적용할 때는 검토한 초안 전체를 `a.applyGeometryPatch(draft)`에 넘긴다. `ok`와 `code`를 확인한다. `a.undoGeometryPatch({expectedRequestId:'slope-1'})`로 마지막 변경을 취소한다. 형상 초안과 취소 이력은 현재 세션에만 보관된다.
3. `nodes`, `members`, `stories`, `loads`에 `add`와 `value`, `update`와 `patch`, 또는 `remove`와 `id`를 사용한다. 배열을 직접 넘기면 추가만 한다. 하중의 형상 변경은 절점·부재 재연결로 제한된다. 단위 불일치, 중복 좌표, 끊긴 참조는 적용 전에 거부한다.
4. 기존 격자 명령은 `SStructuresNativeModeler.executeCommand('previewGridStory', input)`으로 `deleted`를 확인한다. 교체 시 삭제가 있으면 `executeCommand('applyGridStory', {preview})`가 필요하다. 추가 모드는 `{input,mode:'append'}`로 미리 확인한다. 네이티브 취소에는 `{expectedCommand:'applyGridStory', expectedTransactionId:applied.transaction.id}`를 지정한다. 다른 편집 이력을 건너뛸 수 없다.

## 확인 방법

Node.js 24에서 `npm run test:viewer`로 상태·결과·형상·레이어 회귀 검사를 실행한다. 실제 화면 검사는 Playwright를 설치한 개발 환경에서 `npm run dev`로 서버를 실행한 후 아래 두 파일을 사용한다. 브라우저 채널은 `PLAYWRIGHT_CHANNEL`로 지정할 수 있다.

```sh
node tests/browser/viewer-selection.js http://127.0.0.1:5173/index.html
node tests/browser/native-viewer-layers.js http://127.0.0.1:5173/index.html
```

이 검사는 웹앱의 화면과 데이터 일치를 다룬다. 별도 데스크톱 호스트와의 통신, 구조 설계 기준 적합성 및 엔진의 공학적 검증은 각각 독립적으로 확인해야 한다.
