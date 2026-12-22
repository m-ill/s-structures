import assert from 'node:assert/strict';
import test from 'node:test';
import { createCantileverTipLoad } from '../src/index.js';
import { buildElasticDynamicPacket, dynamicElasticReport } from '../src/elastic.js';
import { combineModalScalars } from '../src/dynamics/modalCombination.js';
import { reviewSpectrumSpacing } from '../src/core/spectrumSpacing.js';
import { runAnalysisCase } from '../src/ui/analysisRunners.js';
import { buildElasticResultViewModel } from '../src/ui/elasticResultVisualization.js';

const close=(value,expected,tolerance=1e-11)=>assert.ok(Math.abs(value-expected)<=tolerance,value+' vs '+expected);
const code='DYNAMIC_SRSS_CLOSE_MODES';
function system(aspect,roll=45) {
  const m=createCantileverTipLoad().model;
  const beam=m.members[0], section=m.sections.find(s=>s.id===beam.secId);
  // Principal stiffnesses 100, 100*aspect kN/m with a 1 t tip in each transverse direction.
  section.Iz=100*4**3/(3*200e6);
  section.Iy=aspect*section.Iz;
  beam.localAxis.roll=roll;
  m.nodes[1].mass=[0,1,1];
  return m;
}
const request=method=>({kind:'responseSpectrum',modalModeCount:2,nodeIds:['N2'],
  spectrum:{directions:['z'],method,dampingRatio:0.05,scale:1,points:[{period:0,sa:1}]}});
const ordinate=(r,component)=>r.rows.find(x=>x.entityId==='N2' && x.component===component).value;

test('an exactly repeated eigenspace has a basis-independent CQC sum of signed contributions',()=>{
  for (const tilt of [0,Math.PI/6,Math.PI/4,Math.PI/2]) {
    const c=Math.cos(tilt),s=Math.sin(tilt);
    const combine=(values,method)=>combineModalScalars(values.map((value,i)=>({modeId:String(i+1),value,omega:10})),
      {method,dampingRatio:.05}).value;
    const z=[c*c/100,s*s/100], y=[-c*s/100,c*s/100];
    close(combine(z,'CQC'),.01);
    close(combine(y,'CQC'),0);
    close(combine(z,'SRSS'),Math.hypot(...z));
  }
  const r=buildElasticDynamicPacket(system(1),request('CQC'));
  assert.ok(r.ok,r.reason);
  for(const p of r.summary.periods) close(p,2*Math.PI/10);
  close(r.summary.cases[0].participatingMassRatio,1);
  close(ordinate(r,'uz'),.01);
  close(ordinate(r,'uy'),0);
});

test('a slight principal stiffness split at 45 degrees retains SRSS but warns through case, display, report and packet',()=>{
  const model=system(1+1e-8);
  const q=request('SRSS');
  const r=buildElasticDynamicPacket(model,q);
  assert.ok(r.ok,r.reason);
  const spacing=r.summary.spectrum.modeSpacingReview;
  assert.equal(r.summary.method,'SRSS');
  assert.ok(r.warnings.includes(code));
  assert.equal(spacing.code,code);
  assert.equal(spacing.closest[0].direction,'z');
  assert.deepEqual([spacing.closest[0].firstMode,spacing.closest[0].secondMode],[1,2]);
  close(spacing.closest[0].relativeGap,Math.sqrt(1+1e-8)-1);
  close(ordinate(r,'uz'),.01/Math.sqrt(2),2e-9);
  close(ordinate(r,'uy'),.01/Math.sqrt(2),2e-9);
  const c=buildElasticDynamicPacket(model,request('CQC'));
  assert.ok(c.ok,c.reason);
  close(ordinate(c,'uz'),.01,1e-9);
  close(ordinate(c,'uy'),0,1e-9);
  assert.equal(c.summary.spectrum.modeSpacingReview,undefined);
  assert.ok(!c.warnings.includes(code));
  const item={id:'SR',kind:q.kind,settings:{modalModeCount:q.modalModeCount,spectrum:q.spectrum}};
  const record=runAnalysisCase(model,item);
  assert.deepEqual(record.payload.modeSpacingReview,spacing);
  const view=buildElasticResultViewModel(model,{...item,status:record.status},record);
  assert.ok(view.notes.some(line=>line.includes('SRSS') && line.includes('CQC')));
  const report=dynamicElasticReport({...r,source:{sourceId:r.binding.analysisId,modelInputHash:r.binding.modelHash}});
  const content=report.pages.join('');
  assert.match(content,/근접 모드 검토/);
  assert.match(content,/DYNAMIC_SRSS_CLOSE_MODES/);
  assert.equal(report.designTransferAllowed,false);
});

test('the advisory applies only to relevant SRSS pairs and has an inclusive 10% screening threshold',()=>{
  const mode=(omega,massRatio)=>({omega,participation:{x:{massRatio},y:{massRatio:0}}});
  const review=(omega,ratio=.5,method='SRSS')=>reviewSpectrumSpacing([mode(10,.5),mode(omega,ratio)],['x','y'],method);
  assert.equal(review(11).closest.length,1);
  assert.equal(review(11.001),null);
  assert.equal(review(10.1,0),null);
  assert.equal(review(10,0).closest.length,1);
  assert.equal(review(10,.5,'CQC'),null);
  assert.equal(buildElasticDynamicPacket(system(2),request('SRSS')).warnings.includes(code),false);
});
