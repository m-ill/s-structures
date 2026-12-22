import assert from 'node:assert/strict';
import { analyzeModel, createModel, validateModel, migrateToV3 } from '../src/index.js';
import { executeProductionElastic } from '../src/compute/index.js';
import { projectElasticDocument, projectElasticResult, staticCandidates } from '../src/core/elasticResultPacket.js';
import { needsGeometricReanalysis } from '../src/core/elasticPrestress.js';
import { requiresElasticReanalysis, elasticDemandSources } from '../src/core/elasticDemandSources.js';
import { staticElasticReport } from '../src/report/danb/elasticReport.js';
import { buildAnalysisDomainHashes } from '../src/core/analysisDomainHashes.js';
import { classifyElasticFactorGroups } from '../src/compute/elastic/factorGroups.js';
import { packDomainBinary, unpackDomainBinary } from '../src/compute/contracts/domainBinary.js';
import { updatedElasticSettings, TIMOSHENKO_CONSISTENT_KG as selected } from '../src/core/shearDeformation.js';

const source = {method:'direct',comboId:'U',sourceId:'ref-direct',modelInputHash:'INPUT',resultId:'PDELTA:U'};
const restored = value => JSON.parse(JSON.stringify(value));
function frame({tension=false,select=true}={}) {
 const m=createModel({
   nodes:[{id:'A',x:0,y:0,z:0,support:'fixed'}, {id:'B',x:4,y:0,z:0}],
   members:[{id:'M',type:'frame',n1:'A',n2:'B',matId:'steel',secId:'h300'}],
   loadCases:[{id:'D',type:'dead',name:'D'}],
   loads:[{id:'F',type:'nodal',node:'B',P:8,dir:'-z',case:'D'},
     {id:'N',type:'nodal',node:'B',P:110,dir:tension?'+x':'-x',case:'D'}],
   loadCombinations:[{id:'U',type:'strength',name:'U',factors:{D:1}}],
   analysisSettings:{pDeltaMethod:'direct',includeSelfWeight:false,responseSpectrum:{enabled:false}},
 });
 if (select) m.analysisSettings.elasticGeometricStiffness='timoshenko-consistent-v1';
 return m;
}

const policy = 'elasticGeometricStiffness';
const legacyNotice = 'TIMOSHENKO_CONSISTENT_KG_NOT_IMPLEMENTED';
const original = frame({select:false}), upgraded = frame();
const plain = analyzeModel(original), raw = analyzeModel(upgraded);
const oldDoc = projectElasticDocument(original,plain,source,{memberId:'M'});
assert.ok(oldDoc.ok && oldDoc.summary.warnings.includes(legacyNotice));
assert.equal(Object.hasOwn(oldDoc.summary.direct,policy),false);
assert.deepEqual(updatedElasticSettings(original,true,selected),upgraded.analysisSettings);
assert.deepEqual(updatedElasticSettings(upgraded,true,'standard'),original.analysisSettings);
assert.ok(!Object.hasOwn(original.analysisSettings,policy),'no mutation on draft');
for (const legacyOnly of [true,false]) {
  const m = frame();
  m.analysisSettings.includeShearDeformation = true;
  if (legacyOnly) delete m.analysisSettings.shearDeformation;
  const old = restored(m.analysisSettings);
  m.analysisSettings = updatedElasticSettings(m,false,'standard');
  assert.equal(m.analysisSettings.includeShearDeformation,false);
  assert.equal(m.analysisSettings.shearDeformation,legacyOnly ? undefined : false);
  assert.deepEqual(updatedElasticSettings(m,true,selected),old);
}
const conflict = frame();
conflict.analysisSettings.includeShearDeformation = false;
assert.throws(()=>updatedElasticSettings(conflict,true,selected));
for (const value of [null,'standard','unknown',false,0]) {
  const m = frame(); m.analysisSettings[policy] = value;
  const check = validateModel(m);
  assert.ok(!check.ok && check.errors.some(x=>x.target==='analysisSettings.'+policy));
  assert.equal(analyzeModel(m).ok,false);
  if (value !== 'standard') assert.throws(()=>updatedElasticSettings(upgraded,true,value));
}
assert.throws(()=>updatedElasticSettings(upgraded,1,selected));
const binary = packDomainBinary(upgraded);
assert.equal(binary.metadata[policy],selected);
assert.equal(unpackDomainBinary(binary).model.analysisSettings[policy],selected);
assert.equal(migrateToV3(restored(upgraded)).analysisSettings[policy],selected);
assert.notEqual(binary.domainHash,packDomainBinary(original).domainHash);
assert.notEqual(buildAnalysisDomainHashes(original).propertyHash,buildAnalysisDomainHashes(upgraded).propertyHash);
assert.notEqual(classifyElasticFactorGroups(original).baseStiffnessHash,classifyElasticFactorGroups(upgraded).baseStiffnessHash);
assert.equal(Object.hasOwn(packDomainBinary(original).metadata,policy),false);

