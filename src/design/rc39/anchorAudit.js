// Verification of the synthetic C39 beam schedule against the analysed
// Book. This companion geometry cannot change the native product model.
import {frameHash} from '../rc31/analysis.js';
import {studyCases} from '../rc31/rc35Models.js';
import {segment,peakValues} from '../rc31/rc35Intervals.js';
import {sectionProbe} from '../rc31/rc34SeismicJointSection.js';
import {createKdsSectionEvaluator} from '../rc/kdsStrength.js';
import {kdsFlexuralMinimum} from '../rc/kdsDetailing.js';
import {resolveMaterialRecord,resolveSectionRecord} from '../../materials/registry.js';
import {memberAxes} from '../../core/memberAxes.js';
import {tensionDevelopment} from '../rc/kdsAnchorage.js';
import {bars39,beamAudit39,jointAudit39} from './anchor.js';

const {min,max,abs,round}=Math;
const need=(v,code)=>{if(!v)throw Error('RC39_ANCHOR_'+code)};
const near=(a,b)=>abs(a-b)<1e-7;
const order=[0,1,8,9,2,3,4,5,6,7];
const total=(rows,fn)=>rows.reduce((s,r)=>s+fn(r),0);
const largest=(rows,fn)=>rows.reduce((a,b)=>fn(a)>fn(b)?a:b);
const methods=['first','direct','sway'];
const isBeam=m=>/^B[XY]/.test(m.id);

// Rigid diaphragms prevent relative axial motion along each straight
// horizontal beam. Recover the complete UDL parabola, not just a sampled
// moment or an inferred sign at the centre. Include the full node span.
export function beamDemands39(model,native){
 const sourceHash=frameHash(model),list=studyCases(model,true);
 const ids=new Set(),demands=new Map();
 need(sourceHash===native?.sourceHash&&Object.keys(native.cases).length===100,'SOURCE');
 for(const m of model.members.filter(isBeam)){
  need(!demands.has(m.id)&&model.diaphragms.some(d=>d.type==='rigid'&&
   [m.n1,m.n2].every(id=>d.nodeIds.includes(id))),'RIGID_STOREY');
  demands.set(m.id,{negative:{moment:0},positive:{moment:0},maxV:0,maxW:0,count:0});
 }
 let maxMy=0;
 for(const c of list){
  const key=c.comboId+'|'+round(c.offset*100),data=native.cases[key],udl=new Map();
  need(data&&!ids.has(key),'CASE');ids.add(key);
  for(const l of c.model.loads){
   if(!l.member)continue;
   need(demands.has(l.member)&&l.dir==='-z'&&l.type==='udl','BEAM_LOAD');
   udl.set(l.member,(udl.get(l.member)||0)+(c.combo.factors[l.case]??0)*l.w);
  }
  for(const [id,d]of demands)for(const method of methods){
   const w=udl.get(id),L=id[1]==='X'?4.6:3.4,e=data[method]?.ends?.[id];
   need(w>0&&Number.isFinite(w)&&e?.length===4&&e.every(Number.isFinite),'ACTIONS');
   maxMy=max(maxMy,abs(e[0]),abs(e[1]));
   // |V| of each quadratic is bounded by the larger endpoint derivative.
   d.maxV=max(d.maxV,abs(e[3]-e[2])/L+w*L/2);
   d.maxW=max(d.maxW,w);
   for(const {value,t} of peakValues(segment(e[2],e[3],L,w))){
    const side=value<0?'negative':'positive';
    if(abs(value)>d[side].moment)d[side]={moment:abs(value),x:t*L,method,key};
   }
   d.count++;
  }
 }
 need(demands.size===21&&ids.size===100&&maxMy<1e-8&&[...demands.values()].every(d=>d.count===300),
  'UNIAXIAL_SCOPE');
 return {sourceHash,demands,maxMy};
}

