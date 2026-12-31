import {resolveMaterialRecord} from '../../materials/registry.js';
import {stiffnessChanges} from '../../design/project/impacts.js';
import {grids} from './projectLayout.js';
import {fmt,label} from './projectLabels.js';

const modes={assumed:'가정',specified:'지정',verified:'확인 기재',provided:'입력',confirmed:'확인 기재',unknown:'미확정'};
const status=value=>value?label(modes,value):'근거 미입력';
const split=text=>String(text||'미입력').match(/[\s\S]{1,180}/gu)??['미입력'];

export function conditions(ctx){
 const {result:r,current:v,comment}=ctx;
 const m=v.model,c=r.context??{};
 const rows=[];
 function include(name,ref,text){
  for(const [i,piece] of split(text).entries())rows.push([i?name+' (계속)':name,i?'':ref,piece]);
 }
 include('프로젝트',c.revision||'R01',ctx.name);
 include('용도',c.use?'입력':'미입력',c.use);
 include('구조방식','설계 조건',c.system||v.coverage.projectProfile?.structuralSystem);
 include('적용 기준','판본·범위',c.standard);
 include('구조도','출처와 차이',c.drawing);
 include('검토 범위','입력 가정',c.scope);
 include('하중 출처',v.ledger.mode==='derive'?'재산정':'유지',v.ledger.reference);
 if(v.ledger.externalCases?.length)include('외력 근거','재사용',v.ledger.externalReference||v.ledger.reference);
 if(c.methodChange)include('해석법 변경','기존 → 선택',c.methodChange);
 if(c.parent)include('이전 개정','검토 식별값',c.parent);
 if(comment)include('설계자 기록','검토 메모',comment);
 for(const id of new Set(m.members.map(t=>t.matId))){
  const material=resolveMaterialRecord(m,id),s=material?.specification;
  const E=material?.elastic?.E;
  include('재료 '+id,status(s?.basisStatus),[material?.name||id,Number.isFinite(E)?'E = '+fmt(E,1)+' MPa':'',
    s?.reference,s?.edition,s?.note||material?.source?.note].filter(Boolean).join(' · '));
 }
 const soils=m.designDetails?.ground??[];
 if(!soils.length)include('지반','미입력','별도 지반 근거와 기초별 검토 필요');
 for(const g of soils)include('지반 '+g.id+'@'+g.version,status(g.basisStatus),
  [g.name,Number.isFinite(g.allowableBearing)?'입력 지내력 '+fmt(g.allowableBearing)+' kPa':'',g.sourceReference||g.sourceNote]
   .filter(Boolean).join(' · '));
 grids(ctx,1,'설계 조건과 자료의 범위','선택한 개정 기준',['항목','구분','근거와 가정'],rows,[21,17,62],
  '자료의 구분은 모델 및 사용자 입력을 표시합니다. 검토 메모는 계산 결과와 프로젝트 판정에 영향을 주지 않습니다. 지반 확인은 기초별 치수·반력의 일치 여부를 별도로 판단합니다.',28);
}

export function sectionRigidity(ctx){
 const rows=stiffnessChanges(ctx.result);
 if(!rows.length)return;
 grids(ctx,6,'단면 변경과 휨강성','전단면 · kN·㎡',['부재','이전 단면','이후 단면','이전 EIy','이후 EIy','이전 EIz','이후 EIz'],
  rows.map(({memberId,before:a,after:b})=>[memberId,a.sectionId,b.sectionId,fmt(a.EIy),fmt(b.EIy),fmt(a.EIz),fmt(b.EIz)]),
  [12,17,17,14,14,13,13],'재료 탄성계수와 단면 2차모멘트를 곱한 두 국부축의 값입니다. 조합별 유효강성과 직접 2차 효과는 해석 단계에서 적용합니다.');
}
