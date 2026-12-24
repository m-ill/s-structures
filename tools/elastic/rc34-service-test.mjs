// Usage from the repository root. No files are written.
// node tools/elastic/rc34-service-test.mjs detail-book.json detail-review.json
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {frameHash} from '../../src/design/rc31/analysis.js';
import {stableHash} from '../../src/core/stableHash.js';
import {serviceField,serviceChord,serviceSolve} from '../../src/design/rc31/rc34ServiceField.js';
import {serviceCrack} from '../../src/design/rc31/rc34ServiceCrack.js';
import {buildRc34ServiceReview} from '../../src/design/rc31/rc34Service.js';

const [bookPath,reviewPath]=process.argv.slice(2);
if(bookPath==='--help' || process.argv.length!==4){
  console.log('node tools/elastic/rc34-service-test.mjs detail-book.json detail-review.json');
  process.exit(bookPath==='--help'?0:2);
}
const read=p=>JSON.parse(readFileSync(p,'utf8').replace(/^\uFEFF/,''));
const book=read(bookPath),detail=read(reviewPath),model=book.pages[0].model;
assert.equal(book.fixtureVersion,'rc34-kds-candidate-v1');
assert.equal(detail.version,book.fixtureVersion);
assert.equal(detail.sourceHash,frameHash(model));
assert.equal(detail.designTransferAllowed,false);
assert.equal(detail.selected,false);
assert.equal(detail.engineeringQualification,'NOT_ESTABLISHED');
assert.equal(detail.disposition,'REVIEW_REQUIRED');
assert.equal(detail.scope,undefined);
const {digest,...payload}=detail;
assert.equal(digest,stableHash(payload));