// A feasible subset establishes an upper bound on the area REQUIRED by
// bending. No change to the installed or probable-strength reinforcement.
// Positive uses both alternatives for the fifth actual D16 in row three.
// Negative uses both bars of that row. A smaller four-bar subset suffices
// for some spans but is not needed to justify this bound.
function capacityBound(axis,Bmm,Hmm,local,floor){
 const B=Bmm/1000,H=Hmm/1000,bars=bars39(axis,floor);
 const fc=40,fy=400,Es=200000,m={fc,fy,Es};
 const mat=b=>({y:b.y/1000,z:b.z/1000,diameter:b.diameter/1000,area:b.area/1e6});
 const check=createKdsSectionEvaluator();
 const probe=sectionProbe()({id:axis,B,H,bars:bars.map(mat),...m,column:false,axes:[axis]},0)[axis];
 // At N=0 an upper compression-block bound follows by yielding all
 // steel at 1.25fy and subtracting the entire steel area from the block.
 // Thus at least the two rows closest to the tension edge stay in tension.
 // Bracket the centroid even if another row changes strain sign.
 const steel=total(bars,b=>b.area);
 const cMax=steel*(1+1.25*fy/(.85*fc))/(.8*Bmm);
 const depth=Hmm/2-abs(total(bars,b=>b.area*b.y)/steel)-13;
 const rows=bars.slice(0,4);
 const dMax=Hmm/2+abs(total(rows,b=>b.area*b.y)/total(rows,b=>b.area))+13;
 need(cMax<Hmm/2-13&&depth<=min(probe.positive.d,probe.negative.d)*1000&&
  dMax>=max(probe.positive.d,probe.negative.d)*1000,'TENSION_DEPTH');
 const minimum=kdsFlexuralMinimum({B,H,fck:fc,lambda:1,designMomentCapacity:probe.minDesign});
 need(minimum.status==='OK'&&probe.minDesign>=.5*probe.maxDesign&&local<=depth/4,'MINIMUM_OR_PITCH');
 const bound=positive=>{
  const side=positive?-1:1,outer=positive?bars.slice(0,4):bars.slice(6);
  const group=total(outer,b=>b.area),pair=total(outer.filter(b=>b.diameter===12.7),b=>b.area);
  const centroid=Hmm/2+total(outer,b=>b.area*b.y*side)/group;
  const asMin=1.4*Bmm*(centroid+13)/fy;
  const trials=positive?[[bars[4]],[bars[5]]]:[bars.slice(4,6)];
  const limits=trials.map(extra=>{
   const set=[...outer,...extra].map(b=>mat({...b,y:b.y-13*side}));
   const result=check({B,H},set,m,{N:0,My:0,Mz:-side,signConvention:'solver-native'});
   need(result.status==='OK'&&result.sectionDemand.Mz===side&&result.capacity>0,'SUBSET_STRENGTH');
   return result.capacity;
  });
  const capacity=min(...limits),upper=group+total(trials[0],b=>b.area);
  const ratio=upper/((positive?4:6)*pair);
  const rho=total(bars,b=>b.area)/(Bmm*depth);
  need(group>=asMin&&rho<=.025&&capacity>=minimum.requiredCapacity&&ratio<=1,'REQUIRED_AREA');
  return {pair,group,centroid,asMin,upper,capacity,ratio,rho};
 };
 return {positive:bound(true),negative:bound(false),depth,dMax,sumMpr:probe.sumMpr,minimum:minimum.requiredCapacity};
}
function verifyBeam(model,m,options,sections){
 const {colB,cover}=options,id=m.id,axis=id[1],x=axis==='X';
 const L=x?4600:3400,nodes=[m.n1,m.n2].map(id=>model.nodes.find(n=>n.id===id));
 const [f,i,j]=[...m.n1.slice(1)].map(Number);
 const axes=memberAxes(...nodes,m.localAxis);
 need(id===(x?'BX'+f+j:'BY'+f+i+j)&&m.n2==='N'+f+(x?1:i)+(x?j:j+1)&&(!x||i===0)&&
  m.type==='frame'&&!m.taper&&m.releases?.i==='rigid'&&m.releases?.j==='rigid'&&
  near(axes.L*1000,L)&&near(axes.x[x?0:1],1)&&near(axes.y[2],1)&&near(axes.z[x?1:0],x?-1:1),'BEAM_AXIS');
 const section=resolveSectionRecord(model,m.secId),{B,H}=section.params;
 const d=model.designDetails.reinforcement.find(v=>v.memberId===id),r=bars39(axis,f);
 const mat=id=>resolveMaterialRecord(model,id);
 need(section.shape==='RECT'&&d?.start===0&&d.end===1&&d.bars.length===10&&
  d.barLayerGroups.join()==='bottom-1:1/2,top-1:3/4,side-left:5/7/9,side-right:6/8/10'&&
  mat(m.matId).strength.concrete.fck===40&&mat(d.barMaterialId).strength.steel.Fy===400&&
  mat(d.barMaterialId).elastic.E===200000&&mat(d.stirrupMaterialId).strength.steel.Fy===500&&
  d.barProductGrade==='SD400S'&&d.stirrupProductGrade==='SD500S'&&d.barCoating==='uncoated'&&
  d.barPosition==='top'&&d.concreteWeight==='normal'&&d.coverExposure==='indoor'&&
  !d.fireCoverRequired&&!d.abrasionCoverRequired&&near(d.cover,.04)&&near(d.aggregateMaxSize,.02)&&
  d.stirrups.legs===2&&near(d.stirrups.area*1e6,71.33)&&near(d.stirrups.diameter*1000,9.53),'BEAM_SCOPE');
 for(const [k,b]of d.bars.entries()){
  const a=r[order[k]];
  need(near(a.y,b.y*1000)&&near(a.z,b.z*1000)&&near(a.diameter,b.diameter*1000)&&
   near(a.area,b.area*1e6)&&near(a.area,b.nominalArea*1e6)&&a.designation===b.designation,'BEAM_COORDINATES');
 }
 // The native straight projection alone has no horizontal 90° bends.
 // Keep that distinction visible, and never pass the native projection
 // as a fabrication schedule for the four terminating D13s.
 need(d.anchorageMode==='straight-tension'&&d.sideBarTermination==='straight'&&
  d.lapRequired===false&&d.barStockLength===12&&near(d.anchorageStartCriticalX*1000,colB/2)&&
  near(d.anchorageEndCriticalX*1000,L-colB/2),'END_STATION');
 for(const [k,side]of ['start','end'].entries()){
  const end=k?'End':'Start',reach=x||j===k?colB/2-cover-15.9:0;
  need(d[side+'FabricationShape']==='straight'&&
   near((d[side+'Extension']-d['endSetback'+end])*1000,reach),'END_REACH');
 }
 const key=[axis,f,B,H].join();
 if(!sections.has(key)){
  const result=beamAudit39(axis,colB,B,H,f);
  sections.set(key,{...result,bound:capacityBound(axis,B,H,result.local,f)});
 }
 const row=sections.get(key);
 need(near(row.s,d.stirrups.spacing*1000)&&row.length>=4*row.bound.dMax,'PITCH_OR_CLEAR_SPAN');
 return {id,axis,key,section:row,line:x?id:id.slice(0,-1)};
}

