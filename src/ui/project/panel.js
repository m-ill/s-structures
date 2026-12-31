export const projectPanel=`<style>
:host{display:block;height:100%;font:14px/1.55 system-ui,"Malgun Gothic",sans-serif;color:#192f3c;--teal:#086661;--edge:#d7e2e4;--muted:#506676}
*{box-sizing:border-box} [hidden]{display:none!important}
button,select,input,textarea{font:inherit;color:inherit;border:1px solid #bacdd2;border-radius:6px;background:white;padding:7px 11px;min-width:0}
button,select,summary{cursor:pointer}button{font-weight:600;white-space:nowrap}button:disabled,select:disabled{opacity:.46;cursor:default}
button:enabled:hover,button[aria-pressed=true]{background:#e2f2ee;color:#074743;border-color:#76ada6}
button.hot{background:var(--teal);color:white;border-color:var(--teal)}button.hot:enabled:hover{background:#094c4a;color:white}
:focus-visible{outline:2px solid #1887c1;outline-offset:2px}
#shell{height:100%;display:grid;grid-template-rows:auto auto 1fr auto;background:white;min-height:0}
header,footer,.bar,#tabs,.inline{display:flex;gap:7px;align-items:center;flex-wrap:wrap}
header{padding:14px 19px 12px;border-bottom:1px solid var(--edge)}
header b{font-size:19px;letter-spacing:-.6px;margin-right:15px}
header small{letter-spacing:1px;font-weight:800;color:var(--teal);margin-right:2px}
#close{margin-left:auto;border:0}#status{padding:8px 20px;line-height:1.6;color:#294c5b;background:#eef5f8;overflow-wrap:anywhere;max-height:92px;overflow:auto}
#status[data-tone=error],.attention{background:#fff2df;color:#803f11}
#status[data-tone=done]{background:#e7f5f0;color:#184f49}
main{display:grid;grid-template-columns:288px minmax(0,1fr);min-height:0}
aside{display:flex;flex-direction:column;min-height:0;background:#f7fafb;border-right:1px solid var(--edge)}
#settings{padding:12px 16px;min-height:0;overflow:auto;flex:1}
h2,h3,h4,p{margin:0 0 9px;overflow-wrap:anywhere}h2{font-size:19px;letter-spacing:-.3px}h3{font-size:15px;margin:18px 0 8px}h4{font-size:14px}
p,small,.sub{font-size:12.5px;color:var(--muted);overflow-wrap:anywhere}
p{line-height:1.65}
label{display:grid;gap:3px;font-size:12px;color:#405966;font-weight:600;margin:5px 0 9px}
label input,label textarea,label select{width:100%;color:#1b3745;font-weight:400;font-size:13.5px}
textarea{resize:vertical;line-height:1.55}
details{margin:10px 0;padding:8px 0;border-block-start:1px solid var(--edge)}summary{font-weight:700}
.actions{padding:13px 16px;border-top:1px solid var(--edge)}.actions button{width:100%;font-size:15px}
#progress{width:100%;accent-color:var(--teal)}
.pg-inputs{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,160px),1fr));gap:0 10px}
.pg-inputs input,#pgSpec{min-width:0;max-width:100%}
#pgEdit{padding:0 12px 12px;border:1px solid var(--edge);border-radius:6px;margin:14px 0}
#work{min-height:0;min-width:0;display:flex;flex-direction:column}
#tabs{padding:10px 16px;border-bottom:1px solid var(--edge)}
#tabs button{border-color:transparent}#tabs button[aria-pressed=true]{box-shadow:inset 0 -2px var(--teal)}
#choice{margin-left:auto;max-width:min(320px,100%)}
#display,#paper{min-height:0;flex:1}
#display{overflow:auto;padding:18px 22px 35px}
#paper{background:#e7eef0;overflow:hidden}iframe{border:0;transform-origin:top left}
.split{display:grid;grid-template-columns:minmax(280px,1.25fr) minmax(220px,1fr);align-items:start;gap:24px}
.plan{display:grid;grid-template-columns:minmax(0,1fr);min-height:280px;place-items:center;border:1px solid var(--edge);padding:10px;background:white}
.plan svg{max-width:100%;max-height:49vh;display:block}
.drawing-top{display:flex;align-items:center;gap:8px;justify-content:space-between;flex-wrap:wrap;width:100%;min-width:0}
.drawing-top select{width:auto;max-width:100%}
.plan [data-trace-row]{cursor:pointer}
.plan [data-trace-row]:is(:focus,:hover) text{fill:#006d70;text-decoration:underline}
.plan [data-trace-row]:is(:focus,:hover) rect{fill:#cdf3ea}
.metrics{display:grid;grid-template-columns:repeat(auto-fit,minmax(122px,1fr));gap:8px;margin:10px 0 15px}
.card{background:#f1f6f7;border-radius:7px;padding:11px 13px;font-size:12px;overflow-wrap:anywhere}
.card b{font-size:18px;display:block;color:#123a4e;font-variant-numeric:tabular-nums}.card em{display:block;color:var(--muted);font-style:normal}
.attention,.callout{padding:11px 13px;border-radius:6px;margin:12px 0;font-size:13px;overflow-wrap:anywhere}
.callout{background:#ebf5f3;color:#165451}
.rail{list-style:none;counter-reset:phase;margin:10px 0;padding:0}
.rail li{position:relative;padding:0 0 17px 41px;counter-increment:phase;font-size:14px;font-weight:700}
.rail li small{display:block;margin-top:2px;font-weight:400}
.rail li:before{content:counter(phase);font-size:13px;position:absolute;left:0;display:grid;place-items:center;width:29px;height:29px;background:#e3f3f0;color:var(--teal);border-radius:50%}
.rail li:not(:last-child):after{content:"";position:absolute;top:30px;bottom:2px;width:1px;left:14px;background:#b9d9d2}
.grid{min-width:0;overflow:auto;border:1px solid var(--edge);border-radius:7px;max-height:52vh;margin:6px 0 14px}
table{width:100%;border-collapse:collapse;font-size:12.8px;font-variant-numeric:tabular-nums}
th,td{text-align:left;padding:8px 9px;border-bottom:1px solid #e3eaed;overflow-wrap:anywhere;min-width:61px}
th{position:sticky;top:0;background:#ebf2f4;color:#335462;font-weight:600;z-index:1;white-space:nowrap}
tr:last-child td{border:0}tbody tr:hover{background:#f5fafa}
td input,td select{width:80px;padding:6px 4px;text-align:center}
td button,.link{padding:4px 7px;white-space:normal;overflow-wrap:anywhere;color:#005f61}
td .edited,td input:focus{background:#fff4d7;border-color:#c67716}
.attention b,.card .red,.ng{color:#9a371c}.green{color:#17624e}
.cards{display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:10px}
#display .bar{margin-bottom:10px;align-items:end} .bar label{margin:0}
.bar select,.bar input{max-width:235px}
footer{padding:12px 17px;border-top:1px solid var(--edge);background:#fff}
footer small{flex:1;min-width:165px}footer button{font-size:13px}
#json{width:100%;font:12px/1.5 Consolas,monospace}
#shell.compact main{grid-template-columns:1fr}
#shell.compact aside{display:none}
@media(max-width:1000px){main{grid-template-columns:245px minmax(0,1fr)}.split{grid-template-columns:1fr}.plan svg{max-height:340px}#tabs{gap:4px;padding:7px}#tabs button,header button,footer button{padding:6px 8px;font-size:12px}#display{padding:14px}}
@media(max-width:700px){:host{font-size:13px}main{grid-template-columns:1fr;grid-template-rows:auto minmax(0,1fr)}aside{max-height:31vh;border-right:0;border-bottom:1px solid var(--edge)}
#shell.compact main{grid-template-rows:1fr}header{padding:8px 10px;gap:4px}header b{font-size:16px;margin:0}header small,footer small{display:none}footer{padding:6px;gap:4px}.actions{padding:5px}#choice{margin-left:0;max-width:92%}#status{padding:6px 10px;font-size:12px;max-height:61px}.grid{max-height:none}.split{gap:12px}.bar select{max-width:150px}}
#settings[aria-disabled=true] :is(input,textarea,select){background:#eef3f5}
#shell.ready #settings::before{content:"검토 중인 입력입니다. 원래 조건을 수정하거나 선택 개정에서 이어갈 수 있습니다.";display:block;color:#245651;font-size:12px;background:#e3f3f0;padding:9px;margin-bottom:8px;border-radius:6px}
@media(max-width:700px){
 #tabs button:disabled,footer button:disabled{display:none}
 #shell:not(.ready) .plan{min-height:180px}
 aside{max-height:26vh}
 #shell.ready #choice{max-width:100%}
 footer{justify-content:flex-end}
 .bar{gap:5px}
 #display .bar label{max-width:100%}
}
@media(max-height:560px){
 header,footer,#tabs{padding:5px 9px}
 footer small,header small{display:none}
 #status{max-height:46px;padding:4px 9px}
 .actions{padding:5px}
 .actions button{padding:4px}
 .plan{min-height:160px}
}
.pg-plan svg{max-height:60vh}.pg-tile,.pg-hit{cursor:pointer}
.pg-tile:hover rect:first-child,.pg-tile:focus rect:first-child{fill:#09978f26}
.pg-hit:hover :is(path,circle),.pg-hit:focus :is(path,circle){stroke:#b4360c}
.pg-NG{color:#a5360b}.pg-REVIEW{color:#865308}.pg-OK,.pg-link{color:#086661}
#display .pg-link{padding:2px 6px;font-size:12px;margin:1px;border-color:#afd1c9}
</style>
<div id="shell">
<header><small>S-STRUCTURES</small><b>프로젝트 설계</b>
<button id="live">현재 모델</button><button id="bay">단층 예제</button><button id="three">3층 예제</button><button id="garage">PC 주차장</button>
<button id="load">파일 열기</button><input type="file" id="file" hidden accept=".json,application/json">
<button id="rebase" hidden>사본에서 다시 시작</button><button id="next" hidden>선택 개정에서 새 검토</button><button id="toggle" aria-expanded="true">설정 접기</button><button id="stop" hidden>실행 중단</button><button id="close" aria-label="프로젝트 설계 닫기">닫기</button></header>
<div id="status" role="status" aria-live="polite"></div>
<main><aside><div id="settings">
<label>프로젝트명<input id="name" maxlength="100"></label>
<label>개정 번호<input id="revision" maxlength="32"></label>
<label>검토 방식<select id="strategy">
<option value="review">입력안 검토</option><option value="repair">기존 상세 자동 보완</option>
<option value="economy">단면·배근 물량 최적화</option><option value="manual">단면·배근 직접 지정</option>
<option value="seed">미배근 골조 초기 설계</option></select></label>
<p id="help"></p>
<div id="parking" hidden>
<label>설치 순서<select id="erection"><option value="floor">층별 거치와 합성</option><option value="combined">전 층 동시 거치</option></select></label>
<label>도면 및 산정 근거<textarea id="garageSource" maxlength="600" rows="3"></textarea></label>
<label>검토 범위<textarea id="garageScope" maxlength="600" rows="3"></textarea></label>
<small>판·보·기둥·벽체·접합 상세와 기초를 한 개정으로 검토합니다. 횡력 및 현장 조건은 따로 확인하세요.</small>
</div>
<div id="standardSettings"><label>해석법<select id="method"><option value="off">1차 탄성</option><option value="direct">직접 2차</option><option value="kds">직접 2차 · 강성·분할 반복</option></select></label>
<small id="methodNote"></small>
<label>하중 처리<select id="loadMode"><option value="external">모델 입력 하중 유지</option><option value="derive">층하중·자중 재산정</option></select></label>
<label>하중 산정 출처<textarea id="reference" rows="2" maxlength="550"></textarea></label>
<details><summary>설계 조건 및 적용 범위</summary>
<label>구조방식<input id="system" maxlength="120"></label>
<label>용도<input id="use" maxlength="120"></label>
<label>적용 기준과 판본<textarea id="standard" maxlength="500" rows="2"></textarea></label>
<label>도면 출처와 모델 차이<textarea id="drawing" maxlength="550" rows="3"></textarea></label>
<label>기타 가정과 적용 범위<textarea id="scope" rows="4" maxlength="550"></textarea></label>
<label>외부 하중 유지 근거<textarea id="external" rows="2" maxlength="550"></textarea></label>
<label>설계 변경 사유<textarea id="reason" rows="2" maxlength="250"></textarea></label>
</details>
<details><summary>최적화 범위</summary><label>한 번에 변경할 대상 수<input id="max" type="number" min="1" max="1000" step="1" value="64"></label>
<label>대상 부재명 · 한 줄에 하나<textarea id="targets" rows="2" placeholder="비워 두면 전체 검토"></textarea></label>
<label>불리해진 경우 추가 재해석<select id="retry"><option value="1">단면을 유지한 대안 1회</option><option value="0">첫 변경안에서 중지</option></select></label>
<small>특정 부재만 지정하면 독립기초는 자동 변경하지 않습니다. 연결된 상세와 하부 구조는 함께 재검토합니다.</small>
</details>
</div>
<p>원본 도면과 모델은 유지합니다. 변경은 이 창에서 사본으로 검토하고 저장합니다.</p>
</div>
<div class="actions"><progress id="progress" hidden max="100"></progress><button id="run" class="hot">설계 검토 실행</button></div>
</aside>
<div id="work">
<nav id="tabs" aria-label="설계 단계"><button data-view="overview">구조도</button><button data-view="loads">하중·해석</button>
<button data-view="edits">단면·배근</button><button data-view="results">검토 결과</button><button data-view="path">전달 경로</button>
<button data-view="paper">단비 계산서</button><select id="choice" aria-label="표시 및 저장할 개정" hidden></select></nav>
<section id="display"></section>
<div id="paper" hidden><iframe sandbox="allow-same-origin allow-modals" title="단비 프로젝트 구조계산서"></iframe></div>
</div></main>
<footer><small id="foot"></small><button id="request">입력 저장</button><button id="ledger">검토 기록</button>
<button id="copy">개정 사본 저장</button><button id="html">계산서 HTML</button><button class="hot" id="print">인쇄 · PDF</button></footer>
</div>`;
