// Independent of the Direct pass/fail flag. A braced-frame calculation under
// KDS 14 20 20 4.4.5(3) and 4.4.6, plus an adverse beam sensitivity check.
// All lengths m, forces kN, moments kN.m, E MPa. No project approval.
import {resolveMaterialRecord,resolveSectionRecord} from '../../materials/registry.js';
import {createKdsSectionEvaluator} from '../rc/kdsStrength.js';
import {torsionSteelAllocation} from '../rc/torsionAllocation.js';
import {evaluateProvidedKdsShear} from '../rc/kdsShear.js';
import {screenFirstOrder} from './shortFrameScreen.js';
import {auditDirectReferences} from './linearActions.js';
import {stabilityReview} from './stabilityReview.js';
import {frameHash} from './analysis.js';

function need(ok,key){
 if(!ok)throw Error('RC34_'+key);
}
const finite=Number.isFinite;
const max=(rows,key)=>Math.max(...rows.map(r=>r[key]));
const both=[-1,1];
const key=(combo,id)=>combo+'|'+id;

// No intra-span lateral load, beta_dns = 1 as the code upper bound,
// k = 1, centre-to-centre length bounds lu. a,b are SECTION moments.
// The minimum eccentricity is a local design action, not a substitute
// denominator for the independent 4.4.2(2) pointwise Direct comparison.
export function magnifiedAxis(a,b,Pu,h,Ec,length){
 need([a,b].every(finite)&&[Pu,h,Ec,length].every(v=>finite(v)&&v>0),'COLUMN_INPUT');
 const EI=.4*Ec*1000*h**4/12/(1+1);
 const Pc=Math.PI**2*EI/length**2,denominator=1-Pu/(.75*Pc);
 const M2=Math.max(Math.abs(a),Math.abs(b)),minimum=Pu*(.015+.03*h);
 const M1=M2?Math.sign(a*b)*Math.min(Math.abs(a),Math.abs(b)):0;
 const Cm=minimum>M2?1:.6+.4*M1/M2;
 const inputs={a,b,M1,M2,minimum,Cm,EI,Pc,denominator,minimumGoverns:minimum>M2};
 if(denominator<=0)return {...inputs,delta:null,Mc:null,status:'NG',reason:'NONPOSITIVE_DENOMINATOR'};
 const delta=Math.max(1,Cm/denominator),base=Math.max(M2,minimum),Mc=delta*base;
 need([delta,Mc,EI,Pc].every(finite),'MAGNIFIER');
 return {...inputs,delta,Mc,increment:(delta-1)*base,aboveRawLimit:Mc>1.4*M2,
  rawRatio:M2>1e-9?Mc/M2:null,status:delta<=1.4?'OK':'NG'};
}

export function caseSection(model,m){
 const {B,H}=resolveSectionRecord(model,m.secId).params;
 const concrete=resolveMaterialRecord(model,m.matId);
 const details=model.designDetails.reinforcement.filter(d=>d.memberId===m.id),[d]=details;
 need(details.length===1&&d.start===0&&d.end===1&&d.strengthStandard==='KDS-142020-2022'&&
  !model.designDetails.splices?.length,'DETAIL_RANGE');
 const steel=resolveMaterialRecord(model,d.barMaterialId),{bars}=torsionSteelAllocation(d);
 const mat={fc:concrete.strength.concrete.fck,fy:steel.strength.steel.Fy,Es:steel.elastic.E};
 const nodes=[m.n1,m.n2].map(id=>model.nodes.find(v=>v.id===id));
 const [i,j]=nodes;
 return {member:m,details,bars,mat,geometry:{B:B/1000,H:H/1000},Ec:concrete.elastic.E,
  length:Math.hypot(i.x-j.x,i.y-j.y,i.z-j.z)};
}

export function envelope(evaluate,s,N,my,mz){
 const results=[];
 // All four simultaneous sign permutations. Additional envelope points
 // never replace the original concurrent force tuples in either analysis.
 for(const sy of both)for(const sz of both){
  const demand={N,My:sy*my,Mz:sz*mz,signConvention:'solver-native'};
  const v=evaluate(s.geometry,s.bars,s.mat,demand);
  need(['OK','NG'].includes(v.status)&&finite(v.ratio),'SECTION_EVALUATION');
  results.push({My:demand.My,Mz:demand.Mz,ratio:v.ratio,status:v.status,
   tensionStrain:v.tensionStrain??null,reason:v.reason??null});
 }
 return {N,signs:results,maxRatio:max(results,'ratio'),met:results.every(r=>r.status==='OK')};
}

