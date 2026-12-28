// Local, opt-in. Use the installed browser in an empty temporary user
// profile. The app and worker may load only from the loopback test server.
import fs from 'node:fs';
import assert from 'node:assert/strict';
import {browserSession} from './browser-session.mjs';
import {reference38} from '../../src/design/rc31/rc38Reference.js';
const full=process.argv.includes('--full'),env=await browserSession(),files={},layout=[];
let page;
const find=id=>page.locator('#'+id);
const text=id=>find(id).textContent();
const click=sel=>page.locator(sel).click();
const search=async v=>{await find('query').fill(v);await find('query').press('Enter');};
const ready=async()=>{
 await page.waitForFunction(()=>document.getElementById('stop').hidden,null,{timeout:full?1200000:120000});
 assert.equal(await text('alert'),'');assert.match(await text('message'),/일치/);
};
async function save(k){
 const pending=page.waitForEvent('download',{timeout:60000});
 if(k==='html')await click('#saveHtml');
 else {await click('#exports');await click('#options [data-file='+k+']');}
 const f=await pending;
 const value=fs.readFileSync(await f.path(),'utf8');
 files[f.suggestedFilename()]=Buffer.byteLength(value);
 return value;
}
try{
 const main=await env.open({width:1400,height:950});
 const hash=()=>main.evaluate(()=>window.SStructuresAgent.getElasticContext().modelInputHash);
 const initial=await hash();
 await main.locator('[data-ss-mode="elastic"]').click();
 await main.locator('[data-ss-action-proxy="mElasticReport"]').click();
 await main.locator('#ssElasticDesk #rc31').click();
 const opened=main.context().waitForEvent('page');
 await main.locator('#rc38').click();
 page=await opened;
 env.captureErrors(page);
 await page.locator('.blueprint').waitFor();
 assert.equal(new URL(page.url()).pathname,'/src/ui/rc38/index.html');
 assert.equal(initial,await hash());
 await click('#stop');assert.match(await text('message'),/계산 중단/);
 await click('#run');
 await search('N111 배근');assert.match(await text('view'),/N111 /);
 await ready();
 assert.equal(JSON.parse(await save('summary')).digest,reference38.digest);
 const coords=JSON.parse(await save('coordinates'));
 assert.equal(coords.schedule,reference38.data.geometry.schedule);
 assert.equal(coords.beams[1].stations.BY101[0].phase,1);
 assert.equal(coords.panels.length,18);
 for(const {id} of coords.panels){
  await click('[data-floor="'+id[1]+'"]');await click('[data-node="'+id+'"]');
  assert.equal(await page.locator('.workstation h2').evaluate(el=>el.firstChild.textContent.trim()),id);
 }
 await click('[data-diagram="1"]');await click('[data-focus="2"]');
 await click('[data-diagram="2"]');
 for(let i=0;i<6;i++){
  await click('[data-layer="'+i+'"]');assert.match(await text('view'),/거리 하한/);
 }
 await find('size').selectOption('25');assert.match(await text('outcome'),/^0 \/ 18/);
 await click('#reset');
 await find('tolerance').fill('1');assert.match(await text('outcome'),/-1.857 mm/);
 await click('#reset');assert.match(await text('outcome'),/^18 \/ 18/);
 await search('C111 MIN-EX-N');
 assert.equal(await find('pair').locator('option').count(),1);
 assert.match(await text('view'),/C111 · 해소/);
 await click('[data-prior="1"]');await find('zone').selectOption('0');
 assert.match(await text('reading'),/0.0598558/);
 await click('#witness');
 await find('at').fill('1500');assert.doesNotMatch(await text('reading'),/0.0598558/);
 await click('#witness');assert.match(await text('reading'),/0.0598558/);
 await click('[data-prior="0"]');assert.equal(await find('zone').locator('option').count(),1);
 await search('해소');assert.equal(await find('pair').locator('option').count(),2);
 await click('#next');assert.match(await text('view'),/C101 · 해소/);
 await find('method').selectOption('sway');assert.equal(await find('pair').locator('option').count(),42);
 await search('신규');assert.equal(await find('pair').locator('option').count(),4);
 assert.equal((await save('pairs')).trim().split('\r\n').length,7801);
 await search('BX11 MAX-EX-N');
 await find('zone').selectOption('1');
 assert.equal((await save('zones')).trim().split('\r\n').length,3509);
 assert.equal((await save('cuts')).trim().split('\r\n').length,22465);
 await search('N200');await click('[data-diagram="0"]');await click('[data-focus="-1"]');
 for(const width of [320,390,540,768,960,1280]){
  await page.setViewportSize({width,height:920});
  for(const k of ['joint','moment','capacity','basis']){
   await click('[data-tab='+k+']');
   const dx=await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth);
   layout.push([width,k,dx]);assert.ok(dx<=1,k+' horizontal overflow '+width+'px');
   assert.doesNotMatch(await text('view'),/undefined|NaN|Infinity/);
   if((width===390||width===1280)&&['moment','joint'].includes(k))
    await page.screenshot({path:env.file(k+width+'.png'),fullPage:true});
  }
 }
 if(full){
  await click('#run');await ready();assert.match(await text('message'),/66,127/);
  console.log('Full browser strength replay matched');
 }
 const prior=env.requests.length;
 await click('#report');
 await page.waitForFunction(()=>!document.getElementById('print').disabled);
 const report=page.frameLocator('#preview');
 assert.equal(await report.locator('.page').count(),13);
 assert.match(await report.locator('.page').first().textContent(),/692 → 690/);
 assert.ok(env.requests.length>prior);
 for(const width of [390,1280]){
  await page.setViewportSize({width,height:900});
  await page.waitForFunction(()=>Math.abs(document.getElementById('preview').getBoundingClientRect().width-
   Math.min(850,document.getElementById('sheet').clientWidth))<2);
 }
 const html=await save('html');
 for(const word of ['font/woff2','1.04917','26.810','1,940',reference38.digest.slice(0,20)])assert.ok(html.includes(word),word);
 assert.equal(initial,await hash());assert.deepEqual(env.errors,[]);
 const proof={version:env.browser.version(),full,layout,files,digest:reference38.digest,appUnchanged:true};
 fs.writeFileSync(env.file('checks.json'),JSON.stringify(proof));
 console.log('RC38 browser',proof.version,'full',full,'cases',layout.length,files);
}catch(err){
 if(page){
  console.log('Desk',await find('message').textContent({timeout:1000}).catch(()=>''),await find('alert').textContent({timeout:900}).catch(()=>''),env.errors.slice(0,4));
  await page.screenshot({path:env.file('failed.png')}).catch(()=>{});
 }
 throw err;
}finally{await env.close();}