function usable(m,a,count) {
  const d = projectElasticDocument(m,a,source,{memberId:'M'});
  assert.ok(d.ok,d.code);
  assert.equal(requiresElasticReanalysis(m,a),false);
  assert.ok(elasticDemandSources(m,a).ok);
  assert.equal(d.summary.direct[policy],selected);
  assert.equal(d.summary.direct.timoshenkoConsistentCount,count);
  assert.ok(!d.summary.warnings.includes(legacyNotice));
  assert.ok(staticElasticReport(d).pages.join('\n').includes('Timoshenko 적용 부재 '+count+'개'));
  return d;
}
function stale(m,a,alter=()=>{}) {
  const saved = restored(a);
  alter(saved.pDelta.byCombo.U);
  assert.equal(needsGeometricReanalysis(m,saved.pDelta.byCombo.U),true, String(alter));
  assert.equal(requiresElasticReanalysis(m,saved),true);
  const blocked = [projectElasticResult(m,saved,source),projectElasticDocument(m,saved,source,{memberId:'M'}),
    staticCandidates(saved,{},m).find(row=>row.method==='direct'), elasticDemandSources(m,saved)];
  for (const result of blocked) assert.equal(result.code,'ELASTIC_REANALYSIS_REQUIRED',String(alter));
}
const cpu = (await executeProductionElastic({model:upgraded,computeTarget:'cpu'})).result;
for (const a of [raw,restored(raw),restored(cpu)]) {
  const doc = usable(upgraded,a,1);
  assert.notEqual(oldDoc.summary.maximum.uz,doc.summary.maximum.uz);
  stale(original,a);
}
stale(upgraded,plain);
for (const edit of [
  e=>delete e.tangent[policy], e=>delete e.result.pDelta[policy],
  e=>delete e.steps.at(-1).iterations.at(-1).tangent[policy], e=>delete e.iterations.at(-1).tangent[policy],
  e=>e.result.pDelta.convergence.criteria.includeTensionKg=false, e=>delete e.result.axialForces.M,
  e=>e.tangent.tensionMemberCount=1, e=>e.tangent.compressionMemberCount=0, e=>e.tangent.maxAbsAxialForce=5,
  e=>e.tangent[policy]='unknown', e=>e.tangent.geometricMemberCount=0,
  e=>e.tangent.timoshenkoConsistentCount=0, e=>e.tangent.timoshenkoConsistentCount=2,
  e=>delete e.tangent.timoshenkoConsistentCount, e=>e.tangent.limitationCodes.push(legacyNotice),
  e=>e.tangent.timoshenkoApproximationCount=1, e=>e.result.pDelta.limitationCodes.push(legacyNotice),
]) stale(upgraded,raw,edit);

const oneWay = frame();
oneWay.nodes.push({...oneWay.nodes[0],id:'BT',x:-4},{...oneWay.nodes[0],id:'BC',x:-8});
oneWay.members.push({...oneWay.members[0],id:'T',n1:'BT',type:'tensionOnly'},
  {...oneWay.members[0],id:'C',n1:'BC',behavior:'compressionOnly'});
const switched = analyzeModel(oneWay);
usable(oneWay,restored(switched),1);
assert.deepEqual(switched.pDelta.byCombo.U.result.unilateral.inactiveMemberIds,['T']);
stale(oneWay,switched,e=>e.result.axialForces.T=10);
const disabled = frame(); disabled.analysisSettings.shearDeformation = false;
const withoutShear = analyzeModel(disabled);
usable(disabled,withoutShear,0);
stale(disabled,withoutShear,e=>e.tangent.timoshenkoConsistentCount=1);
const omitTension = m => { m.analysisCriteria={preset:'kds',criteria:{pdelta:{includeTensionKg:false}}}; };
const tension = frame({tension:true});
omitTension(tension);
const ignored = analyzeModel(tension);
usable(tension,ignored,0);
stale(frame({tension:true}),ignored);
stale(tension,analyzeModel(frame({tension:true})));
for (const select of [true,false]) {
  const m = frame({select}); omitTension(m);
  m.nodes.push({id:'C',x:2,y:0,z:0});
  m.members[0].n2 = 'C';
  m.members.push({...m.members[0],id:'M2',n1:'C',n2:'B'});
  m.loads.push({id:'N2',type:'nodal',node:'C',P:220,dir:'+x',case:'D'});
  const mixed = analyzeModel(m);
  if (select) usable(m,mixed,1);
  assert.ok(projectElasticResult(m,restored(mixed),source).ok);
  for (const getTrace of [e=>e.stability,e=>e.result.stability,e=>e.result.pDelta.stability]) {
    stale(m,mixed,e=>delete getTrace(e).critical.includeTensionKg);
  }
}
console.log('PASS elastic frame options, legacy alias, serialization, CPU, packet, report, exclusion and stale-run checks');
