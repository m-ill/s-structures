// Run with an existing Playwright module, an installed Chromium-based
// browser executable and a fresh local output directory. No downloads.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {browserSession} from './browser-session.mjs';

const session=await browserSession();
try{
 const page=await session.open({width:1440,height:960});
 const launcher=page.locator('[data-ss-action-proxy="mProjectWorkflow"]');
 if(!await launcher.isVisible())await page.getByText('일반구조설계',{exact:true}).first().click();
 const dialog=page.locator('#ssProjectWorkflow'),get=id=>dialog.locator('#'+id);
 const tab=k=>dialog.locator('[data-view="'+k+'"]');
 const inspect=args=>page.evaluate(a=>window.SStructuresEngine.getProjectDesignReview(a),args);
 const source=()=>page.evaluate(()=>JSON.stringify(window.SStructuresEngine.getCurrentModel()));
 const original=await source();
 const solve=async()=>{
  await get('run').click();
  await get('stop').waitFor({state:'hidden',timeout:480000});
  const result=await inspect({});
  assert.ok(result.ok,await get('status').textContent());
  return result;
 };
 async function save(id,name){
  const wait=page.waitForEvent('download');
  await get(id).click();
  const download=await wait;
  await download.saveAs(session.file(name));
  return readFileSync(session.file(name),'utf8');
 }

 await launcher.click();
 await dialog.waitFor({state:'visible'});
 await get('bay').click();
 assert.equal(await get('drawing').count(),1);
 assert.equal(await get('drawingSheet').locator('option').count(),4);
 await get('run').click();
 await get('stop').click();
 assert.equal((await inspect({})).ok,false);
 const result=await solve();
 assert.equal(result.selection,'trial');
 assert.equal(result.decision,'REVIEW_WITH_OPEN_ITEMS');
 assert.equal(result.base.counts.NG,34);
 assert.equal(result.trial.counts.NG,0);
 assert.equal(result.trial.counts.NOT_CHECKED,144);
 assert.equal(result.designTransferAllowed,false);
 assert.equal((await inspect({revision:result.base.revision})).code,'PROJECT_REVIEW_STALE');
 const symbol=k=>get('display').locator('[data-trace-row]:has(text:text-is("'+k+'"))').first();
 await get('drawingSheet').selectOption('1');
 await symbol('F-A1').press('Enter');
 assert.equal(await get('support').inputValue(),'A1');
 await tab('overview').click();
 assert.equal(await get('drawingSheet').inputValue(),'1');
 await get('drawingSheet').selectOption('0');
 for(let i=1;i<=4;i++){
  await symbol('J-T'+i).click();
  assert.equal(await get('support').inputValue(),'A'+i);
  await tab('overview').click();
 }
 await symbol('G1').click();
 assert.equal(await get('member').inputValue(),'G1');
 await get('combo').selectOption('ULS-G');
 await get('end').selectOption('j');
 assert.equal(await get('support').inputValue(),'A2');
 await get('end').selectOption('i');
 const selected=await inspect({revision:result.revision,memberId:'G1',comboId:'ULS-G',end:'i',supportId:'A1'});
 assert.equal(selected.trace.joint.nodeId,'T1');
 assert.equal(selected.trace.footing.nodeId,'A1');
 await tab('edits').click();
 await get('comment').fill('보 i단과 지점의 반력 검토');
 await tab('paper').click();
 const frame=get('paper').frameLocator('iframe');
 const link=frame.locator('.pj-go:has(text:text-is("G1"))').first();
 const anchor=await link.getAttribute('href');
 assert.match(anchor,/^#pj-target-\d+$/);
 await link.click();
 // Inspect from the parent. The print document is deliberately script-free.
 const arrived=(at,minScroll=-1)=>get('paper').locator('iframe').evaluate((f,[id,min])=>
  Math.abs(f.contentDocument.querySelector(id).getBoundingClientRect().top)<2&&f.contentWindow.scrollY>min,[at,minScroll]);
 assert.ok(await arrived(anchor,1000));
 await frame.locator('.pj-strip a').first().click();
 await frame.locator('.pj-toc a').first().click();
 assert.ok(await arrived('#pj-page-1'));
 const html=await save('html','DANB.html');
 assert.ok(html.includes('data-plan-sheet="S-01"')&&html.includes('보 i단과 지점의 반력 검토'));
 const book=JSON.parse(await save('copy','project-book.json'));
 assert.equal(book.projectReview.selection,'trial');
 assert.equal(book.projectReview.revision,result.revision);
 assert.equal(book.projectReview.focus.memberId,'G1');
 assert.equal(book.projectReview.focus.comboId,'ULS-G');
 await get('close').click();
 assert.equal((await inspect({})).code,'PROJECT_REVIEW_REQUIRED');
 assert.equal(await source(),original);

 await launcher.click();
 await dialog.waitFor({state:'visible'});
 await get('file').setInputFiles(session.file('project-book.json'));
 await get('stop').waitFor({state:'hidden'});
 assert.equal(await get('rebase').isVisible(),true,await get('status').textContent());
 const replay=await solve();
 assert.equal(replay.digest,result.digest);
 assert.equal(replay.revision,result.revision);
 assert.equal(replay.report.comment,book.projectReview.comment);
 assert.equal(replay.report.pages,selected.report.pages);
 await get('next').click();
 assert.equal(await get('revision').inputValue(),'R02');
 assert.equal((await inspect({})).ok,false);
 assert.equal(await source(),original);
 assert.deepEqual(session.errors,[]);
 console.log('Project UI, linked drawing, printable book and replay verified.',replay.digest,replay.report.pages);
}finally{
 await session.close();
}
