// Bind the published printout and every live report page to the audited trial.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {stableHash} from '../../src/core/stableHash.js';
import {J37} from '../../src/design/rc31/rc37Model.js';
import {reference37} from '../../src/design/rc31/rc37Reference.js';
import {report37} from '../../src/report/danb/rc37Report.js';
import {standaloneReport} from '../../src/report/danb/reportKit.js';

assert.deepEqual(process.argv.slice(2),['--check']);
const report=report37(),html=await standaloneReport(report,{preview:true});
assert.equal(report.template,'danb-structure-1.8.0-rep3');
assert.equal(report.sourceHash,J37);
assert.equal(report.reviewHash,'e9fc2712fab819ab59e92c026ee543bf2b7c2988aef334a1a6f089b7f94b7b8b');
assert.equal(report.reviewHash,stableHash(reference37.data));
assert.equal(report.status,'REVIEW_REQUIRED');
assert.equal(report.engineeringQualification,'NOT_ESTABLISHED');
for(const key of ['designTransferAllowed','fabricationApproved','groundVerified'])assert.equal(report[key],false);
assert.equal(report.sourceRowsReclassified,0);
assert.equal(report.pages.length,11);
assert.equal(stableHash(report.pages),'d787f222df929df1a1eddd15277f8d604b5cf28c779d3c4f830bcc94e694bf55');
assert.doesNotMatch(html,/NaN|undefined|Infinity/);
assert.doesNotMatch(html,/<(?:script|iframe|object|embed)\b|(?:href|src)=["']https?:/i);
assert.match(html,/default-src 'none'/);
assert.equal(html.match(/<svg\b/g)?.length,19);
for(const [i,page]of report.pages.entries()){
 assert.ok(html.includes(page));
 assert.ok(page.includes('>'+ (i+1)+' / 11<')&&page.includes(J37.slice(0,12)));
}
for(const item of ['692 → 692','4 → 0','314','378','1,184','336개는 미정','OpenSees 3.8.0','SciPy 1.17.0',
 '633.5','335.405','253.4','33,264','216단','198개','180개','0.909606','지반 안전 판정은 유보','설계 보류'])
 assert.ok(html.includes(item),item);
const pdf=readFileSync(new URL('../../verification/evidence/rc37/rc37-danb.pdf',import.meta.url));
const sha256=createHash('sha256').update(pdf).digest('hex');
assert.equal(sha256,'2beb99c2de3c079fa834a25df95ec335637d730fa80bdc784b4772f1f0b57aec');
assert.equal(pdf.subarray(0,5).toString(),'%PDF-');
assert.equal(pdf.toString('latin1').match(/\/Type\s*\/Page\b/g)?.length,report.pages.length);
assert.ok(!/\/(?:JavaScript|OpenAction|EmbeddedFile|Launch)\b/.test(pdf.toString('latin1')));
const data=reference37.data;
for(const key of ['designTransferAllowed','fabricationApproved','appliedToModel','sourceRowsReclassified','ctShearKN']){
 const original=data[key];
 try{
  data[key]=original===false?true:1;
  assert.throws(()=>report37(),/RC37_REFERENCE/);
 }finally{data[key]=original;}
}
assert.deepEqual(report37(),report);
console.log(JSON.stringify({review:report.reviewHash,pages:report.pages.length,sha256}));
