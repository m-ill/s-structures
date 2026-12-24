// Long S-Structures-only acceptance test. Uses the shipped UI and its actual
// worker, plus an installed browser. It never injects solver data into the page.
// node tools/elastic/rc31-browser-full.mjs <playwright/index.mjs> <browser.exe> <new-output-directory>
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {browserSession} from './browser-session.mjs';
import {extractProductModel} from '../../src/ui/indexNativePersistence.js';
import {frameHash} from '../../src/design/rc31/analysis.js';
import {compareReanalysis,proposeCorrections,RC31_REQUEST,RC33_REQUEST,RC34_REQUEST,rc31Csv} from '../../src/design/rc31/workflow.js';
import {reviewCsv,storyCsv} from '../../src/design/rc31/openItems.js';
import {screenFirstOrder} from '../../src/design/rc31/shortFrameScreen.js';
import {compareFirstOrder} from '../../src/design/rc31/linearWorkflow.js';
import {stableHash} from '../../src/core/stableHash.js';
import {verifyRows,summarizeRows} from '../../src/design/rc31/review.js';
import {stabilityReview,intervalCsv} from '../../src/design/rc31/stabilityReview.js';
const session=await browserSession(), start=Date.now();
const elapsed=()=>Math.round((Date.now()-start)/1000);
const output=(x)=>console.log(new Date().toISOString(),JSON.stringify(x));
const log={browser:session.browser.version(),request:RC34_REQUEST,progress:[],saved:{},errors:session.errors};
const write=(n,b)=>fs.writeFile(session.file(n),b,{flag:'wx'});
try{
 const page=await session.open({width:1440,height:960});
 const hashActive=()=>page.evaluate(()=>window.SStructuresAgent.getElasticContext().modelInputHash);
 const current=await hashActive();
 assert.ok(current);
 const panel=page.locator('dialog[aria-label="3층 RC 탄성설계"]'),q=id=>panel.locator('#'+id);
 await page.locator('[data-ss-mode="elastic"]').click();
 await page.locator('[data-ss-action-proxy="mElasticReport"]').click();
 await page.locator('#ssElasticDesk #rc31').click();
 await panel.waitFor({state:'visible'});
 assert.deepEqual(JSON.parse(await q('request').textContent()),RC34_REQUEST);
 assert.equal(await q('print').isDisabled(),true);
 const [worker]=await Promise.all([page.waitForEvent('worker',w=>w.url().endsWith('/rc31Worker.js')),q('run').click()]);
 log.worker=new URL(worker.url()).pathname;
 const progress=q('status');
 let previous='';
 for(;;){
  const message=await progress.innerText();
  if(message!==previous){
   const state={seconds:elapsed(),message};
   log.progress.push(state);output(state);previous=message;
  }
  if(await q('run').isEnabled())break;
  assert.ok(elapsed()<7200,'UI worker exceeded two hours');
  await progress.filter({hasNotText:message}).waitFor({state:'visible',timeout:10000}).catch(e=>{if(e.name!=='TimeoutError')throw e;});
 }
 await page.screenshot({path:session.file('complete.png')});
 const final=await progress.innerText();
 assert.match(final,/보완안 채택.*NG [0-9]+건\s+미완료 [0-9]+건 · 설계 전달 차단/);
 assert.equal(await q('file').locator('option').count(),36);
 await q('zones').locator('summary').click();
 assert.match(await q('measure').textContent(),/NG.*구간 폭/s);
 await q('kind').selectOption('end');
 assert.equal(await q('member').isDisabled(),true);
 await q('phase').selectOption('before');
 assert.equal(await q('member').locator('option').count(),4);
 await q('member').selectOption('C302');
 assert.match(await q('measure').textContent(),/C302 · MAX-EY-N · My/);
 await page.screenshot({path:session.file('ends.png')});
 await q('phase').selectOption('selected');
 await q('kind').selectOption('root');
 assert.equal(await q('member').isEnabled(),true);
 await q('zones').locator('summary').click();
 async function collect(button,name){
  const [download]=await Promise.all([page.waitForEvent('download'),q(button).click()]);
  assert.equal(download.suggestedFilename(),'RC31-'+name);
  const bytes=await fs.readFile(await download.path());
  await write(name,bytes);await download.delete();
  log.saved[name]={bytes:bytes.length,sha256:createHash('sha256').update(bytes).digest('hex')};
 }
 for(const [i,name] of ['before-book.json','selected-book.json','before-checks.csv','selected-checks.csv','ground-review.json','review.json','stability-intervals.csv',
  'first-order.json','first-order-before.csv','first-order-trial.csv','storey-stability.csv','first-order-ground.json','review-causes.csv',
  'detail-book.json','detail-review.json','detail-direct.csv','detail-linear.csv','detail-actions.csv',
  'detail-columns.csv','detail-earthquake.csv','detail-ties.csv','detail-shapes.json','detail-joints.csv',
  'detail-bases.csv','detail-ground.json','detail-open.csv','detail-cuts.csv','detail-redistribution.json',
  'detail-service.csv','detail-restraint.csv','detail-energy.csv','detail-opensees.json','detail-contact.csv',
  'detail-bearing.csv','detail-base-option.json','detail-offsets.csv'].entries()){
  await q('file').selectOption(String(i));
  await collect('download',name);
 }
 const read=n=>fs.readFile(session.file(n),'utf8');
 const data=JSON.parse(await read('review.json'));
 assert.deepEqual(data.request,RC31_REQUEST);
 assert.equal(data.selected,'trial');
 assert.equal(data.designTransferAllowed,false);
 assert.equal(data.engineeringQualification,'NOT_ESTABLISHED');
 const patches=proposeCorrections(data.before.rows);
 assert.deepEqual(patches,data.changes);
 assert.deepEqual(compareReanalysis(data.before,data.trial,patches),data.comparison);
 assert.ok(data.comparison.accepted);
 assert.equal(data.comparison.regressions.length,0);
 for(const [prefix,run] of [['before',data.before],['selected',data.trial]]){
  const model=extractProductModel(await read(prefix+'-book.json'));
  assert.equal(frameHash(model),run.sourceHash);
  assert.deepEqual(verifyRows(model,run.rows),run.coverage);
  assert.deepEqual(summarizeRows(run.rows),run.summary);
  assert.deepEqual(stabilityReview(model,run.rows),run.stability);
  assert.equal(run.rows.length,17010);
  assert.equal(run.responses.length,21);
  assert.deepEqual(run.responses.map(r=>r.id),run.comboIds);
  assert.ok(run.responses.every(r=>r.mesh?.converged&&r.mesh.maximumNormalizedChange<=1&&r.forces.length===39&&r.reactions.length===6));
  assert.equal(await read(prefix+'-checks.csv'),rc31Csv(run));
  log[prefix]={hash:run.sourceHash,checks:run.summary.counts,combos:run.comboIds.length};
 }
 assert.deepEqual(JSON.parse(await read('ground-review.json')),data.trial.footingReview);
 assert.equal(await read('stability-intervals.csv'),intervalCsv(data.before,data.trial));
 assert.equal(data.trial.stability.ends.length,0);
 assert.equal(data.comparison.repairedEnds.length,4);
 log.resolved=data.comparison.resolved.length;log.disposition=data.disposition;
 assert.ok(final.includes('NG '+data.trial.summary.counts.NG+'건'));
 assert.ok(final.includes('미완료 '+data.trial.summary.incomplete+'건'));
 await panel.locator('#html:enabled').waitFor({timeout:20000});
 assert.ok(await q('print').isEnabled());
 await collect('html','danb.html');
 const study=JSON.parse(await read('first-order.json'));
 const {digest,...proof}=study;
 assert.equal(digest,stableHash(proof));
 assert.deepEqual(study.request,RC33_REQUEST);
 assert.equal(study.designTransferAllowed,false);
 assert.equal(study.diaphragmCollectorTransfer,'NOT_CHECKED');
 assert.deepEqual(study.comparison,compareFirstOrder(study.before,study.trial));
 for(const [name,run] of [['before',study.before],['trial',study.trial]]){
  const model=extractProductModel(await read((name==='trial'?'selected':'before')+'-book.json'));
  assert.equal(run.sourceHash,data[name].sourceHash);
  assert.deepEqual(run.coverage,verifyRows(model,run.rows));
  assert.equal(run.rows.length,17010);
  assert.deepEqual(run.summary,summarizeRows(run.rows));
  assert.deepEqual(screenFirstOrder(model,run),run.screen);
  assert.equal(run.screen.eligible,true);assert.equal(run.screen.undefinedQ,60);
  assert.equal(run.screen.observed,48);
  assert.equal(await read('first-order-'+name+'.csv'),rc31Csv(run));
 }
 assert.equal(await read('storey-stability.csv'),storyCsv(study));
 assert.equal(await read('review-causes.csv'),reviewCsv(data,study));
 assert.deepEqual(JSON.parse(await read('first-order-ground.json')),study.trial.footingReview);
 log.firstOrder={digest,maxQ:study.trial.screen.maxQ,counts:study.trial.summary.counts};
 await q('linear').locator('summary').click();
 assert.equal(await q('floor').locator('option').count(),6);
 assert.equal(await q('linearCombo').locator('option').count(),18);
 assert.ok((await q('qReading').innerText()).includes(study.trial.screen.maxQ.toFixed(6)));
 await q('linearCombo').selectOption('ULS-G2');
 assert.match(await q('qReading').innerText(),/Q\s+산정 불가/);
 await q('linearPass').selectOption('before');
 await q('floor').selectOption('1X');
 assert.match(await q('qReading').innerText(),/19\.200/);
 const margin=await q('detailReading').innerText();
 assert.match(margin,/0\.870 kPa/);assert.match(margin,/42 \/ 42곳/);
 assert.match(margin,/-0\.894 mm/);assert.match(margin,/-2\.156 mm/);
 log.margins=margin;
 await page.screenshot({path:session.file('first-order.png')});
 await q('linear').locator('summary').click();
 await q('causes').locator('summary').click();
 await q('cause').selectOption('rc-stability');
 assert.equal(await q('entity').locator('option').count(),39);
 await q('path').selectOption('linear');
 await q('cause').selectOption('foundation-overturning');
 assert.equal(await q('entity').locator('option').count(),6);
 await page.screenshot({path:session.file('causes.png')});
 await q('causes').locator('summary').click();
 const v=JSON.parse(await read('detail-review.json'));
 const {digest:detailDigest,...candidate}=v;
 assert.equal(detailDigest,stableHash(candidate));
 assert.deepEqual(v.request,RC34_REQUEST);assert.equal(v.firstOrderDigest,study.digest);
 assert.equal(v.selected,false);assert.equal(v.designTransferAllowed,false);
 assert.equal(v.sourceHash,frameHash(extractProductModel(await read('detail-book.json'))));
 assert.equal(v.external.matched,true,JSON.stringify(v.external));
 assert.equal(v.summary.candidateBoundsMet,false);
 assert.deepEqual(Object.entries(v.summary.protectedChecks).filter(([,ok])=>!ok),[['eccentricEndLimit',false]]);
 const ecc=v.summary.eccentric;
 assert.deepEqual([ecc.cases,ecc.ng,ecc.ngAxes,ecc.intervals,ecc.zeroes,ecc.endExcess,ecc.overFive,ecc.peakExcess],
  [624,624,844,1004,996,8,18,0]);
 assert.equal((await read('detail-offsets.csv')).trim().split(/\r?\n/).length,1249);
 assert.equal(v.summary.pending.computed,927);assert.equal(v.summary.pending.reclassified,0);
 assert.equal(v.cuts.detail.summary.met,1186);assert.equal(v.cuts.detail.summary.cases,692);
 assert.match(await q('record').innerText(),/사전 기록 일치/);
 await q('detail').locator('summary').click();
 const inventory={zones:1186,eccentric:1248,member:702,ties:57,joint:36,base:126,pressure:1560,option:2040,service:54,restraint:108,open:999};
 for(const [type,n] of Object.entries(inventory)){
  await q('domain').selectOption(type);
  const ids=await q('subject').locator('option').evaluateAll(options=>options.map(o=>o.value));
  let count=0;
  for(const id of ids){
   await q('subject').selectOption(id);
   const num=await q('scenario').locator('option').count();
   count+=num;assert.ok(num>0);
   await q('scenario').selectOption(String(num-1));
   assert.doesNotMatch(await q('valueReading').textContent(),/NaN|undefined|Infinity/);
  }
  assert.equal(count,n,type);
 }
 assert.equal(v.pressure.summary.total.partial,60);assert.equal(v.option.summary.partial,0);
 assert.equal(v.option.summary.checked,2040);assert.equal(v.option.summary.regenerated,4);
 assert.deepEqual(JSON.parse(await read('detail-base-option.json')),v.option);
 assert.equal((await read('detail-bearing.csv')).trim().split(/\r?\n/).length,1561);
 await q('domain').selectOption('eccentric');
 assert.match(await q('valueReading').innerText(),/1\.4배 초과/);
 assert.match(await q('valueReading').innerText(),/5% 초과/);
 await q('valueReading').scrollIntoViewIfNeeded();
 await page.screenshot({path:session.file('eccentric.png')});
 await q('domain').selectOption('pressure');
 assert.match(await q('valueReading').innerText(),/부분 접촉.*98\.203%/);
 assert.match(await q('valueReading').innerText(),/대안 폭 4240 mm · 전면 접촉/);
 await q('domain').scrollIntoViewIfNeeded();
 await page.screenshot({path:session.file('pressure.png')});
 await q('domain').selectOption('option');
 assert.match(await q('valueReading').innerText(),/220 → 225 mm/);
 await q('domain').selectOption('joint');
 const an=v.joints.summary.anchorage,compression=(an.compression.compression/an.compression.core).toFixed(4);
 assert.notEqual(compression,an.tension.ratio.toFixed(4));
 assert.ok((await q('valueReading').innerText()).includes('압축 '+compression));
 const sheet=panel.frameLocator('iframe').locator('body');
 assert.ok((await sheet.innerText()).includes('압축 '+compression));
 await q('domain').selectOption('zones');
 await q('chapter').selectOption({label:await q('chapter').locator('option').filter({hasText:'직접 2차 해석의 초과 위치'}).first().innerText()});
 await q('domain').scrollIntoViewIfNeeded();
 await page.screenshot({path:session.file('candidate.png')});
 log.candidate={sourceHash:v.sourceHash,digest:detailDigest,inventory,summary:v.summary.pending};
 await q('detail').locator('summary').click();
 await q('chapter').selectOption('0');
 log.pages=await panel.frameLocator('iframe').locator('.page').count();
 assert.equal(log.pages,31);
 await page.screenshot({path:session.file('report.png')});
 await page.setViewportSize({width:390,height:844});
 await q('download').scrollIntoViewIfNeeded();
 await page.screenshot({path:session.file('narrow.png')});
 await q('close').click();
 await panel.waitFor({state:'detached'});
 assert.equal(await hashActive(),current);log.originalPreserved=true;
 assert.deepEqual(session.errors,[]);
 log.ok=true;output({passed:true,pages:log.pages,selected:log.selected,resolved:log.resolved,seconds:elapsed()});
}finally{
 log.seconds=elapsed();
 await write('browser-run.json',JSON.stringify(log,null,2)+'\n');
 await session.close();
}
