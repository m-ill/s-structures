// Optional S-Structures acceptance. No DANB process, account, or remote content.
// node tools/elastic/rc35-browser.mjs PLAYWRIGHT_INDEX BROWSER NEW_OUT [--full]
import {browserSession} from './browser-session.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {request35} from '../../src/design/rc31/rc35Results.js';
const full=process.argv.includes('--full');
const session=await browserSession(),file=session.file;
let page,root;
const log={browser:session.browser.version(),full,downloads:{},errors:session.errors};
const q=id=>root.locator('#'+id);
const tab=t=>root.locator('[data-tab="'+t+'"]').click();
async function download(type){
 const btn=type==='html'?'html':'save';
 if(type!=='html')await q('export').selectOption(type);
 const [item]=await Promise.all([page.waitForEvent('download',{timeout:90000}),q(btn).click()]);
 assert.match(item.suggestedFilename(),/^RC35-R35-[A-Za-z]+\.(csv|json|html)$/);
 const target=file(item.suggestedFilename());
 await item.saveAs(target);
 log.downloads[type]=fs.statSync(target).size;
 return fs.readFileSync(target,'utf8');
}
async function picture(name){
 await page.screenshot({path:file(name+'.png')});
}
async function report(count){
 await tab('paper');
 const info=q('paperStatus');
 await info.filter({hasText:/쪽|크기|오류|REQUIRED/}).waitFor({timeout:60000});
 assert.match(await info.textContent(),new RegExp('^'+count+'쪽'));
 assert.equal(await q('print').isEnabled(),true);
 await picture('report'+count);
 const body=await download('html');
 assert.equal(body.split('class="page').length-1,count);
 assert(body.includes('1.4배')&&body.includes('횡구속')&&!body.slice(body.indexOf('<main')).includes('NaN'));
}
async function waitFor(label,timeout){
 await q('status').filter({hasText:new RegExp(label+'|중단|다릅니다')}).waitFor({timeout});
 assert.match(await q('status').textContent(),new RegExp(label));
}
try{
 page=await session.open({width:1440,height:955});
 const model=()=>page.evaluate(()=>window.SStructuresAgent.getElasticContext().modelInputHash);
 const original=await model();
 await page.locator('[data-ss-mode="elastic"]').click();
 await page.locator('[data-ss-action-proxy="mElasticReport"]').click();
 await page.locator('#ssElasticDesk #rc31').click();
 await page.locator('#rc35').click();
 root=page.locator('dialog[aria-label="3층 RC 횡구속 검토"]');
 for(const t of ['detail','S40','C675','R35']){
  await root.locator('[data-trial="'+t+'"]').click();
  assert.deepEqual(JSON.parse(await q('request').textContent()),request35(t));
 }
 await picture('start');
 await q('run').click();await q('cancel').click();
 assert.match(await q('status').textContent(),/중단/);
 assert(!await q('out').isVisible());
 await q('run').click();await waitFor('100개 조합 계산 완료',360000);
 await picture('result');
 // The parent elastic desk may already preview its own DANB document.
 assert(session.requests.every(x=>/^\/assets\/fonts\/danb\/(regular|extra-bold|bold)\.woff2$/.test(x)));
 assert(session.requests.length<=3);
 await tab('member');
 const sensitivity=q('view').locator('button[data-check="sensitivity"]');
 assert.equal(await sensitivity.count(),90); // 86 + 86 - 82; the main method is a subset.
 const issue=sensitivity.filter({hasText:'주 확대'}).first();
 const expected=await issue.getAttribute('data-member'),axis=await issue.getAttribute('data-axis');
 await issue.click();
 assert.equal(await q('mem').inputValue(),expected);assert.equal(await q('axis').inputValue(),axis);
 assert.match(await q('view').textContent(),/단부 5% 비교/);
 await picture('sensitivity');
 await q('view').locator('.eventList button').last().click();
 await q('mem').selectOption('BY100');await q('axis').selectOption('Mz');
 await picture('beam');
 await q('view').locator('.eventList button').first().click();
 assert.match(await q('mem').inputValue(),/^C/);assert.equal(await q('axis').inputValue(),'My');
 await tab('bases');
 assert.equal(await q('view').locator('.eventList button').count(),16);
 await q('view').locator('.eventList button').last().click();await picture('base');
 const packet=JSON.parse(await download('packet'));
 assert.equal(packet.summary.direct.ends,0);assert.equal(packet.summary.five,8);
 assert.equal(packet.fivePercent.uniquePrimary,58);assert.equal(packet.fivePercent.events.length,94);
 assert.equal(packet.batchFootingRecord.corners.checks,576000);
 assert.equal(packet.summary.direct.intervals,6574);assert.equal(packet.stations,null);
 assert.equal(packet.designTransferAllowed,false);assert.equal(packet.foundation.shifted.B,3.75);
 for(const [type,count]of [['ends',15600],['columns',7200],['bases',1200]]){
  const rows=(await download(type)).trim().split(/\r?\n/);
  assert.equal(rows.length,count+1);
 }
 await report(9);
 await root.locator('[data-trial="detail"]').click();
 assert(!await q('out').isVisible());assert(!await q('paper').isVisible());
 await root.locator('[data-trial="R35"]').click();
 await page.setViewportSize({width:390,height:844});await tab('member');
 await picture('mobile');
 assert(await root.evaluate(d=>d.scrollWidth<=d.clientWidth+1));
 await page.setViewportSize({width:1440,height:955});
 if(full){
  let previous='';
  const timer=setInterval(async()=>{
   const value=await q('status').textContent({timeout:950}).catch(()=>null);
   if(value&&value!==previous){fs.appendFileSync(file('steps.log'),Date.now()+' '+value+'\n');previous=value;}
  },1500);
  try{await q('deep').click();await waitFor('정밀 계산 완료',1800000);}finally{clearInterval(timer);}
  assert.match(await q('view').textContent(),/초과점에서 평형해 2개 이상/);
  await picture('detail');
  const checked=JSON.parse(await download('packet'));
  assert.equal(checked.stations.summary.direct.intervals,6574);
  const cuts=(await download('cuts')).trim().split(/\r?\n/);
  assert.equal(cuts.length,1+6574+4006);
  assert.match(cuts[0],/휨내력_kNm.*국부평형해수.*초기평형오차보정/);
  const counts=cuts.slice(1).map(row=>row.split(',').slice(-3));
  const total=key=>['direct','sway'].reduce((n,k)=>n+checked.stations.summary[k][key],0);
  assert.ok(total('multipleCuts')>0);
  assert.equal(counts.filter(a=>Number(a[0])>1).length,total('multipleCuts'));
  assert.equal(counts.filter(a=>a[1]==='"true"').length,total('recoveredCuts'));
  assert.equal(counts.filter(a=>a[2]==='"true"').length,total('lowerCuts'));
  const trial=checked.foundation.witness.options.find(o=>o.name==='balance');
  assert.ok(trial.split.bottom.maxSide<1&&trial.split.top.maxSide<1);
  assert.ok(checked.foundation.witness.options.find(o=>o.name==='band').split.top.maxSide>1);
  await report(11);
 }
 await q('close').click();assert.equal(await model(),original);
 log.sourceUnchanged=true;
 const url=new URL('/src/ui/rc35/index.html',page.url());
 const previousRequests=session.requests.length;
 await page.goto(url.href);await page.locator('[data-trial="R35"]').waitFor();
 await page.setViewportSize({width:390,height:844});await picture('start-mobile');
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),390);
 assert.equal(session.requests.length,previousRequests);
 assert.deepEqual(session.errors,[]);
 console.log('RC35 UI passed',log.browser,full,log.downloads);
}catch(e){
 if(page)await picture('failure').catch(()=>{});
 console.log('Last status',await q('status').textContent({timeout:1000}).catch(()=>''),session.errors.slice(0,4));
 throw e;
}finally{
 fs.writeFileSync(file('browser.json'),JSON.stringify(log,null,2));
 await session.close();
}
