// Expose geometric sensitivity of the explicitly unselected trial.
import assert from 'node:assert/strict';
import {evaluateFootingPlanClearance} from '../../src/design/foundation/footingPlanClearance.js';
import {beamFaceProjections} from '../../src/design/rc31/detailMargins.js';

export function detailGeometry(model){
 const members=beamFaceProjections(model);
 const peers=new Map(model.designDetails.foundations.map(footing=>[footing.id,
  {footing,node:model.nodes.find(n=>n.id===footing.nodeId)}]));
 assert.equal(peers.size,6);
 const pairs=[];
 for(const [id,current] of peers){
  const result=evaluateFootingPlanClearance({current,peers});
  assert.equal(result.comparedCount,5);
  assert.equal(result.incomplete,false);
  assert.equal(result.detailsTruncated,false);
  for(const row of result.pairs)if(id<row.peerId)pairs.push({id,...row});
 }
 assert.equal(pairs.length,15);
 const bodyGaps=members.map(m=>Math.min(m.hoop,m.crossTie));
 return {members,pairs,projectedCrossings:members.filter(m=>m.projectionCrosses).length,
  minimumProjectedGapM:Math.min(...bodyGaps),minimumPlanClearanceM:Math.min(...pairs.map(p=>p.clearance)),
  atBoundary:pairs.filter(p=>p.clearance===p.required).length,failedPairs:pairs.filter(p=>p.status==='NG').length};
}

export function adverseChange(p,r){
 if(p.status!==r.status&&['NG','NOT_CHECKED','FAILED','WARN','N_A'].includes(r.status))return true;
 return !p.incomplete&&r.incomplete||!p.review&&r.review||
  p.codeStatus==='CLAUSE_APPLIED'&&r.codeStatus!=='CLAUSE_APPLIED';
}