const m=model,{direct:d,linear:l,physical:sets}=detail;
const report=buildRc34ServiceReview(m,d,l,sets);
assert.equal(stableHash(report),stableHash(detail.service),'saved column evidence changed');
assert.equal(report.rows.length,54);
assert.equal(report.summary.computed,54);
assert.equal(report.summary.sustained,18);
assert.equal(report.summary.reviewRequired,54);
assert.equal(report.designTransferAllowed,false);
assert.equal(report.globalMethodQualified,false);
for(const r of report.rows){
  assert(r.computed&&r.reviewRequired&&r.codeStatus==='NOT_ESTABLISHED');
  assert.equal(r.sustained,r.comboId==='D-ONLY');
  for(const p of [r.direct,r.linear]){
    assert.equal(p.sourceDeflectionStatus,'OK');
    assert(p.deltaMm<1e-12&&p.endResidual<1e-8&&p.shorteningMm>0&&p.swayMm>=0);
    assert(p.chord.boundMm===Math.hypot(p.chord.vMm,p.chord.wMm));
    if(r.sustained){
      assert.equal(p.increment.boundMm,0);assert(p.sourceDemandMm>0);
      assert.equal(p.crack.stations,121);assert(p.crack.errorMm<1e-12);
      assert.equal(p.crack.dryLimitMm,.4);assert(p.crack.widthBoundMm>=0&&p.crack.widthBoundMm<.061);
      assert.equal(p.crack.assumedTensileMPa,2);assert(p.crack.maxResidual<1e-9);
    }else assert(!p.crack&&p.increment.boundMm>0);
  }
}
const pick=(items,obj)=>items.find(r=>Object.entries(obj).every(([k,v])=>r[k]===v));
const row=(run,checkId,comboId='D-ONLY')=>pick(run.rows,{checkId,entityId:'C100',comboId});
const resp=run=>pick(run.responses,{id:'D-ONLY'});
const raw=sets['D-ONLY'];
let rejected=0;
function reject(obj,key,value,why){
  const prev=obj[key];
  try{
    obj[key]=value;
    assert.throws(()=>buildRc34ServiceReview(m,d,l,sets),new RegExp('RC34_SERVICE_'+why));
    rejected++;
  }finally{obj[key]=prev;}
}
reject(d,'sourceHash','stale','SOURCE');
reject(l,'designTransferAllowed',true,'SOURCE');
reject(sets,'D-ONLY',undefined,'DIRECT');
reject(raw,'method','off','DIRECT');
reject(raw.combo,'factors',{D:1,L:1},'DIRECT');
reject(raw.reactions.N000,'rz',0,'BASE');
reject(raw.disp.N000,0,.01,'FIXED');
reject(resp(l).displacements.N000,5,.1,'FIXED');
reject(raw.memberResults,'C100',undefined,'ACTIONS');
reject(raw.disp.N100,2,NaN,'ACTIONS');
reject(raw.memberResults.C100.end,8,Infinity,'ACTIONS');
reject(resp(l).displacements.N100,0,.001,'EQUILIBRIUM');
reject(raw.disp.N100,4,.1,'EQUILIBRIUM');
for(let k=0;k<12;k++) reject(raw.memberResults.C100.end,k,.02,'EQUILIBRIUM');
const force=pick(resp(d).forces,{id:'C100'});
reject(force,'Mz',-force.Mz,'EQUILIBRIUM');
reject(resp(d).mesh,'converged',false,'MESH');
reject(resp(d).mesh,'divisions',7,'MESH_MISMATCH');
reject(resp(l),'profileHash','x'.repeat(64),'MESH_MISMATCH');
reject(row(d,'rc-deflection'),'demand',null,'DEFLECTION_SOURCE');
reject(row(l,'rc-deflection'),'review',false,'DEFLECTION_SOURCE');
reject(row(d,'rc-serviceability'),'capacity',1,'CRACK_SOURCE');
reject(row(l,'rc-serviceability'),'demand',NaN,'CRACK_SOURCE');
reject(row(d,'rc-serviceability','SLS-G'),'reason',null,'COMPANION');
reject(l,'rows',[...l.rows,row(l,'rc-deflection')],'UNIQUE');
reject(d,'rows',d.rows.filter(r=>r!==row(d,'rc-serviceability')),'UNIQUE');
for(const [key,value,why] of [
  ['nonstructuralDamageSensitive',undefined,'SCOPE'],['crackWidthEnvironment','wet','SCOPE'],
  ['serviceSustainedComboId','SLS-DL','SCOPE'],['crackEvaluationFactor',1,'SCOPE'],
  ['crackEffectiveTensileStrength',0,'SQUARE_COLUMN'],['crackSustainedLoadReference','','SCOPE'],
  ['bars',[],'BARS'],['bars',Array(2).fill(m.designDetails.reinforcement[0].bars[0]),'BARS']
]){
  const candidate=structuredClone(m);candidate.designDetails.reinforcement[0][key]=value;
  const sourceHash=frameHash(candidate);
  assert.throws(()=>buildRc34ServiceReview(candidate,{...d,sourceHash},{...l,sourceHash},sets),new RegExp('RC34_SERVICE_'+why));
  rejected++;
}
assert.throws(()=>serviceSolve([[1,2],[2,1]],[1,0]),/TANGENT/);
assert.throws(()=>serviceCrack({},null,0),/STEPS/);
// Rigid translation and rotation give zero chord. Uniform moment imposes
// constant curvature, max |u|=|M| L²/(8 EI), independent of shear stiffness.
const L=3.5,B=.66,E=29.07e6,G=12.11e6,J=.0266,M=20,r=M*L/(2*.7*E*B**4/12);
const EI=.7*E*B**4/12,GA=G*5*B*B/6;
// Cantilever under tip shear. The shear part is linear and drops out of
// the chord, leaving the cubic extremum at x/L = 1 - 1/sqrt(3).
const F=100,tip=F*(L**3/(3*EI)+L/GA),theta=F*L**2/(2*EI);
// With symmetric imposed end rotations and constant compression P, the
// exact Timoshenko solution satisfies v'=q*theta and theta''+k² theta=0.
const P=500,q=GA/(GA-P),k=Math.sqrt(P*q/EI);
const exactM=EI*r*k/Math.tan(k*L/2),exactV=1000*r*q*Math.tan(k*L/4)/k;
let momentError=2e-6;
for(const n of [2,3,6,10,20]){
  const params={L,B,E,G,J,n};
  const field=serviceField(params,[0,0,0,0,-r,0],[0,0,0,0,r,0],false);
  assert(Math.abs(serviceChord(field).boundMm-M*L*L*1000/(8*EI))<1e-11);
  const rigid=serviceField(params,[.001,.005,0,.002,.001,0],[.001+L*.001,.005-L*.002,0,.002,.001,0],false);
  assert(serviceChord(rigid).boundMm<1e-9);
  const shear=serviceField(params,[0,0,0,0,0,0],[0,tip,0,-theta,0,0],false);
  assert(Math.abs(serviceChord(shear).boundMm-F*L**3*1000/(9*Math.sqrt(3)*EI))<1e-10);
  assert(Math.abs(shear.end[8]-F)<1e-8);
  const axial=serviceField(params,[0,0,0,0,-r,0],[0,0,-P*L/(E*B*B),0,r,0],true);
  assert(Math.abs(serviceChord(axial).boundMm-exactV)<(n%2?2e-6:1e-10));
  const error=Math.abs(axial.end[11]-exactM);
  assert(error<momentError);
  momentError=error;
}
assert(momentError<1e-8);

// A 600 mm square split at the centroid by a straight neutral axis.
// The concrete compression block is triangular. Two compression bars
// displace concrete and the two tension bars carry Es*0.24*curvature.
const arm=.24,diameter=.0191,area=.0002865,cover=.3-arm-diameter/2;
const bars=[arm,-arm].flatMap(y=>[arm,-arm].map(z=>({y,z,diameter,area,cover})));
const section={B:.6,ft:2,E:30e6,Es:200e6,fc:36,fy:400,bars};
const {E:Ec,Es}=section,curvature=.0002;
const N=curvature*Ec*(-.6*.3**2/2+2*area*arm);
const moment=curvature*(Ec*.6*.3**3/3+2*area*(2*Es-Ec)*arm*arm);
for(const moments of [[moment,0],[0,-moment]]){
  const axes=moments.map(t=>({parts:[{force:[0,t,0,-t]}]}));
  const crack=serviceCrack(section,{end:[0,0,0,0,0,0,N],L,axes});
  assert.equal(crack.tensileBars,2);
  assert(Math.abs(crack.maxStressMPa-9.6)<1e-8);
  assert(Math.abs(crack.widthBoundMm-1.7*500.9*arm*curvature)<1e-11);
}

console.log(JSON.stringify({negativeInputs:rejected+2,analyticTests:22,summary:report.summary,
  designTransferAllowed:false}));
