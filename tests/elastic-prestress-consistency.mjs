import assert from 'node:assert/strict';
import {test} from 'node:test';
import {Worker} from 'node:worker_threads';
import {createCantileverTipLoad} from '../src/index.js';
import {runAnalysisCase} from '../src/ui/analysisRunners.js';
import {createEigenAnalysisService} from '../src/compute/product/eigenAnalysisService.js';
import {executeProductionEigen} from '../src/compute/adapters/eigenProductionAdapter.js';
import {responseSpectrumPayload} from '../src/compute/product/eigenCasePayload.js';
import {buildElasticDynamicPacket} from '../src/dynamics/elasticDynamicPacket.js';
import {eigenCandidates,projectEigenDocument,projectEigenResult} from '../src/core/elasticEigenPacket.js';
import {createWorkflowInputIdentity} from '../src/core/workflowIdentity.js';
import {stableHash} from '../src/core/stableHash.js';
import {eigenElasticReport} from '../src/report/danb/elasticReport.js';

const opt = 'timoshenko-consistent-v1';
const approx = 'TIMOSHENKO_CONSISTENT_KG_NOT_IMPLEMENTED';
const blocker = 'PRESTRESS_RSA_MEMBER_RECOVERY_UNVERIFIED';
const mesh = 'TIMOSHENKO_KG_MESH_REFINEMENT_REQUIRED';
const copy = data => JSON.parse(JSON.stringify(data));
const close = (a,b) => assert.ok(Math.abs(a-b) < 1e-11 * Math.max(Math.abs(b),1), a+' vs '+b);
const spectrum = {method:'SRSS',directions:['z'],dampingRatio:0.05,scale:1,points:[{period:0,sa:1},{period:5,sa:1}]};
const gravity = {modalModeCount:1,prestressed:true,gravityCombinationId:'D_ONLY'};

function beam({axial=100,shear=true,selected=true,include=true}={}) {
  const m = createCantileverTipLoad({L:4}).model;
  m.nodes[1].mass = [0,0,1];
  m.loads[0].dir = axial > 0 ? '+x' : '-x';
  m.loads[0].P = Math.abs(axial);
  m.sections[0].Ay = m.sections[0].Az = 0.005;
  m.analysisSettings.includeShearDeformation = shear;
  if (selected) m.analysisSettings.elasticGeometricStiffness = opt;
  m.analysisCriteria = {preset:'kds',criteria:{pdelta:{includeTensionKg:include}}};
  m.analysisCases = [
    {id:'M',kind:'modal',settings:{...gravity}},
    {id:'R',kind:'responseSpectrum',settings:{...gravity,spectrum:copy(spectrum)}},
    {id:'B',kind:'buckling',settings:{modeCount:2,preloadCombinationId:'D_ONLY'}},
  ].map(item => ({...item,status:'not-run',name:item.id}));
  return m;
}
const run = (m,id) => runAnalysisCase(m,m.analysisCases.find(c => c.id===id));
function project(model,id,payload) {
  const analysisCase = model.analysisCases.find(c => c.id===id);
  const {inputHash} = createWorkflowInputIdentity({model,analysisCase});
  const origin = {source:'workflow',caseId:id,kind:analysisCase.kind,analysisRunId:'kg-run',
    resultHash:stableHash(payload),inputHash};
  const [source] = eigenCandidates(payload,origin,model);
  const packet = projectEigenResult(model,payload,source);
  const doc = projectEigenDocument(model,payload,source);
  assert.equal(packet.ok,source.available);
  assert.equal(doc.ok,source.available);
  assert.equal(packet.designTransferAllowed,false);
  assert.equal(doc.designTransferAllowed,false);
  if (doc.ok) assert.deepEqual(doc.summary,packet.summary);
  return doc;
}
function rejected(m,id,p,edits) {
  for (const edit of edits) {
    const other = copy(p);
    edit(other);
    const doc = project(m,id,other);
    assert.equal(doc.ok,false,edit.toString());
    assert.ok(doc.code);
    assert.equal(doc.tables,undefined);
  }
}

