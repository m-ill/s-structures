// RC39 is an independently reassembled synthetic Book, not a mutation
// of the C38 evidence. Frame data and all loads follow the new sections.
// The scalar input contract cannot represent a combined raft, spatial
// returns or staggered cages. The linked path schedule is mandatory.
import {baseRcFrame} from '../rc31/profile.js';
import {RC31_PRELIMINARY} from '../rc31/model.js';
import {studyOptions} from '../rc31/rc35Models.js';
import {trial38} from '../rc31/rc38Model.js';
import {frameHash} from '../rc31/analysis.js';
import {validateModel} from '../../core/model.js';
import {rebarCatalogProduct,validateCatalogMaterial} from '../../materials/rebarProductCatalog.js';
import {resolveMaterialRecord,resolveSectionRecord} from '../../materials/registry.js';
import {practicalCommandFromRecord} from '../../modeling/practicalInputContract.js';
import {stagePracticalDesignInput as stage} from '../../modeling/practicalDesignInputs.js';
import {columns39,cage39} from './cage.js';
import {bars39,beamSchedule39} from './anchor.js';

export function need(ok,issue){
 if(!ok)throw Error('RC39_'+issue);
}
export const C39='960f63a3a64465842c4d345c699fcf5a587c3da05a429939081bc3b98161eadb';
export const detail39=Object.freeze({colB:900,cover:45.25,roofHead:120,embed:705,top:45});
export const dims39=Object.freeze([[250,695,265,690],[265,745,250,685],[250,755,295,690]].map(Object.freeze));
const mm=x=>Math.round(x*1e9)/1e12;
function product(designation){
 const p=rebarCatalogProduct({designation,diameter:Number(designation.slice(1))});
 const diameter=p.diameterMm/1000,area=p.areaMm2/1e6;
 return {designation,diameter,area,unitMassKgPerM:p.unitMassKgPerM,geometricArea:Math.PI*diameter**2/4};
}
function catalogue(b){
 const p=product(b.designation);
 need(Math.abs(p.diameter*1000-b.diameter)<1e-9&&Math.abs(p.area*1e6-b.area)<1e-8,'PRODUCT');
 return {...p,y:mm(b.y),z:mm(b.z),nominalArea:p.area};
}
function stageAll(m,channel,type,fn){
 const d=m.designDetails,records=d[channel];
 d[channel]=[];
 for(const row of records){
  fn(row);
  stage(m,practicalCommandFromRecord(type,row),[]);
 }
 need(d[channel].length===records.length,'COUNT_'+type);
}
export function trial39(){
 const {colB,cover,roofHead,embed,top}=detail39;
 const cfg={...RC31_PRELIMINARY,...studyOptions('R35'),columnWidth:mm(colB),roofHead:mm(roofHead)};
 for(const [id,v] of Object.entries(cfg.beamDimensions)){
  const sizes=dims39[Number(id[2])-1],i=id[1]==='Y'?2:id[3]==='1'&&sizes.length===6?4:0;
  v.B=sizes[i];v.H=sizes[i+1];
 }
 const m=baseRcFrame(cfg),template=trial38();
 m.analysisSettings=template.analysisSettings;m.links=[];
 for(const member of m.members){
  member.localAxis={roll:0,strongAxis:'z'};
  member.releases={i:'rigid',j:'rigid'};
 }
 const d=m.designDetails=template.designDetails;
 const members=new Map(m.members.map(v=>[v.id,v]));
 const heights=new Map(d.connections.map(j=>[j.nodeId,
  Math.max(...j.memberIds.filter(id=>id[0]==='B').map(id=>resolveSectionRecord(m,members.get(id).secId).params.H))]));
 const note='C39 검산용. 공간 배근·단부 갈고리는 C39 좌표표로 검토. 설계·제작 전송 금지.';
 const cols=columns39(),cage=cage39();
 need(cover===cage.cover&&colB===cage.width&&top===cage.roofCover,'CAGE');
 stageAll(m,'reinforcement','reinforcement-record',r=>{
  const id=r.memberId,c=id[0]==='C',member=members.get(id),axis=id[1];
  const h=heights.get(member.n2);
  r.sourceNote=note;
  if(c){
   const first=id[1]==='1',last=id[1]==='3';
   Object.assign(r.stirrups,product('D16'),{spacing:.09});
   r.cover=mm(cover);r.stirrupNominalAreaMm2=198.6;
   r.bars=cols.map(catalogue);
   r.anchorageStartCriticalX=mm(heights.get(member.n1)??0)/2;
   r.anchorageEndCriticalX=(first?3.6:3)-mm(h)/2;
   r.endSetbackStart=first?.085:0;r.endSetbackEnd=last?mm(top):0;
   r.startExtension=first?mm(embed+85):0;
   r.endExtension=last?mm(h/2+roofHead):0;
  }else{
   const bars=bars39(axis,Number(id[2]));
   r.bars=[0,1,8,9,2,3,4,5,6,7].map(i=>catalogue(bars[i]));
   r.stirrups.spacing=beamSchedule39(axis,colB).s/1000;
   r.anchorageStartCriticalX=mm(colB)/2;
   r.anchorageEndCriticalX=(axis==='X'?4.6:3.4)-mm(colB)/2;
   // Scalar reach is the projected far face. Hook geometry, through
   // continuity and actual available lengths are checked independently.
   for(const side of ['start','end'])if(r[side+'Extension']>0)
    r[side+'Extension']=mm(colB/2-cover-15.9)+r.cover;
  }
 });
 stageAll(m,'connections','connection-record',j=>{
  j.sourceNote=note;
  j.jointWidth=j.jointDepth=mm(colB);j.jointCover=mm(cover);
  j.jointPanelHeight=mm(heights.get(j.nodeId));
  const first=j.nodeId[1]==='1';
  Object.assign(j.reinforcement,product('D16'),{spacing:first?.1374:.138});
  j.jointFirstStart=j.jointFirstEnd=j.jointPanelHeight/2-(first?.3435:.345);
 });
 stageAll(m,'foundations','foundation-record',f=>{
  f.columnWidth=f.columnDepth=mm(colB);f.columnEmbedmentLength=mm(embed);f.columnDevelopmentAbove=.75;
  f.sourceNote='C39 비교용 독립기초. 하부근 연장 미달로 기각. 별도 전면기초 계산과 지반 검토 필요.';
 });
 for(const row of d.reinforcement)for(const k of ['bar','stirrup'])
  validateCatalogMaterial(row,k,resolveMaterialRecord(m,row[k+'MaterialId']));
 const v=validateModel(m);need(v.ok,'MODEL_'+JSON.stringify(v.errors.slice(0,2)));
 need(frameHash(m)===C39,'IDENTITY');
 return m;
}
