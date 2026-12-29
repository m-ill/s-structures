// One compact, deterministic input to the DANB annex, generated from
// fresh independent calculations. Large per-case ledgers stay local.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {C39} from '../../src/design/rc39/model.js';
import {C40,limits,nominal,edges,shifts,cover} from './rc40-model.mjs';
import {columns,cage,params} from './rc40-cage.mjs';

export const fixed=(_,v)=>{
 if(typeof v!=='number')return v;
 assert(Number.isFinite(v));
 return +v.toFixed(6);
};
const digest=o=>createHash('sha256').update(JSON.stringify(o,fixed)).digest('hex');
const select=(o,names)=>Object.fromEntries(names.split(' ').map(k=>{
 assert(k in o,k);return [k,o[k]];
}));
const ref=k=>new URL('../../verification/evidence/rc40/'+k+'.json',import.meta.url);
const parse=f=>JSON.parse(readFileSync(f,'utf8'));
const stopped={status:'REVIEW_REQUIRED',designTransferAllowed:false,engineeringQualification:'NOT_ESTABLISHED',
 adopted:false,fabricationApproved:false,sourceRowsReclassified:0,groundVerified:false,waiverApplied:false};
export function schedule(layout,development){
 const forms=[false,true].map(b=>cage(params,b).map(t=>[t.axis,t.index,t.ids,t.primitives]));
 const {rows}=layout.elevation,{tolerances,depth,alternativeRafts}=development;
 return digest({source:C40,columns:columns(),forms,rows,edges,shifts,cover,nominal,limits,
  tolerances,depth,mat:alternativeRafts.P,field:{radius:1,common:1,level:[.2,.5,.5],inner:.3,beam16:1,
   S:590000,p:3200,Av:590,depthError:13}});
}
function reference(replay){
 const actual=parse(ref('solvers'));
 assert(!actual.replay&&replay.replay);
 for(const r of [actual,replay]){
  assert(r.sourceHash===C40&&r.cases===100&&r.numbersPerRun===77744&&!r.designTransferAllowed);
  assert.deepEqual(r.solverVersions,{opensees:'3.8.0',scipy:'1.17.0'});
  for(const key of ['opensees','scipy']){
   const x=r.engines[key];
   assert.equal(x.absoluteSHA256,actual.engines[key].absoluteSHA256);
   if(r.replay)assert.equal(x.rawSHA256,null);
   else assert.match(x.rawSHA256,/^[a-f0-9]{64}$/);
   const {boundsM,ends}=x.metrics;
   assert(Math.max(...Object.values(boundsM))<2e-6&&
    Math.max(...Object.values(ends).flatMap(Object.values))<1e-6);
  }
 }
 assert.equal(actual.cuts.numbersPerRun,140400);
 for(const solver of ['opensees','scipy','between'])for(const route of ['first','direct','sway']){
  const values=actual.cuts[solver][route];
  assert.deepEqual(Object.keys(values).sort(),['My','Mz','N','T','Vy','Vz']);
  for(const x of Object.values(values))assert(Number.isFinite(x)&&x>=0&&x<=
   (route==='direct'&&solver!=='opensees'?3e-7:1e-8));
 }
 return actual.numbersPerRun;
}

