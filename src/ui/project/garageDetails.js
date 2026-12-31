import {applyDetail,details,detailFields,edits,reconcileDetails} from '../../design/garage/details.js';
import {checkRequest} from '../../design/project/contract.js';
import {esc} from '../../report/danb/reportKit.js';

const show=x=>x==null?'강성비 민감도':String(x);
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
  const inputs=detailFields(chosen).map(f=>
    '<label>'+esc(f.label)+' ('+esc(f.unit)+')<input type="number" step="any" min="0" data-parameter="'+
    f.code+'" value="'+esc(f.value??'')+'"'+(f.code==='axialStiffnessKNm'?' placeholder="강성비 검토"':' required')+'></label>').join('');
  return '<h3>PC·중공판·말뚝기초 입력</h3><label>일람 또는 기초 위치<select id="pgSpec">'+entries.map((d,i)=>
    '<option value="'+i+'"'+(index===i?' selected':'')+'>'+d.title+'　'+esc(d.id)+
    (d.mark&&d.mark!==d.id?'　'+esc(d.mark):'')+(d.item.originalInputs?' · 변경':'')+'</option>').join('')+
    '</select></label><small>'+desc+'</small><div class="pg-inputs">'+inputs+'</div>'+
    '<p>상세와 JSON 편집 모두 연결된 모든 위치에 적용하고 원표 재현에는 최초 값을 유지합니다. 원표나 일람 전체를 바꾸려면 파일 열기로 새 원본을 선택하세요. 처음 연 파일의 이력은 제공자가 작성한 값이므로 출처를 확인하세요.</p>'+
    '<button data-action="setSpec">상세 반영</button> <button data-action="resetSpec">편집 취소</button> '+
    '<button data-action="originalSpec"'+(!item.originalInputs?' disabled':'')+'>이 상세 복원</button>'+
    (changes.length?'<details open><summary>입력 변경 '+changes.length+'건</summary>'+
      changes.map(x=>'<p>'+esc(x.title+' '+x.id+' · '+x.label+'　'+show(x.before)+' → '+show(x.value)+' '+x.unit)+'</p>').join('')+'</details>':'');
}

export function saveDetail(draft,display,restore) {
  const index=Number(display.querySelector('#pgSpec').value);
  const values=Object.fromEntries([...display.querySelectorAll('[data-parameter]')].map(t=>[
    t.dataset.parameter,t.value===''&&!t.required?null:t.valueAsNumber]));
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