function jointSchedule(model,options){
 const {colB,cover,roofHead}=options,details=model.designDetails;
 const joints=new Map(),records=[];
 for(const j of details.connections){
  const id=j.nodeId;
  need(/^N[1-3][01][012]$/.test(id)&&!joints.has(id),'GRID');
  const [f,i,k]=[...id.slice(1)].map(Number),n=model.nodes.find(n=>n.id===id);
  const adjacent=model.members.filter(m=>isBeam(m)&&(m.n1===id||m.n2===id));
  const panelH=max(...adjacent.map(m=>resolveSectionRecord(model,m.secId).params.H));
  need(n&&near(n.x,4.6*i)&&near(n.y,3.4*k)&&near(n.z,[0,3.6,6.6,9.6][f])&&
   j.restraint==='rigid'&&j.concreteWeight==='normal'&&j.jointDesignStandard==='KDS-142080-2021-special-frame'&&
   near(j.jointWidth*1000,colB)&&near(j.jointDepth*1000,colB)&&near(j.jointPanelHeight*1000,panelH)&&
   j.memberIds.filter(id=>id.startsWith('B')).length===adjacent.length&&adjacent.length===(k===1?3:2)&&
   adjacent.every(m=>j.memberIds.includes(m.id))&&(k!==1||
    j.jointThroughAxis==='Y'&&j.jointBeamContinuity==='aligned-through-bars'),'PANEL');
  const column=details.reinforcement.find(r=>r.memberId===j.columnMemberId);
  const section=resolveSectionRecord(model,model.members.find(m=>m.id===j.columnMemberId).secId);
  need(near(j.jointCover*1000,cover)&&near(j.reinforcement.diameter*1000,15.9)&&
   near(j.reinforcement.spacing*1000,f===1?137.4:138)&&j.barProductGrade==='SD500S'&&
   resolveMaterialRecord(model,j.jointMaterialId).strength.concrete.fck===40&&
   near(column.cover*1000,cover)&&near(section.params.B,colB)&&near(section.params.H,colB)&&
   (f!==3||near(column.endExtension*1000,panelH/2+roofHead)),'PANEL_DATUM');
  const above=f===3?panelH/2+roofHead:3000;
  const row=jointAudit39(i,k,{colB,cover,panelH,above,below:3000,floor:f});
  joints.set(id,row);
  for(const t of row.records)records.push({node:id,interior:t.axis==='X'&&k===1,...t});
 }
 need(joints.size===18,'NODE_COUNT');
 return {joints,records};
}

