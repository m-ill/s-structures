import assert from 'node:assert/strict';
import {createModel} from '../src/core/model.js';
import {evaluateFootingPunching} from '../src/design/foundation/kdsPunching.js';
import {evaluateProvidedFooting} from '../src/design/foundation/providedFooting.js';
import {sectionStressBlockResponse} from '../src/design/rc/providedSection.js';

const model = createModel();
const combo = {id:'U', type:'strength', factors:{D:1.2}};
model.loadCases = [{id:'D', type:'dead'}];
model.loadCombinations = [combo];
const bar = {diameter:.016, spacing:.15};
const footing = {
  punchingStandard:'KDS-142022-2022', nodeId:'A', B:4, L:4, thickness:.5, cover:.05,
  columnWidth:.4, columnDepth:.4, materialId:'concrete@1', concreteWeight:'normal',
  barCoating:'uncoated', reinforcement:{materialId:'steel@1', bottomB:bar, bottomL:bar},
  reactionBasis:'superstructure-only', footingWeightCaseId:'D', reactionVerticalReference:'footing-top'
};
const method = {punchingMomentMethod:'conservative-perimeter-shear', punchingPerimeterScope:'interior-solid-no-openings'};
const reaction = {rz:650, rx:0, ry:0, rmx:0, rmy:0, rmz:0};
const set = load => ({combo, reactions:{A:load}});
const run = (f, load) => evaluateProvidedFooting(model,f,set(load))['foundation-punching'];
const direct = (f, load, args) => evaluateFootingPunching(model,f,set(load),args);
const blocked = (p, reason='COMBINED_PUNCHING_MOMENT_TRANSFER_4_11_7_REQUIRED') => {
  assert.equal(p.status,'NOT_CHECKED');
  assert.equal(p.reason,reason);
  assert.equal(p.ratio,null);
  if (reason==='COMBINED_PUNCHING_MOMENT_TRANSFER_4_11_7_REQUIRED') {
    assert.ok(p.codeReferences.some(r=>r.id==='142022' && r.clause.includes('4.11.7')));
    assert.ok(p.codeReferences.some(r=>r.id==='142010'));
  }
};
const close = (actual, expected) => assert.ok(Math.abs(actual-expected)<1e-8, actual+' vs '+expected);

// A horizontal force at the top produces a moment at the base even when the
// reaction record contains zero applied moments. The axial check cannot pass it.
for (const [rx,ry] of [[750,0],[-750,0],[0,750],[0,-750],[500,-500]]) {
  const load = {...reaction,rx,ry};
  blocked(run(footing,load));
  blocked(direct(footing,load));
  blocked(run({...footing,reactionVerticalReference:'specified-height',reactionHeightAboveBase:.25},load));
  const explicit = run({...footing,...method},load);
  assert.equal(explicit.status,'NG');
  assert.ok(explicit.shearRatio>1);
  // Independent equilibrium on a centred square with linear full contact.
  // The enclosed pressure resultant scales with area, first moments with I.
  const side = .4+(.5-.05-.016);
  const ratio = side/4;
  close(explicit.verticalDemand,reaction.rz*(1-ratio**2));
  close(explicit.transfer.Mx,-.5*ry*(1-ratio**4));
  close(explicit.transfer.My, .5*rx*(1-ratio**4));
}
const horizontal = {...reaction,rx:750};
blocked(direct({...footing,reactionVerticalReference:undefined},horizontal),'FOOTING_REACTION_HEIGHT_REFERENCE_REQUIRED');
blocked(direct({...footing,reactionVerticalReference:'specified-height',reactionHeightAboveBase:NaN},horizontal),'FOOTING_REACTION_HEIGHT_INVALID');
blocked(direct(footing,{...reaction,rx:NaN}),'COMPRESSIVE_CONCURRENT_REACTION_REQUIRED');
blocked(direct(footing,{...reaction,ry:undefined}),'COMPRESSIVE_CONCURRENT_REACTION_REQUIRED');
blocked(direct(footing,reaction,{ledger:{ok:true}}),'PUNCHING_NET_ACTION_LEDGER_REQUIRED');
blocked(direct(footing,reaction,{ledger:{ok:true,columnBaseMx:-2,columnBaseMy:0}}));
blocked(direct(footing,{...horizontal,rmy:-375}));
assert.equal(run({...footing,reactionVerticalReference:'footing-base'},horizontal).status,'OK');
assert.equal(run({...footing,reactionVerticalReference:'specified-height',reactionHeightAboveBase:0},horizontal).status,'OK');
assert.equal(run(footing,reaction).status,'OK');
assert.equal(direct(footing,{rz:650,rmx:0,rmy:0}).status,'OK');
const centered = run({...footing,...method},reaction);
close(centered.verticalDemand,650*(1-(.834/4)**2));
close(centered.transfer.Mx,0);
close(centered.transfer.My,0);

