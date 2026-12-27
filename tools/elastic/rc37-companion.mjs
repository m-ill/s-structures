// The ordinary Book is an analysis input. Its uniform spacing and hook
// fields do not encode the J37 two-phase rule and 1010 explicit stations.
// Require a paired schedule for this fixed example. Never import it into
// the user's Book or substitute generic detailing if verification fails.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync,lstatSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {stableHash} from '../../src/core/stableHash.js';
import {frameHash} from '../../src/design/rc31/analysis.js';
import {trial37,J37} from '../../src/design/rc31/rc37Model.js';
import {jointDetails37,assertDetail37} from '../../src/design/rc31/rc37Joints.js';
import {extractProductModel,createProductBook} from '../../src/ui/indexNativePersistence.js';

export const detailName='j37-confinement.json';
const bookName='test-book.json';
const label='3층 RC J37 탄성검산 · 상세표 별도 · 설계 전송 금지';
const key='66d43811de7f9363814e73ae263130d7859a9bcca68e26eb11ea9a153e8ee8f6';
const sha=s=>createHash('sha256').update(s,'utf8').digest('hex');
const round=v=>Math.round(v*1e6)/1e6;
let reference;
function expected(){
 if(reference)return reference;
 const report=jointDetails37();
 assertDetail37(report);
 const {source,schedule,declaration,proof,columns,panels,summary}=report;
 assert(source===J37&&schedule===key&&stableHash(declaration)===key);
 assert(report.status==='REVIEW_REQUIRED'&&!report.designTransferAllowed&&!report.fabricationApproved);
 assert(summary.crossings.screen.status==='NG'&&!summary.crossings.screen.compactionWaiver);
 const rows=[...columns,...panels],lookup=new Map(rows.map(t=>[t.id,t]));
 assert.equal(lookup.size,36);
 const templates=proof.phases.map(({phase,paths})=>({
  phase,legs:paths.map(t=>({mark:t.mark,axis:t.axis,pair:t.barPair,side:t.side,offsetMm:round(t.offsetMm),
   hooksDeg:[t.hookAtFirst,t.hookAtSecond],tailsMm:t.tailMm.map(round),insideDiametersMm:t.insideDiameterMm.map(round)}))
 }));
 assert.equal(templates.length,2);
 const originsMm=Object.fromEntries(rows.map(r=>[r.id,round(r.baseMm)]));
 const phasesByZone={},last=new Map();
 let levels=0,contacts=0,changes=0;
 for(const [zone,first,heights] of declaration.layout){
  const row=lookup.get(zone);
  assert(row&&row.firstPhase===first&&row.count===heights.length&&!Object.hasOwn(phasesByZone,zone));
  const sequence=heights.map((h,i)=>{
   const phase=(first+i)%2,loc=row.locations[i],prior=last.get(row.grid);
   assert.equal(loc.phase,phase);
   assert.equal(h,Math.round(loc.zMm*1e6));
   assert(i===0||h>heights[i-1]);
   const current=templates[phase].legs;
   assert.equal(current.length,6);
   for(const [n,t]of current.entries()){
    assert.equal(t.pair,declaration.pairs[n]);
    assert.equal(t.offsetMm,declaration.offsetsMm[n]);
    assert.deepEqual(t.hooksDeg,phase?[90,135]:[135,90]);
    contacts+=2;
    if(prior){
     assert(prior[n].pair===t.pair&&prior[n].side!==t.side);
     assert.equal(prior[n].hooksDeg[0],t.hooksDeg[1]);
     changes++;
    }else assert.equal(phase,0);
   }
   last.set(row.grid,current);levels++;
   return phase;
  });
  phasesByZone[zone]=sequence;
 }
 assert.deepEqual([last.size,levels,contacts,changes],[6,1010,12120,6024]);
 assertDetail37(report);
 reference={schema:'rc37-explicit-confinement-v1',source,schedule,
  warning:'고정 검산용. 일반 Book의 기본 상세와 다릅니다. 설계 이관과 제작을 보류합니다.',
  engineeringQualification:'NOT_ESTABLISHED',designTransferAllowed:false,fabricationApproved:false,
  appliedToModel:false,fieldFixityVerified:false,compactionWaiver:false,ctShearKN:0,
  scheduleInBook:false,requiresExplicitSchedule:true,individualSpacingNg:summary.crossings.screen.panelsBelow,
  coordinates:'column local. height from each zone bottom. layout=[zone, firstPhase, stations in 1e-6 mm]',
  declaration,templates,originsMm,phasesByZone,totals:{levels,contacts,changes,panels:panels.length,columns:columns.length}};
 return reference;
}
function pair(book){
 return {...expected(),input:{file:bookName,sha256:sha(book)}};
}
function verify(book,raw){
 const obj=JSON.parse(book),s=JSON.parse(raw);
 assert.equal(typeof obj.savedAt,'string','J37 Book date required');
 assert.equal(new Date(obj.savedAt).toISOString(),obj.savedAt,'J37 Book date');
 const rebuilt=createProductBook(trial37(),{fixtureVersion:'rc34-column-study-v1',title:label,savedAt:obj.savedAt});
 assert.equal(stableHash(obj),stableHash(rebuilt),'Not the J37 analysis Book');
 assert.equal(frameHash(extractProductModel(obj)),J37,'Frame mismatch');
 assert.equal(s.input?.sha256,sha(book),'Different analysis Book file');
 assert.equal(stableHash(s.declaration),key,'Explicit J37 layout required');
 // Check the derived phases, endpoints and the review-only flags too.
 assert.equal(stableHash(s),stableHash(pair(book)),'J37 companion differs from the regenerated schedule');
 return {source:J37,schedule:key,scheduleInBook:false,companion:detailName,verified:true,
  ...s.totals,individualSpacingNg:s.individualSpacingNg,engineeringQualification:s.engineeringQualification,
  designTransferAllowed:false,fabricationApproved:false};
}
export function testPair(book){
 const data=JSON.stringify(pair(book));
 verify(book,data);
 const negative=[
  x=>{delete x.declaration;},x=>x.declaration.layout[0][2].pop(),
  x=>x.declaration.layout.find(r=>r[0]==='N201')[1]=0,x=>x.phasesByZone.C311[0]=0,
  x=>x.templates[1].legs[0].hooksDeg.reverse(),x=>x.templates[1].legs[1].offsetMm*=-1,
  x=>x.ctShearKN=1,x=>x.designTransferAllowed=true,x=>x.fabricationApproved=true,
  x=>x.compactionWaiver=true,x=>x.individualSpacingNg=0,x=>x.scheduleInBook=true
 ];
 for(const change of negative){
  const bad=JSON.parse(data);change(bad);
  assert.throws(()=>verify(book,JSON.stringify(bad)));
 }
 assert.throws(()=>verify(book+' ',data),/Different analysis Book/);
 const bad=JSON.parse(book);bad.pages[0].model.nodes[0].z+=.001;
 const changed=JSON.stringify(bad);
 assert.throws(()=>verify(changed,JSON.stringify(pair(changed))),/Not the J37 analysis Book/);
 assert.throws(()=>verify(book,'{}'),/Different analysis Book/);
 return negative.length+3;
}
export function readPair(dir){
 const read=name=>{
  const path=join(dir,name),stat=lstatSync(path);
  assert(stat.isFile()&&stat.size>0&&stat.size<=1024**2,'Unexpected J37 input '+name);
  return readFileSync(path,'utf8');
 };
 return verify(read(bookName),read(detailName));
}
export function writePair(dir,book){
 const data=JSON.stringify(pair(book))+'\n';
 verify(book,data);
 writeFileSync(join(dir,detailName),data,{flag:'wx'});
 writeFileSync(join(dir,bookName),book,{flag:'wx'});
 return readPair(dir);
}
