// Generated data only. The view stays readable offline and does not fetch
// a Book, a solver, a report or any third-party scripts.
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {Script} from 'node:vm';
import {planSVG} from './rc40-drawing.mjs';
import {verified40} from './rc40-proof.mjs';
import {contacts40} from './rc40-contacts.mjs';
import {trial40,C40} from './rc40-model.mjs';
import {scope40} from './rc40-scope.mjs';

const r=verified40(),ledger=[];
scope40(trial40(),C40,8,ledger);
const combos=[...new Set(ledger.map(v=>v.combo))],map={};
for(const v of ledger){
 const id=v.member,axes=new Set(v.zones.map(q=>q.axis));
 (map[id]??=[]).push(Number(axes.has('My'))+2*Number(axes.has('Mz')));
 assert.equal(combos[map[id].length-1],v.combo);
}
assert.equal(Object.keys(map).length,39);
assert.equal(Object.values(map).flat().filter(Boolean).length,r.finite);
const views=contacts40().phases.map(v=>planSVG(v.reverse,v.locations));
const groups=['reference400','candidate','refinedRatio','pitchPlusThree','pitchPlusFour',
 'freeShiftRatio','clearMinusTen','outerOnly','fixed437'];
const data={views,combos,map,model:C40,detail:r.geometry,tests:groups.map(k=>[r.tests[k].over,r.tests[k].ratio]),
 fixed:r.oblique.fixed.loss,scaled:r.restart,transfer:r.transfer[1],levels:r.layout.ranges};
const file='docs/checks/rc40.html';
const html=readFileSync(file,'utf8').replaceAll('\r\n','\n');
const start='<script type="application/json" id="data">',end='</script>';
const [prefix,body,...extra]=html.split(start);
assert(body&&!extra.length&&body.includes(end));
const output=prefix+start+JSON.stringify(data).replaceAll('<','\\u003c')+body.slice(body.indexOf(end));
new Script(output.split('<script>')[1].split(end)[0]);
const [mode,path,...others]=process.argv.slice(2);
assert(!others.length);
if(mode==='--check'&&!path)assert.equal(output,html,'stale C40 page');
else{
 assert(mode==='--output'&&path);
 writeFileSync(path,output,{flag:'wx'});
}
console.log(C40,Buffer.byteLength(output),r.finite);