// Integrate unit-translation and unit-rotation displacement gradients using
// three-point quadrature. Condense the massless tip rotation (m = 1 t).
function omega(axial,shear,selected) {
  const L=4, EI=200e6*1e-4, GA=80e6*0.005;
  const phi=shear ? 12*EI/(GA*L*L) : 0;
  let vv=12*EI/(L**3*(1+phi)), vr=-6*EI/(L*L*(1+phi)), rr=(4+phi)*EI/(L*(1+phi));
  for (const [xi,w] of [[-Math.sqrt(3/5),5/9],[0,8/9],[Math.sqrt(3/5),5/9]]) {
    const r=(1+xi)/2;
    const dv=(6*r*(1-r)+(selected ? phi : 0))/(L*(1+(selected ? phi : 0)));
    const dr=r-dv*L/2;
    const n=axial*w*L/2;
    vv+=n*dv*dv;
    vr+=n*dv*dr;
    rr+=n*dr*dr;
  }
  return Math.sqrt(vv-vr*vr/rr);
}

test('Direct, modal and RSA use the same signed gravity forces and tension criterion', () => {
  for (const selected of [false,true]) for (const shear of [false,true]) {
    for (const include of [false,true]) for (const axial of [-100,100]) {
      const m = beam({selected,shear,include,axial});
      const applied = axial>0 && !include ? 0 : axial;
      const p = run(m,'M').payload;
      const rsa = run(m,'R').payload;
      const expected = omega(applied,shear,selected);
      close(p.modes[0].omega,expected);
      close(rsa.modalAnalysis.modes[0].omega,expected);
      const {basis,tangent,direct} = p.prestress;
      assert.equal(direct.result.axialForces.M1,axial);
      assert.equal(tangent.maxAbsAxialForce,Math.abs(applied));
      assert.equal(tangent.maxAbsAxialForce,direct.iterations.at(-1).tangent.maxAbsAxialForce);
      assert.equal(basis.excludedTensionMemberCount,applied===0 ? 1 : 0);
      assert.equal(basis.includeTensionKg,include);
      assert.deepEqual(rsa.prestress.basis,basis);
      assert.equal(rsa.prestress.direct,undefined);
      assert.equal(rsa.designTransferQualification.eligible,false);
      assert.equal(rsa.memberForces.designTransferQualification.eligible,false);
      assert.equal(rsa.combined.z.memberForces.designBlocked,true);
      assert.equal(rsa.designBlockReason,blocker);
      assert.equal(rsa.status,'preliminary');
      const doc = project(m,'M',copy(p));
      assert.ok(doc.ok,doc.code);
      assert.equal(doc.summary.excludedTensionMemberCount,basis.excludedTensionMemberCount);
      const html = eigenElasticReport(doc).pages.join('');
      assert.match(html,include ? /인장 포함/ : /인장 제외/);
      if (selected) {
        assert.equal(doc.summary.elasticGeometricStiffness,opt);
        assert.equal(basis.timoshenkoConsistentCount,shear && applied!==0 ? 1 : 0);
        assert.match(html,/전단변형 일관식 선택/);
        assert.ok(!rsa.limitationCodes.includes(approx));
      } else {
        assert.ok(!Object.hasOwn(doc.summary,'elasticGeometricStiffness'));
        assert.ok(!Object.hasOwn(basis,'timoshenkoConsistentCount'));
        if (shear && applied!==0) assert.ok(rsa.limitationCodes.includes(approx));
      }
    }
  }
});

test('old records must prove their actual tension and geometric stiffness basis', () => {
  const m = beam();
  const solved = run(m,'M').payload;
  const doc = project(m,'M',solved);
  assert.equal(doc.documentHash,project(m,'M',copy(solved)).documentHash);
  rejected(m,'M',solved,[
    p => { delete p.prestress.basis; },
    p => { p.prestress.basis.loadHash = 'old'; },
    p => { p.prestress.basis.axialForceHash = 'old'; },
    p => { p.prestress.basis.includeTensionKg = false; },
    p => { p.prestress.direct.criteria.includeTensionKg = false; },
    p => { delete p.prestress.direct.result.pDelta.elasticGeometricStiffness; },
    p => { delete p.prestress.direct.iterations.at(-1).tangent.elasticGeometricStiffness; },
    p => { p.prestress.direct.steps.at(-1).iterations.at(-1).tangent.geometricMemberCount = 0; },
    p => { delete p.prestress.tangent.elasticGeometricStiffness; },
    p => { p.prestress.tangent.timoshenkoConsistentCount = 0; },
    p => { p.prestress.direct.unilateral = {inactiveMemberIds:['M1']}; },
  ]);
  for (const changed of [beam({include:false}),beam({selected:false}),beam({axial:50})]) {
    assert.equal(project(changed,'M',solved).ok,false);
  }
  const old = beam({selected:false});
  const legacy = copy(run(old,'M').payload);
  delete legacy.prestress.basis;
  assert.equal(project(old,'M',legacy).ok,true);
  assert.equal(project(m,'M',legacy).ok,false);
  assert.equal(project(beam({selected:false,axial:50}),'M',legacy).ok,false);
  // Reproduce the old incorrect rebuilt tangent with the +100 kN contribution.
  const omit = beam({selected:false,include:false});
  const bad = copy(run(omit,'M').payload);
  bad.prestress.tangent = legacy.prestress.tangent;
  delete bad.prestress.basis;
  assert.equal(project(omit,'M',bad).code,'EIGEN_PRELOAD_UNQUALIFIED');
});

