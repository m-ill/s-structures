import {applyDetail,details,detailFields,edits,reconcileDetails} from '../../design/garage/details.js';
import {checkRequest} from '../../design/project/contract.js';
import {esc} from '../../report/danb/reportKit.js';

const show=(x,code)=>code==='firstLayer'?(x?x.toUpperCase():'미지정'):x==null?'강성비 민감도':String(x);
function layerField(f,item) {
  const opts=[[null,'미지정 · X 가정'],['x','X 철근이 아래'],['y','Y 철근이 아래']];
  return '<label>'+esc(f.label)+'<select data-parameter="firstLayer">'+opts.map(([k,s])=>
    '<option value="'+(k??'')+'"'+(k===f.value?' selected':'')+'>'+s+'</option>').join('')+
    '</select></label>'+(item.layerNote?'<small>'+(Object.hasOwn(item.originalInputs??{},'firstLayer')?
      '최초 입력 기록 · 변경 방향은 미확인　':'최초 입력 기록　')+esc(item.layerNote)+'</small>':'');
}
export function renderDetails(g,index=0) {
  const entries=details(g);
  if(!entries.length)return '';
  const chosen=entries[index];
  if(!chosen)throw Error('상세 위치 확인');
  const {id,item,key}=chosen,changes=edits(g);
  const count=['beams','columns','slabs'].includes(key)?
    g.layout.levels.flatMap(l=>l[key]).filter(o=>o.calc===id).length:null;
  const desc=count==null?(item.diameter?'말뚝 지름 '+esc(item.diameter)+' mm · ':'')+item.piles.length+'본':
    '도면 부호로 직접 연결된 위치 '+count+'곳 · 경간별 검토에서 형식 재확인';
  const inputs=detailFields(chosen).map(f=>f.code==='firstLayer'?layerField(f,item):
    '<label>'+esc(f.label)+' ('+esc(f.unit)+')<input type="number" step="any" min="0" data-parameter="'+
    f.code+'" value="'+esc(f.value??'')+'"'+(f.code==='axialStiffnessKNm'?' placeholder="강성비 검토"':' required')+'></label>').join('');
  return '<h3>PC·중공판·말뚝기초 입력</h3><label>일람 또는 기초 위치<select id="pgSpec">'+entries.map((d,i)=>
    '<option value="'+i+'"'+(index===i?' selected':'')+'>'+d.title+'　'+esc(d.id)+
    (d.mark&&d.mark!==d.id?'　'+esc(d.mark):'')+(d.item.originalInputs?' · 변경':'')+'</option>').join('')+
    '</select></label><small>'+desc+'</small><div class="pg-inputs">'+inputs+'</div>'+
    '<p>상세와 JSON 편집 모두 연결된 모든 위치에 적용하고 원표 재현에는 최초 값을 유지합니다. 변경 건수는 상세 입력칸 기준입니다. JSON으로 바꾼 좌표·형상·배치와 하중은 개정 사본끼리 대조하세요. 원표나 일람 전체를 바꾸려면 파일 열기로 새 원본을 선택하세요. 처음 연 파일의 이력은 제공자가 작성한 값이므로 출처를 확인하세요.</p>'+
    '<button data-action="setSpec">상세 반영</button> <button data-action="resetSpec">편집 취소</button> '+
    '<button data-action="originalSpec"'+(!item.originalInputs?' disabled':'')+'>이 상세 복원</button>'+
    (changes.length?'<details open><summary>입력 변경 '+changes.length+'건</summary>'+
      changes.map(x=>'<p>'+esc(x.title+' '+x.id+' · '+x.label+'　'+show(x.before,x.code)+' → '+show(x.value,x.code)+' '+x.unit)+'</p>').join('')+'</details>':'');
}

export function saveDetail(draft,display,restore) {
  const index=Number(display.querySelector('#pgSpec').value);
  const values=restore?{}:Object.fromEntries([...display.querySelectorAll('[data-parameter]')].map(t=>{
    if(t.validity?.badInput)throw Error('입력 중인 숫자를 확인하세요.');
    const k=t.dataset.parameter;
    if(!t.required&&t.value==='')return [k,null];
    return [k,k==='firstLayer'?t.value:t.valueAsNumber];
  }));
  const garage=structuredClone(draft.req.garage);
  applyDetail(garage,index,restore?details(garage)[index].item.originalInputs??{}:values);
  checkRequest({...draft.req,garage});
  draft.req.garage=garage;
}

export function saveGarage(draft,text) {
  const garage=JSON.parse(text);
  reconcileDetails(draft.req.garage,garage);
  checkRequest({...draft.req,garage});
  draft.req.garage=garage;
  return garage;
}
