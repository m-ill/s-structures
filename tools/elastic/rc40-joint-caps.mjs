// Bind shifted C40 beam strengths and both complete force arrays to the
// raw action ledger used by rc40-oblique.py. No old beam strengths reused.
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {sectionMembers,sectionProbe} from '../../src/design/rc31/rc34SeismicJointSection.js';
import {C39} from '../../src/design/rc39/model.js';
import {trial40,C40} from './rc40-model.mjs';
import {frame40} from './rc40-frame.mjs';
import {beamBounds} from './rc39-relocated.mjs';

const [input,out,...extra]=process.argv.slice(2);
assert(input&&out&&!extra.length,'rc40-joint-caps.mjs raw.json new-caps.json');
const buf=readFileSync(input),raw=JSON.parse(buf);
assert(raw.source===C39&&raw.schema==='C39');
const model=trial40(),members=sectionMembers(model,'D16'),probe=sectionProbe();
const {abs,max}=Math,near=(a,b)=>assert(abs(a-b)<1e-7,[a,b].join(' vs '));
const beams=[];
for(const m of members.values())if(!m.column){
 const b=beamBounds(m),s=probe(m,0)[m.axis];
 const caps=b.faces.map(f=>f.intercept/1e6);
 const nominal=max(s.positive.probable,s.negative.probable);
 assert(nominal<max(...caps));
 beams.push({id:m.id,nodes:m.nodes,axis:m.axis,L:m.clear,caps,nominal});
}
assert.equal(beams.length,21);
const index=new Map(raw.rows.map(r=>[r.combo+'|'+r.e,r.i]));
const rows=new Map(raw.rows.map(r=>[[r.route,r.i,r.id,r.axis].join('/'),r]));
const actions=new Map(raw.beamActions.map(r=>[[r.route,r.i,r.id].join('/'),r]));
assert.deepEqual([index.size,rows.size,actions.size,raw.rows.length,raw.beamActions.length],
 [100,7200,4200,7200,4200]);
frame40(model,C40,{observe:({method,c,state,a})=>{
 const i=index.get(c.comboId+'|'+c.offset);
 const quake=Object.entries(c.combo.factors).some(([k,x])=>/^E[XY]/.test(k)&&x!==0);
 for(const [id,v]of state.end){
  const key=[method,i,id].join('/'),m=members.get(id);
  if(m.column){
   for(const axis of m.axes){
    const y=axis==='Y',k=key+'/'+axis,r=rows.get(k);
    assert(r&&r.combo===c.comboId&&r.e===c.offset&&r.earthquake===quake&&rows.delete(k));
    near(v[0],r.Pu);near(abs(v[3]),r.T);near(m.clear,r.L);
    near(y?abs(v[2]):max(abs(v[1]),abs(v[7])),r.Vu);
    near(y?v[4]:-v[5],r.endMom[0]);near(y?-v[10]:v[11],r.endMom[1]);
   }
  }else{
   const r=actions.get(key);
   assert(r&&actions.delete(key));
   near(a.loads.udl.get(id),r.w);near(abs(v[3]),r.T);
   near(max(abs(v[1]),abs(v[7])),r.Vu);
  }
 }
}});
assert(!rows.size&&!actions.size);
writeFileSync(out,JSON.stringify({source:C40,raw:createHash('sha256').update(buf).digest('hex'),beams}),{flag:'wx'});