test('mixed-force preload preserves the exclusion in the tangent and the critical-load search', () => {
  const m = beam({axial:-150,include:false});
  m.nodes.push({id:'N3',x:8,y:0,z:0,mass:[0,0,1]});
  m.members.push({...m.members[0],id:'M2',n1:'N2',n2:'N3'});
  m.loads.push({...m.loads[0],id:'Q',node:'N3',dir:'+x',P:50});
  const p = run(m,'M').payload;
  const {direct,basis} = p.prestress;
  assert.deepEqual(direct.result.axialForces,{M1:-100,M2:50});
  assert.equal(direct.stability.critical.includeTensionKg,false);
  assert.equal(basis.excludedTensionMemberCount,1);
  assert.equal(basis.timoshenkoConsistentCount,1);
  assert.equal(project(m,'M',p).ok,true);
  rejected(m,'M',p,[
    p => { delete p.prestress.direct.stability.critical.includeTensionKg; },
    p => { p.prestress.direct.result.axialForces.M2=60; },
  ]);
  m.analysisCriteria.criteria.pdelta.includeTensionKg=true;
  const included = run(m,'M').payload;
  assert.equal(included.prestress.basis.timoshenkoConsistentCount,2);
  assert.ok(included.modes[0].omega>p.modes[0].omega);
});

test('buckling validates the governing shear plane, load factors, warnings and custom units', () => {
  const m = beam({axial:-100});
  m.members[0].customProps = {G:75000,Ay:80,Az:50};
  const p = run(m,'B').payload;
  const doc = project(m,'B',copy(p));
  assert.ok(doc.ok,doc.code || p.reason);
  const review = doc.summary.shearReview;
  assert.equal(review.memberId,'M1');
  assert.equal(review.plane,'local-z');
  assert.equal(review.shearRigidity,75e6*0.005);
  close(review.criticalShearRatio,p.criticalLoadFactor*100/review.shearRigidity);
  close(review.highestShearRatio,p.modes.at(-1).loadFactor*100/review.shearRigidity);
  assert.ok(review.highestShearRatio>review.criticalShearRatio);
  const html = eigenElasticReport(doc).pages.join('');
  assert.ok(html.includes(mesh));
  assert.match(html,/전단강성 검토/);
  assert.match(html,/국부 z축 처짐/);
  assert.match(html,/1차 비율/);
  assert.match(html,/최대 비율/);
  rejected(m,'B',p,[
    p => { delete p.geometricStiffness.shearReview; },
    p => { p.geometricStiffness.limitationCodes=[]; },
    p => { delete p.geometricStiffness.elasticGeometricStiffness; },
    p => { p.geometricStiffness.formulation='euler-bernoulli-small-displacement'; },
    p => { p.geometricStiffness.version='other'; },
    p => { p.geometricStiffness.timoshenkoConsistentCount=0; },
    p => { p.geometricStiffness.shearReview.memberId='other'; },
    p => { p.geometricStiffness.shearReview.plane='local-y'; },
    p => { const r=p.geometricStiffness.shearReview; r.shearRigidity*=2; r.criticalShearRatio/=2; r.highestShearRatio/=2; },
    p => { p.geometricStiffness.shearReview.compression=20; },
    p => { p.geometricStiffness.shearReview.criticalLoadFactor=2; },
    p => { p.geometricStiffness.shearReview.criticalShearRatio=-0.01; },
    p => { p.geometricStiffness.shearReview.highestShearRatio=1; },
    p => { p.geometricStiffness.shearReview.highestShearRatio=review.criticalShearRatio; },
  ]);
  for (const options of [{selected:false},{shear:false}]) {
    const older = beam({...options,axial:-100});
    const old = run(older,'B').payload;
    const projected = project(older,'B',old);
    assert.equal(projected.ok,true,projected.code);
    assert.equal(projected.summary.shearReview,undefined);
    assert.ok(!projected.summary.limitationCodes.includes(mesh));
    assert.equal(project(m,'B',old).ok,false);
    assert.equal(project(older,'B',p).ok,false);
  }
});

