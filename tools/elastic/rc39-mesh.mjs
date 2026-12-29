import assert from 'node:assert/strict';
import {writeFileSync} from 'node:fs';
import {trial39,C39} from '../../src/design/rc39/model.js';
import {frameHash} from '../../src/design/rc31/analysis.js';
import {directStudy,commonProof,meshStats,meshSubset} from './rc38-mesh.mjs';

// Test the same signed fields without requiring external dependencies.
// Uniform E,G scaling is a diagnostic, never a redesign.
export function mesh39({ledger=false}={}){
 const model=trial39();
 const basis=new Set(model.loadCombinations.filter(c=>c.type==='strength').map(c=>c.id));
 const basic=row=>meshSubset(row,key=>{
  const [id,offset]=key.split('|');
  return offset==='0'&&basis.has(id);
 });
 const runs=[],summary=[];
 for(const alpha of [1,2,4,8,16,32])for(const n of [4,8,16]){
  const item=directStudy(model,n,alpha);
  const main=meshStats(basic(item)),all=meshStats(item);
  assert.deepEqual([main.pairs,main.zones,all.pairs,all.zones,item.endOver,item.faceOver],
   [686,1140,3796,6302,0,0]);
  if(runs.length)assert.deepEqual(item.pairs,runs[0].pairs);
  summary.push({alpha,n,main,all});runs.push(item);
 }
 assert.equal(frameHash(model),C39);
 const check=rows=>({basic:commonProof(rows.map(basic),false),all:commonProof(rows,ledger)});
 const mesh=check(runs.slice(0,3)),scaled=check(runs);
 for(const r of [mesh,scaled]){
  assert.equal(r.basic.pairs,686);assert.equal(r.all.pairs,3796);
  assert.ok(r.basic.minCertified>0&&r.all.minCertified>0);
 }
 return {source:C39,designTransferAllowed:false,sourceRowsReclassified:0,mesh,scaled,summary};
}
if(import.meta.main){
 const [path,...extra]=process.argv.slice(2);
 assert.ok(!extra.length);
 const out=mesh39({ledger:!!path});
 if(path)writeFileSync(path,JSON.stringify(out),{flag:'wx'});
 for(const group of [out.mesh,out.scaled])for(const [name,r] of Object.entries(group))
  console.log(name,r.runs,r.pairs,r.clear,r.intervals,r.minCertified,r.smallestAmount);
}
