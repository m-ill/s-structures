import assert from 'node:assert/strict';
import {garageExample} from '../../src/design/garage/example.js';
import {runProject} from '../../src/design/project/workflow.js';
import {createDraft,compile} from '../../src/ui/project/form.js';
import {garagePath} from '../../src/ui/project/garageUI.js';
import {capStudy,spatialStudy} from '../../src/design/garage/capStudy.js';
import {checkPileGroup} from '../../src/design/garage/pile.js';

const request=garageExample();
const elements={strategy:{options:['review','manual','repair'].map(value=>({value}))}};
const get=id=>elements[id]??={};
delete request.context.revision;
delete request.context.reference;
delete request.garage.sequence;
const draft=createDraft(get,{request});
assert.deepEqual(compile(get,draft),request);
assert.equal(get('revision').value,'R01');
get('revision').value='R02';
get('erection').value='floor';
const edited=compile(get,draft);
assert.equal(edited.context.revision,'R02');
assert.equal(edited.garage.sequence,'floor');
assert.ok(!('reference' in edited.context));
assert.ok(!('revision' in request.context));
const {base:v}=await runProject(edited);
const id=v.foundations.rows[0].id;
for(const comboId of Object.keys(v.scope.factors)){
  const html=garagePath(v,{memberId:id,comboId,end:'i'},edited.garage);
  assert.match(html,/PHC 말뚝별 반력/);
  assert.doesNotMatch(html,/undefined|NaN|Infinity|\[object Object\]/);
  const stage=v.scope.stageLevels[comboId];
  if(stage)assert.ok(html.includes(id+' · '+stage+' 거치 · 강체 분배'));
}

// Four piles at +/-0.85 m. Compare a printed service envelope including
// weight, then substitute the current density, axial load and two moments.
const g=structuredClone(edited.garage);
const [cap]=g.piles.caps;
g.piles.caps=[cap];
const spec=structuredClone(cap.spec);
spec.unitWeight=20;
spec.piles.reverse();
const service={purpose:'service',N:800,Mx:0,My:0,selfWeightFactor:1};
const q={mark:'PF-C',spec,service,page:12,printed:{compression:{demand:240}}};
g.piles.references=[q];
const applied={N:1000,Mx:85,My:-170};
const actual=checkPileGroup(cap.spec,{...service,...applied});
actual.input=applied;
const input={foundations:{rows:[{id,cases:{service:actual}}]}};
const before=JSON.stringify([g,input]);
const [comparison]=capStudy(g,input);
function near(a,b){assert.ok(Math.abs(a-b)<1e-8,a+' / '+b);}
const {weight,axial,moments,residual,delta,bySchedule}=comparison;
near(residual,.5);
near(weight,8.1);
near(axial,50);
near(moments,75);
near(weight+axial+moments+residual,delta);
assert.equal(bySchedule,false);
assert.equal(JSON.stringify([g,input]),before);
assert.match(garagePath(v,{memberId:id,comboId:'service',end:'i'},g),/파일캡 형식별 최대 사용반력 차이/);
const col=g.layout.levels.flatMap(r=>r.columns).find(x=>x.id===cap.columnId);
col.mark='variant';
assert.equal(capStudy(g,input)[0].bySchedule,true);
g.piles.references.push(structuredClone(q));
assert.deepEqual(capStudy(g,input),[]);
g.piles.references.pop();
spec.piles[0].x++;
assert.deepEqual(capStudy(g,input),[]);
spec.piles[0].x--;
spec.column.x=30;
assert.deepEqual(capStudy(g,input),[]);
spec.column.x=0;
actual.max++;
assert.deepEqual(capStudy(g,input),[]);

// A zero printed reaction stays visible, but has no relative difference.
// Keep the common sample distinct from positions that lack an elastic run.
{
  const samples=[0,80,100,120],actual=[4,40,130,144],id='support';
  const frame=a=>({passes:[{}, {rows:[{ratio:1,combos:{service:{reactions:a}}}]}]});
  const piles=samples.map((printed,i)=>({reference:{combination:'D+L',printed},reaction:actual[i]}));
  const comparisons=samples.map((printed,i)=>({id:id+'.pile'+(i+1),printed,computed:actual[i]}));
  const row={id,comparisons,cases:{service:{piles}},plate:frame([0,72,105,85]),spread:frame([0,81,102,null])};
  const result=spatialStudy({piles:{mats:[{id}],caps:[]}},{foundations:{rows:[row]}});
  const [stats]=result.parts;
  assert.equal(stats.count,4);
  assert.equal(stats.n,3);
  assert.equal(stats.common,2);
  near(stats.rigid,.30);
  near(stats.same,.40);
  near(stats.point,.075);
  near(stats.face,.01625);
  assert.equal(result.samples[0].pointRatio,null);
}
console.log('PASS garage form, stage-specific supports and cap service comparison');
