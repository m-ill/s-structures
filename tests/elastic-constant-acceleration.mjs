import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createCantileverTipLoad, buildLinearThaReport } from '../src/index.js';
import { linearThaResponsePoint } from '../src/core/linearThaResponse.js';
import { runAnalysisCase } from '../src/ui/analysisRunners.js';
import { buildElasticResultViewModel } from '../src/ui/elasticResultVisualization.js';
import { buildElasticDynamicPacket } from '../src/dynamics/elasticDynamicPacket.js';

const dt = 0.001, count = 401, omega = 10;
const angle = 2*Math.atan(omega*dt/2); // Average-acceleration Newmark recurrence.
const governing = Math.round(Math.PI / angle);
const close = (value,expected,tolerance=1e-10) => assert.ok(Number.isFinite(value)
  && Math.abs(value-expected) <= tolerance, value+' expected '+expected+' ± '+tolerance);

// Ground motion +1 m/s², initially at rest. The only massive DOF is
// the free tip in Z. Euler-Bernoulli k = 3 EI / L³ = 100 kN/m, m = 1 t.
function beam() {
  const m = createCantileverTipLoad({L:4}).model;
  assert.equal(m.materials[0].E,200000);
  assert.equal(m.materials[0].density,0);
  m.sections[0].Iz = 100*4**3/(3*200e6);
  m.nodes[1].mass = [0,0,1];
  m.loads = [];
  return m;
}
function run(model,integration,extra={},options={}) {
  const settings = {integration,modalModeCount:1,direction:'z',dt,accelerations:Array(count).fill(1),
    accelerationUnit:'m/s2',dampingRatio:0,...extra};
  const item = {id:'TH',name:'Constant acceleration',kind:'linearTha',settings};
  const result = runAnalysisCase(model,item,options);
  assert.equal(result.ok,true,result.payload?.reason || result.error?.message);
  assert.equal(result.designBlocked,true);
  const view = (state={},row=result) => buildElasticResultViewModel(model,item,row,state);
  function packet(params={}) {
    const value = buildElasticDynamicPacket(model,{kind:item.kind,...settings,
      nodeIds:model.nodes.map(node => node.id),...params});
    assert.equal(value.ok,true,value.reason);
    assert.equal(value.designTransferAllowed,false);
    return value;
  }
  return {result,p:result.payload,view,packet};
}
function nodeResponse(packet,id) {
  return packet.rows.find(row => row.entityType === 'node' && row.entityId === id && row.component === 'uz');
}

for (const integration of ['modal','direct']) {
  test(integration+' constant acceleration agrees with the continuous solution and discrete closed form at all 401 steps', () => {
    const model = beam();
    const {p,packet} = run(model,integration);
    assert.equal(p.responsePoint.nodeId,'N2');
    assert.equal(p.rows.length,count);
    assert.equal(p.time.dt,dt);
    assert.equal(p.energy.qualified,true);
    assert.equal(p.units.absoluteAcceleration,'m/s^2');
    assert.equal(governing,314);
    for (const row of p.rows) {
      const phase = angle*row.step;
      const {displacement,velocity,acceleration,absoluteAcceleration} = row.response;
      close(displacement,(Math.cos(phase)-1)/omega**2,1e-12);
      close(velocity,-Math.sin(phase)/omega,1e-12);
      close(acceleration,-Math.cos(phase));
      close(absoluteAcceleration,1-Math.cos(phase));
      close(row.groundAcceleration,1);
      // |sin(a)-sin(b)| and |cos(a)-cos(b)| cannot exceed |a-b|.
      const exactPhase = omega*row.time;
      const bound = Math.abs(exactPhase-phase)+1e-10;
      close(displacement,(Math.cos(exactPhase)-1)/omega**2,bound/omega**2);
      close(velocity,-Math.sin(exactPhase)/omega,bound/omega);
      close(acceleration,-Math.cos(exactPhase),bound);
      close(absoluteAcceleration,1-Math.cos(exactPhase),bound);
    }
    const {displacement,acceleration,absoluteAcceleration,groundAcceleration} = p.responsePeaks;
    assert.equal(displacement.minimum.step,governing);
    assert.deepEqual(displacement.minimum,displacement.absolutePeak);
    close(displacement.minimum.value,-0.02,2e-8);
    close(displacement.minimum.time,0.314);
    close(p.maxDisplacement,-displacement.minimum.value);
    assert.equal(acceleration.maximum.step,governing);
    close(acceleration.maximum.value,1,2e-6);
    // Signed relative maximum occurs near pi/omega. The largest magnitude
    // instead occurs exactly at t=0, when the mass is still inertially at rest.
    assert.deepEqual(acceleration.absolutePeak,{step:0,time:0,value:-1});
    assert.deepEqual(groundAcceleration.absolutePeak,{step:0,time:0,value:1});
    assert.equal(absoluteAcceleration.maximum.step,governing);
    close(absoluteAcceleration.maximum.value,2,2e-6);
    const peaks = packet();
    const tip = nodeResponse(peaks,'N2');
    assert.equal(tip.step,governing);
    close(tip.value,displacement.minimum.value);
    close(nodeResponse(peaks,'N1').value,0);
    const support = peaks.rows.find(r => r.entityType === 'support' && r.entityId === 'N1' && r.component === 'rz');
    assert.equal(support.step,governing);
    close(support.value,absoluteAcceleration.maximum.value); // F = m a_abs
    for (const step of [0,157,314,400]) {
      const single = packet({step});
      assert.equal(single.summary.history.selectedStep,step);
      const point = nodeResponse(single,'N2');
      assert.equal(point.step,step);
      close(point.value,p.rows[step].response.displacement);
      close(point.time,p.rows[step].time);
    }
  });

  test(integration+' peaks retain time, sign and step when the visible 80 samples omit the governing event', () => {
    const {p,view} = run(beam(),integration);
    for (const [tab,component] of [['displacement','displacement'],['velocity','velocity'],['acceleration','acceleration'],
      ['absoluteAcceleration','absoluteAcceleration'],['record','groundAcceleration']]) {
      for (const step of [0,314,400]) {
        const menu = view({view:tab,modeOrStep:step});
        assert.equal(menu.activeTab,tab);
        assert.equal(menu.modeOrStepMax,400);
        assert.equal(menu.tables[0].rows.length,80);
        assert.equal(menu.tables[0].rows.some(row => row[0] === governing),step === governing);
        assert.deepEqual(menu.extrema,p.responsePeaks[component]);
        const {absolutePeak:peak} = menu.extrema;
        assert.equal(Number(menu.metrics[4].value),peak.step);
        close(parseFloat(menu.metrics[5].value),peak.time);
        assert.equal(menu.tables[1].rows[2][1],peak.step);
        close(menu.tables[1].rows[2][3],peak.value,1e-9);
        const value = tab === 'record' ? 1 : p.rows[step].response[component];
        close(parseFloat(menu.metrics[2].value),value,1e-6);
      }
    }
  });

  test(integration+' SI and g records, resampling to the same integration grid, and checkpoints preserve extrema', () => {
    const model = beam();
    const baseline = run(model,integration);
    for (const extra of [
      {accelerationUnit:'g',accelerations:Array(count).fill(1/9.80665)},
      {dt:0.01,targetDt:dt,accelerations:Array(41).fill(1)},
    ]) {
      const {p,packet} = run(model,integration,extra);
      assert.equal(p.rows.length,count);
      assert.equal(p.record.sourceSampleCount,extra.accelerations.length);
      for (const key of ['displacement','velocity','acceleration','absoluteAcceleration']) {
        for (const type of ['maximum','minimum','absolutePeak']) {
          const actual = p.responsePeaks[key][type], expected = baseline.p.responsePeaks[key][type];
          assert.equal(actual.step,expected.step);
          close(actual.value,expected.value);
        }
      }
      const atPeak = packet({step:governing});
      close(nodeResponse(atPeak,'N2').value,p.responsePeaks.displacement.absolutePeak.value);
      assert.equal(atPeak.summary.history.sampleCount,count);
      assert.equal(atPeak.summary.history.sourceSampleCount,extra.accelerations.length);
    }
    if (integration === 'direct') {
      const saved = [];
      const {p} = run(model,integration,{checkpointEvery:47},{onCheckpoint:c => saved.push(c.nextStep-1)});
      assert.ok(saved.length > 1 && !saved.includes(governing));
      assert.deepEqual(p.responsePeaks,baseline.p.responsePeaks);
    }
  });
}