// Equal extension demands can govern every minimum-length path. Keep the
// overall criterion but report shear, actions and geometry from the same path.
for (const [B,column,status] of [[3,.8,'OK'],[2,.4,'NG']]) {
  const f = {...footing,...method,B,L:B,columnWidth:column,columnDepth:column,
    punchingPerimeterScope:'rectangular-solid-no-openings'};
  for (const sign of [1,-1]) {
    const result = run(f,{...reaction,rz:250,rmx:45*sign,rmy:10*sign});
    const paths = result.perimeterChecks;
    assert.equal(paths.length,4);
    assert.ok(paths.every(p=>p.status===status && p.ratio===p.extensionRatio && p.ratio===result.ratio));
    const peak = paths.reduce((a,b)=>a.shearRatio>b.shearRatio?a:b);
    assert.ok(peak.shearRatio>paths[0].shearRatio);
    assert.equal(result.status,status);
    assert.equal(result.governingCriterion,'reinforcement-extension');
    assert.equal(result.extensionRatio,paths[0].extensionRatio);
    assert.equal(result.shearRatio,peak.shearRatio);
    assert.equal(result.perimeter,peak.perimeter);
    assert.equal(result.transfer,peak.transfer);
    close(result.demand/result.capacity,peak.shearRatio);
    close(result.verticalDemand,peak.transfer.actions.V);
  }
}
// A footing has two independently valid layers per axis. Compare a 100+100
// bar symmetric strip against a 50+50 strip with equal steel at each depth.
const area = Math.PI*.016**2/4;
function strip(count,steel) {
  const layer = {...bar,area:steel,spacing:(8-2*(.05+.016/2))/(count-1)};
  const f = {...footing,...method,B:8,L:8,flexureStandard:'KDS-142020-2022',
    reinforcement:{materialId:'steel@1',bottomB:layer,bottomL:layer,topB:layer,topL:layer}};
  return evaluateProvidedFooting(model,f,set(reaction));
}
const dense = strip(100,area), equivalent = strip(50,2*area);
for (const id of ['foundation-flexure','foundation-one-way-shear']) {
  const checks = dense[id].axisChecks;
  assert.equal(checks.length,4);
  for (const [i,check] of checks.entries()) {
    assert.equal(check.status,'OK');
    const other = equivalent[id].axisChecks[i];
    if (id==='foundation-flexure') assert.equal(check.barCount,100);
    close(check.capacity/other.capacity,1);
    close(check.ratio,other.ratio);
  }
}
const tooMany = strip(101,area)['foundation-flexure'];
assert.equal(tooMany.status,'NOT_CHECKED');
assert.equal(tooMany.reason,'FOOTING_BAR_LAYOUT_SIZE_LIMIT');
const stress = (section,bars) => sectionStressBlockResponse(section,bars,{fc:24,fy:400,Es:200000},
  {alpha:.85,beta:.8,epscu:.0033},0,.2);
const bottom = Array.from({length:101},(_,i)=>({face:'bottom',area,y:-.15,z:-3+i*.06}));
const split = [...bottom.slice(1),{...bottom[0],face:'top',y:.15}];
assert.throws(()=>stress({B:8,H:.5},split),/SECTION_REINFORCEMENT_REQUIRED/);
assert.throws(()=>stress({B:8,H:.5,kind:'footing'},bottom),/SECTION_REINFORCEMENT_REQUIRED/);
assert.throws(()=>stress({B:8,H:.5,kind:'footing'},[...bottom,...split]),/SECTION_REINFORCEMENT_REQUIRED/);
console.log('PASS RC31 reaction height, minimum-perimeter shear ties and two-face footing capacity');