function column(s,f){
 const {B,H}=s.geometry,e=f.end;
 need(B===H&&f.N<0&&Math.abs(f.N+e[0])<=1e-6,'SQUARE_COMPRESSION');
 const axis=(a,b)=>magnifiedAxis(a,b,-f.N,B,s.Ec,s.length);
 return {My:axis(e[4],-e[10]),Mz:axis(-e[5],e[11])};
}

export function restrainingActions(id,ends){
 need(/^B[XY]/.test(id)&&ends?.length===2&&ends.every(n=>[n.My,n.Mz].every(v=>finite(v)&&v>=0)),'AXIS_TRANSFER');
 // Column local My and Mz are global X and Y. The strong moment of
 // an X beam uses global Y, its torsion uses X (vice versa for Y).
 const alongX=id.startsWith('BX');
 return {load:ends.map(node=>node[alongX?'Mz':'My']),twist:ends.map(node=>node[alongX?'My':'Mz'])};
}

function beam(model,s,f,g,restrained,ends,evalSection,depth){
 const {member:m,length:L}=s;
 const {load,twist}=restrainingActions(m.id,ends);
 const clear=L-depth,limit=4*s.geometry.H;
 need(ends.every(n=>n&&n.count>0)&&Math.abs(f.N)<1e-8&&Math.abs(g.N)<1e-8,'BEAM_COMPATIBILITY');
 // Separate sensitivity, not a new global force solution. Apply all the
 // adjacent column curvature increments to each connected beam in turn.
 // Use the adverse absolute end sum over clear span for added shear.
 const peak=(axis,field)=>Math.max(...restrained.moments.find(r=>r.axis===axis).peaks.map(p=>Math.abs(p[field].value)));
 const My=Math.max(peak('My','first'),peak('My','second'));
 const Mz=Math.max(peak('Mz','first')+Math.max(...load),peak('Mz','second'));
 const Vy=Math.max(Math.abs(f.Vy)+(load[0]+load[1])/clear,Math.abs(g.Vy));
 const Vz=Math.max(Math.abs(f.Vz),Math.abs(g.Vz));
 const T=Math.max(Math.abs(f.Tq)+twist[0]+twist[1],Math.abs(g.Tq));
 const sectionCheck=envelope(evalSection,s,0,My,Mz);
 const demand=sectionCheck.signs.map(p=>({x:0,side:'right',N:0,My:p.My,Mz:p.Mz,Vy,Vz,T,signConvention:'solver-native'}));
 const shear=evaluateProvidedKdsShear(model,m,s.details,demand,undefined,{clearLength:clear});
 const checks=['y','z'].map(axis=>{
  const r=shear['rc-shear-'+axis];
  return {axis,status:r?.status??'NOT_CHECKED',ratio:r?.ratio??null,reason:r?.reason??null};
 });
 const clearSpanScreen=clear>limit;
 const met=sectionCheck.met&&clearSpanScreen&&checks.every(v=>v.status==='OK'&&finite(v.ratio)&&v.ratio<=1);
 return {clear,limit,clearSpanScreen,load,twist,Vy,Vz,T,sectionCheck,checks,met};
}

