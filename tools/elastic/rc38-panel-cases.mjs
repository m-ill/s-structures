// Static panel geometry only. No member-force analysis or detail approval.
import assert from 'node:assert/strict';
import {trial38,C38,dims38} from '../../src/design/rc31/rc38Model.js';
import {levels38,line} from '../../src/design/rc31/rc38Paths.js';
import {evaluateJointCongestion} from '../../src/design/connection/jointCongestion.js';
import {evaluateJointHookAnchorage} from '../../src/design/connection/jointHookAnchorage.js';

export {C38,dims38};
export const db=15.9,AB=198.6,core=337.8,mm=v=>1000*v;
const {abs}=Math;
assert.equal(C38,'99e0c02e160d021ceba4b8f3b1ccd2ae992f446cc841587792665398970d1c83');
const model=trial38();
export const rows=model.designDetails.connections.map(j=>{
 const c=evaluateJointCongestion(model,j),a=evaluateJointHookAnchorage(model,j),h=mm(j.jointPanelHeight),H=levels38(h).H;
 assert(c.status==='OK'&&a.status==='OK');
 const bars=c.barPaths.flatMap(p=>p.segments.map(([u,v])=>{
  const seg=[u,v].map(([y,z,x])=>[mm(x)+h/2,mm(y),mm(z)]);
  return {id:p.id,seg,path:line(...seg,mm(p.diameter))};
 }));
 const rods=bars.filter(t=>t.id.startsWith('B')&&abs(t.path.diameter-db)<1e-6&&
  t.seg.some(p=>abs(abs(p[t.id.startsWith('BX')?1:2])-core)<1e-6));
 assert(rods.length===4||rods.length===8);
 const floor=+j.nodeId[1],origin=mm(model.nodes.find(m=>m.id===j.nodeId).z)-h/2;
 assert(h===dims38[floor-1][1]&&H.length===6&&Number.isFinite(origin));
 return {node:j.nodeId,h,H,bars,rods,floor,origin};
});

assert(rows.length===18&&new Set(rows.map(v=>v.node)).size===18);
assert(rows.reduce((n,r)=>n+r.rods.length,0)===120);
