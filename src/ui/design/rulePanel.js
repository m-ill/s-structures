import {esc} from '../../report/danb/reportKit.js';
import {validDeepBeam} from '../../design/engine/deepInput.js';
import {setMemberRule} from './form.js';

const rcLabels={b:'폭',h:'높이',top:'상부 수',bottom:'하부 수',side:'측면 수',diameter:'주근 호칭',
  tie:'띠 호칭',spacing:'띠 간격',cover:'피복'};
const select=(field,title,choices,initial)=>'<label>'+esc(title)+'<select name="'+field+'">'+
  Object.entries(choices).map(([value,label])=>'<option value="'+value+'"'+(value===initial?' selected':'')+
    '>'+esc(label)+'</option>').join('')+'</select></label>';
const dimension=(key,title,initial)=>'<label>'+title+'<input type="number" step="any" min="1" max="100000" name="'+
  key+'" value="'+esc(initial??'')+'"></label>';

function beamFields(d={}){
  return select('load','깊은 보 하중 경로',{'':'미지정 · 형상과 전단 상한만 선별',uniform:'단순지지 · 등분포',
    midpoint:'단순지지 · 중앙 집중',point:'단순지지 · 단일 집중','cantilever-uniform':'i단 고정 캔틸레버 · 등분포'},d.load)+
    '<fieldset id="beamPath"><legend>스트럿·타이 모델</legend><div class="pair">'+
    select('axis','전단 방향',{y:'국부 y',z:'국부 z'},d.axis)+
    select('loadedFace','재하 면',{positive:'양의 면 → 음의 방향',negative:'음의 면 → 양의 방향'},d.loadedFace)+
    dimension('supportMm','지점 폭 (mm)',d.supportMm)+dimension('loadMm','재하판 폭 (mm)',d.loadMm)+
    '</div>'+
    '<small>전폭 지압을 가정합니다. 단순보는 양쪽 지점 중심 간 거리에서 지점 폭을 뺍니다. 캔틸레버의 길이는 고정단 면에서 자유단까지입니다.</small>'+
    select('web','복부 보강',{distributed:'수직·수평 분포근',crossing:'스트럿을 가로지르는 수직근'},d.web)+
    dimension('developmentMm','확장 절점 경계 밖 순직선 정착길이 (mm)',d.developmentMm)+
    '<small>양 지점 중 짧은 쪽을 입력하세요. 확인되지 않은 길이는 비워 둡니다.</small>'+
    select('anchor','정착부 횡철근',{unconfined:'횡철근 기여 미산입', 'matching-hoops':'동일한 폐쇄근이 정착부까지 연속'},d.anchor)+
    '<small>정착 전 구간에서 같은 두 다리가 쪼갬면을 가로지르는 경우에만 기여를 반영하세요.</small></fieldset>';
}
function steelFields(s,rule){
  if(s.shape==='H')return select('warping','단부 뒴 조건 (i → j)',{unknown:'확인 전',free:'양단 자유',
    restrained:'양단 구속','fixed-free':'구속 → 자유','free-fixed':'자유 → 구속'},rule.warping)+
    '<small>절점 회전과 뒴 구속은 서로 다릅니다. 뒴 응력은 부재 단위로 계산합니다.</small>';
  return select('fabrication','강관 종류와 제작법',{unknown:'확인 전',erw:'전기저항용접 (ERW)',saw:'서브머지드 아크용접 (SAW)',
    ...(s.shape==='BOX'?{'built-up':'조립 상자형 · 참고'}:{}),nominal:'공칭두께 대조 · 참고'},rule.fabrication)+
    '<small>제작법이 불명확한 각형강관은 0.93t를 가정합니다. 조립 상자형과 공칭두께 대조는 적용성 확인이 필요합니다.</small>';
}

export function editRule(dialog,form,index,refresh) {
  const s=form.rows[index],rule=form.rules.find(r=>r.id===s.id)??{};
  const beam=s.fc&&s.kind==='beam';
  const locks=Object.entries(s.fc?rcLabels:{sectionId:'강재 단면'}).map(([key,name])=>
    '<label><input type="checkbox" data-field="'+key+'"'+(rule.locks?.includes(key)?' checked':'')+'>'+name+'</label>');
  dialog.innerHTML='<form><h2 id="ruleTitle">'+esc(s.id)+' · 부재 조건</h2>'+
    '<fieldset><legend>변경하지 않을 항목</legend><div>'+locks.join('')+'</div></fieldset>'+
    '<small>전체 잠금과 저장된 상세의 제약이 우선합니다. 대칭 탐색에서는 상부 또는 하부 개수를 잠그면 양쪽을 같게 유지합니다.</small>'+
    (beam?beamFields(rule.deepBeam):s.fc?'':steelFields(s,rule))+
    '<p role="alert"></p><div class="actions"><button type="button">취소</button><button type="submit" class="main">조건 적용</button></div></form>';
  const editor=dialog.querySelector('form'),input=name=>editor.elements.namedItem(name);
  editor.querySelector('[type=button]').onclick=()=>dialog.close();
  if(beam){
    const update=()=>{
      const type=input('load').value,point=['midpoint','point'].includes(type);
      const options=dialog.querySelector('#beamPath');
      options.hidden=options.disabled=!type;
      input('supportMm').required=!!type;
      input('loadMm').parentElement.hidden=input('loadMm').disabled=!point;
      input('loadMm').required=point;
    };
    input('load').onchange=update;
    update();
  }
  const fail=message=>{editor.querySelector('[role=alert]').textContent=message;};
  editor.onsubmit=e=>{
    e.preventDefault();
    if(beam){
      let value;
      if(input('load').value){
        value=Object.fromEntries(['axis','load','web','anchor','loadedFace'].map(k=>[k,input(k).value]));
        for(const k of ['supportMm','loadMm','developmentMm'])if(!input(k).disabled&&input(k).value)
          value[k]=Number(input(k).value);
        if(!validDeepBeam(value))return fail('하중과 지점, 정착 조건을 확인하세요.');
        const clear=s.length-(value.load==='cantilever-uniform'?0:value.supportMm/1000);
        const fixed=form.fixed?s.clearLength:rule.clearLength;
        if(clear<.01||fixed!=null&&Math.abs(clear-fixed)>1e-8)
          return fail('지점 폭과 입력 순경간이 맞지 않습니다.');
      }
      setMemberRule(form,index,'deepBeam',value);
    }else if(!s.fc){
      const key=s.shape==='H'?'warping':'fabrication',v=input(key).value;
      setMemberRule(form,index,key,v==='unknown'?undefined:v);
    }
    const locks=[...editor.querySelectorAll('[data-field]:checked')].map(x=>x.dataset.field);
    setMemberRule(form,index,'locks',locks.length?locks:null);
    dialog.close();
    refresh();
  };
  dialog.showModal();
}
