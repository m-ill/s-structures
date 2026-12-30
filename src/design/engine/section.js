import {barLayout,depths,dimensions,inputIssue} from './sectionLayout.js';
import {detailRows,missing} from './sectionDetail.js';
import {flexuralMinimum,shear,strength,torsion} from './sectionForces.js';
import {crackRows} from './sectionCrack.js';
import {validDemand} from './sectionScreen.js';
import {deepCases,deepInputIssue} from './deepActions.js';
import {deepShear} from './deepShear.js';
import {axialLimitKN,captureStrain,memberStrainAudit} from '../rc/kdsStrain.js';
export {columnStrainQualified} from '../rc/kdsStrain.js';
export {sectionEstimate,coverForCentroid} from './sectionLayout.js';
export {beamEndSpacing} from './sectionDetail.js';
export {screenSection,prepareSectionScreen} from './sectionScreen.js';

const pm='rc-section-strength',minimum='rc-reinforcement-ratio';
const forceIds=[pm,'rc-shear-y','rc-shear-z','rc-torsion'];
const ids=['rc-cover','rc-spacing','rc-ties','rc-bend',minimum,...forceIds];
const priority={NG:3,NOT_CHECKED:2,OK:1};
const worse=(a,b)=>!b||priority[a.status]>priority[b.status]||
 a.status===b.status&&(a.ratio??-1)>(b.ratio??-1);
function ledger(onForce){
 const checks=new Map(),problems=new Map();
 let ng=false,incomplete=false,ratio=null,forceRatio=null;
 function put(row,at=null){
  const {id,status,reason}=row;
  if(worse(row,checks.get(id))){
   // The member table retains one governing check at its actual cut.
   const {failedLimits,...check}=row;
   checks.set(id,{...check,at});
  }
  if(Number.isFinite(row.ratio))ratio=Math.max(ratio??0,row.ratio);
  if(Number.isFinite(row.forceRatio)){
   const value=Math.max(row.forceRatio,row.upperPitchRatio??0);
   forceRatio=Math.max(forceRatio??0,value);
   onForce?.(value,at,id,row.failedLimits);
  }
  if(status==='OK')return;
  ng||=status==='NG';incomplete||=status==='NOT_CHECKED';
  const comboId=at?.comboId??null,key=JSON.stringify([id,comboId,status]);
  if(worse(row,problems.get(key)))problems.set(key,{id,comboId,status,reason,ratio:row.ratio,
   x:at?.x??null,side:at?.side??null,state:at?.state??null});
 }
 function finish(reason){
  if(reason)for(const id of ids)if(!checks.has(id))put(missing(id,reason));
  return {status:ng?'NG':incomplete?'NOT_CHECKED':'OK',incomplete,ratio,forceRatio,
   checks:[...ids.map(id=>checks.get(id)),...['rc-skin','rc-crack','rc-deep-zone-y','rc-deep-zone-z','rc-axial-bound']
    .filter(k=>checks.has(k)).map(k=>checks.get(k))],problems:[...problems.values()],
   reason:reason??[...problems.values()].find(p=>p.status===(ng?'NG':'NOT_CHECKED'))?.reason??null};
 }
 return {put,finish,failed:()=>ng||incomplete};
}

function location(t,state){
 const {comboId,x,side='point',N,Vy,Vz,T,My,Mz}=t;
 return {comboId,x,side,state,N,Vy,Vz,T,My,Mz,signConvention:'solver-native'};
}

