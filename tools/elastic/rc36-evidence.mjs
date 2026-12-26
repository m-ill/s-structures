// Keep the published, optional solver records and reviewed PDF traceable.
// Reproduction with external engines is documented separately.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {example36} from '../../src/ui/rc36/example.js';
const eq=assert.deepStrictEqual;
const exact={
 'fit-danb.pdf':'af9507e91dd5ecb768dff2bc04765d2c3003f2b66905a64f9844ee7070260ffb',
 'fit-review.json':'e7c7f0f79736772007eae29adcc9f3f168ee8e60a64901b4cb553e9deb038e07',
 'odd-summary.json':'e40427c8afa92903726ce6fcc5b995809a2c4b0500c984847f6ed9b676d1b5d5',
 'offset-final-summary.json':'6b2bb3bb8241fe6f34e1b249fe20103e5605ca2bae5136ed5d16e506dbd22371',
 'rc36-danb.pdf':'5071cb740071500d7c10730ec08872f2a63dc19a4274a425501e349f1f82c365',
 'summary.json':'2c22f7116bf85d7c0aa18852fb730fb0c960ace5d1feb4c3f8e3d6e547ea90cb',
 'symmetric-offset-summary.json':'8e96ef9b4dda65aff56617d769136c8f4773fb8ee2380f372505f04ed4092dad',
 'symmetric-summary.json':'ef4c6822b9e79a22674b37ec64175a25688509f237df7c82b53aee74b4834b0d',
 'trial-summary.json':'305e4c8a134a1a644c5d2fec6bc0c3a0c5d40c092a2aa4d0355597056d698df6'
};
function read(file){
 const data=readFileSync(new URL('../../verification/evidence/rc36/'+file,import.meta.url));
 eq(createHash('sha256').update(data).digest('hex'),exact[file],file);
 return data;
}
const fit=JSON.parse(read('fit-review.json'));
eq([fit.schema,fit.designTransferAllowed,fit.rejected.status,fit.comparison.memberCases],
 ['rc36-fit-review-v1',false,'REJECTED',692]);
const appendix=read('fit-danb.pdf');
assert.ok(appendix.length<=512*1024&&appendix.subarray(0,5).equals(Buffer.from('%PDF-')));
eq((appendix.toString('latin1').match(/\/Type\s*\/Page\b/g)||[]).length,4);
assert.doesNotMatch(appendix.toString('latin1'),/\/(?:JavaScript|JS|Launch|EmbeddedFile|OpenAction)\b/);
const load=k=>JSON.parse(read(k+'-summary.json'));
const alt=load('odd');
eq([alt.designTransferAllowed,alt.fabricationApproved,alt.appliedToModel],[false,false,false]);
eq([alt.levels,alt.contacts,alt.panelNG],[1010,12120,[18,0,0]]);
eq(alt.cases.map(r=>[r.addMm,r.checks,r.shearNG,r.reserveNG,r.closedConfinementNG]),
 [[0,7200,0,0,0],[2,7200,0,0,0],[5,7200,0,0,18]]);
const sym='13c413b916f24a21cfe64b597c3d1f48c26a9235881d16907185b62c29ff369d';
for(const [name,r,hash,n,m,ends]of [
 ['R35',JSON.parse(read('summary.json')),null,692,3868,8],
 ['R36',load('trial'),example36.sourceHash.R36,700,3896,0],
 ['R36S',load('symmetric'),sym,692,3878,0]
]){
 eq([r.designTransferAllowed,r.sourceCasesReclassified,r.trialSHA256],[false,0,hash]);
 eq(r.failedCoarseMeshes,name==='R36S'?['8','32']:[]);
 eq(r.solverVersions,{OpenSees:'3.8.0',SciPy:'1.17.0'});
 for(const which of ['lumped','distributed']){
  const a=r.counts[which],b=r.endEvents[which][name];
  eq([a.original18[name].memberCases,a.extended[name].memberCases],[n,m]);
  eq([b.combinations,b.columnEndChecks,b.aboveFive,b.aboveForty],[100,7200,ends,0]);
 }
}
for(const [p,h,n]of [['offset-final',example36.sourceHash.R36,200],['symmetric-offset',sym,140]]){
 const r=load(p);
 eq([r.trialSHA256,r.designTransferAllowed,r.sourceCasesReclassified,r.changesToReferenceCombinations],[h,false,0,0]);
 eq([r.zero.endLocations,r.rounded.endLocations],[n,n]);
 if(h===sym)eq(r.center.endLocations,72);
 else eq([r.rounded.overFive,r.rounded.overForty],[104,52]);
}
const pdf=read('rc36-danb.pdf').toString('latin1');
assert.ok(pdf.startsWith('%PDF-')&&pdf.trimEnd().endsWith('%%EOF'));
eq((pdf.match(/\/Type\s*\/Page\b/g)||[]).length,8);
assert.doesNotMatch(pdf,/\/(?:JavaScript|JS|Launch|EmbeddedFile|OpenAction)\b/);
console.log('RC36 published evidence, mesh failures, eight-page report and review restrictions verified');
