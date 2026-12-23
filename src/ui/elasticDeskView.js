// Fixed markup only. Labels from the active model are inserted with textContent.
export const deskMarkup = `
<style>
:host{display:block;height:100%;font:13px/1.5 "Malgun Gothic",system-ui,sans-serif;color:#172e42}
*{box-sizing:border-box}button,input,select,textarea{font:inherit;color:inherit}
button{border:1px solid #c1ccd7;background:white;border-radius:6px;padding:7px 12px;cursor:pointer;font-weight:600}
button:hover{border-color:#2a6592;background:#eff6fb}button:disabled{opacity:.48;cursor:default}
button:focus-visible,input:focus-visible,select:focus-visible,textarea:focus-visible{outline:3px solid #3883b5;outline-offset:2px}
button.primary{background:#104875;color:#fff;border-color:#104875}
section{display:grid;grid-template-rows:auto minmax(0,1fr);height:100%}
header{display:flex;gap:8px;align-items:center;flex-wrap:wrap;padding:12px 16px;border-bottom:1px solid #dce3eb}
header b{font-size:16px;letter-spacing:-.3px;margin-right:auto}header span{color:#4b6177;font-size:12px}
main{display:grid;grid-template-columns:288px minmax(0,1fr);min-height:0}
aside{overflow:auto;padding:16px;overscroll-behavior:contain;background:#fff}
fieldset{border:0;padding:0;margin:0;min-width:0}
label{display:block;font-weight:600;margin:0 0 12px}select,input,textarea{display:block;font-weight:400;background:white;width:100%;min-width:0;margin-top:4px;padding:7px;border:1px solid #b6c4d0;border-radius:5px}
select{max-width:100%;text-overflow:ellipsis}textarea{resize:vertical;min-height:70px;white-space:pre-wrap}
.pair{display:grid;grid-template-columns:1fr 1fr;gap:8px}.wide{width:100%;margin-bottom:9px}
#filters{margin:0 0 12px}#filters summary{margin-bottom:8px}
hr{border:0;border-top:1px solid #dde5ec;margin:14px 0}
small,p{display:block;color:#506679;font-size:12px;line-height:1.6;margin:5px 0 12px;word-break:keep-all;overflow-wrap:anywhere}
#status{border-left:3px solid #28795c;background:#eef7f2;padding:10px;color:#17563d;font-weight:600;margin:10px 0;white-space:pre-line}
#status.error{background:#fff3ea;color:#8e370e;border-color:#c65721}
#status.warning{background:#fff7e3;color:#7c4a06;border-color:#bc7b19}
#status.working{background:#edf4fc;color:#104875;border-color:#21699f}
details{margin:12px 0}summary{font-weight:bold;cursor:pointer}#request{font:11px/1.5 Consolas,monospace}
#paper{position:relative;overflow:hidden;min-width:0;background:#dce3ea}
iframe{border:0;background:#fff;transform-origin:left top;display:block}
#empty{position:absolute;inset:0;display:grid;align-content:center;justify-items:center;gap:14px;padding:20px;text-align:center;color:#41576a}
#empty b{font-size:17px}#empty span{max-width:360px;word-break:keep-all}
[hidden]{display:none!important}
@media(max-width:780px){main{grid-template-columns:minmax(0,1fr);grid-template-rows:minmax(148px,38%) minmax(0,1fr)}header{padding:9px;gap:5px}header span{display:none}header button{padding:5px 7px;font-size:12px}header b{font-size:14px}aside{padding:12px}label{margin-bottom:8px}}
</style>
<section>
<header><b>탄성해석 계산서</b><span id="count"></span>
  <button id="save" disabled>HTML 저장</button><button id="print" class="primary" disabled>인쇄 · PDF</button><button id="close" aria-label="계산서 닫기">닫기</button>
</header>
<main>
<aside>
  <button id="rc31" class="wide" style="margin:0 0 12px">3층 RC 설계 · 자동보완</button>
  <label>해석 결과<select id="mode">
    <option value="static">정적 · 1차 / 2차</option><option value="modal">고유진동</option><option value="buckling">선형 좌굴</option>
    <option value="responseSpectrum">응답스펙트럼</option><option value="linearTha">선형 시간이력</option>
  </select></label>
  <fieldset id="static">
    <label>해석 기록과 하중조합<select id="source"></select></label>
    <small>선택한 한 조합의 결과를 표시합니다. 같은 조합의 1차와 2차 결과를 구분합니다.</small>
  </fieldset>
  <fieldset id="eigen" hidden>
    <label>해석 케이스와 기록<select id="eigenSource"></select></label>
    <label>형상 표시 모드<select id="eigenMode"></select></label>
    <small>전체 모드 목록과 선택한 모드의 상대 형상을 표시합니다. 형상 크기는 실제 변위를 뜻하지 않습니다.</small>
  </fieldset>
  <fieldset id="dynamic" hidden>
    <label>해석 조건<select id="case"></select></label>
    <div id="settings">
      <label>질량원<select id="mass"></select></label>
      <label>요청 모드 수<input id="modes" type="number" min="1" step="1" max="48" value="6"></label>
      <div id="rsa">
        <label>모드 조합<select id="method"><option>CQC</option><option>SRSS</option></select></label>
        <small id="spectrum"></small>
      </div>
      <div id="history">
        <label>해석 방법<select id="integration"><option value="modal">모드중첩</option><option value="direct">직접적분</option></select></label>
        <div class="pair"><label>방향<select id="direction"><option value="x">X</option><option value="y">Y</option><option value="z">Z</option></select></label>
          <label>간격 (s)<input id="dt" type="number" min="0" step="any" placeholder="시간 간격"></label></div>
        <div class="pair"><label>단위<select id="unit"><option value="m/s2">m/s²</option><option value="g">g</option></select></label>
          <label>감쇠비 (%)<input id="damping" type="number" min="0" max="100" step="any" value="5"></label></div>
        <label>감쇠 모형<select id="dampingType"><option value="modal">모드 감쇠</option><option value="rayleigh">Rayleigh 감쇠</option></select></label>
        <label>입력 형식<select id="seriesFormat"><option value="values">가속도만 입력</option><option value="pairs">시간 (s), 가속도 · 두 열</option></select></label>
        <label>지반 가속도 기록<textarea id="accelerations" maxlength="64000" placeholder="시간 순으로 쉼표, 공백 또는 줄바꿈으로 구분"></textarea></label>
        <small id="motionHint">선택한 단위로 같은 시간 간격의 가속도를 입력하세요.</small>
      </div>
    </div>
    <details id="filters"><summary>응답 위치와 범위</summary>
      <label>부재 단면 위치 (0~1)<input id="station" type="number" min="0" max="1" step="any" placeholder="생략 시 양단 중 절댓값 최대"></label>
      <label id="stepLabel">시점 번호 (0부터)<input id="step" type="number" min="0" step="1" placeholder="생략 시 시점별 최대 절댓값"></label>
      <label>출력 대상<select id="entities"><option value="standard">부재력과 지점 반력</option><option value="all">부재력, 반력, 절점 변위</option><option value="nodes">절점 변위만</option><option value="supports">지점 반력만</option><option value="links" id="linkOption" hidden>링크 기본력만</option></select></label>
    </details>
    <small>현재 입력을 복사해 별도로 계산합니다. 구조 모델과 저장한 해석 기록은 바뀌지 않습니다.</small>
  </fieldset>
  <label id="memberField"><span id="memberLabel">상세 부재</span><select id="member"></select></label>
  <div id="actions" hidden>
    <button id="compute" class="primary wide">동적 응답 계산</button>
    <button id="stop" class="wide" hidden>계산 중단</button>
    <div id="paging" class="pair" hidden><button id="prev">이전 범위</button><button id="next">다음 범위</button></div>
  </div>
  <p id="status" role="status" aria-live="polite"></p>
  <div class="pair"><button id="reload">다시 읽기</button><button id="setup">해석 설정</button></div>
  <hr>
  <b>AI · 단비 연동</b>
  <p>현재 모델과 결과에 연결된 조회 요청입니다. 다른 프로젝트나 수정 전 결과는 다시 조회해야 합니다.</p>
  <button id="json" class="wide" disabled>해석 데이터 저장 (JSON)</button>
  <details id="api"><summary>AI 도구 요청 보기</summary>
    <textarea id="request" rows="8" readonly aria-label="AI 도구 요청"></textarea>
    <button id="copy" class="wide">요청 복사</button>
  </details>
  <small>단비 구조설계 도우미 1.8.0 · A4<br>평형 검산과 부재 설계 승인은 별도입니다.</small>
</aside>
<div id="paper">
  <div id="empty"><b>탄성해석 계산서</b><span id="hint"></span></div>
  <iframe title="단비 탄성해석 계산서 미리보기" sandbox="allow-same-origin allow-modals" hidden></iframe>
</div>
</main>
</section>`;