// One nonprestressed, normal-weight prismatic RC member, supplied
// simultaneous signed frame actions in kN, kN.m and m. Tolerance is a
// user reserve, not a waiver of KDS construction requirements. Check
// nominal and symmetric inward positions plus adverse cover, pair gaps
// and tie pitch. These scenarios are not a proof for arbitrary offsets.
export function evaluateSection(s,demands,options={}){
 const g=dimensions(s),book=ledger(options.onForce),{put}=book;
 const out={designTransferAllowed:false,qualification:'rectangular-section-checks-only',
  steelKg:null,concreteM3:null,...g.quantity,bars:[],demandCount:Array.isArray(demands)?demands.length:0,
  checkedDemands:0,states:[],omissions:['anchorage','splices','cross-tie-restraint','seismic-detail',
   'joint','stability','serviceability','foundations']};
 const finish=reason=>({...out,...book.finish(reason),
  ...(reason==='CANDIDATE_SCREEN_STOPPED'?{incomplete:true,stoppedEarly:true}:{})});
 const issue=g.reason??inputIssue(s)??deepInputIssue(s);
 if(issue)return finish(issue);
 let valid=out.demandCount>0;
 if(valid)for(const row of demands)if(!validDemand(row,s.length)){valid=false;break;}
 const compression=s.kind==='column'||valid&&demands.some(t=>-t.N>=axialLimitKN(s));
 for(const item of detailRows(s,g,compression))if(item.id!=='rc-skin'||!options.crackEnvironment)put(item);
 if(options.crackEnvironment)for(const item of crackRows(s,g,options.crackEnvironment))put(item);
 if((s.legs??2)>2)put(missing('rc-ties','INTERIOR_SHEAR_LEG_LAYOUT_REQUIRED'));
 if(2*g.inset<Math.min(s.b,s.h))out.bars=barLayout(s,g,g.inset);
 out.centroidDepth=g.inset;
 if(!valid)return finish('CONCURRENT_DEMAND_REQUIRED');
 if(2*(g.inset+s.tolerance)>=Math.min(s.b,s.h)||g.area>=s.b*s.h||!g.quantity.steelKg)
  return finish('SECTION_GEOMETRY_OUTSIDE_SOLVER');
 if(options.stopOnFailure&&book.failed())return finish('CANDIDATE_SCREEN_STOPPED');
 const context=options.context??{};
 const deep=deepCases(s,demands);
 const ordinary=['y','z'].filter(axis=>!deep.skip.includes(axis));
 if(deep.cases.some(c=>!c.model.inactive))out.omissions.push('deep-lateral-stability','deep-web-anchorage');
 const audit=out.strainAudit=memberStrainAudit(s,demands,options);
 let minimumApplied=compression;
 for(const delta of s.tolerance?[0,s.tolerance]:[0]){
  const state=delta?'inward':'nominal',inset=g.inset+delta,spacing=s.spacing+2*delta;
  const bars=delta?barLayout(s,g,inset):out.bars;
  const capacity=strength(s,g,bars,inset,context,audit),min=flexuralMinimum(s,capacity),d=depths(s,inset);
  out.states.push({state,inset,spacing,depthY:d.y,depthZ:d.z});
  deepShear(s,g,deep.cases,inset,d,spacing,(check,row)=>put(check,location(row,state)));
  for(const row of demands){
   const at=location(row,state),twist=torsion(s,row);
   put(twist,at);
   for(const axis of ordinary)put(shear(s,g,d[axis],axis,spacing,row,twist.status!=='OK'),at);
   if(!options.stopOnFailure||!book.failed()){
    const pmRow=capacity(row);
    captureStrain(audit,pmRow,at);
    put(pmRow,at);
    if(Number.isFinite(pmRow.axialRatio))put({id:'rc-axial-bound',status:'OK',unit:'kN',
     forceRatio:pmRow.axialRatio,ratio:pmRow.axialRatio,demand:Math.abs(row.N),capacity:pmRow.axialCapacity,
     reason:null},at);
    if(s.kind==='beam')for(const axis of ['My','Mz'])if(Math.abs(row[axis])>1e-9){
     put(min(axis,Math.sign(row[axis])),at);minimumApplied=true;
    }
   }
   if(options.stopOnFailure&&book.failed())return finish('CANDIDATE_SCREEN_STOPPED');
  }
 }
 if(!minimumApplied)put({id:minimum,status:'OK',reason:'NO_FLEXURAL_TENSION_DEMAND',
  demand:0,capacity:null,ratio:0,unit:'kN.m'});
 out.checkedDemands=demands.length;
 return finish();
}