export function reviewMagnification(model,direct,linear){
 need(frameHash(model)===linear.sourceHash&&linear.sourceHash===direct.sourceHash,'MAGNIFICATION_SOURCE');
 const screen=screenFirstOrder(model,linear);
 const reference=auditDirectReferences(direct,linear),observed=stabilityReview(model,direct.rows);
 need(screen.eligible&&screen.observed===48&&screen.undefinedQ===60&&
  screen.stories.every(r=>r.q===null||r.drift>1e-9),'BRACED_SCOPE');
 need(model.loads.every(l=>l.type==='nodal'||l.type==='udl'&&l.member.startsWith('B')&&l.dir==='-z'),
  'TRANSVERSE_LOAD');
 const evaluate=createKdsSectionEvaluator();
 const sections=model.members.map(m=>caseSection(model,m)),rows=[],allAxes=[];
 const original=new Map(direct.rows.filter(r=>r.checkId==='rc-stability').map(r=>[key(r.comboId,r.entityId),r]));
 const bindings=run=>new Map(run.rows.map(r=>[key(r.comboId,r.entityId)+'|'+r.checkId,r]));
 const pairs=[bindings(direct),bindings(linear)];
 const depth=sections[0].geometry.B;
 for(const [i,c] of model.loadCombinations.entries()){
  if(c.type!=='strength')continue;
  const r=linear.responses[i],second=direct.responses[i],nodes=new Map();
  need(r.id===c.id&&second.id===c.id,'CASE');
  function actions(j){
   const s=sections[j],m=s.member,id=m.id,f=r.forces[j],g=second.forces[j],k=key(c.id,id);
   const raw=original.get(k);
   need(raw&&id===f.id&&id===g.id,'RESTRAINT_ID');
   const primary=pairs.every(index=>['rc-section-strength','rc-shear-y','rc-shear-z','rc-anchorage'].every(t=>{
    const x=index.get(k+'|'+t);
    return x?.status==='OK'&&!x.incomplete;
   }));
   const common={comboId:c.id,memberId:id,directStatus:raw.status,
    zones:raw.moments.reduce((total,m)=>total+m.diagnostic.intervals.length,0),primary};
   return {s,m,f,g,raw,common};
  }
  for(const [j,item] of sections.entries())if(item.member.id.startsWith('C')){
   const {s,m,f,common}=actions(j);
   need(s.geometry.B===depth,'COLUMN_FAMILY');
   const axes=column(s,f);
   allAxes.push(axes.My,axes.Mz);
   const valid=[axes.My,axes.Mz].every(a=>a.Mc!==null);
   const sectionCheck=valid?envelope(evaluate,s,f.N,axes.My.Mc,axes.Mz.Mc):null;
   const met=common.primary&&axes.My.status==='OK'&&axes.Mz.status==='OK'&&sectionCheck?.met===true;
   rows.push({...common,role:'column',axes,sectionCheck,met});
   for(const id of [m.n1,m.n2]){
    const node=nodes.get(id)??{count:0,My:0,Mz:0,valid:true,full:{My:0,Mz:0}};
    node.count++;
    node.valid&&=valid;
    if(valid)for(const axis of ['My','Mz']){
     node[axis]+=axes[axis].increment;
     node.full[axis]+=axes[axis].Mc-axes[axis].M2;
    }
    nodes.set(id,node);
   }
  }
  for(const [j,item] of sections.entries())if(item.member.id.startsWith('B')){
   const {s,m,f,g,raw,common}=actions(j),ends=[nodes.get(m.n1),nodes.get(m.n2)];
   const v=ends.every(n=>n?.valid)?beam(model,s,f,g,raw,ends,evaluate,depth):{met:false,reason:'COLUMN_UNSTABLE'};
   // A deliberately separate what-if. Local accidental eccentricity
   // need not be transmitted to every adjoining member simultaneously.
   const full=ends.every(n=>n?.valid)?beam(model,s,f,g,raw,ends.map(n=>({...n,...n.full})),evaluate,depth):null;
   rows.push({...common,role:'beam',...v,fullIncrement:full,met:v.met&&common.primary});
  }
 }
 const columns=rows.filter(r=>r.role==='column'),beams=rows.filter(r=>r.role==='beam');
 const ng=rows.filter(r=>r.directStatus==='NG');
 need(columns.length===324&&beams.length===378&&ng.length===observed.memberCases&&
  rows.reduce((sum,r)=>sum+r.zones,0)===observed.intervals,'MEMBER_INVENTORY');
 const stats=group=>({cases:group.length,boundsMet:group.filter(r=>r.met).length,
  sections:group.reduce((n,r)=>n+(r.sectionCheck?.signs.length??0),0),
  maxRatio:Math.max(0,...group.map(r=>r.sectionCheck?.maxRatio??0))});
 return {sourceHash:direct.sourceHash,rows,summary:{directNG:ng.length,linked:ng.filter(r=>r.met).length,
  columns:stats(columns),beams:stats(beams),axes:allAxes.length,minimumControls:allAxes.filter(a=>a.minimumGoverns).length,
  rawExcess:allAxes.filter(a=>a.aboveRawLimit).length,amplificationNG:allAxes.filter(a=>a.status==='NG').length,
  maxDelta:allAxes.every(a=>finite(a.delta))?max(allAxes,'delta'):null,minPc:Math.min(...allAxes.map(a=>a.Pc)),
  clearSpanReview:beams.filter(r=>!r.clearSpanScreen).length,
  fullIncrementMet:beams.filter(r=>r.fullIncrement?.met).length,
  fullIncrementNG:beams.filter(r=>r.fullIncrement&&(!r.fullIncrement.sectionCheck.met||
   r.fullIncrement.checks.some(c=>c.status==='NG'))).length,
  maxQ:screen.maxQ,maxEnvelope:screen.maxEnvelope,
  memberEndAboveFive:reference.aboveFivePercent,minimumEccentricityInterpretation:'REVIEW_REQUIRED'},
  beamTransfer:'independent adverse envelope per restraining beam, not simultaneous joint redistribution',
  originalDirectDisposition:observed.memberCases?'NG':'REVIEW_REQUIRED',designTransferAllowed:false,methodReviewRequired:true};
}