function stock39(model,beams,joints){
 const stock=new Map(),spans=new Map();
 for(const m of model.members.filter(isBeam)){
  const {axis,line,section}=beams.get(m.id),start=axis==='X'?0:10;
  if(!spans.has(line))spans.set(line,[]);
  spans.get(line).push({m,section});
  for(let i=0;i<10;i++){
   let length=section.length;
   for(const n of [m.n1,m.n2]){
    const {records,lengths}=joints.get(n),k=start+i;
    length+=lengths[k]/(records[k].kind==='through'?2:1);
   }
   const id=line+'|'+i;
   stock.set(id,(stock.get(id)??0)+length);
  }
 }
 const longest=max(...stock.values());
 need(stock.size===150&&longest+10<=12000,'BAR_STOCK');
 const groups=new Map();
 for(const [key,length]of stock){
  const [line,index]=key.split('|'),axis=line[1],d=bars39(axis,Number(line[2]))[Number(index)];
  const mark=axis+'-'+d.designation;
  const g=groups.get(mark)??{mark,length,count:0};
  need(near(length,g.length),'STOCK_LENGTH');g.count++;groups.set(mark,g);
 }
 let changes=0,across=0;
 for(const [line,v]of spans){
  v.sort((a,b)=>a.m.id.localeCompare(b.m.id));
  const continuous=line[1]==='Y';
  need(continuous?v.length===2&&v[0].m.n2===v[1].m.n1:v.length===1,'BAR_LINE');
  let prior;
  for(const {section:r}of v)for(let i=0;i<r.n;i++){
   const current=r.phases[i%2];
   if(prior){
    need(current.every((side,k)=>side!==prior[k]),'CT_ALTERNATION');
    changes+=current.length;if(!i)across+=current.length;
   }
   prior=current;
  }
 }
 need(changes===3141&&across===18,'CT_SEQUENCE');
 return {pieces:stock.size,longest,groups:[...groups.values()],changes,across};
}
// KDS 14 20 52 §§4.4.1–3. Full reinforcement continues past every
// possible in-span inflection. Bound Eq. (4.4-1) using the smaller
// factored positive capacity, not an enlarged end-reaction allowance.
function spanBound(section,demand){
 const {length,bound}=section,L=length/1000;
 const ld=max(...[12.7,15.9].map(db=>tensionDevelopment({db,fy:400,fck:40,lambda:1,
  c:40,Ktr:0,topBar:true,sizeFactor:.8,coating:'uncoated'}).requiredMm));
 const Ve=bound.sumMpr/L+demand.maxW*L/2;
 const Vu=max(Ve,demand.maxV),ratio=ld*Vu/(1000*bound.positive.capacity);
 const extension=max(bound.dMax,12*15.9,length/16,150,ld);
 need(ld>0&&length>=extension&&ratio<=1,'INFLECTION');
 return {ld,Vu,Ve,elasticV:demand.maxV,extension,ratio};
}

function freeEnds(rows,core,tolerance){
 let short=0,beyond=0;
 for(const {reach}of rows){
  if(reach-tolerance<core-1e-7)short++;
  if(reach+tolerance>core+1e-7)beyond++;
 }
 return {tolerance,short,beyond,status:short||beyond?'NG':'OK'};
}

