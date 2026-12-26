// R36 export and shared checks on companion fixtures. The numerical 5% premise for the fixed load list is conditional.
// Keep zero-shear observations and supplemental eccentricities distinct.
import assert from 'node:assert/strict';
import {mkdirSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {frameHash} from '../../src/design/rc31/analysis.js';
import {studyCases} from '../../src/design/rc31/rc35Models.js';
import {trialSystem36,solveTrial36} from '../../src/design/rc31/rc36Trial.js';
import {offset36} from '../../src/design/rc31/rc36Offset.js';
import {endMoment} from '../../src/design/rc31/rc34EndMoment.js';

const hash='ef92aed23881260dc311ac841a9a1a0e537eda34cfe4f437346aa99f40bf6894';
const {abs,max,min,PI,atan}=Math,eq=assert.deepStrictEqual;
const near=(a,b,t=1e-9)=>assert.ok(Number.isFinite(a)&&Number.isFinite(b)&&abs(a-b)<=t,a+' vs '+b);
const sum=(rows,fn)=>rows.reduce((a,r)=>a+fn(r),0);
const count=(rows,fn)=>sum(rows,r=>Number(fn(r)));
const range=(rows,fn)=>[min(...rows.map(fn)),max(...rows.map(fn))];
const directions=['X','Y'];
const pc=(k,lu,beta=0)=>PI**2*.4*30008e3*.675**4/(12*(1+beta)*(k*lu)**2);
function delta(P,Pc,Cm=1){
 assert.ok(P>0&&P<.75*Pc&&Cm>0&&Cm<=1);
 return max(1,Cm/(1-P/(.75*Pc)));
}

// Measure support faces using actual joint coordinates and connected beam
// sections. The maximum joint-panel depth is a deliberately separate test.
function geometry36({frame,sections,geometry,model}){
 const node=id=>frame.nodes.get(id);
 const panels=new Map(model.designDetails.connections.map(j=>[j.nodeId,j.jointPanelHeight]));
 eq(panels.size,18);
 function joint(id,direction){
  const here=node(id);
  if(here.support==='fixed')return {G:0,depth:0,panel:0};
  let sumCol=0,sumBeam=0;
  const depths=[];
  for(const {m}of frame.elements){
   if(m.n1!==id&&m.n2!==id)continue;
   const other=node(m.n1===id?m.n2:m.n1);
   const {geometry:{B,H},Ec}=sections.get(m.id);
   const L=Math.hypot(here.x-other.x,here.y-other.y,here.z-other.z);
   assert.ok(L>0&&Ec===30008);
   if(here.z!==other.z){
    eq([B,H,here.x,here.y],[.675,.675,other.x,other.y]);
    sumCol+=.70*Ec*B**4/(12*L);
   }else if(here[direction.toLowerCase()]!==other[direction.toLowerCase()]){
    sumBeam+=.35*Ec*B*H**3/(12*L);
    depths.push(H);
   }
  }
  assert.ok(sumCol>0&&sumBeam>0&&new Set(depths).size===1&&panels.get(id)>=depths[0]);
  return {G:sumCol/sumBeam,depth:depths[0],panel:panels.get(id)};
 }
 const checked=new Map();
 for(const g of geometry){
  const {memberId:id,direction,axis}=g,{n1,n2}=frame.slots.get(id).m;
  eq(axis,direction==='X'?'Mz':'My');
  const a=joint(n1,direction),b=joint(n2,direction);
  const lc=node(n2).z-node(n1).z,lu=lc-(a.depth+b.depth)/2,r=.3*.675;
  const panelLu=lc-(a.panel+b.panel)/2;
  near(lc,g.lc);near(lu,g.lu);near(r,g.r);near(a.G,g.lower.G);near(b.G,g.upper.G);
  near(a.depth,g.lower.depth);near(b.depth,g.upper.depth);
  // The first positive alignment root in phase form is unique on (0, pi].
  let lo=0,hi=PI;
  for(let j=0;j<60;j++){
   const u=(lo+hi)/2;
   if(u+atan(a.G*u/6)+atan(b.G*u/6)<PI)lo=u;else hi=u;
  }
  const k=PI/hi,sway=k*lu/r,braced=lu/r,panelRatio=k*panelLu/r;
  near(k,g.k);near(pc(k,lu),g.pc8,1e-6);near(sway,g.slenderness);near(braced,g.bracedSlenderness);
  eq(sway<=22,g.shortUnbraced);
  const key=id+axis;
  assert.ok(lu>0&&panelLu>0&&k>=1&&!checked.has(key));
  checked.set(key,{id,story:g.story,direction,axis,lc,lower:a.depth,upper:b.depth,
   lu,r,k,sway,braced,panelLu,panelRatio,falseShort:panelRatio<=22&&sway>22});
 }
 eq(checked.size,36);
 return checked;
}

// Sum the signed floor forces independently of the story report. Delta0
// uses the horizontal-load solution at each column line including rotation.
function checkQ(frame,c,s,analysis){
 const j=s.direction==='X'?0:1;
 const {topZ,height,nodeIds}=c.model.stories.find(l=>l.index===s.story);
 const cols=frame.columns.filter(e=>nodeIds.includes(e.m.n2));
 eq(cols.length,6);
 const V=sum(c.model.loads,l=>{
  if(l.type!=='nodal'||l.dir[1]!=='xy'[j]||frame.nodes.get(l.node).z<topZ)return 0;
  return (l.dir[0]==='-'?-1:1)*l.P*(c.combo.factors[l.case]??0);
 });
 const P=sum(cols,e=>analysis.first.end.get(e.m.id)[0]);
 const u=analysis.horizontal.u;
 function displacement(id){
  const q=frame.map.get(id);
  if(!q){eq(frame.nodes.get(id).support,'fixed');return 0;}
  return u[q.d+j]+(j?q.dx:-q.dy)*u[q.d+2];
 }
 const drift=max(...cols.map(e=>abs(displacement(e.m.n2)-displacement(e.m.n1))));
 near(V,s.Vu);near(P,s.sumPu);near(height,s.height);near(drift,s.delta0,1e-12);
 if(V===0){
  eq([s.Q,s.byQ,s.qFactor,s.qReason],[null,null,null,'ZERO_SHEAR']);
 }else{
  const Q=P*drift/(abs(V)*height);
  near(Q,s.Q,1e-12);eq(s.byQ,Q<=.05);
  assert.ok(Q<=1/3);near(s.qFactor,1/(1-Q));
 }
}

function limit36(ends){
 const [a,b]=ends.map(abs),M2=max(a,b);
 const ratio=M2<=1e-9?null:Math.sign(ends[0]*ends[1])*min(a,b)/M2;
 return {M2,ratio,limit:ratio===null?22:min(40,34-12*ratio)};
}

function classify(s,q,g,member,sustained){
 eq([s.story,s.direction,q.axis,q.memberId],[g.story,g.direction,g.axis,g.id]);
 const {ratio,limit,M2}=limit36(q.first),b=q.braced;
 const minimum=q.P*(.015+.03*.675);
 if(ratio===null)eq(b.ratio,null);else near(ratio,b.ratio);
 near(limit,b.limit);near(M2,b.M2);near(minimum,b.minimum);
 eq(g.braced<=limit,b.shortBraced);
 const beta=min(1,sustained/q.P),Pc=pc(1,g.lu,beta);
 const Cm=minimum>M2||ratio===null?1:.6+.4*ratio;
 const factor=delta(q.P,Pc,Cm),Mc=factor*max(minimum,M2);
 near(beta,b.betaDns);near(Pc,b.Pc,1e-6);near(Cm,b.Cm);
 near(factor,b.delta);near(Mc,b.Mc);eq(Mc>1.4*M2,b.exceedsRaw);
 const ends=[0,1].map(i=>{
  const first=q.first[i],direct=q.direct[i],amplified=q.locked[i]+s.deltaS*q.sway[i];
  near(first,member.first[i]);near(direct,member.second[i]);near(amplified,member.amplified[i]);
  const d=endMoment(first,direct,1.05),v=endMoment(first,amplified,1.05);
  eq(d.exceeds,q.overFive[i]);
  return {first,direct,amplified,dRatio:d.ratio,sRatio:v.ratio,dFive:d.exceeds,sFive:v.exceeds};
 });
 return {...g,Pu:q.P,ends,ratio,limit,shortBraced:b.shortBraced,longSway:g.sway>22,
  minimum,minimumControls:minimum>M2,Cm,beta,deltaNs:factor,Mc,rawExceeds:b.exceedsRaw};
}

// Each probe is one selected physical end. Multiple targets may use one
// offset. These are diagnostic tests outside the 100 original conditions.
function offsets(cases,geometry,stories){
 const result=offset36(),seen=new Set(),rows=[];
 eq([result.sourceHash,result.includedInDesignCases,result.designTransferAllowed,
  result.sourceRowsReclassified],[hash,false,false,0]);
 for(const p of result.probes){
  const g=geometry.get(p.member+p.axis);
  const c=cases.find(c=>c.comboId===p.combo&&c.offset===0);
  const patterns=Object.keys(c.combo.factors).filter(k=>/^E[XY](-NEG)?$/.test(k));
  eq(patterns.length,1);
  const loading=patterns[0][1];
  assert.ok(directions.includes(loading)&&g.direction!==loading);
  const anchors=stories.filter(s=>s.comboId===p.combo&&s.story===g.story&&s.direction===g.direction);
  eq(anchors.map(s=>s.offset).sort((x,y)=>x-y),[-.05,0,.05]);
  assert.ok(anchors.every(s=>s.Vu===0&&s.Q===null));
  near(p.fraction*(loading==='X'?7200:5000),p.offsetMM);
  const key=[p.combo,p.member,p.axis,p.end,p.kind].join('|');
  assert.ok(!seen.has(key)&&['zero','rounded'].includes(p.kind));
  seen.add(key);
  eq(endMoment(p.firstKNm,p.secondKNm,1.05).exceeds,p.five);
  eq(endMoment(p.firstKNm,p.secondKNm,1.4).exceeds,p.over14);
  if(p.kind==='zero')assert.ok(abs(p.firstKNm)<=1e-9);
  else assert.ok(Number.isInteger(p.offsetMM));
  rows.push({...p,story:g.story,direction:g.direction});
 }
 const summary=kind=>{
  const a=rows.filter(p=>p.kind===kind);
  return {targets:a.length,combinations:new Set(a.map(p=>p.combo)).size,
   conditions:new Set(a.map(p=>p.combo+'|'+p.offsetMM)).size,
   physicalEnds:new Set(a.map(p=>p.member+p.axis+p.end)).size,
   five:count(a,p=>p.five),over14:count(a,p=>p.over14)};
 };
 const zero=summary('zero'),rounded=summary('rounded');
 eq([result.summary.seismic,zero.targets,zero.combinations,zero.five,zero.over14,
  rounded.targets,rounded.conditions,rounded.five,rounded.over14],[20,200,12,200,200,200,132,104,52]);
 return {rows,zero,rounded};
}

function summarize(stories,axes){
 const ends=axes.flatMap(q=>q.ends),known=stories.filter(s=>s.Q!==null);
 const ratio=k=>max(...ends.map(e=>e[k]).filter(Number.isFinite));
 return {stories:stories.length,axes:axes.length,ends:ends.length,
  knownQ:known.length,maxQ:max(...known.map(s=>s.Q)),aboveQ:count(known,s=>s.Q>.05),
  unknownQ:stories.length-known.length,zeroWithDrift:count(stories,s=>s.Q===null&&s.delta0>1e-10),
  zeroWithTotal:count(stories,s=>s.Q===null&&s.deltaTotal>1e-10),
  unexcited:count(stories,s=>s.unexcited),byEnd:count(stories,s=>s.byEnd),
  undefinedRatio:count(ends,e=>e.dRatio===null),maxDirect:ratio('dRatio'),maxSway:ratio('sRatio'),
  directFive:count(ends,e=>e.dFive),swayFive:count(ends,e=>e.sFive),
  swayFiveZeroShear:sum(axes,a=>a.Vu===0?count(a.ends,e=>e.sFive):0),
  assumedShort:count(axes,a=>a.shortBraced),longSway:count(axes,a=>a.longSway),
  falseShort:count(axes,a=>a.falseShort),bothTiny:count(axes,a=>a.ratio===null),
  minimumControls:count(axes,a=>a.minimumControls),mcOverRaw:count(axes,a=>a.rawExceeds),
  maxDeltaNs:max(...axes.map(a=>a.deltaNs)),maxDeltaS:max(...stories.map(s=>s.deltaS)),k:range(axes,a=>a.k),
  braced:range(axes,a=>a.braced),sway:range(axes,a=>a.sway)};
}

export function classifyFrame36(sys){
 const {frame,model}=sys;
 const geometry=geometry36(sys),cases=studyCases(model,true);
 const stories=[],axes=[],seen=new Set();
 for(const c of cases){
  const {analysis,stories:levels,members}=solveTrial36(sys,c);
  eq(levels.length,6);
  for(const s of levels){
   checkQ(frame,c,s,analysis);
   const {comboId,offset,story,direction,Vu,Q}=s;
   eq([comboId,offset],[c.comboId,c.offset]);
   const id=[comboId,offset,story,direction].join('|');
   assert.ok(!seen.has(id));seen.add(id);
   const sumPc=sum(s.columns,q=>{
    const g=geometry.get(q.memberId+q.axis);
    return pc(g.k,g.lu);
   });
   near(sumPc,s.sumPc,1e-6);near(delta(s.sumPu,sumPc),s.deltaS);
   const current=s.columns.map(q=>{
    const g=geometry.get(q.memberId+q.axis);
    const member=members.find(m=>m.memberId===q.memberId).axes.find(a=>a.axis===q.axis);
    near(q.P,analysis.first.end.get(q.memberId)[0]);
    for(const key of ['first','direct','locked','sway']){
     const z=analysis[key].end.get(q.memberId);
     const local=g.axis==='Mz'?[-z[5],z[11]]:[z[4],-z[10]];
     for(const [i,v]of local.entries())near(v,q[key][i]);
    }
    const sustained=sys.dead.end.get(q.memberId)[0]*c.combo.factors.D;
    return {comboId,offset,Vu,Q,deltaS:s.deltaS,...classify(s,q,g,member,sustained)};
   });
   eq(new Set(current.map(q=>q.id)).size,6);
   const ends=current.flatMap(a=>a.ends);
   const directFive=count(ends,e=>e.dFive),swayFive=count(ends,e=>e.sFive);
   eq(directFive,s.overFive);
   const quiet=Vu===0&&s.columns.every(q=>q.sway.every(M=>abs(M)<=1e-9));
   eq(quiet,s.unexcited);
   eq(!quiet&&directFive===0&&ends.some(e=>e.dRatio!==null),s.byEnd);
   stories.push({comboId,offset,story,direction,Vu,Q,sumPu:s.sumPu,lc:s.height,delta0:s.delta0,deltaS:s.deltaS,
    deltaTotal:s.deltaTotal,qReason:s.qReason,byQ:s.byQ,byEnd:s.byEnd,unexcited:s.unexcited,
    directFive,swayFive,undefinedRatio:count(ends,e=>e.dRatio===null),
    short:count(current,a=>a.shortBraced),long:count(current,a=>a.longSway)});
   axes.push(...current);
  }
 }
 return {cases,geometry,stories,axes,summary:summarize(stories,axes)};
}

function run(){
 const sys=trialSystem36(),{model}=sys;
 eq(frameHash(model),hash);
 const {cases,geometry,stories,axes,summary}=classifyFrame36(sys);
 const probes=offsets(cases,geometry,stories);
 const byStory=[];
 for(const story of [1,2,3])for(const direction of directions){
  const on=a=>a.story===story&&a.direction===direction;
  const group=stories.filter(on),columns=axes.filter(on);
  const rounded=probes.rows.filter(p=>on(p)&&p.kind==='rounded');
  const lu=[0,1,2].map(y=>{
   const axis=direction==='X'?'Mz':'My';
   const lengths=[0,1].map(x=>geometry.get('C'+story+x+y+axis).lu);
   near(lengths[0],lengths[1]);
   return lengths[0];
  });
  eq([group.length,columns.length],[100,600]);
  byStory.push({story,direction,lu,...summarize(group,columns),rounded:rounded.length,
   roundedFive:count(rounded,p=>p.five),roundedOver14:count(rounded,p=>p.over14)});
 }
 eq(byStory.map(s=>[s.knownQ,s.swayFive,s.rounded,s.roundedFive,s.roundedOver14]),[
  [44,8,8,8,8],[44,4,88,44,16],[44,0,0,0,0],[44,14,64,34,24],[44,0,0,0,0],[44,6,40,18,4]
 ]);
 eq([summary.stories,summary.axes,summary.ends,summary.knownQ,summary.unknownQ,summary.aboveQ],
  [600,3600,7200,264,336,0]);
 eq([summary.zeroWithDrift,summary.zeroWithTotal,summary.unexcited,summary.byEnd],[192,210,126,474]);
 eq([summary.directFive,summary.swayFive,summary.swayFiveZeroShear,summary.undefinedRatio],[0,32,32,72]);
 eq([summary.assumedShort,summary.longSway,summary.bothTiny,summary.falseShort],[3600,3600,36,200]);
 eq([summary.minimumControls,summary.mcOverRaw],[814,740]);
 const panelTrap=[...geometry.values()].filter(g=>g.falseShort);
 eq(panelTrap.map(g=>g.id+g.axis).sort(),['C301My','C311My']);
 near(summary.maxQ,.003764443817953455);near(summary.maxDirect,1.0450358104,1e-7);
 near(summary.maxSway,1.1303167391,1e-7);
 eq(frameHash(model),hash);
 const packet={schema:'rc36-classify-v1',sourceHash:hash,trial:'R36',status:'REVIEW_REQUIRED',
  conditionalOnFixedDirectEnds:summary.directFive===0&&summary.assumedShort===summary.axes,
  bracingAccepted:false,kAccepted:false,sourceRowsReclassified:0,designTransferAllowed:false,
  engineeringQualification:'NOT_ESTABLISHED',summary,byStory,panelTrap,
  additionalProbes:{includedInDesignCases:false,zero:probes.zero,rounded:probes.rounded}};
 return {packet,stories,axes};
}

function csv(kind,rows){
 const axis=kind==='axes';
 const common=['모델','원본해시','조합','편심비','층','방향','Vu_kN','Q','비횡구속_δs'];
 const end=i=>['1차_kNm','직접_kNm','확대_kNm','직접비','확대비','직접5%초과','확대5%초과'].map(s=>i+'_'+s);
 const labels=axis?['기둥','축','Pu_kN','층고_m','하부보춤_m','상부보춤_m','순길이_m','r_m',
  '횡구속가정_k','횡구속가정_klu/r','M1/M2','횡구속한계','횡구속가정_생략가능',
  '비횡구속추정_k','비횡구속_klu/r','비횡구속_장주','패널높이오용시_순길이_m','패널높이오용시_klu/r',
  '패널높이오용시_오분류','횡구속가정_M최소_kNm','최소모멘트지배','Cm','βdns','횡구속가정_δns','횡구속가정_Mc_kNm',
  ...end('i'),...end('j')]:
  ['ΣPu_kN','층고_m','수평하중_Δ0_m','전체_상대변위_m','Q미정사유','Q기준이내','단부근거있음','무여기',
   '단부비미정','직접5%초과','확대5%초과','횡구속가정_생략가능축','비횡구속_장주축'];
 const header=[...common,...labels,'검토상태','횡구속채택','k채택','설계반영'];
 function cell(x){
  if(x===null)return '';
  if(Number.isFinite(x)||typeof x==='boolean')return String(x);
  assert.ok(typeof x==='string'&&!/^[\s=+@-]|[\r\n,"]/.test(x));
  return x;
 }
 eq(rows.length,axis?3600:600);
 const lines=rows.map(a=>{
  const values=axis?[a.id,a.axis,a.Pu,a.lc,a.lower,a.upper,a.lu,a.r,1,a.braced,a.ratio,a.limit,
   a.shortBraced,a.k,a.sway,a.longSway,a.panelLu,a.panelRatio,a.falseShort,a.minimum,a.minimumControls,
   a.Cm,a.beta,a.deltaNs,a.Mc,...a.ends.flatMap(e=>[e.first,e.direct,e.amplified,e.dRatio,e.sRatio,e.dFive,e.sFive])]:
   [a.sumPu,a.lc,a.delta0,a.deltaTotal,a.qReason,a.byQ,a.byEnd,a.unexcited,a.undefinedRatio,
    a.directFive,a.swayFive,a.short,a.long];
  const cells=['R36',hash,a.comboId,a.offset,a.story,a.direction,a.Vu,a.Q,a.deltaS,...values,
   'REVIEW_REQUIRED',false,false,false];
  eq(cells.length,header.length);
  return cells.map(cell).join(',');
 });
 return '\ufeff'+[header.join(','),...lines].join('\r\n')+'\r\n';
}

if(import.meta.main){
 const [mode,dir,...rest]=process.argv.slice(2);
 assert.ok(!rest.length&&(mode==='--check'&&dir===undefined||mode==='--export'&&dir),
  '--check | --export NEW_DIRECTORY');
 eq([[1,1],[1,-1],[2,0],[0,0]].map(p=>limit36(p).limit),[22,40,34,22]);
 eq(limit36([0,0]).ratio,null);
 eq(limit36([-1,1]).ratio,-1);
 eq(limit36([-1,-1]).ratio,1);
 assert.throws(()=>delta(75,100));
 assert.throws(()=>delta(76,100));
 const result=run(),files=['axes','stories'].map(k=>[k+'.csv',csv(k,result[k])]);
 if(mode==='--export'){
  mkdirSync(dir);
  for(const [name,data]of files)writeFileSync(join(dir,name),data,{flag:'wx'});
 }
 console.log(JSON.stringify(result.packet));
}
