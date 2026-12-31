// Practice input only. Use terminal details from the existing design example
// as a library for ONE new bay. No project command infers a role from these IDs.
import {createRc31Model} from '../design/rc31/model.js';
import {validateModel,migrateToCurrent} from '../core/model.js';

export function projectBay({span=5.4,depth=4.2,height=3.6,dead=7,live=3,planar=false,coefficient=.12}={}) {
 const model=createRc31Model(),d=model.designDetails;
 const find=(key,id)=>structuredClone(d[key].find(r=>r.id===id));
 const positions=[[0,0],[span,0],...planar?[]:[[0,depth],[span,depth]]];
 const name=idx=>'P'+(idx+1),base=idx=>'A'+(idx+1),top=idx=>'T'+(idx+1);
 const nodes=[],members=[],reinforcement=[],connections=[],foundations=[];
 const note='단층 연습 골조 · 가정 상세. 실물 설계자료 및 승인 도면과 구분.';
 function member(id,n1,n2,prototype,opposite,length,offset){
  const m=structuredClone(model.members.find(m=>m.id===prototype));
  members.push({...m,id,n1,n2});
  const r=find('reinforcement','R-'+prototype),end=find('reinforcement','R-'+opposite);
  const pitch=length/Math.ceil(length/r.stirrups.spacing-1e-9);
  Object.assign(r,{id:'R-'+id,name:id+' 배근',sourceNote:note,memberId:id,
    anchorageEndCriticalX:length-offset,endExtension:end.endExtension,endSetbackEnd:end.endSetbackEnd,
    tieFirstStart:pitch/2,tieFirstEnd:pitch/2});
  r.stirrups.spacing=pitch;
  reinforcement.push(r);
 }
 for(const [i,[x,y]] of positions.entries()){
  nodes.push({id:base(i),x,y,z:0,support:'fixed'},{id:top(i),x,y,z:height});
  member(name(i),base(i),top(i),'C100','C300',height,planar?.42:.35);
  const f=find('foundations','F-N000');
  foundations.push({...f,id:'F-'+base(i),name:base(i)+' 독립기초',sourceNote:note,nodeId:base(i),columnMemberId:name(i),
    differentialPeerIds:positions.flatMap((_,j)=>i===j?[]:['F-'+base(j)+'@1'])});
 }
 member('G1',top(0),top(1),'BX10','BX10',span,.3125);
 if(!planar){
  member('G2',top(2),top(3),'BX12','BX12',span,.3125);
  member('G3',top(0),top(2),'BY100','BY101',depth,.3125);
  member('G4',top(1),top(3),'BY110','BY111',depth,.3125);
 }
 for(const node of positions.keys()){
  const id=top(node),memberIds=members.filter(m=>m.n1===id||m.n2===id).map(m=>m.id);
  connections.push({...find('connections','J-N300'),id:'J-'+id,name:id+' 접합부',sourceNote:note,
    nodeId:id,memberIds,columnMemberId:name(node)});
 }
 Object.assign(d,{reinforcement,connections,foundations,profiles:[]});
 d.ground[0].name='검증용 가정 지반';
 const patterns=['D','L',...coefficient?(planar?['EX']:['EX','EX-NEG','EY','EY-NEG']):[]];
 const cases=model.loadCases.filter(c=>patterns.includes(c.id));
 const combinations={'D-ONLY':{D:1},'SLS-DL':{D:1,L:1},'ULS-G':{D:1.2,L:1.6}};
 for(const k of patterns.slice(2))combinations['ULS-'+k]={D:1.2,L:1,[k]:1};
 const loadCombinations=Object.entries(combinations).map(([id,factors])=>({
  id,name:id,type:id.startsWith('ULS-')?'strength':'service',factors}));
 Object.assign(model,{nodes,members,loadCases:cases,loadCombinations,loads:[],
  meta:{projectId:'training-bay'},projectName:planar?'RC 단층 문형 골조':'RC 단층 골조 · 연습',
  diaphragms:planar?[]:[{...model.diaphragms[0],nodeIds:positions.map((_,i)=>top(i))}]});
 model.analysisSettings.pDeltaMethod='off';
 model.analysisCases=loadCombinations.map(({id})=>({id:'A-'+id,name:id,kind:'static',settings:{comboId:id,pDeltaMethod:'off'}}));
 model.stories=[];
 const normalized=migrateToCurrent(model);
 const {errors}=validateModel(normalized);
 if(errors.length)throw Error('BAY_INPUT '+JSON.stringify(errors.slice(0,2)));
 return {model:normalized,basis:{mode:'derive',reference:'연습용 슬래브 포함 면하중 · 질량은 지상부 고정하중',
  deadCase:'D',unitWeight:24,slab:.15,roofHead:0,
  floors:[{z:height,area:span*depth,dead,variableCase:'L',variable:live,axis:'x'}],
  ...(coefficient?{seismic:{x:coefficient,...planar?{}:{y:coefficient}}}:{})}};
}