test('canonical solver order, material lookup and observed node agree for unsorted IDs and string numerals', () => {
  for (const integration of ['modal','direct']) {
    for (const [base,tip] of [['20','100'],['2','10'],['N80','N-03'],['N1','N2']]) {
      const m = beam();
      m.nodes[0].id = base;
      m.nodes[1].id = tip;
      m.members[0].n1 = base;
      m.members[0].n2 = tip;
      m.materials.unshift({...m.materials[0],id:'other',E:100000});
      m.sections.unshift({...m.sections[0],id:'unused',Iz:0.005});
      if (base === 'N1' || base === '2') m.nodes.reverse();
      const {p,packet,view,result} = run(m,integration);
      const {nodeId,dof} = p.responsePoint;
      assert.equal(nodeId,tip);
      assert.equal(p.responseNodeIds[Math.floor(dof/6)],tip);
      assert.equal(view().metrics[0].value,tip+' UZ');
      assert.ok(buildLinearThaReport({TH:result},m).rows[0].formattedPeak.startsWith(tip+' uz '));
      const rows = packet();
      close(nodeResponse(rows,base).value,0);
      close(nodeResponse(rows,tip).value,p.responsePeaks.displacement.minimum.value);
      close(p.rows[314].response.displacement,-0.02,2e-8);
      assert.equal(p.responsePeaks.displacement.minimum.step,314);
    }
  }
});

test('legacy unsorted labels, fixed DOFs, tampered peak steps and mixed acceleration units cannot be displayed', () => {
  for (const integration of ['modal','direct']) {
    const m = beam();
    m.nodes.reverse();
    const {result,view} = run(m,integration);
    const clean = JSON.parse(JSON.stringify(result));
    assert.equal(view({},clean).resultAvailable,true);
    for (const change of [
      p => { p.responsePoint.version = 'linear-tha-response-point-v1'; },
      p => { delete p.responseNodeIds; },
      p => { p.responsePoint.nodeId = 'N1'; },
      p => { p.responsePoint.nodeId = 'N1'; p.responseNodeIds.reverse(); },
      p => { p.responsePeaks.displacement.minimum.step++; },
      p => { p.responsePeaks.absoluteAcceleration.absolutePeak.value = 1; },
      p => { p.rows[314].response.absoluteAcceleration = p.rows[314].response.acceleration; },
      p => { p.units.absoluteAcceleration = 'g'; },
    ]) {
      const stale = structuredClone(clean);
      change(stale.payload);
      assert.equal(linearThaResponsePoint(stale.payload,m),null);
      assert.equal(view({},stale).resultAvailable,false);
      assert.equal(buildLinearThaReport({TH:stale},m).rows[0].maxDisplacement,null);
    }
  }
});