export function proof40(dir){
 const read=k=>parse(join(dir,k+'.json'));
 const {summary:s,rows}=read('detail'),t=read('tilt'),a=read('strength'),l=read('layout'),
  scope=read('scope'),sym=read('symmetry'),w=read('widths'),d=read('development'),r=read('raft');
 for(const x of [a,l,scope,sym,w,r])assert(x.source===C40&&x.designTransferAllowed===false);
 assert(d.hash===C40&&!d.designTransferAllowed&&s.source===C39&&t.source===C39);
 assert(!a.adopted&&!a.fabricationApproved&&!scope.waiverApplied&&!r.groundVerified);
 const {gauge:g,elevation:e}=l;
 const {candidate:main,reference400:before}=s.checks;
 assert.deepEqual(s.datum,{a:params.a,m:params.m,c:params.c,b:params.b,c22:null,b22:null,
  s:limits[0],upper_s:limits[1],S:590000,p:3200,Av:590,jig:1,err:5,depth:13});
 assert(s.recovered===4800&&s.added===0&&a.checks.columnShear.over===0&&rows.length===7200);
 assert(new Set(rows.map(r=>[r.id,r.method,r.i,r.axis].join('/'))).size===7200);
 assert.equal(rows.filter(r=>r.old>1&&r.ratio<=1).length,before.over);
 assert.equal(rows.filter(r=>r.ratio>1).length,main.over);
 const peak=rows.reduce((a,b)=>b.ratio>a.ratio?b:a);
 assert(Math.abs(a.checks.columnShear.ratio-peak.ratio)<1e-7);
 assert(l.minimum>=80/3&&l.result.length===3&&l.panels.length===18&&l.checks===21600);
 assert(g.S>=s.datum.S&&g.p<=s.datum.p&&g.projection.every(v=>v.full>=s.datum.Av));
 assert(e.ranges.every((v,i)=>v.actual<=limits[i]&&v.pitch<=nominal[i]));
 assert(e.ends.every(t=>t.farPlane<=50)&&e.rows.length===130);
 assert.deepEqual(e.rows.slice(0,6).map(v=>-v.z).reverse(),d.depth.levels);
 assert.deepEqual(e.rows.slice(0,6).map(v=>v.e).reverse(),d.depth.errors);
 assert.equal(e.rows[6].z+e.rows[6].e+15.9,d.depth.whole);
 assert(d.depth.whole<=50&&d.depth.pitchMax<=g.pitchLimit&&d.depth.cross>=80/3);
 assert(d.alternativeRafts.ends.every(v=>v.deepest>0));
 const three=Math.max(...g.projection.map(t=>{
  const [a,,m,,b]=t.positions;
  return Math.max(m-a,b-m)+2;
 }));
 assert(three>350&&g.projection.every(p=>p.full<Math.max(...g.need)));
 const excess=read('excess'),clear=excess.summary[2];
 assert.equal(excess.source,C40);
 assert(!excess.waiverApplied&&!excess.designTransferAllowed&&excess.sourceRowsReclassified===0);
 assert.equal(clear.divisions,16);
 assert.equal(clear.zones,1094);
 assert.deepEqual(clear.bins,[12,136,326]);
 assert.equal(excess.priority.length,12);
 assert.equal(excess.pairs,scope.finite);
 const external=parse(ref('excess'));
 assert.equal(external.source,C40);
 assert(!external.waiverApplied&&!external.designTransferAllowed);
 for(const [item,i,limit] of [[external.opensees,1,1.5e-11],[external.scipy,2,2e-6]]){
  const local=excess.summary[i];
  assert(item.pairs===scope.finite&&item.minSide>0&&item.compareDivisions===local.divisions);
  assert(item.maximumDifference<limit&&Math.abs(item.maximum-local.peak)<limit);
  assert.deepEqual(item.priority,excess.priority);
 }
 assert(clear.peak<.1&&clear.minExtra>0&&clear.minFirst>0&&excess.change[1].extra<1.8e-5);
 assert(t.finalXY===d.tolerances.column&&t.jig===s.datum.jig&&t.common===d.tolerances.pairShift);
 assert(t.endPairs===7200&&t.cases.every(c=>c.tests.every(v=>!v.unresolved)));
 assert(scope.pairs.length===686&&a.counts[0][0]===686&&a.counts[1][0]===432);
 assert.equal(w.start,153629);assert.equal(w.checked,686);
 assert(sym.out.length===3&&sym.out.every(v=>v.tiny===264&&v.basicTiny===60&&v.maxRatio<1.05));
 const ratio=k=>select(s.checks[k],'over ratio');
 const cases=['reference400','reference437','candidate','refinedRatio','fixed437','pitchPlusThree',
  'pitchPlusFour','outerOnly','clearMinusTen','freeShiftRatio','all100','depthMinusOne','addedPDelta'];
 const plates=[r.rectangle,r.square].map(q=>({B:q.geometry.B,L:q.geometry.L,...q.checks,
  service:q.service.maxGrossKPa,ritz:Math.max(...q.ritz)}));
 assert(plates.every(v=>v.ritz<1)&&r.reactions===1200);
 const o=read('oblique');
 assert(o.source===C39&&o.equilibria===144000&&!o.designTransferAllowed&&!o.codeInterpretationConfirmed);
 const oblique=Object.fromEntries(['majorFixed','majorMove2','fixed','fixed500','scaled','scaled500'].map(k=>{
  const b=o.checks[k];
  assert.equal(b.rows,7200);
  return [k,{lower:b.lower,nom:select(b.tests.actual,'over peak'),loss:select(b.tests.minus13,'over peak stress')}];
 }));
 const p=read('contacts');
 assert(p.points===17940&&p.lines===1560&&!p.seatClearanceApproved&&!p.nominalPenetration);
 assert(p.phases.every(q=>q.pairs===17&&q.locations.length===25&&q.sameLayerLower>80/3));
 const contacts={...select(p,'points lines extra'),maxBand:Math.max(...p.phases.map(q=>q.maxBand)),
  side:Math.min(...p.phases.map(q=>q.sameLayerLower)),adverse:p.adverse};
 assert(scope.finite===686&&scope.ledger.length===702&&scope.ledger.every(v=>!!v.witness===v.over));
 // Select by member and load, not a platform-sensitive tie-breaking rank.
 const witness=[['C311','MAX-EX-N'],['BX11','MAX-EX-P']].map(([id,combo])=>{
  const v=scope.ledger.find(x=>x.member===id&&x.combo===combo);
  assert(v?.witness?.excess>0);
  return {id,combo,...v.witness};
 });
 const j=read('joint'),b=read('restart');
 assert(b.source===C39&&b.attempts===259200&&!b.failures&&!b.allRootsCertified&&!b.designTransferAllowed);
 assert(j.source===C40&&!j.transferRuleConfirmed&&!j.designTransferAllowed);
 const restart={...select(b,'attempts extraRoots changedDepth'),...select(b.checks.scaled[13],'over peak floors stress flow')};
 assert.deepEqual(j.checks.scaledRestart.before,restart.floors);
 const transfer=['fixedRestart','scaledRestart'].map(k=>{
  const v=j.checks[k];
  assert.equal(v.rows,7200);
  return select(v,'before after quakeOnly quake');
 });
 const other=read('alternatives');
 assert(other.source===C39&&!other.designTransferAllowed&&!other.adopted&&!other.fabricationApproved);
 assert(!other.allRootsCertified&&other.grid.trials===2401&&other.grid.eligible.length===32);
 assert.deepEqual(other.grid.preserved,[[350,350]]);
 assert.deepEqual(other.layouts.map(k=>k.over),[734,652,734,664]);
 assert(Math.abs(other.layouts[0].ratio-restart.peak)<1e-8&&other.layouts[1].ratio>restart.peak);
 const alternatives=other.layouts.map(t=>({a:t.layout.a,m:t.layout.m,
  ...select(t,'principal dReserve fourD guardKN centerReserve over ratio')}));
 const summary={alternatives,excess:{...select(clear,'divisions peak zones tied same other panel quiet bins'),priority:excess.priority},
  restart,transfer,contacts,witness,finite:scope.finite,oblique,schema:'rc40-verification-v1',basis:C39,source:C40,geometry:schedule(l,d),...stopped,
  layout:{...select(l,'minimum paired tied checks result axial5 across independent5 anchorage'),
   ...select(e,'ranges ends gap pitch roofCover stations pieces'),
   ...select(g,'area rho Aoh ph S p spacing need shaftNeed cover largestChord pitchLimit station bc'),
   axialBeam:l.axial,axialBars:g.axial,three,legs:g.projection[0],knots:g.phases[0].knots.length,
   cuts:g.phases[0].supports.slice(0,3).map(t=>t.cutLength)},
  depth:select(s,'d dlo dhi dReserve fourDReserve sMax axialKN fy400Guard fy500Guard minCompressionGap'),
  tilt:{gaps:t.cases.map(x=>[x.orthogonalKNm,x.minGap]),outside:t.bothComponentsAbove4530Nm},
  critical:select(peak,'id combo method axis offset P T L Vu Mpr d s Ve dReq sMax stress flow residual'),
  old:before.byFloor,main:main.byFloor,tests:Object.fromEntries(cases.map(k=>[k,ratio(k)])),
  ...select(a,'counts checks matched recalculatedEI'),scope:select(scope,'columns beams'),
  symmetry:{tiny:264,ratio:Math.max(...sym.out.map(v=>v.maxRatio))},width:w.low,
  vertical:d.vertical.groups.map(q=>select(q,'bar x y tension baseMargin roofMargin free5Margin tip50Margin base125 roof125')),
  base:{...select(d.depth,'levels errors whole pitchMax mesh endCover cross'),top50:d.alternativeRafts.ends[1].deepest50,margin:d.alternativeRafts.ends.map(t=>t.deepest),post:r.post.steel,
   clear:d.alternativeRafts.layouts[0].clear2.D25,plates},numbers:reference(read('replay'))};
 return JSON.parse(JSON.stringify(summary,fixed));
}
export function verified40(){
 const data=parse(ref('proof'));
 assert.equal(data.source,C40);assert.equal(data.basis,C39);
 assert.deepEqual(select(data,Object.keys(stopped).join(' ')),stopped);
 return data;
}
if(import.meta.main){
 const [dir,mode,...rest]=process.argv.slice(2);
 assert(dir&&!rest.length&&['--write','--check'].includes(mode));
 const data=proof40(dir);
 if(mode==='--write')writeFileSync(ref('proof'),JSON.stringify(data)+'\n',{flag:'wx'});
 assert.deepEqual(data,verified40());
 console.log(data.source,data.geometry,data.tests.candidate,data.counts);
}