export function anchorAudit39(model,native,{colB,cover,roofHead}){
 need([colB,cover,roofHead].every(Number.isFinite)&&colB>0&&cover>=40&&roofHead>=0,'OPTIONS');
 const options={colB,cover,roofHead};
 const d=model.designDetails;
 need(d.profiles?.length===1&&d.profiles[0].structuralSystem==='special-rc-frame'&&
  model.members.length===39&&d.reinforcement.length===39&&!model.shells?.length&&!d.splices?.length&&
  !model.links?.length,'FRAME');
 const {sourceHash,demands,maxMy}=beamDemands39(model,native);
 const sections=new Map(),beams=new Map(),details=[];
 for(const m of model.members.filter(isBeam)){
  const b=verifyBeam(model,m,options,sections);
  const demand=demands.get(b.id),bound=b.section.bound;
  const result={id:b.id,key:b.key,span:spanBound(b.section,demand)};
  for(const side of ['negative','positive']){
   const u=demand[side],capacity=bound[side].capacity;
   const ratio=u.moment/capacity;
   need(Number.isFinite(ratio)&&ratio<=1,'FLEXURAL_BOUND_'+b.id);
   result[side]={...u,capacity,ratio};
  }
  details.push(result);beams.set(b.id,b);
 }
 const {joints,records}=jointSchedule(model,options),stock=stock39(model,beams,joints);
 const rows=[...beams.values()].map(b=>b.section),panels=[...joints.values()].map(t=>t.crossings);
 const group=k=>records.filter(t=>t.kind===k);
 const hook=group('hook'),straight=group('straight'),through=group('through');
 const counts={beams:beams.size,joints:joints.size,beamEnds:records.length+through.length,
  hook:hook.length,perimeter:hook.filter(t=>!t.interior).length,interior:hook.filter(t=>t.interior).length,
  straight:straight.length,through:through.length,hoops:total(rows,r=>r.n),crossTies:total(rows,r=>r.crossTies),
  contacts:total(rows,r=>r.contacts),jointPairs:total(panels,r=>r.pairs),crossings:total(panels,r=>r.contacts),
  demandCases:total([...demands.values()],r=>r.count)};
 need(counts.beamEnds===420&&counts.perimeter===96&&counts.interior===24&&counts.straight===180&&
  counts.through===60&&counts.crossings===360&&counts.demandCases===6300,'COVERAGE');
 const worst=side=>largest(details,t=>t[side].ratio);
 const core=colB/2-cover-15.9,stops=[...hook,...straight];
 const loose5=freeEnds(stops,core,5),loose25=freeEnds(stops,core,25);
 const freeAt5=min(...panels.map(r=>r.freeAt5));
 const extra={cover:min(...rows.map(t=>t.coverAt7)),adjacentUpper:min(...rows.map(t=>t.adjacent7))};
 const unbound5=min(...rows.map(t=>t.unbound5));
 const beam={unbound5,internalAt4:min(...rows.map(t=>t.internal-8)),
  supportAt2:max(...rows.map(t=>t.supportAt2)),internalAt2:min(...rows.map(t=>t.internal-4)),extra2:{...extra,status:extra.cover<40||extra.adjacentUpper<80/3?'NG':'NOT_CHECKED'},
  sections:[...sections.values()],stock,maxMy,coverAt5:min(...rows.map(t=>t.coverAt5)),
  minClearAt5:min(...rows.map(t=>t.reserve+80/3)),maxSupport:max(...rows.map(t=>t.maxSupport)),
  localPitch:max(...rows.map(t=>t.local)),firstMax:max(...rows.map(t=>t.firstMax)),
  crossingClearAt5:min(...panels.map(t=>t.at5)),minClosure:min(...rows.map(t=>t.closure))};
 const ends={hook:largest(hook,t=>t.ratio),straight:largest(straight,t=>t.ratio),
  compression:largest([...hook,...straight],t=>t.compressionRatio),through:largest(through,t=>t.ratio),
  vertical:min(...hook.map(t=>t.vertical)),side:min(...hook.map(t=>t.side)),beyond:min(...hook.map(t=>t.beyond)),
  lengthOnlyAt25:max(...[...hook,...straight].map(t=>max(t.at25.ratio,t.at25.compressionRatio))),
  endDatum:'measured-opposite-hoop-inner-face',datumRequired:counts.hook+counts.straight,
  loose5,loose25,freeAt5,freeEndAt5:loose5.status,freeEndAt25:loose25.status,
  freeOrthogonalAt5:freeAt5<0?'NG':'NOT_CHECKED',templateStatus:'NOT_CHECKED'};
 const extension=min(...stops.map(t=>t.straightAt25),colB),required=max(...details.map(r=>r.span.extension));
 need(extension>=required,'CONTINUITY_EXTENSION');
 const integrity={negative:worst('negative'),positive:worst('positive'),
  extension,required,inflection:largest(details,t=>t.span.ratio).span,
  fraction:max(...rows.flatMap(t=>[t.bound.positive.ratio,t.bound.negative.ratio]))};
 return {sourceHash,options,counts,beam,ends,integrity,details,
  companionSchedule:'OK',nativeStraightIntegrity:counts.perimeter?'NG':'NOT_CHECKED',fieldStatus:'NOT_CHECKED',
  status:'NOT_CHECKED',fabricationApproved:false,designTransferAllowed:false};
}