test('real worker, product and review paths agree, stale gravity recovery is rejected', async () => {
  const service = createEigenAnalysisService({worker:{workerFactory:(url,options)=>new Worker(url,options)}});
  try {
    for (const selected of [true,false]) for (const include of [true,false]) {
      const m = beam({selected,include});
      const modal = (await service.runModalRsa(m,{caseId:'M'})).result;
      const raw = (await service.runModalRsa(m,{caseId:'R'})).result;
      const low = (await executeProductionEigen('modalRsa',{model:m,caseId:'R'})).result;
      assert.deepEqual(raw.prestress.basis,low.prestress.basis);
      assert.equal(raw.modes[0].omega,low.modes[0].omega);
      assert.equal(low.rsa.designBlockReason,blocker);
      const rsa = responseSpectrumPayload(copy(raw),m.analysisCases[1].settings);
      const expected = run(m,'R').payload;
      close(modal.modes[0].omega,omega(include?100:0,true,selected));
      assert.equal(modal.modes[0].omega,raw.modes[0].omega);
      assert.equal(modal.rsa,null);
      assert.equal(raw.designBlocked,true);
      assert.equal(raw.rsa.designTransferAllowed,false);
      assert.deepEqual(rsa.prestress,expected.prestress);
      assert.deepEqual(rsa.combined,copy(expected.combined));
      assert.equal(rsa.designBlockReason,blocker);
      assert.ok(project(m,'M',copy(modal)).ok);
      const stale = copy(raw);
      delete stale.rsa.prestress;
      assert.equal(responseSpectrumPayload(stale,m.analysisCases[1].settings).reason,'PRESTRESS_TANGENT_MISMATCH');
      const wrong = copy(raw);
      wrong.rsa.designTransferQualification.eligible = true;
      assert.equal(responseSpectrumPayload(wrong,m.analysisCases[1].settings).ok,false);
    }
    const m = beam();
    await assert.rejects(service.runModalRsa(m,{caseId:'M',settings:{gravityCombinationId:'other'}}),
      {code:'PRESTRESS_GRAVITY_COMBINATION_CONFLICT'});
    await assert.rejects(executeProductionEigen('modalRsa',{model:m,caseId:'M',settings:{prestressed:false}}),
      {code:'PRESTRESS_GRAVITY_COMBINATION_CONFLICT'});
    for (const operation of ['modalRsa','globalBuckling']) {
      await assert.rejects(executeProductionEigen(operation,{model:beam({selected:false}),settings:{elasticGeometricStiffness:opt}}),
        {code:'ELASTIC_GEOMETRIC_STIFFNESS_UNSUPPORTED'});
    }
    const o = {kind:'responseSpectrum',...gravity,spectrum};
    assert.equal(buildElasticDynamicPacket(m,o).reason,'DYNAMIC_PRESTRESS_UNSUPPORTED');
    m.analysisCases[1].settings = {modalModeCount:1,spectrum};
    const elastic = (await service.runModalRsa(m,{caseId:'R'})).result;
    assert.equal(elastic.rsa.designTransferQualification.eligible,true);
    assert.equal(elastic.rsa.prestress,undefined);
  } finally { await service.dispose(); }
});

test('active-set and invalid selected settings cannot produce a reusable tangent', () => {
  const m = beam();
  m.members[0].behavior = 'tensionOnly';
  for (const id of ['M','R']) {
    const result = run(m,id);
    assert.equal(result.ok,false);
    assert.equal(result.designBlockReason,'DYNAMIC_UNILATERAL_MEMBER_UNSUPPORTED');
    assert.equal(result.payload.memberId,'M1');
  }
  const bad = beam();
  bad.analysisSettings.elasticGeometricStiffness='legacy-invalid';
  const result = run(bad,'M');
  assert.equal(result.ok,false);
  assert.ok(['ELASTIC_GEOMETRIC_STIFFNESS_UNSUPPORTED','BAD_SHEAR_DEFORMATION_SETTING'].includes(result.designBlockReason),
    result.designBlockReason);
});
