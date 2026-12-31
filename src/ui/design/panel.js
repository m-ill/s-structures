// Only fixed markup goes into the shadow root. All model text is escaped.
export const panel=`
<style>
:host{font:13px/1.5 "Malgun Gothic",system-ui,sans-serif;color:#172e42;font-variant-numeric:tabular-nums;display:block;height:100%}
*{box-sizing:border-box}h1,h2,h3,p{margin:0}button,select,input,textarea{font:inherit;color:inherit}
button,select,input,textarea{border:1px solid #bac8d3;background:white;border-radius:6px;padding:7px 9px;min-width:0}
button{cursor:pointer;font-weight:600;white-space:nowrap}button:hover{border-color:#17628a;background:#f1f7fa}
button:disabled{cursor:default;opacity:.44}button[aria-pressed=true]{background:#e4f0f8;color:#0b4975;border-color:#2971a1}
button.main{background:#104875;color:white;border-color:#104875}button.main:hover{background:#0c3455}
:focus-visible{outline:3px solid #72a8cd;outline-offset:1px}button.small{padding:4px 7px;font-size:12px}
#app{display:grid;height:100%;grid-template-rows:auto 1fr;min-height:0}
header,nav,.bar,.actions,.pair{display:flex;align-items:center;gap:7px;flex-wrap:wrap}
header{border-bottom:1px solid #d5dfe7;padding:13px 17px;gap:9px}
header h1{font-size:17px;letter-spacing:-.6px;margin-right:8px}header #close{margin-left:auto}
header span{font-size:11px;color:#5d7287}nav{gap:4px}
nav select{margin-top:0;width:auto;max-width:128px;padding:7px 5px;font-size:12px}
@media(max-width:630px){nav select{max-width:120px;flex:1;padding:5px 2px}nav button{padding:5px!important}}
main{display:grid;grid-template-columns:285px minmax(0,1fr);min-height:0}
aside{background:#f5f8fa;border-right:1px solid #d5dfe7;display:grid;grid-template-rows:minmax(0,1fr) auto;min-height:0}
#setup{overflow:auto;padding:14px 15px;overscroll-behavior:contain}
h2{font-size:15px;letter-spacing:-.4px}h3,summary{font-size:13px;color:#244c6b;font-weight:700}
details{margin-top:12px;border-top:1px solid #d6e0e7;padding-top:10px}summary{cursor:pointer}
label{display:block;font-size:12px;font-weight:600;margin:9px 0 0;min-width:0}
select,input:not([type=checkbox]),textarea{display:block;width:100%;margin-top:3px;font-weight:400;font-size:13px}
input[type=checkbox]{margin:0 5px 0 0;vertical-align:-2px;accent-color:#145c83}
textarea{resize:vertical;font:12px/1.45 Consolas,monospace}
.pair{display:grid;grid-template-columns:1fr 1fr;align-items:start}
small,.muted{display:block;font-size:12px;color:#526b7e;word-break:keep-all;overflow-wrap:anywhere}
small{margin-top:5px}#project{word-break:keep-all;overflow-wrap:anywhere}
#runbar{padding:12px 15px;border-top:1px solid #d5dfe7;background:white}
#toggleSetup{display:none}
#run{width:100%;padding:10px}#stop{width:100%;color:#932c1a;padding:9px}
#workspace{display:grid;grid-template-rows:auto auto minmax(0,1fr) auto;min-height:0;min-width:0}
#status{padding:10px 15px;background:#edf5fa;color:#154a71;white-space:pre-line;overflow:auto;max-height:135px;overflow-wrap:anywhere}
#status.error{background:#fff0e9;color:#872c1f}#status.ok{background:#e8f6f0;color:#17523f}#status.wait{background:#fff5de;color:#784e0a}
#summary{padding:12px 15px;border-bottom:1px solid #dbe3e8}
#summary .bar{margin-top:10px}.bar h2,.bar .grow{margin-right:auto}#summary select,#summary input{width:auto;max-width:145px;margin:0;padding:5px}
#metrics{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:8px}
#metrics>div{border-left:2px solid #c7d8e4;padding:0 8px;min-width:0}#metrics b{font-size:18px;letter-spacing:-.5px;overflow-wrap:anywhere}
#metrics small{font-size:11px;margin:0}
#content{overflow:auto;overscroll-behavior:contain;min-height:0;position:relative}
#content article{padding:15px}#content .scroll-table{max-width:100%;overflow-x:auto;overscroll-behavior-x:contain}#content h3{margin:10px 0}
#content table{border-collapse:separate;border-spacing:0;width:100%;font-size:12px}
th,td{padding:8px 9px;text-align:left;border-bottom:1px solid #dbe3e9;white-space:nowrap}
th{background:#f1f5f8;font-weight:600;position:sticky;top:0;z-index:1;color:#455e72}
#content>table tr>:first-child{position:sticky;left:0;min-width:54px;max-width:165px;white-space:normal;overflow-wrap:anywhere}
#content>table th:first-child{z-index:2}#content>table td:first-child{background:white;box-shadow:1px 0 #dbe3e9}
#content td button{white-space:normal;overflow-wrap:anywhere;max-width:150px}
tbody tr:hover{background:#f5faff}td button{font-size:12px;color:#185e8a;padding:4px 7px}
td input[type=text]{padding:4px 5px;width:85px;margin:0;font-size:12px}
.tag{font-weight:600;font-size:11px;padding:3px 6px;border-radius:4px;background:#edf2f5;color:#456}
.OK{background:#e4f4ef;color:#17614b}.NG{background:#fce9e5;color:#9b3524}.NOT_CHECKED{background:#fff2d5;color:#82510a}
.chips{display:flex;gap:6px;flex-wrap:wrap;margin:8px 0}.chips span{background:#f3f6f8;border-radius:4px;padding:3px 7px;font-size:12px}
.callout{background:#f4f7fa;border-left:3px solid #426987;margin:10px 0;padding:9px 12px;word-break:keep-all;overflow-wrap:anywhere}
.compare{display:grid;grid-template-columns:1fr 1fr;gap:10px;text-align:center;margin:12px 0}
.compare>div{border:1px solid #d4dee5;border-radius:6px;padding:10px}
footer{border-top:1px solid #d5dfe7;padding:10px 15px}footer small{font-size:11px}
#paper{position:relative;background:#dce3ea;overflow:hidden;min-height:0}iframe{display:block;width:100%;height:100%;border:0;transform-origin:top left}
#rulePanel{width:min(480px,92vw);max-height:86vh;margin:auto;padding:20px;border:1px solid #becfda;border-radius:12px;color:inherit}
#rulePanel::backdrop{background:#14293f70}#rulePanel h2{overflow-wrap:anywhere}
#rulePanel fieldset{margin:12px 0;border:1px solid #c9d7df;border-radius:6px}
#rulePanel fieldset>div{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:4px}
#rulePanel .actions{justify-content:flex-end;margin-top:12px}#rulePanel label{margin-top:7px}
#rulePanel .pair{gap:10px}#rulePanel label:has(input[type=checkbox]){display:flex;align-items:center}
#rulePanel [role=alert]{color:#9b3524;overflow-wrap:anywhere}
[hidden]{display:none!important}
@media(max-width:860px){main{grid-template-columns:233px minmax(0,1fr)}header{padding:9px 11px;gap:6px}header span{display:none}
button{font-size:12px;padding:6px 8px}#metrics{grid-template-columns:1fr 1fr}#summary{padding:8px 11px}#setup,#runbar{padding:10px}#metrics b{font-size:15px}footer{padding:8px 11px}}
@media(max-width:630px){
#app:not(.has-result) #toggleSetup{display:block}
#app:not(.has-result) #runbar{display:grid;grid-template-columns:auto minmax(0,1fr);gap:6px}
#app.collapse-setup aside{display:block}#app.collapse-setup #setup{display:none}
#app:not(.has-result) #metrics,#app:not(.has-result) #summary button:disabled,#app:not(.has-result) #filter,
#app:not(.has-result) footer button:disabled{display:none}
#app:not(.has-result) #summary .bar{margin-top:0}
#rulePanel{padding:14px 15px}#rulePanel fieldset{min-width:0;margin-inline:0}
#rulePanel #beamPath>.pair{grid-template-columns:repeat(2,minmax(0,1fr))}
#rulePanel .actions{position:sticky;bottom:-15px;background:#fff;border-top:1px solid #d5dfe7;padding:10px 0;z-index:2}
#rulePanel fieldset>div{grid-template-columns:repeat(2,minmax(0,1fr))}
#content article{padding:10px}#content td,#content th{padding:6px 7px}
#metrics>div small:last-child{display:none}
footer .actions{gap:4px}footer button{padding-inline:5px}
main{display:flex;flex-direction:column}aside{max-height:42%;border-bottom:1px solid #d4dee5}#workspace{flex:1}
#app.has-result aside{max-height:20%}#app.has-result #setup{display:none}#app.has-result aside{display:block}
header h1{font-size:14px}nav{order:3;width:100%}#metrics small{font-size:10px}#status{max-height:76px;padding:6px 10px}footer small{display:none}
#summary input,#summary select{max-width:103px}#metrics b{font-size:14px}.compare{grid-template-columns:1fr}#runbar{padding:6px}#run{padding:5px}#summary .bar{gap:4px;margin-top:5px}}
</style>
<div id="app">
<header><h1>단면·배근 최적화</h1>
<nav><button id="live">현재 모델</button><button id="demo">RC 예제</button>
<select id="examples" aria-label="기능별 예제"><option value="">기능별 예제</option><option value="column">기둥 최적화</option>
<option value="deep">깊은 보</option><option value="torsion">강재 비틀림</option></select><button id="import">파일 열기</button><button id="connect">프로젝트 설계</button></nav>
<input type="file" id="file" accept=".json" hidden><span>원본 유지 · 검토용 사본</span><button id="close" aria-label="단면·배근 검토 닫기">닫기</button>
</header>
<main><aside>
<div id="setup">
<h2 id="project"></h2><small id="scope"></small>
<div id="weightField"><label>자중 처리<select id="weight"></select></label><small id="weightHelp"></small>
<label id="deadLabel">고정하중 케이스<select id="dead"></select></label>
<details id="weightOptions"><summary>자중 차분 조건</summary>
<label>RC 단위중량 (kN/m³)<input type="number" id="unitWeightKNm3" min=".01" step="any" placeholder="모델 밀도 사용"></label>
<label>보에서 제외할 슬래브 두께 (mm)<input type="number" id="beamSlabMm" min="0" step="any" placeholder="0"></label>
<label>기둥 자중 분포<select id="columnWeight"><option value="udl">부재 등분포</option><option value="lumped">양 끝 절점 분배</option></select></label>
</details><details id="comboOptions" open><summary>사용자 하중조합 분류</summary>
<small>조합의 용도를 직접 지정하세요. 하중계수는 원본대로 적용합니다.</small>
<div id="comboFields"></div></details></div>
<label>검토 방식<select id="mode">
<option value="both">단면·배근 함께</option><option value="section">단면만 변경</option>
<option value="reinforcement">배근만 변경</option><option value="evaluate">입력안만 검토</option></select></label>
<label>최소화할 항목<select id="goal"><option value="balanced">체적·중량 균형</option><option value="steel">철근·강재 중량</option>
<option value="concrete">콘크리트 체적</option><option value="cost">재료비</option></select></label>
<div id="prices" hidden><label>콘크리트 (원/m³)<input type="number" id="priceConcrete" min=".01" step="any"></label>
<div class="pair"><label>철근 (원/kg)<input type="number" id="priceRebar" min=".01" step="any"></label><label>강재 (원/kg)<input type="number" id="priceSteel" min=".01" step="any"></label></div></div>
<div id="crossField"><label><input type="checkbox" id="compareGoals">목표별 대안 교차검토</label>
<small>목표마다 같은 한도로 3회 탐색합니다. 재료비를 선택하면 단가를 포함해 4회 탐색합니다.</small>
<label><input type="checkbox" id="refineNearby">검토안 주변 후보 추가 비교</label>
<small>허용 규격 안에서 가까운 치수와 배근을 골라 조합별로 재검토합니다. 정밀 후보 한도를 높이면 계산이 길어질 수 있습니다.</small></div>
<label>부재 묶기<select id="grouping"><option value="section">같은 규격과 재료</option><option value="member">부재별 검토</option></select></label>
<small>오른쪽 표에서 같은 그룹명을 입력하면 하나의 규격으로 탐색합니다.</small>
<div id="rcFields">
<details id="columnBlock"><summary>기둥 단면 · 주근 수</summary>
<label>주근 배치 탐색<select id="columnSearch"><option value="standard">기본 후보</option><option value="perimeter">상하 대칭 · 둘레 주근 수 확대</option></select></label>
<small id="columnHelp"></small>
<div id="fixedBudget"><label>고정 설계력 · 기둥 그룹당 정밀 후보<input id="fixedColumnTrials" type="number" min="1" max="25000" placeholder="공란은 일반 한도 적용"></label>
<small>고정 설계력 대칭 탐색에만 적용합니다. 후보가 많으면 계산이 길어집니다. 진행 중 정지할 수 있습니다.</small></div>
<label>최소 인장변형률<select id="columnStrain"><option value="conservative">저축력에도 보수적으로 적용</option><option value="combined">압축 기둥 P–M · 조건부</option></select></label>
<small>압축 기둥으로 확인한 부재에만 P–M 방식을 사용하세요. 입력안과 검토안 모두 0.1 fck Ag 이상의 압축력이 있는 경우 저압축 조합의 변형률을 참고값으로 구분합니다. 순휨과 인장 시에는 제한을 유지합니다.</small>
</details>
<details id="seedBlock"><summary>RC 배근과 시공 여유</summary>
<small>기존 배근이 없는 부재의 시작값입니다. 부재별 설정이 우선합니다. 공란은 보 D19, 기둥 D22와 상하 각 3개, 띠 D10이 기본입니다.</small>
<div class="pair"><label>주근 (MPa)<select id="fy"><option>300</option><option>400</option><option>500</option><option>600</option></select></label>
<label>횡근 (MPa)<select id="fyt"><option>300</option><option>400</option><option>500</option></select></label></div>
<div class="pair"><label>피복 (mm)<input id="cover" type="number" min="1" step="any"></label><label>골재 (mm)<input id="aggregate" type="number" min="1" step="any"></label>
<label>배치 여유 (mm)<input id="tolerance" type="number" min="0" step="any"></label><label>띠 간격 (mm)<input id="spacing" type="number" min="25" step="any"></label>
<label>주근 호칭 D<input id="diameter" type="number" min="10" max="57" placeholder="자동"></label>
<label>띠 호칭 D<select id="tie"><option value="">자동</option><option>10</option><option>13</option><option>16</option></select></label>
<label>상부 개수<input id="top" type="number" min="2" max="30" placeholder="자동"></label>
<label>하부 개수<input id="bottom" type="number" min="2" max="30" placeholder="자동"></label>
<label>측면당 개수<input id="side" type="number" min="0" max="20" placeholder="자동"></label></div>
</details>
<label>보 균열 제어 간격<select id="crackEnvironment">
<option value="">환경 미지정 · 별도 검토</option><option value="dry">건조환경</option><option value="other">그 외 환경</option></select></label>
<small>선택하면 양면 주근과 높이 900 mm 초과 보의 표피철근에 적용합니다. 균열폭은 별도입니다.</small>
<label><input type="checkbox" id="adjustCover"> 부족한 피복의 증대 허용</label>
<label><input type="checkbox" id="beamEndSpacing">보 단부 후프 간격 상한 적용</label><small>첫 후프 위치와 내진 상세는 별도 검토합니다.</small></div>
<details><summary>제약과 탐색 범위</summary>
<div class="pair"><label>목표 강도비<input id="target" type="number" step="any" min=".1" max="1"></label>
<label>반복 한도<input id="maxIterations" type="number" min="1" max="20"></label>
<label>증분 (mm)<input id="step" type="number" min="5" max="500"></label><label>증감 단계 (±)<input id="span" type="number" min="0" max="4"></label></div>
<label>정밀 후보 한도<input id="maxTrials" type="number" min="1" max="2000"></label>
<div id="serviceFields" class="pair"><label>상대변위 L /<input id="deflectionLimit" type="number" step="any" min="1" placeholder="제약 없음"></label><label>변위 한계 mm<input id="maxMovementMm" type="number" min=".01" step="any" placeholder="제약 없음"></label></div>
<label id="linked"><input type="checkbox" id="independentLayout">연결된 부재의 별도 대안 검토</label>
</details>
<details><summary>후보 규격 · JSON</summary>
<small>예를 들어 보 폭을 두 값으로 제한하려면 {"beam":{"b":[300,350]}}을 입력합니다.</small>
<small>정밀 후보 한도는 각 RC 그룹의 반복 탐색과 반복 후 골조 전체의 추가 비교에 각각 적용합니다. 잠그지 않은 규격을 모두 지정하고 전체 조합 수가 정밀 후보 한도 이내면 작은 골조에서 단면별 재해석 결과로 대조합니다. 검토 기록에 적용 여부와 계산 건수가 표시됩니다.</small>
<textarea id="catalog" rows="5" aria-label="후보 규격 JSON" spellcheck="false"></textarea></details>
</div>
<div id="runbar"><button id="toggleSetup" aria-expanded="true" aria-controls="setup">조건 접기</button><button id="run" class="main">검토 실행</button><button id="stop" hidden>계산 중단</button></div>
</aside>
<div id="workspace"><div id="status" role="status" aria-live="polite"></div>
<div id="summary"><div id="metrics"></div>
<div class="bar"><button id="members">부재</button><button id="audit" disabled>검토 기록</button>
<button id="report" disabled>단비 계산서</button><span class="grow"></span>
<input id="query" aria-label="부재 검색" placeholder="부재 검색" type="search">
<select id="filter" aria-label="상태 필터"><option value="">전체</option><option value="NG">불충족</option><option value="CONDITIONAL">저압축 조건부</option><option value="LATERAL">횡지지 확인</option><option value="NOT_CHECKED">확인 필요</option><option value="changed">변경 부재</option></select></div></div>
<div id="content"></div><div id="paper" hidden><iframe sandbox="allow-same-origin allow-modals" title="단비 구조설계 계산서"></iframe></div>
<footer><div class="actions"><button id="request">입력 JSON</button><button id="ledger" disabled>검토 기록 저장</button>
<button id="book" disabled>검토안 사본</button><button id="html" disabled>계산서 HTML</button>
<button id="print" class="main" disabled>인쇄 · PDF</button></div><small id="hint"></small></footer>
</div></main><dialog id="rulePanel" aria-labelledby="ruleTitle"></dialog></div>`;
