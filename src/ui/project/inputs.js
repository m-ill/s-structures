import {deriveStories} from '../../core/storyModel.js';
import {inferLoadCaseFamily} from '../../loads/loadCaseMetadata.js';
import {projectChangeTargets,projectFoundationTargets} from '../../design/project/changes.js';
import {requireProject as ensure} from '../../design/project/contract.js';
import {esc} from '../../report/danb/reportKit.js';
import {fmt,label,expression,purposes} from '../../report/danb/projectLabels.js';

export const options=(pairs,value)=>pairs.map(([v,text])=>'<option value="'+esc(v)+'"'+(v===value?' selected':'')+'>'+esc(text)+'</option>').join('');
export const grid=(head,rows,raw=false)=>'<div class="grid"><table><thead><tr>'+
 head.map(h=>'<th>'+esc(h)+'</th>').join('')+'</tr></thead><tbody>'+
 rows.map(row=>'<tr>'+row.map(v=>'<td>'+(raw?v:esc(v))+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>';
const field=(name,v,text,type='number')=>'<input data-field="'+name+'" aria-label="'+esc(text)+'" type="'+type+'"'+
 (type==='number'?' min="0" step="any"':'')+' value="'+esc(v??'')+'">';
const choices=(id,value,pairs,text)=>'<select data-field="'+id+'" aria-label="'+esc(text)+'">'+options(pairs,value)+'</select>';
const hint=x=>'<p>'+esc(x)+'</p>';

export function loadDraft(model){
 const cases=model.loadCases.filter(c=>c.enabled!==false);
 const pick=k=>cases.find(c=>inferLoadCaseFamily(c)===k)?.id;
 return {mode:'derive',reference:'',deadCase:pick('D')||'',slab:null,unitWeight:null,roofHead:0,
  floors:deriveStories(model).map(s=>({z:s.topZ,area:null,dead:null,variableCase:pick('L')??null,variable:0,axis:'all'}))};
}
export function loadEditor(model,basis,seedRequest){
 const l=basis,cases=model.loadCases.filter(c=>c.enabled!==false);
 let html='<h2>하중 산정과 조합</h2>';
 if(l.mode==='derive'){
  const live=[['','없음'],...cases.filter(c=>['L','Lr','S','R'].includes(inferLoadCaseFamily(c))).map(c=>[c.id,c.id])];
  const dead=cases.filter(c=>inferLoadCaseFamily(c)==='D').map(c=>[c.id,c.id]);
  const fields=[['unitWeight','단위중량 kN/㎥'],['slab','슬래브 두께 m'],['roofHead','기둥 상단 연장 m']];
  html+=hint('총 고정하중에는 슬래브가 포함됩니다. 부가 고정하중에는 슬래브 자중을 더합니다. 저장한 입력을 다시 열어 하중을 수정하면 기존 조건과 새 조건을 모두 계산합니다.')+
   '<div class="bar"><label>고정하중'+choices('deadCase',l.deadCase,dead,'고정하중 케이스')+'</label>'+
   fields.map(([k,text])=>'<label>'+text+field(k,l[k],text)+'</label>').join('')+'</div>'+
   grid(['표고 m','면적 ㎡','고정 기준','D kN/㎡','변동','kN/㎡','질량비','분담 방향'],
    l.floors.map((r,i)=>{
     const index='floors.'+i+'.',name=(i+1)+'층 ',key=Object.hasOwn(r,'superimposed')?'superimposed':'dead';
     return [fmt(r.z),field(index+'area',r.area,name+'면적'),choices(index+'pressure',key,[['dead','총량'],['superimposed','부가']],name+'고정 기준'),
      field(index+key,r[key],name+'고정'),choices(index+'variableCase',r.variableCase||'',live,name+'변동하중'),
      field(index+'variable',r.variable??0,name+'변동'),field(index+'massFactor',r.massFactor??0,name+'질량 참여율'),
      choices(index+'axis',r.axis??'all',[['all','전체'],['x','X'],['y','Y']],name+'분담 방향')];
    }),true)+hint('질량비는 변동하중의 참여율 0~1입니다. 방향을 고르면 해당 보의 길이 비율로 면적을 배분합니다. 보별 입력이 있으면 그 값을 사용합니다.');
  const strips=l.floors.flatMap((r,i)=>(r.strips||[]).map((s,j)=>{
   const k='floors.'+i+'.strips.'+j+'.',n=s.memberId;
   return [i+1,esc(n),field(k+'area',s.area,n+' 부담면적'),field(k+'variable',s.variable,n+' 변동 면압')];
  }));
  html+=(strips.length?'<h3>보별 부담면적</h3>'+hint('보별 면압을 비워 두면 해당 층의 변동하중을 사용합니다.')+
    grid(['층','보','면적 ㎡','변동 면압 kN/㎡'],strips,true):'')+
   '<h3>횡력 산정</h3>'+hint('모델의 지진·풍하중 패턴에만 적용합니다. X 풍압은 Y 폭, Y 풍압은 X 폭에 적용합니다. 입력하지 않은 패턴은 기존 외력을 유지하고 별도 확인합니다.')+
   '<div class="cards">'+[['seismic.x','X 지진계수'],['seismic.y','Y 지진계수'],['wind.x','X 풍압 kN/㎡'],['wind.y','Y 풍압 kN/㎡'],
    ['wind.widthX','X 방향 폭 m'],['wind.widthY','Y 방향 폭 m']].map(([key,title])=>{
     const [g,k]=key.split('.');
     return '<label>'+title+field(key,l[g]?.[k],title)+'</label>';
    }).join('')+'</div>'+
   '<details><summary>산정 입력 전체 · 보별 면적 지정</summary>'+hint('상세 입력을 바꾸고 적용하세요. 각 층의 strips 배열에 memberId와 area를 지정할 수 있습니다.')+
    '<textarea rows="13" id="json" spellcheck="false" aria-label="산정 입력 JSON">'+esc(JSON.stringify(l,null,2))+
    '</textarea><button data-action="basis">상세 입력 적용</button> <button data-action="undoBasis">변경 취소</button></details>';
 }else{
  const policy=seedRequest?.analysis?.selfWeight??model.meta?.sstructuresDesignAssumptions?.review?.analysis?.selfWeight;
  const weight=policy==='add'?'기존 부재 설계 설정에 따라 자동 자중 추가 예정':policy==='delta'?'단면 변경 시 자중 증감분만 반영':
   model.analysisSettings.includeSelfWeight?'모델의 자동 자중 적용':'자동 자중 미적용';
  html+='<div class="callout">모델의 기존 하중 '+model.loads.length+'건을 유지합니다. '+weight+
   '. 하중 산정 출처와 외력 재사용 근거를 입력해 주세요.</div>';
  if(!model.analysisSettings.includeSelfWeight&&policy!=='add')html+=hint('외부 고정하중에 부재 자중이 포함된 경우, 단면 변경 후 새 자중의 확인이 필요합니다.');
 }
 return html+'<h3>모델에 선언한 조합</h3>'+grid(['조합','검토 용도','계수와 케이스'],model.loadCombinations.map(c=>[c.id,c.enabled===false?'제외':label(purposes,seedRequest?.analysis?.comboTypes?.[c.id]??c.type),expression(c)]));
}

export function updateBasis(basis,input){
 const parts=input.dataset.field.split('.'),key=parts.pop();
 let obj=basis;
 for(const k of parts){
  ensure(!['__proto__','constructor','prototype'].includes(k),'PROJECT_LOAD_FIELD');
  if(obj[k]==null)obj[k]={};
  obj=obj[k];
 }
 ensure(!['__proto__','constructor','prototype'].includes(key),'PROJECT_LOAD_FIELD');
 if(key==='pressure'){
  const prior=input.value==='dead'?'superimposed':'dead';
  if(prior in obj){delete obj[prior];obj[input.value]=null;}
  return true;
 }
 const empty=input.value==='';
 if(input.type==='number'){
  if(empty&&(['wind','seismic'].includes(parts[0])||parts.includes('strips')&&key==='variable')){
   delete obj[key];
   if(!Object.keys(obj).length)delete basis[parts[0]];
  }else obj[key]=empty?null:input.valueAsNumber;
 }else obj[key]=empty&&key==='variableCase'?null:input.value;
 return false;
}

const sizeKeys=['B','H','barSize','sideBarSize','topCount','bottomCount','yCount','zCount'];
export function editState(model,changes=[]){
 const members=projectChangeTargets(model).map(t=>!t.barSize&&t.mainBarSize?
  {...t,barSize:t.mainBarSize,barSizeEditable:t.separateMainEditable}:t);
 const targets=[...members,...projectFoundationTargets(model)];
 const edited=targets.map(t=>changes.find(c=>t.foundationId?c.foundationId===t.foundationId:c.memberId===t.memberId));
 ensure(changes.length===edited.filter(Boolean).length&&changes.every(c=>edited.includes(c)),'PROJECT_CHANGE_TARGET');
 return {targets,edited:structuredClone(edited)};
}
// Explicit user edits are independent. A saved recipe with only barSize
// uses the engine's coupled convention, so show its actual side diameter.
const sideSize=(t,c)=>c?.sideBarSize??(c?.barSize&&c.barSize!==t.barSize&&t.sideBarSize?c.barSize:t.sideBarSize);
export function changeEditor(draft){
 const data=draft.targets.map((t,i)=>{
  const change=draft.edited[i],id=t.foundationId??t.memberId;
  return [t,i,change,id];
 });
 const control=(t,i,c,k)=>{
  const v=k==='sideBarSize'?sideSize(t,c):c&&Object.hasOwn(c,k)?c[k]:t[k],bar=['barSize','sideBarSize'].includes(k);
  const key=t.foundationId??t.memberId;
  if(!t.eligible||t[k]==null||bar&&!t[k+'Editable']||k==='barSize'&&t.sideBarSize&&!t.sideBarSizeEditable)
   return esc(v??'—');
  const attrs=' aria-label="'+esc(key+' '+k)+'" data-item="'+i+'" data-key="'+k+'" class="'+(v===t[k]?'':'edited')+'"';
  return bar?'<select'+attrs+'>'+options(t[k+'s'].map(x=>[x,'D'+x]),v)+'</select>':
   '<input'+attrs+' type="number" min="1" step="any" value="'+esc(v??'')+'">';
 };
 const members=data.filter(([t])=>!t.foundationId),feet=data.filter(([t])=>t.foundationId);
 let html='<h2>단면과 배근 조건</h2>'+hint('치수와 간격은 mm입니다. 기둥은 모서리를 포함한 면별 개수입니다. 편집을 시작하면 직접 지정으로 전환합니다.')+
  hint('주근과 측면근 호칭은 각각 지정합니다. 구간·이음·정착·횡보강을 유지할 수 있는 부재만 편집하며 변경한 상세는 개정을 추가합니다.');
 if(members.length)html+=grid(['부재','역할','B','H','주근','측면근','상부','하부','Y면','Z면','상세'],
  members.map(([t,i,c,id])=>[esc(id),t.role==='beam'?'보':t.role==='column'?'기둥':'기타',
   ...sizeKeys.map(k=>control(t,i,c,k)),t.eligible?(t.regionCount+'구간'):esc(t.reason)]),true);
 if(feet.length)html+='<h3>기초 하부근 간격</h3>'+grid(['기초','지점','B 방향','L 방향','상세'],
  feet.map(([t,i,c,id])=>[esc(id),esc(t.nodeId),control(t,i,c,'bottomSpacingB'),control(t,i,c,'bottomSpacingL'),t.eligible?'편집 가능':esc(t.reason)]),true);
 if(!members.some(([t])=>t.eligible))html+='<div class="attention">수정 가능한 기존 배근이 없습니다. 미배근 골조는 초기 설계를 선택하고, 연결 상세가 있는 모델은 상세 입력을 먼저 확인하세요.</div>';
 return html+'<button data-action="resetEdits">직접 변경 지우기</button>';
}
export function editTarget(draft,input){
 const {item,key}=input.dataset,t=draft.targets[+item],v=input.value===''?null:Number(input.value);
 const record=draft.edited[+item]??(t.foundationId?{foundationId:t.foundationId}:{memberId:t.memberId});
 if(key==='barSize'&&t.sideBarSizeEditable)record.sideBarSize=sideSize(t,record);
 if(t[key]===v&&!(key==='sideBarSize'&&record.barSize&&record.barSize!==t.barSize))delete record[key];else record[key]=v;
 if(key==='barSize'&&v===t.barSize&&record.sideBarSize===t.sideBarSize)delete record.sideBarSize;
 input.classList.toggle('edited',t[key]!==v);
 draft.edited[+item]=Object.keys(record).some(k=>![ 'reason','memberId','foundationId'].includes(k))?record:null;
}
