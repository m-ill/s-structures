// Long S-Structures-only acceptance test. Uses the shipped UI and its actual
// worker, plus an installed browser. It never injects solver data into the page.
// node tools/elastic/rc31-browser-full.mjs <playwright/index.mjs> <browser.exe> <new-output-directory>
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {browserSession} from './browser-session.mjs';
import {extractProductModel} from '../../src/ui/indexNativePersistence.js';
import {frameHash} from '../../src/design/rc31/analysis.js';
import {compareReanalysis,proposeCorrections,RC31_REQUEST,rc31Csv} from '../../src/design/rc31/workflow.js';
import {verifyRows,summarizeRows} from '../../src/design/rc31/review.js';
import {stabilityReview,intervalCsv} from '../../src/design/rc31/stabilityReview.js';
const session=await browserSession(), start=Date.now();
const elapsed=()=>Math.round((Date.now()-start)/1000);
const output=(x)=>console.log(new Date().toISOString(),JSON.stringify(x));
const log={browser:session.browser.version(),request:RC31_REQUEST,progress:[],saved:{},errors:session.errors};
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
 assert.deepEqual(JSON.parse(await q('request').textContent()),RC31_REQUEST);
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
 assert.equal(await q('file').locator('option').count(),7);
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
 for(const [i,name] of ['before-book.json','selected-book.json','before-checks.csv','selected-checks.csv','ground-review.json','review.json','stability-intervals.csv'].entries()){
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
 log.pages=await panel.frameLocator('iframe').locator('.page').count();
 assert.ok(log.pages>1);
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
